/** Compose transform controls, publish geometry and settle gestures. */
import {
  transformDraft,
  publishTransform,
  type Geometry,
  type FinalGeometry,
  type TransformDraft,
} from "./editor-draft";
import { AxisRows } from "./editor-axis";
import { AffineEditor, PostEditor } from "./editor-affine";
import { WEditor } from "./editor-w";

import type { ShapeComposerPanel } from "./shape-composer-panel";
import { type EditHintId } from "./edit-hints";

import type { FinalSwirlRadiusControlAnalysis } from "./swirl-radius-control";
import { type AxisControl, type EditorRangeOptions } from "./editor-range";
import { VariationRows } from "./variation-rows";
import type { VariationSurfaceOutlook } from "./variation-surface-probe";

import type { Transform, VariationType } from "../fractal/types";

import { AppearanceEditor, type EmitterHandlers } from "./editor-appearance";
import { MaterialEditor, type MaterialContext } from "./editor-material";
/** The current edit target: a transform index, the final transform, or none. */
type EditTarget = number | "final" | null;
/** Shared `<details name>` for the transform editor's groups, so opening one
 * closes the rest — the same exclusive-accordion idiom the panel's outer
 * sections use, one level in. */
const EDITOR_GROUP_NAME = "transform-editor-group";

/** The group a fresh selection opens when the user has expressed no
 * preference and the transform is flat. */
const DEFAULT_EDITOR_GROUP = "Position";

/** Live handles into a built editor so external edits can re-sync the sliders. */
interface EditorState {
  /** What the editor edits: a transform index or the final transform. */
  target: number | "final";
  draft: TransformDraft;
  affine: AffineEditor;
  post: PostEditor;

  appearance: AppearanceEditor;
  material: MaterialEditor | null;
  variations: VariationRows;
  fourD: WEditor;
}

/** The final lens's derived bound and its losslessly shareable edit domain. */
export type FinalSwirlRadiusState = FinalSwirlRadiusControlAnalysis;

export interface TransformHandlers extends EmitterHandlers {
  /** A panel control mutated the selected transform's geometry. Range inputs
   * call this for every live `input`; renderer settlement belongs to
   * {@link onTransformCommit}, never this mutation callback itself. */
  onTransformGeometry: (index: number, geometry: Geometry) => void;
  /** The mutation-only final-transform counterpart to
   * {@link onTransformGeometry}. */
  onFinalTransformGeometry: (geometry: FinalGeometry) => void;
  /** Rescale a pure swirl final's pre-affine, compensating its output weight. */
  onFinalSwirlRadius: (radius: number) => void;
  /** A transform-editor gesture settled. Range inputs commit once through the
   * editor's delegated bubbling `change` listener; discrete editor actions
   * emit their one geometry mutation and then call this once directly. */
  onTransformCommit: (target: number | "final") => void;
  /** The variation picker opened or changed: report, per candidate type,
   * whether adding it at `weight` to `target` keeps Surface available
   * (`variation-surface-probe.ts`). `null` when there is no verdict. */
  onProbeVariationSurface: (
    target: number | "final",
    candidates: readonly VariationType[],
    weight: number,
  ) => VariationSurfaceOutlook | null;
}

interface EditorHost {
  handlers(): TransformHandlers | null;
  pair(options: EditorRangeOptions): AxisControl["numeric"];
  hint: (id: EditHintId, final?: boolean) => HTMLElement;
  shapeComposer: ShapeComposerPanel;
  material: () => MaterialContext;
  reason: (note: HTMLElement, text: string) => void;
}

/** One form and one gesture listener, regardless of the active renderer. */
export class TransformEditor {
  private readonly doc: Document;
  private editor: EditorState | null = null;
  private finalSwirlRadiusState: FinalSwirlRadiusState | null = null;

  /**
   * Session memory of which transform-editor group is open. Every
   * fresh selection restores it, so tuning Rotation across several transforms
   * doesn't mean reopening the group at each one.
   *
   * `null` = the user has never chosen, which is where the 4D group's own rule
   * still applies: a transform that already carries a `w` extension opens on
   * "4D", so a system authored by preset or URL hash shows its 4D values
   * instead of hiding them a click away. Once a choice exists it wins — the
   * same "never fight a manual toggle mid-session" line that rule was written
   * on.
   */
  private editorOpenGroup: string | null = null;

  constructor(
    private readonly transformEditor: HTMLElement,
    private readonly host: EditorHost,
  ) {
    this.doc = transformEditor.ownerDocument;
    // Every editor range is dynamic — variation/fold rows can be rebuilt and
    // the whole editor changes with the selected target — so one bubbling
    // listener owns the settlement seam for all current and future families.
    // `input` listeners remain mutation-only; the native trailing `change`
    // commits exactly once after the gesture finishes.
    const settleTransformInput = (event: Event): void => {
      const input = event.target;
      if (
        !(input instanceof HTMLInputElement) ||
        (input.type !== "range" &&
          !input.classList.contains("range-number-input")) ||
        !input.isConnected ||
        !this.transformEditor.contains(input)
      ) {
        return;
      }
      this.commitGeometry();
    };
    this.transformEditor.addEventListener("change", settleTransformInput);
    // The exact-number primitive owns Arrow stepping so non-linear detents and
    // model-domain increments work consistently. Its keyup is therefore the
    // keyboard counterpart to a range/number `change`: settle the one live
    // geometry sequence exactly once after key repeat ends.
    this.transformEditor.addEventListener("keyup", (event) => {
      if (event.key === "ArrowUp" || event.key === "ArrowDown") {
        settleTransformInput(event);
      }
    });
  }
  applyMaterialDisclosure(): void {
    this.editor?.material?.applyMaterialDisclosure();
  }
  render(
    transform: Transform | null,
    target: EditTarget,
    transformCount: number,
  ): void {
    if (!transform || target === null) {
      this.transformEditor.replaceChildren();
      this.editor = null;
      return;
    }
    if (!this.editor || this.editor.target !== target) {
      this.buildEditor(transform, target, transformCount);
    } else {
      this.syncEditor(transform, transformCount);
    }
  }

  /** Refresh from authored geometry, never from the currently rendered cloud. */
  setFinalSwirlRadius(state: FinalSwirlRadiusState | null): void {
    this.finalSwirlRadiusState = state;
    this.editor?.variations.syncRadius(state);
  }

  /**
   * Create one collapsible editor group. The editor measured 786px
   * of the Transforms section's 1253px on a 393x727 phone — two and a half
   * screens for one selected transform, and nearly every pixel of it a live
   * slider a thumb has to cross to scroll past. Only one group is ever being
   * edited at a time, so they collapse into an exclusive sub-accordion under
   * one shared `name`.
   *
   * The 4D group was already exactly this shape; the other seven
   * join it. Sharing the `name` is also what folds 4D's bespoke
   * open-when-`w`-is-present rule into a single decision — under exclusivity
   * at most one group can win, so the choice has to be made in one place
   * ({@link buildEditor}) rather than per group.
   */
  private createEditorGroup(title: string, openGroup: string): HTMLElement {
    const group = this.doc.createElement("details");
    group.className = "editor-group";
    // setAttribute, not `.name`: the property reached lib.dom later than the
    // attribute reached browsers, and only the attribute drives exclusivity.
    group.setAttribute("name", EDITOR_GROUP_NAME);
    group.open = title === openGroup;

    const summary = this.doc.createElement("summary");
    summary.className = "editor-group-title";
    summary.textContent = title;
    group.appendChild(summary);

    // Only opens are recorded. The exclusive accordion closes the outgoing
    // group in the same turn, and reacting to that close would race the
    // incoming group's own toggle for the last word.
    group.addEventListener("toggle", () => {
      if (group.open) this.editorOpenGroup = title;
    });
    return group;
  }

  /** Add optional teaching without making it part of a control's automatic
   * description. Unnamed native details stay independent of both accordions. */
  private appendPanelExplainer(
    host: HTMLElement,
    summaryText: string,
    bodyText: string,
  ): void {
    const details = this.doc.createElement("details");
    details.className = "panel-explainer";
    const summary = this.doc.createElement("summary");
    summary.textContent = summaryText;
    const body = this.doc.createElement("p");
    body.textContent = bodyText;
    details.append(summary, body);
    host.appendChild(details);
  }

  private buildEditor(
    transform: Transform,
    target: number | "final",
    transformCount: number,
  ): void {
    this.transformEditor.replaceChildren();

    // The final transform omits Weight, Shape, Color, Finish and Pattern (see
    // below), so a remembered choice of any would build an editor with
    // nothing open at all.
    const remembered =
      target === "final" &&
      (this.editorOpenGroup === "Weight" ||
        this.editorOpenGroup === "Shape" ||
        this.editorOpenGroup === "Color" ||
        this.editorOpenGroup === "Finish" ||
        this.editorOpenGroup === "Pattern")
        ? null
        : this.editorOpenGroup;
    // Resolved per build and deliberately NOT written back to
    // `editorOpenGroup`: leaving the field null until a real user toggle keeps
    // the 4D group's rule alive for every 4D transform selected before then,
    // not just the first one the session happens to build.
    const openGroup =
      remembered ??
      (transform.emitter !== undefined
        ? "Shape"
        : transform.w !== undefined
          ? "4D"
          : DEFAULT_EDITOR_GROUP);

    const heading = this.doc.createElement("h3");
    heading.className = "editor-title";
    heading.textContent =
      target === "final" ? "Final Transform" : `Edit Transform ${target + 1}`;
    this.transformEditor.appendChild(heading);

    const draft = transformDraft(transform);

    // A queued event from a detached row must never publish the new selection.
    const active = () => this.editor?.draft === draft;
    const input = (): void => {
      if (active()) this.emitGeometry();
    };
    const rows = new AxisRows(this.transformEditor, {
      group: (title) => this.createEditorGroup(title, openGroup),
      hint: this.host.hint,
      explain: (host, summary, body) =>
        this.appendPanelExplainer(host, summary, body),
      pair: (options) => this.host.pair(options),
      input,
      publishAndCommit: () => {
        if (active()) this.emitGeometryAndCommit();
      },
    });
    const affine = new AffineEditor(rows, draft, target === "final", () => {
      if (active()) this.editor?.fourD.refreshScaleWIfAuto();
    });

    const appearance = new AppearanceEditor(
      rows,
      draft,
      target,
      transform,
      transformCount,
      this.host.shapeComposer,
      () => (active() ? this.host.handlers() : null),
    );
    const material =
      target === "final"
        ? null
        : new MaterialEditor(
            rows,
            draft,
            target,
            this.host.material,
            this.host.reason,
          );
    const group = this.createEditorGroup("Variations", openGroup);
    this.transformEditor.appendChild(group);
    const variations = new VariationRows(
      group,
      target === "final",
      transform.variations ?? [],
      {
        pair: (options) => this.host.pair(options),
        explain: (host, summary, body) =>
          this.appendPanelExplainer(host, summary, body),
        probe: (types, weight) =>
          this.host
            .handlers()
            ?.onProbeVariationSurface(target, types, weight) ?? null,
        input,
        changeList: () => {
          if (!active()) return;
          this.editor?.post.updateNote(variations.length);
          this.emitGeometryAndCommit();
        },
        radius: () => this.finalSwirlRadiusState,
        setRadius: (value) => {
          if (active()) this.host.handlers()?.onFinalSwirlRadius(value);
        },
        commitRadius: () => {
          if (active()) this.host.handlers()?.onTransformCommit("final");
        },
      },
    );
    // Post sits directly below Variations: the pipeline order a step runs
    // (affine -> variations -> POST), and the group whose note depends on
    // whether the Variations above are empty.
    const post = new PostEditor(rows, draft);
    // Placed last (after Variations): a deliberate choice to leave the
    // existing layout for every ordinary (flat) transform undisturbed — this
    // is purely an opt-in extension appended at the end, always built (never
    // conditionally omitted) so add/remove/selection keep working uniformly
    // whether or not this transform (or system) is currently non-flat.
    const fourD = new WEditor(rows, draft);

    this.editor = {
      target,
      draft,
      affine,
      post,

      appearance,
      material,
      variations,
      fourD,
    };
    post.updateNote(variations.length);
    variations.refreshPicker();
  }
  private syncEditor(transform: Transform, transformCount: number): void {
    const editor = this.editor;
    if (!editor) return;
    Object.assign(editor.draft, transformDraft(transform));
    editor.post.sync();
    editor.affine.sync();

    editor.appearance.sync(transform, transformCount);
    editor.material?.sync();
    editor.fourD.sync();

    editor.variations.sync(transform.variations ?? []);
    editor.post.updateNote(editor.variations.length);
  }
  /** Emit one discrete editor mutation and then settle the target that owned
   * it. Capture before the mutation callback: an application handler may
   * synchronously refresh or clear the editor after accepting the geometry,
   * but the commit still belongs to the action that just fired. */
  private emitGeometryAndCommit(): void {
    const target = this.editor?.target;
    if (target === undefined) return;
    this.emitGeometry();
    this.host.handlers()?.onTransformCommit(target);
    this.editor?.variations.refreshPicker();
  }

  /** Commit whichever transform the current editor represents. Used only by
   * the delegated trailing `change` listener for range controls. */
  private commitGeometry(): void {
    const target = this.editor?.target;
    if (target === undefined) return;
    this.host.handlers()?.onTransformCommit(target);
    this.editor?.variations.refreshPicker();
  }

  /** Push the editor's current geometry back to the matching handler — the final
   * transform gets no selection weight, a regular transform does. */
  private emitGeometry(): void {
    const editor = this.editor;
    if (!editor) return;
    const patch = publishTransform(
      editor.draft,
      editor.target,
      editor.variations.values,
    );
    if (patch.target === "final")
      this.host.handlers()?.onFinalTransformGeometry(patch.geometry);
    else
      this.host.handlers()?.onTransformGeometry(patch.target, patch.geometry);
  }
}
