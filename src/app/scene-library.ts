import { decodeFlameFile } from "./flame-file-import";
/** Scene, collection and timeline files share one asset boundary. Validate
 * the complete bundle before opening anything and keep an import tied to
 * the document it started on across each asynchronous step. */
import type { Ui } from "./ui";
import type { UiHandlers } from "./ui-handlers";
import type { AppState } from "./state-model";
import type { SceneSnapshot } from "./scene-snapshot";
import type { PendingLoadHints } from "./load-hints";
import type { SceneCollection } from "./collection";
import type { TimelineStore } from "./timeline";
import type { DriftPlayback } from "./drift-playback";
import type { EditSession } from "./edit-session";
import type { CustomMeshStore } from "./custom-mesh-store";
import {
  decodeImportFile,
  encodeCollectionFile,
  encodeSceneFile,
  encodeTimelineFile,
  MAX_IMPORT_FILE_BYTES,
} from "./scene-file";
import {
  encodePortableMeshManifest,
  validatePortableMeshManifest,
  type PortableMeshManifestWire,
} from "./portable-mesh-manifest";
import {
  importPortableCustomMeshSources,
  readPortableCustomMeshSources,
} from "./portable-mesh-transfer";
import {
  CustomMeshImportCancelledError,
  importCustomMeshObj,
  type CustomMeshImportJob,
} from "./custom-mesh-importer";

import type { createThumbnails } from "./thumbnail-patch";
import type { SampledSolidStatus } from "./solid-render-status";
import type { downloadBlob } from "./download";
import { setTransformEmitter } from "./state-composition";
import { encodeScene, decodeScene } from "./persist";
import { toSnapshot } from "./scene-snapshot";
import { MAX_CUSTOM_MESH_OBJ_BYTES } from "../fractal/custom-mesh";
import {
  pinCustomMeshAssets,
  installSerializedCustomMeshAsset,
} from "../fractal/mesh-registry";
import { installSerializedMeshSdfBake } from "../fractal/mesh-bake";
import {
  assertSceneCustomMeshBudget,
  sceneCustomMeshIds,
} from "./scene-mesh-assets";
import { hydrateCustomMeshIds } from "./custom-mesh-hydrator";
export interface LibraryDeps {
  state: () => AppState;
  ui: Pick<
    Ui,
    | "closeGallery"
    | "flashToast"
    | "openGallery"
    | "renderGallery"
    | "setCollectionCount"
    | "setScheduleSavedScenes"
    | "setXaosAddSourceSavedScenes"
  >;
  assetStore: () => CustomMeshStore;
  applyEmitter: (
    target: number,
    shape: Parameters<typeof setTransformEmitter>[2],
  ) => void;
  editSession: Pick<EditSession, "flush">;
  timeline: TimelineStore;
  timelinePlayback: { stop: (opts: { notify: boolean }) => void };
  timelineEditor: { refresh: () => void };

  loadEncodedScene: (s: string) => Promise<boolean>;
  drift: Pick<DriftPlayback, "collectionChanges" | "playCollection">;
  collection: SceneCollection;
  currentDocument: () => SceneSnapshot;
  thumbnails: Pick<ReturnType<typeof createThumbnails>, "picture" | "note">;
  solidStatus: () => SampledSolidStatus;
  loadHints: Pick<PendingLoadHints, "armMode">;
  downloadBlob: typeof downloadBlob;
}
/** One terse toast suffix for the flame codec's fidelity warnings, with
 * the full list on the console for the curious. */
export function flameNotesSuffix(
  direction: "import" | "export",
  warnings: string[],
): string {
  if (warnings.length === 0) return "";
  console.info(`[.flame ${direction}]`, warnings);
  return warnings.length === 1
    ? " (1 note — see console)"
    : ` (${warnings.length} notes — see console)`;
}

export function createSceneLibrary(app: LibraryDeps) {
  const {
    ui,
    assetStore,
    editSession,
    timeline,
    timelinePlayback,
    timelineEditor,

    loadEncodedScene,
    drift,
    collection,
    currentDocument,
    thumbnails,
    loadHints,
    downloadBlob,
  } = app;
  function customMeshIdsForEncodedScenes(
    encodedScenes: readonly string[],
  ): ReturnType<typeof sceneCustomMeshIds> {
    const ids = [] as ReturnType<typeof sceneCustomMeshIds>;
    for (const encoded of encodedScenes) {
      const snapshot = decodeScene(encoded);
      if (!snapshot) throw new Error("a saved scene is corrupt");
      assertSceneCustomMeshBudget(snapshot);
      ids.push(...sceneCustomMeshIds(snapshot));
    }
    return ids;
  }

  async function portableManifestForEncodedScenes(
    encodedScenes: readonly string[],
  ): Promise<PortableMeshManifestWire | undefined> {
    const ids = customMeshIdsForEncodedScenes(encodedScenes);
    if (ids.length === 0) return undefined;
    const sources = await readPortableCustomMeshSources(ids, assetStore());
    return encodePortableMeshManifest(sources, ids);
  }

  function assertPortableExportSize(text: string): void {
    if (new TextEncoder().encode(text).byteLength > MAX_IMPORT_FILE_BYTES) {
      throw new RangeError(
        `portable file exceeds the ${MAX_IMPORT_FILE_BYTES / (1024 * 1024)} MiB limit`,
      );
    }
  }

  async function preflightEncodedScenes(
    encodedScenes: readonly string[],
  ): Promise<(() => void) | null> {
    try {
      const ids = customMeshIdsForEncodedScenes(encodedScenes);
      const release = pinCustomMeshAssets([...new Set(ids)]);
      try {
        if (ids.length > 0) await hydrateCustomMeshIds(ids, assetStore());
        return release;
      } catch (error) {
        release();
        throw error;
      }
    } catch (error) {
      ui.flashToast(
        `Saved sequence not started: ${
          error instanceof Error ? error.message : "local mesh asset failed"
        }`,
      );
      return null;
    }
  }

  let activeCustomMeshImport: CustomMeshImportJob | null = null;
  let customMeshImportTicket = 0;

  async function importCustomMeshFile(file: File): Promise<void> {
    const ticket = ++customMeshImportTicket;
    activeCustomMeshImport?.cancel();
    activeCustomMeshImport = null;
    if (file.size > MAX_CUSTOM_MESH_OBJ_BYTES) {
      ui.flashToast("That OBJ exceeds the local mesh import limit");
      return;
    }
    let text: string;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(
        await file.arrayBuffer(),
      );
    } catch {
      if (ticket === customMeshImportTicket) {
        ui.flashToast("Couldn't read that OBJ as valid UTF-8");
      }
      return;
    }
    if (ticket !== customMeshImportTicket) return;
    const target = app.state().selectedTransform;
    if (
      typeof target !== "number" ||
      app.state().transforms[target] === undefined
    ) {
      ui.flashToast("Select a transform before importing an OBJ emitter");
      return;
    }
    const baseline = encodeScene(toSnapshot(app.state()));
    const job = importCustomMeshObj(text, file.name);
    activeCustomMeshImport = job;
    ui.flashToast("Validating and baking local mesh…", {
      label: "Cancel",
      onAction: () => {
        if (activeCustomMeshImport === job) job.cancel();
      },
    });
    try {
      const result = await job.promise;
      if (
        ticket !== customMeshImportTicket ||
        activeCustomMeshImport !== job ||
        app.state().selectedTransform !== target ||
        encodeScene(toSnapshot(app.state())) !== baseline
      ) {
        ui.flashToast(
          "Mesh import finished after the scene changed; nothing applied",
        );
        return;
      }
      const shape = {
        parts: [
          {
            primitive: { kind: "mesh" as const, meshId: result.source.id },
            combine: "union" as const,
          },
        ],
      };
      const candidate = setTransformEmitter(app.state(), target, shape);
      assertSceneCustomMeshBudget(toSnapshot(candidate));
      await assetStore().putSourceAndInitialBake(result.source, result.bake);
      if (
        ticket !== customMeshImportTicket ||
        activeCustomMeshImport !== job ||
        app.state().selectedTransform !== target ||
        encodeScene(toSnapshot(app.state())) !== baseline
      ) {
        ui.flashToast(
          "Mesh was stored locally, but the changed scene was left untouched",
        );
        return;
      }
      installSerializedCustomMeshAsset(result.source);
      installSerializedMeshSdfBake(result.bake);
      app.applyEmitter(target, shape);
      // A local mesh must clear any old portable hash immediately; do not
      // leave the address bar misleading during the ordinary save debounce.
      editSession.flush();
      ui.flashToast(`Imported local mesh “${result.source.name}”`);
    } catch (error) {
      if (activeCustomMeshImport !== job) return;
      if (error instanceof CustomMeshImportCancelledError) {
        ui.flashToast("Mesh import cancelled");
        return;
      }
      ui.flashToast(
        `Mesh import failed: ${
          error instanceof Error ? error.message : "validation failed"
        }`,
      );
    } finally {
      if (activeCustomMeshImport === job) activeCustomMeshImport = null;
    }
  }

  /**
   * Try `text` as a flam3/Apophysis `.flame` file — the fallback
   * branch of {@link importSceneFile} once the JSON envelope has been ruled
   * out. Returns whether the text WAS a flame file, even an unusable one
   * (the toast then says why nothing loaded and the caller must not fall
   * through to the "not a recognized file" message).
   *
   * One flame loads exactly like an imported scene file ({@link
   * loadEncodedScene}) and then arms the flame render for the arriving
   * cloud — the mode the artifact was authored for, same as a collection
   * entry tagged "flame" — re-armed AFTER the load, which clears any stale
   * hint (a show's leg orders it the same way). A multi-flame file
   * (an Apophysis batch) merges into the collection tagged mode "flame"
   * instead, so nothing is silently dropped; thumbnails start blank exactly
   * like a JSON backup entry whose thumbnail was stripped. Mapping
   * compromises (dropped posts, unknown variations, …) surface as a toast
   * suffix + the full list on the console — fidelity notes, not errors.
   */
  async function importFlameText(text: string): Promise<boolean> {
    const flame = decodeFlameFile(text);
    if (flame === null) return false;
    if (flame.scenes.length === 0) {
      ui.flashToast("No usable flames in that file");
      return true;
    }
    const suffix = flameNotesSuffix("import", flame.warnings);
    if (flame.scenes.length === 1) {
      const { name, encoded } = flame.scenes[0];
      // decodeFlameFile pre-validated the payload (same guard-not-trust
      // shape as the JSON scene branch above).
      if (await loadEncodedScene(encoded)) {
        loadHints.armMode("flame");
        ui.flashToast(`Imported "${name}"${suffix}`);
      }
      return true;
    }
    const now = Date.now();
    drift.collectionChanges();
    const added = collection.importScenes(
      flame.scenes.map((scene, i) => ({
        encoded: scene.encoded,
        // Descending stamps keep the FILE's order in the newest-first
        // gallery: the batch's first flame shows first.
        createdAt: now - i,
        mode: "flame",
        thumbnail: "",
      })),
    );
    if (added === 0) {
      ui.flashToast("Nothing new to add from that file");
      return true;
    }
    ui.setCollectionCount(collection.size);
    refreshScheduleSavedScenes();
    ui.openGallery(collection.all());
    ui.flashToast(
      (added === 1 ? "Imported 1 flame" : `Imported ${added} flames`) + suffix,
    );
    return true;
  }

  /**
   * Import a picked or dropped JSON export file — the shared sink behind
   * the panel's "⬆ Import file" and the window drop listeners. A `"scene"`
   * file loads through the exact gallery-load path above ({@link
   * loadEncodedScene}: an undoable replace, morphing in, framed by its
   * saved camera pose); a `"collection"` backup merges into the saved-scene
   * library (`SceneCollection.importScenes` — deduped against what's
   * already saved) and opens the gallery so the merge is visible, not just
   * claimed by a toast; a `"timeline"` backup REPLACES the authored
   * timeline wholesale (`TimelineStore.replaceAll` — a sequence isn't
   * mergeable the way a grab-bag collection is), with an Undo toast handing
   * the outgoing sequence back when there was one. The bytes are untrusted
   * (`scene-file.ts`'s `decodeImportFile` is the validation boundary), so
   * every failure lands as a toast, never a throw — including a file too
   * large to be a plausible export, rejected before it is read into memory.
   */
  let sceneFileImportTicket = 0;

  async function importSceneFile(file: File): Promise<void> {
    const ticket = ++sceneFileImportTicket;
    const sceneBaseline = encodeScene(toSnapshot(app.state()));
    const timelineBaseline = JSON.stringify([timeline.seed, timeline.all()]);
    if (/\.obj$/i.test(file.name)) {
      await importCustomMeshFile(file);
      return;
    }
    // The shared picker is last-selection-wins across formats. Invalidate an
    // older OBJ worker before reading JSON/XML; a later OBJ already invalidates
    // this import through sceneFileImportTicket above.
    customMeshImportTicket += 1;
    activeCustomMeshImport?.cancel();
    activeCustomMeshImport = null;
    if (file.size > MAX_IMPORT_FILE_BYTES) {
      ui.flashToast("That file is too large to import");
      return;
    }
    let text: string;
    try {
      text = await file.text();
    } catch {
      ui.flashToast("Couldn't read that file");
      return;
    }
    // Even a flame fallback can publish a scene. Check ownership before
    // trying either decoder after the asynchronous file read.
    if (ticket !== sceneFileImportTicket) return;
    const imported = decodeImportFile(text);
    if (imported === null) {
      // Not our JSON envelope — maybe a flam3/Apophysis .flame file
      // Its decoder is the same kind of never-throwing trust boundary, so
      // trying it on arbitrary text is safe and cheap.
      if (await importFlameText(text)) return;
      ui.flashToast("Not a scene, collection, timeline, or .flame file");
      return;
    }
    if (
      imported.kind === "scene" &&
      encodeScene(toSnapshot(app.state())) !== sceneBaseline
    ) {
      ui.flashToast("Scene changed while the file was loading");
      return;
    }
    if (imported.assets !== undefined) {
      ui.flashToast("Validating bundled mesh assets…");
      try {
        const validated = await validatePortableMeshManifest(imported.assets);
        if (validated === null) {
          throw new Error("a bundled mesh does not match its content digest");
        }
        await importPortableCustomMeshSources(
          validated.sources,
          assetStore(),
          undefined,
          () => ticket === sceneFileImportTicket,
        );
      } catch (error) {
        if (ticket === sceneFileImportTicket) {
          ui.flashToast(
            `File not imported: ${
              error instanceof Error
                ? error.message
                : "bundled mesh validation failed"
            }`,
          );
        }
        return;
      }
      if (ticket !== sceneFileImportTicket) return;
      if (
        imported.kind === "scene" &&
        encodeScene(toSnapshot(app.state())) !== sceneBaseline
      ) {
        ui.flashToast(
          "Bundled meshes were stored, but the changed scene was left untouched",
        );
        return;
      }
    }
    if (imported.kind === "scene") {
      // decodeImportFile pre-validated the payload, so this load can't
      // actually miss — the guard just keeps loadEncodedScene's contract
      // local instead of trusting it at a distance.
      if (await loadEncodedScene(imported.encoded))
        ui.flashToast("Scene loaded");
      return;
    }
    if (imported.kind === "timeline") {
      if (imported.steps.length === 0) {
        ui.flashToast("No usable keyframes in that file");
        return;
      }
      if (
        imported.assets !== undefined &&
        JSON.stringify([timeline.seed, timeline.all()]) !== timelineBaseline
      ) {
        ui.flashToast(
          "Bundled meshes were stored, but the changed timeline was left untouched",
        );
        return;
      }
      // An import is an authoring edit: like every onTimeline* handler it
      // stops a running playback FIRST (a run resolves steps by index at
      // leg time — swapping the sequence under it would desynchronize the
      // show from what it's playing).
      timelinePlayback.stop({ notify: true });
      // Snapshot the outgoing timeline for the Undo toast below (the
      // gallery delete-toast pattern): replaceAll is a wholesale swap, and
      // the replaced sequence may hold the only copy of its scenes
      // anywhere.
      const prevSteps = timeline.all();
      const prevSeed = timeline.seed;
      timeline.replaceAll(imported.steps, imported.seed);
      timelineEditor.refresh();
      const n = timeline.size;
      const count = `${n} keyframe${n === 1 ? "" : "s"}`;
      if (prevSteps.length === 0) {
        ui.flashToast(`Timeline imported — ${count}`);
        return;
      }
      ui.flashToast(`Timeline replaced — ${count}`, {
        label: "Undo",
        onAction: () => {
          // The undo is itself a timeline edit — same stop-first rule as
          // the import above (a replay of the imported sequence may
          // already be running by the time the toast is clicked).
          timelinePlayback.stop({ notify: true });
          timeline.replaceAll(prevSteps, prevSeed);
          timelineEditor.refresh();
        },
      });
      return;
    }
    if (imported.scenes.length === 0) {
      ui.flashToast("No usable scenes in that file");
      return;
    }
    drift.collectionChanges();
    const added = collection.importScenes(imported.scenes);
    if (added === 0) {
      // Every entry was either already saved or (rarely) too old to survive
      // a full collection's cap eviction — either way, nothing changed.
      ui.flashToast("Nothing new to add from that file");
      return;
    }
    ui.setCollectionCount(collection.size);
    refreshScheduleSavedScenes();
    ui.openGallery(collection.all());
    ui.flashToast(
      added === 1 ? "Imported 1 scene" : `Imported ${added} scenes`,
    );
  }
  /** Keep the Hybrid schedule picker's AND the Xaos "Add system as
   * isolated block" picker's Saved scenes groups tracking the collection
   * — called at boot and after every collection mutation (save, delete,
   * import), never per updateLabels tick (see ui.setScheduleSavedScenes /
   * ui.setXaosAddSourceSavedScenes). One entries list, two independent
   * pickers. */
  function refreshScheduleSavedScenes(): void {
    const entries = collection
      .all()
      .map((e) => ({ id: e.id, createdAt: e.createdAt }));
    ui.setScheduleSavedScenes(entries);
    ui.setXaosAddSourceSavedScenes(entries);
  }

  /** The one explicit Collection-promotion path, shared by the panel action
   * and Evolution Lab's selected-node action. Lineage navigation/generation
   * never calls it implicitly. */
  function saveDocumentToCollection(
    encoded = encodeScene(currentDocument()),
  ): void {
    const { gapMode, thumbnail } = thumbnails.picture();
    drift.collectionChanges();
    const { renderMode } = app.state();
    const entry = collection.add(
      encoded,
      thumbnail,
      renderMode === "points" ? undefined : renderMode,
      renderMode === "solid" ? app.solidStatus() : undefined,
    );
    if (gapMode) {
      thumbnails.note("collection", entry.id, gapMode, encoded);
    }
    ui.setCollectionCount(collection.size);
    refreshScheduleSavedScenes();
    ui.flashToast("Saved to collection");
  }

  const handlers: Pick<
    UiHandlers,
    | "onDeleteFromCollection"
    | "onDriftCollection"
    | "onExportCollection"
    | "onExportTimeline"
    | "onImportFile"
    | "onLoadFromCollection"
    | "onOpenGallery"
    | "onSaveSceneFile"
    | "onSaveToCollection"
  > = {
    // Saved-scene collection. Save/copy act on the CURRENT document (the same
    // encodeScene(currentDocument()) the autosave uses — camera and non-flat
    // FourDPose included, so a loaded entry restores its framing); the thumbnail is a
    // downsampled snapshot of what is actually showing — reachable in every
    // render mode, so a save made from a flame/solid render captures the
    // rendered frame and tags the entry with the mode it came from (loading
    // it re-enters that renderer, and a drift-collection leg plays it there).
    // During a render's first-frame gap the screen still shows the explorer
    // (the sessions' first-frame gate), so the thumbnail honestly captures
    // that instead — the tag stays the render's, which is what the save meant
    // — and the late correction comes back once that render's first frame
    // lands and re-photographs the entry, so the gap costs a briefly-wrong
    // picture rather than a permanent one.
    onSaveToCollection: () => saveDocumentToCollection(),
    onOpenGallery: () => {
      ui.openGallery(collection.all());
    },
    onDriftCollection: () => void drift.playCollection(),
    onLoadFromCollection: (id) => {
      const entry = collection.all().find((s) => s.id === id);
      if (!entry) return; // deleted between render and click — nothing to load.
      ui.closeGallery();
      // A tagged entry re-enters the renderer it was saved from when its
      // restored cloud lands — the preset-hint path. Armed only when the load
      // actually applied (a corrupt entry must not leave a stale hint), and
      // AFTER it: applyDecodedSnapshot clears the hint.
      void loadEncodedScene(entry.encoded).then((loaded) => {
        if (loaded && entry.mode) loadHints.armMode(entry.mode);
      });
    },
    onDeleteFromCollection: (id) => {
      // Snapshot the entry before removing it: the Undo toast's
      // collection.restore(entry) needs the exact object back — id, encoded,
      // thumbnail, createdAt, mode — and once it's gone from the collection
      // there's nothing left to re-derive that from. A stale id (already
      // gone — a double click, or a raced second delete) finds nothing and
      // skips the whole thing; remove() would no-op too, but there's no
      // point flashing an Undo for a delete that didn't actually happen.
      const entry = collection.all().find((s) => s.id === id);
      if (!entry) return;
      drift.collectionChanges();
      collection.remove(id);
      ui.setCollectionCount(collection.size);
      refreshScheduleSavedScenes();
      ui.renderGallery(collection.all()); // refresh the still-open modal in place.
      ui.flashToast("Deleted from collection", {
        label: "Undo",
        onAction: () => {
          drift.collectionChanges();
          collection.restore(entry);
          ui.setCollectionCount(collection.size);
          refreshScheduleSavedScenes();
          // Same refresh as the delete above — consistent whether the
          // gallery modal is currently open or closed.
          ui.renderGallery(collection.all());
        },
      });
    },
    // The file counterpart of Copy link: the SAME document bytes — camera +
    // non-flat FourDPose included — wrapped in the JSON file envelope instead
    // of a URL, for keeping scenes where a link doesn't fit (archives, email
    // attachments, version control). Asset-free documents retain the exact v1
    // envelope; local meshes select v2 and carry each canonical source once.
    onSaveSceneFile: () => {
      const document = currentDocument();
      const encoded = encodeScene(document);
      const stamp = Date.now();
      void portableManifestForEncodedScenes([encoded])
        .then((assets) => {
          const text = encodeSceneFile(encoded, stamp, assets);
          assertPortableExportSize(text);
          downloadBlob(
            new Blob([text], { type: "application/json" }),
            `fractal-scene-${stamp}.json`,
          );
          ui.flashToast("Scene file saved");
        })
        .catch((error: unknown) =>
          ui.flashToast(
            `Scene file not saved: ${
              error instanceof Error ? error.message : "mesh export failed"
            }`,
          ),
        );
    },
    // The collection's escape hatch from this browser profile:
    // everything the gallery holds — encoded scenes, mode tags, thumbnails —
    // as one JSON backup file importSceneFile can merge back anywhere.
    onExportCollection: () => {
      // The button disables at zero, but guard the race anyway (a delete
      // landing between the last count sync and this click).
      if (collection.size === 0) return;
      const scenes = collection.all();
      const stamp = Date.now();
      void portableManifestForEncodedScenes(
        scenes.map((entry) => entry.encoded),
      )
        .then((assets) => {
          const text = encodeCollectionFile(scenes, stamp, assets);
          assertPortableExportSize(text);
          downloadBlob(
            new Blob([text], { type: "application/json" }),
            `fractal-collection-${stamp}.json`,
          );
          const n = scenes.length;
          ui.flashToast(n === 1 ? "Exported 1 scene" : `Exported ${n} scenes`);
        })
        .catch((error: unknown) =>
          ui.flashToast(
            `Collection not exported: ${
              error instanceof Error ? error.message : "mesh export failed"
            }`,
          ),
        );
    },
    // The timeline's own escape hatch — the collection backup's exact pattern
    // one section over: the authored sequence (steps, timings, render-mode
    // tags) PLUS its determinism seed, as one JSON file the shared import
    // sink restores anywhere. Carrying the seed means the restored timeline
    // replays — and video-exports — the same morphs, not just the same
    // scenes.
    onExportTimeline: () => {
      // The button disables at zero, but guard the race anyway (an edit
      // landing between the last renderTimeline sync and this click).
      if (timeline.size === 0) return;
      const steps = timeline.all();
      const seed = timeline.seed;
      const stamp = Date.now();
      void portableManifestForEncodedScenes(steps.map((step) => step.encoded))
        .then((assets) => {
          const text = encodeTimelineFile(steps, seed, stamp, assets);
          assertPortableExportSize(text);
          downloadBlob(
            new Blob([text], { type: "application/json" }),
            `fractal-timeline-${stamp}.json`,
          );
          const n = steps.length;
          ui.flashToast(
            n === 1 ? "Exported 1 keyframe" : `Exported ${n} keyframes`,
          );
        })
        .catch((error: unknown) =>
          ui.flashToast(
            `Timeline not exported: ${
              error instanceof Error ? error.message : "mesh export failed"
            }`,
          ),
        );
    },
    onImportFile: (file) => {
      void importSceneFile(file);
    },
  };
  return {
    handlers,
    saveDocumentToCollection,
    refreshScheduleSavedScenes,
    importSceneFile,
    preflightEncodedScenes,
  };
}
