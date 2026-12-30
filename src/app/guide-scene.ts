import { repaintWhenEmptied } from "./scene-image";
import * as THREE from "three";
import {
  resolveSurfaceLighting,
  type SurfaceDiskLight,
  type SurfaceLighting,
} from "../fractal/surface-lighting";
import { shearMatrix } from "../fractal/affine";
import { transformColors } from "../fractal/color";
import { clone3, lightDirection } from "../fractal/vec";
import type { Transform } from "../fractal/types";
import type { Vec3, Vec4 } from "../fractal/vec";
import type { SubjectGuideSpec } from "./subject-guides";

interface GuideHost {
  readonly scene: THREE.Scene;
  readonly renderer: THREE.WebGLRenderer;
  readonly rotor: number[];
  readonly center: THREE.Vector4;
  invalidate(): void;
  repaintOverlay(): void;
}
/** Guides in the cloud scene follow its geometry. Light markers are a
 * separate final pass shared across renderers and suppressed for export. */
export class GuideScene {
  private readonly grid: THREE.GridHelper;
  private readonly axes: THREE.AxesHelper;
  private guideCubes: THREE.Object3D[] = [];
  // The subject block's own guides (updateSubjectGuides): the wireframe
  // LineSegments plus the sheets' translucent mesh, rebuilt whole per push.
  private subjectGuideObjects: THREE.Object3D[] = [];
  /** Displayed-world aids shared by flat and non-flat Points. Kept out of
   * the cloud scene so bloom, fog and EDL cannot obscure the rig labels. */
  private readonly surfaceLightGuideScene = new THREE.Scene();
  private classicGuide: ReturnType<typeof classicLightGuide> | null = null;
  private readonly surfaceLightGuides: ReturnType<typeof surfaceLightGuide>[] =
    [];
  private surfaceLightGuidesVisible = false;
  /** A clip is being captured from the canvas (main.ts), so no guide draws. */
  private lightGuidesSuppressed = false;
  private surfaceLightGuideKey = "";
  // The shear currently baked into each guide cube's geometry, parallel to
  // guideCubes. Lets setGuideGeometry skip rebuilding the cell unless the shear
  // actually changed (position/rotation/scale ride the Object3D's TRS instead).
  private guideShears: Vec3[] = [];
  // The index setGuideHighlight last spotlighted, or null; compared against
  // on every call so render-on-demand keeps a replay's per-frame repeats
  // free.
  private guideHighlight: number | null = null;

  // The projected 4D wireframe scaffold (e.g. the pentatope's ten edges, the
  // rotating-tesseract-style legibility cue) and the state needed to re-pose it:
  // its 4D edge endpoints and the current row-major 4D rotation. Re-posed on the
  // CPU whenever the rotation uniform changes — a handful of vertices, not the
  // half-million-point cloud, so per-frame CPU projection costs nothing.
  private fourDScaffold: THREE.LineSegments | null = null;
  private fourDScaffoldEdges: [Vec4, Vec4][] = [];
  constructor(private readonly host: GuideHost) {
    // A quiet ground reference, not a focal point: dim lines, held translucent
    // so the vignette can dissolve the grid's hard square edge into the backdrop.
    this.grid = new THREE.GridHelper(6, 12, 0x3a3a5c, 0x24243c);
    disableFog(this.grid.material);
    fadeLines(this.grid.material, 0.5);
    this.host.scene.add(this.grid);

    // A subtle orientation hint rather than RGB laser beams: short and faint.
    this.axes = new THREE.AxesHelper(1.4);
    disableFog(this.axes.material);
    fadeLines(this.axes.material, 0.32);
    this.host.scene.add(this.axes);
  }
  /** Rebuild the wireframe guide boxes from the current transform list. */
  updateGuides(
    transforms: Transform[],
    selected: number | null,
    showGuides: boolean,
  ): void {
    this.host.invalidate();
    // A rebuild disposes the cubes and constructs fresh ones at default
    // opacity: the stored index must not go on claiming a
    // highlight is showing once the boxes it pointed at are gone.
    this.guideHighlight = null;
    for (const cube of this.guideCubes) {
      this.host.scene.remove(cube);
      disposeTree(cube);
    }

    const palette = transformColors(
      transforms.length,
      transforms.map((t) => t.colorIndex),
    );
    this.guideShears = transforms.map((t) => clone3(t.shear ?? NO_SHEAR));
    this.guideCubes = transforms.map((t, i) => {
      const selectedHere = selected === i;
      const tint = selectedHere ? new THREE.Color(0xffffff) : color(palette[i]);

      // The box is the unit cell's affine image. Position/rotation/scale ride
      // the Object3D's TRS (so interactions.ts can drag them); shear, which a
      // TRS can't express, is baked into the geometry as a parallelepiped.
      const { edges, faces } = guideCellGeometry(t.shear);
      const cube = new THREE.LineSegments(
        edges,
        new THREE.LineBasicMaterial({
          color: tint,
          transparent: true,
          opacity: selectedHere ? 1.0 : GUIDE_LINE_OPACITY,
          fog: false,
        }),
      );
      cube.position.set(t.position[0], t.position[1], t.position[2]);
      cube.rotation.set(t.rotation[0], t.rotation[1], t.rotation[2]);
      cube.scale.set(t.scale[0], t.scale[1], t.scale[2]);
      cube.visible = showGuides;

      cube.add(
        new THREE.Mesh(
          faces,
          new THREE.MeshBasicMaterial({
            color: tint,
            transparent: true,
            opacity: selectedHere ? 0.25 : GUIDE_FACE_OPACITY,
            side: THREE.DoubleSide,
            fog: false,
          }),
        ),
      );

      this.host.scene.add(cube);
      return cube;
    });
  }

  /** Toggle visibility of the grid, axes, and guide boxes together. */
  setGuidesVisible(showGuides: boolean): void {
    this.host.invalidate();
    this.grid.visible = showGuides;
    this.axes.visible = showGuides;
    for (const cube of this.guideCubes) {
      cube.visible = showGuides;
    }
    if (this.fourDScaffold) this.fourDScaffold.visible = showGuides;
    for (const object of this.subjectGuideObjects) {
      object.visible = showGuides;
    }
  }

  /**
   * The subject block's OWN guides — `subject-guides.ts`'s spec drawn as
   * one vertex-colored LineSegments (the fold faces' great-circle
   * wireframes and the sheets' border loops) plus one translucent sheet
   * mesh (the walls and the divide). The transform boxes' role one subject
   * over: display-only (the boxes' drag/hit-test do not transfer to
   * spheres, and the J sphere's numbers are the J rows' sliders'), rebuilt
   * whole on every push like `updateGuides` rebuilds the boxes. `spec`
   * null clears — no subject block, a refused block (its disclosure owns
   * the why), or a view where the subject guides do not draw.
   */
  updateSubjectGuides(
    spec: SubjectGuideSpec | null,
    showGuides: boolean,
  ): void {
    this.host.invalidate();
    for (const object of this.subjectGuideObjects) {
      this.host.scene.remove(object);
      disposeTree(object);
    }
    this.subjectGuideObjects = [];
    if (!spec || spec.dim !== 3) return;
    const lineGeometry = new THREE.BufferGeometry();
    lineGeometry.setAttribute(
      "position",
      new THREE.BufferAttribute(spec.positions, 3),
    );
    lineGeometry.setAttribute(
      "color",
      new THREE.BufferAttribute(spec.colors, 3),
    );
    const lines = new THREE.LineSegments(
      lineGeometry,
      new THREE.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: SUBJECT_GUIDE_LINE_OPACITY,
        fog: false,
      }),
    );
    lines.visible = showGuides;
    lines.frustumCulled = false;
    this.host.scene.add(lines);
    this.subjectGuideObjects.push(lines);

    if (spec.sheets.length > 0) {
      // Each sheet is one quad drawn as two triangles (6 vertices, 3
      // components each), all sheets merged into one vertex-colored draw.
      const d = spec.dim;
      const sheetPositions = new Float32Array(spec.sheets.length * 6 * 3);
      const sheetColors = new Float32Array(spec.sheets.length * 6 * 3);
      let o = 0;
      for (const sheet of spec.sheets) {
        const c = Array.from(sheet.corners);
        const corner = (k: number): number[] => c.slice(k * d, k * d + d);
        for (const v of [
          corner(0),
          corner(1),
          corner(2),
          corner(0),
          corner(2),
          corner(3),
        ]) {
          sheetPositions[o * 3] = v[0];
          sheetPositions[o * 3 + 1] = v[1];
          sheetPositions[o * 3 + 2] = v[2];
          sheetColors[o * 3] = sheet.color[0];
          sheetColors[o * 3 + 1] = sheet.color[1];
          sheetColors[o * 3 + 2] = sheet.color[2];
          o++;
        }
      }
      const sheetGeometry = new THREE.BufferGeometry();
      sheetGeometry.setAttribute(
        "position",
        new THREE.BufferAttribute(sheetPositions, 3),
      );
      sheetGeometry.setAttribute(
        "color",
        new THREE.BufferAttribute(sheetColors, 3),
      );
      const mesh = new THREE.Mesh(
        sheetGeometry,
        new THREE.MeshBasicMaterial({
          vertexColors: true,
          transparent: true,
          opacity: SUBJECT_GUIDE_SHEET_OPACITY,
          side: THREE.DoubleSide,
          depthWrite: false,
          fog: false,
        }),
      );
      mesh.visible = showGuides;
      mesh.frustumCulled = false;
      this.host.scene.add(mesh);
      this.subjectGuideObjects.push(mesh);
    }
  }

  /** View / Device, this session: the open lighting editor in Points owns
   * visibility, independently of the flat-only transform guides. Both the
   * rig and the classic light live AFTER 4D reduction, so rotor/slice
   * changes never move them. An authored rig overrides the classic light, so
   * only one of the two ever draws. Resolve exactly as Surface does, without
   * rewriting imported documents. */
  setSurfaceLightGuides(
    lighting: SurfaceLighting | undefined,
    visible: boolean,
    classic: ClassicLightGuideSpec,
  ): void {
    const lights = lighting && resolveSurfaceLighting(lighting).lights;
    const show = visible && (lights === undefined || lights.length > 0);
    if (show !== this.surfaceLightGuidesVisible) this.host.repaintOverlay();
    this.surfaceLightGuidesVisible = show;
    if (!show) return;
    const key = JSON.stringify(lights ?? classic);
    if (key === this.surfaceLightGuideKey) return;
    this.surfaceLightGuideKey = key;
    lights?.forEach((light, index) => {
      let guide = this.surfaceLightGuides[index];
      if (!guide) {
        guide = surfaceLightGuide(index);
        this.surfaceLightGuides.push(guide);
        this.surfaceLightGuideScene.add(guide.root);
      }
      guide.update(light);
    });
    this.surfaceLightGuides.forEach((guide, index) => {
      guide.root.visible = index < (lights?.length ?? 0);
    });
    if (lights === undefined) {
      if (!this.classicGuide) {
        this.classicGuide = classicLightGuide();
        this.surfaceLightGuideScene.add(this.classicGuide.root);
      }
      this.classicGuide.update(classic);
    }
    if (this.classicGuide) {
      this.classicGuide.root.visible = lights === undefined;
    }
    this.host.repaintOverlay();
  }

  /** While a clip records or exports from the canvas, no editing aid may
   * land in it. */
  setLightGuidesSuppressed(suppressed: boolean): void {
    if (suppressed === this.lightGuidesSuppressed) return;
    this.lightGuidesSuppressed = suppressed;
    if (this.surfaceLightGuidesVisible) this.host.repaintOverlay();
  }

  get lightMarkersVisible(): boolean {
    return this.surfaceLightGuidesVisible;
  }

  /** Run a synchronous paint-and-read of the canvas with the guides off:
   * saved images never carry editing aids. The live frame gets them back on
   * the next repaint. */
  withoutLightGuides<T>(readback: () => T, repaint = true): T {
    const shown = this.surfaceLightGuidesVisible;
    this.surfaceLightGuidesVisible = false;
    try {
      return readback();
    } finally {
      this.surfaceLightGuidesVisible = shown;
      if (shown && repaint) this.host.repaintOverlay();
    }
  }

  renderSurfaceLightGuides(camera: THREE.Camera, cssHeight: number): void {
    if (!this.surfaceLightGuidesVisible || this.lightGuidesSuppressed) return;
    camera.updateMatrixWorld();
    // Labels and the sun glyph keep a readable CSS-pixel size in perspective
    // and parallel panes. Disks and arrows retain world size: neither changes
    // the authored light.
    const position = new THREE.Vector3();
    const guides = this.classicGuide
      ? [...this.surfaceLightGuides, this.classicGuide]
      : this.surfaceLightGuides;
    for (const { root, sprites } of guides) {
      if (!root.visible) continue;
      position.copy(root.position).applyMatrix4(camera.matrixWorldInverse);
      const depth =
        camera instanceof THREE.OrthographicCamera ? 1 : -position.z;
      const unitsPerPixel =
        (2 * Math.max(0, depth)) /
        (camera.projectionMatrix.elements[5] * Math.max(cssHeight, 1));
      for (const { sprite, width, height } of sprites) {
        sprite.visible = depth > 0;
        sprite.scale.set(width * unitsPerPixel, height * unitsPerPixel, 1);
      }
    }
    const autoClear = this.host.renderer.autoClear;
    this.host.renderer.autoClear = false;
    try {
      // Editing aids are visible through the cloud, including interior lights.
      this.host.renderer.clearDepth();
      this.host.renderer.render(this.surfaceLightGuideScene, camera);
    } finally {
      this.host.renderer.autoClear = autoClear;
    }
  }

  /**
   * Spotlight/dim the guide boxes for the "Watch it build" replay's
   * spotlight/hop guide-box emphasis: the hop phase flashes the
   * box of the map the point just landed in, the spotlight phase pins it on
   * the map whose landings are lit. `null` restores every box to its built
   * default. Deliberate simplification: restoring ignores updateGuides's
   * drag-selection tint, because no selection can coexist with a replay —
   * the panel is closed while one plays, and any edit rebuilds the guides,
   * which also cancels the replay upstream.
   */
  setGuideHighlight(index: number | null): void {
    // Per-frame caller (the hop phase repeats the same index): skip the
    // dirty mark when nothing changed.
    if (index === this.guideHighlight) return;
    this.guideHighlight = index;
    this.host.invalidate();
    for (let i = 0; i < this.guideCubes.length; i++) {
      const cube = this.guideCubes[i];
      const line = (cube as THREE.LineSegments)
        .material as THREE.LineBasicMaterial;
      const face = (cube.children[0] as THREE.Mesh)
        .material as THREE.MeshBasicMaterial;
      if (index === null) {
        line.opacity = GUIDE_LINE_OPACITY;
        face.opacity = GUIDE_FACE_OPACITY;
      } else if (i === index) {
        line.opacity = GUIDE_HIGHLIGHT_LINE_OPACITY;
        face.opacity = GUIDE_HIGHLIGHT_FACE_OPACITY;
      } else {
        line.opacity = GUIDE_DIMMED_LINE_OPACITY;
        face.opacity = GUIDE_DIMMED_FACE_OPACITY;
      }
    }
  }

  /** The live guide box for a transform, so drags can move it directly. */
  guideCube(index: number): THREE.Object3D | undefined {
    return this.guideCubes[index];
  }

  /**
   * Move one guide box to match an edited transform, without the dispose-and-
   * rebuild of {@link updateGuides}. Lets the panel sliders drive the box live.
   *
   * Position/rotation/scale ride the Object3D's TRS so the drag gizmos in
   * `interactions.ts` can keep reading and writing them. A change to `shear` —
   * which a TRS can't express — re-bakes just this cell's geometry into the
   * matching parallelepiped (see {@link reshapeGuide}).
   */
  setGuideGeometry(
    index: number,
    geometry: Pick<Transform, "position" | "rotation" | "scale" | "shear">,
  ): void {
    const cube = this.guideCubes[index];
    if (!cube) return;
    this.host.invalidate();
    cube.position.set(...geometry.position);
    cube.rotation.set(...geometry.rotation);
    cube.scale.set(...geometry.scale);
    this.reshapeGuide(index, cube, geometry.shear);
  }

  /**
   * Re-bake a guide cell's geometry when its shear changes, so the box stays the
   * parallelepiped the map actually sends the unit cube to. A no-op while the
   * shear is unchanged, so position/rotation/scale drags don't churn geometry.
   */
  private reshapeGuide(
    index: number,
    cube: THREE.Object3D,
    shear: Vec3 | undefined,
  ): void {
    const next = shear ?? NO_SHEAR;
    const prev = this.guideShears[index];
    if (
      prev &&
      prev[0] === next[0] &&
      prev[1] === next[1] &&
      prev[2] === next[2]
    ) {
      return;
    }
    this.guideShears[index] = clone3(next);

    const { edges, faces } = guideCellGeometry(next);
    const line = cube as THREE.LineSegments;
    line.geometry.dispose();
    line.geometry = edges;
    const mesh = cube.children[0] as THREE.Mesh | undefined;
    if (mesh) {
      mesh.geometry.dispose();
      mesh.geometry = faces;
    }
  }

  /**
   * Show a 4D wireframe scaffold — line segments given by their 4D
   * endpoints, projected through the SAME rotation/center as the point cloud so
   * the two can never drift. A preset's tumbling edges (the pentatope's ten,
   * the tesseract's thirty-two) are what make the 4D rotation legible at a
   * glance, the way a rotating tesseract's frame does. Pass `null` (or `[]`)
   * to remove it. Follows the Show-guides toggle like the grid and axes.
   */
  setFourDScaffold(edges: [Vec4, Vec4][] | null, colors?: Float32Array): void {
    this.host.invalidate();
    if (this.fourDScaffold) {
      this.host.scene.remove(this.fourDScaffold);
      this.fourDScaffold.geometry.dispose();
      (this.fourDScaffold.material as THREE.Material).dispose();
      this.fourDScaffold = null;
    }
    this.fourDScaffoldEdges = edges ?? [];
    if (this.fourDScaffoldEdges.length === 0) return;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      "position",
      new THREE.BufferAttribute(
        new Float32Array(this.fourDScaffoldEdges.length * 6),
        3,
      ),
    );
    // Per-endpoint colors when provided (the subject guides' face hues —
    // updateFourDScaffoldPositions only re-poses positions, so the color
    // attribute rides the same rebuild); the preset scaffolds keep their
    // one neutral blue.
    const colored =
      colors !== undefined &&
      colors.length === this.fourDScaffoldEdges.length * 6;
    if (colored) {
      geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    }
    const material = new THREE.LineBasicMaterial({
      color: 0x93a4c8,
      vertexColors: colored,
      transparent: true,
      opacity: 0.3,
      depthWrite: false,
      // Additive like the cloud: the scaffold brightens dark background but
      // never darkens the glowing cloud into crack-like seams.
      blending: THREE.AdditiveBlending,
    });
    const lines = new THREE.LineSegments(geometry, material);
    // A handful of segments under a moving projection: culling isn't worth it.
    lines.frustumCulled = false;
    // Match the current Show-guides state (the grid is its source of truth).
    lines.visible = this.grid.visible;
    this.fourDScaffold = lines;
    this.host.scene.add(lines);
    this.updateFourDScaffoldPositions();
  }

  /** Re-pose the scaffold under the current 4D rotation: for each endpoint,
   * `projected = center.xyz + (R4 · (v − center)).xyz` — the CPU twin of the
   * vertex shader's transform. */
  updateFourDScaffoldPositions(): void {
    const lines = this.fourDScaffold;
    if (!lines) return;
    const m = this.host.rotor;
    const c = this.host.center;
    const attr = lines.geometry.getAttribute(
      "position",
    ) as THREE.BufferAttribute;
    const out = attr.array as Float32Array;
    let o = 0;
    for (const edge of this.fourDScaffoldEdges) {
      for (const v of edge) {
        const x = v[0] - c.x;
        const y = v[1] - c.y;
        const z = v[2] - c.z;
        const w = v[3] - c.w;
        out[o++] = m[0] * x + m[1] * y + m[2] * z + m[3] * w + c.x;
        out[o++] = m[4] * x + m[5] * y + m[6] * z + m[7] * w + c.y;
        out[o++] = m[8] * x + m[9] * y + m[10] * z + m[11] * w + c.z;
      }
    }
    attr.needsUpdate = true;
  }
}
// Guide-box wireframe/face opacity a box is built with (updateGuides'
// unselected branch) and the "Watch it build" replay's spotlight/hop
// emphasis on top of it (see setGuideHighlight): HIGHLIGHT marks the
// map currently landing points, DIMMED recedes every other map so the
// highlighted one reads clearly.
const GUIDE_LINE_OPACITY = 0.9;
const GUIDE_FACE_OPACITY = 0.15;
// The subject families' own guides (subject-guides.ts's spec): quieter than
// the boxes' 0.9 — the wireframe reads as annotation over the cloud, and
// the sheets as surfaces, not as geometry to orbit into.
const SUBJECT_GUIDE_LINE_OPACITY = 0.55;
const SUBJECT_GUIDE_SHEET_OPACITY = 0.1;
const GUIDE_HIGHLIGHT_LINE_OPACITY = 1.0;
const GUIDE_HIGHLIGHT_FACE_OPACITY = 0.3;
const GUIDE_DIMMED_LINE_OPACITY = 0.25;
const GUIDE_DIMMED_FACE_OPACITY = 0.04;
function color(rgb: Vec3): THREE.Color {
  return new THREE.Color().setRGB(rgb[0], rgb[1], rgb[2]);
}

const NO_SHEAR: Vec3 = [0, 0, 0];

/** The classic light as {@link Scene.setSurfaceLightGuides} draws it: the two
 * angles the tracers read, and the ball the marker sits just outside. */
export interface ClassicLightGuideSpec {
  azimuth: number;
  elevation: number;
  center: Vec3;
  radius: number;
}

/** A sprite a guide keeps at a fixed CSS-pixel size. */
interface GuideSprite {
  sprite: THREE.Sprite;
  width: number;
  height: number;
}

/** A canvas-backed sprite drawn over everything, anchored `lift` heights
 * below its own bottom edge (0.5 centers it on the guide). */
function guideSprite(
  width: number,
  height: number,
  lift: number,
): {
  entry: GuideSprite;
  paint: (draw: (ctx: CanvasRenderingContext2D) => void) => void;
} {
  const canvas = document.createElement("canvas");
  canvas.width = width * 3;
  canvas.height = height * 3;
  const texture = new THREE.CanvasTexture(canvas);
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: texture,
      depthTest: false,
      depthWrite: false,
    }),
  );
  sprite.center.set(0.5, lift);
  sprite.renderOrder = 1;
  const ctx = canvas.getContext("2d");
  let drawn: ((ctx: CanvasRenderingContext2D) => void) | null = null;
  const repaint = (): void => {
    if (!ctx || !drawn) return;
    drawn(ctx);
    texture.needsUpdate = true;
  };
  repaintWhenEmptied(canvas, repaint);
  return {
    entry: { sprite, width, height },
    paint(draw) {
      drawn = draw;
      repaint();
    },
  };
}

/** Draw a guide's name plate, bordered in the light's tint. */
function drawGuideLabel(
  label: ReturnType<typeof guideSprite>,
  text: string,
  hex: string,
): void {
  label.paint((ctx) => {
    ctx.clearRect(0, 0, 216, 84);
    ctx.fillStyle = "rgba(10, 14, 25, 0.92)";
    ctx.beginPath();
    ctx.roundRect(3, 3, 210, 78, 15);
    ctx.fill();
    ctx.strokeStyle = `#${hex}`;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = "#ffffff";
    ctx.font = "600 36px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, 108, 43);
  });
}

/** A guide arrow along local +Z, one unit long. */
function guideArrow(
  lineMaterial: THREE.LineBasicMaterial,
  headMaterial: THREE.MeshBasicMaterial,
): THREE.Group {
  const arrow = new THREE.Group();
  arrow.add(
    new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0, 0, 1),
      ]),
      lineMaterial,
    ),
  );
  const head = new THREE.Mesh(
    new THREE.ConeGeometry(0.065, 0.2, 12),
    headMaterial,
  );
  head.rotation.x = Math.PI / 2;
  head.position.z = 0.9;
  arrow.add(head);
  return arrow;
}

/** The classic (non-authored) light's marker: a sun glyph, an arrow toward
 * the subject and the word Light. A directional light has no position or
 * size, so a disk would lie: the glyph sits just outside the subject's ball
 * on the side the light comes from, by the same {@link lightDirection} the
 * Surface tracers read. */
function classicLightGuide(): {
  root: THREE.Group;
  sprites: GuideSprite[];
  update: (spec: ClassicLightGuideSpec) => void;
} {
  const tint = 0xffd45c;
  const arrow = guideArrow(
    new THREE.LineBasicMaterial({ color: tint }),
    new THREE.MeshBasicMaterial({ color: tint }),
  );
  const sun = guideSprite(34, 34, 0.5);
  sun.paint((ctx) => {
    ctx.translate(51, 51);
    ctx.lineCap = "round";
    const draw = (stroke: string, width: number, fill: string, r: number) => {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = width;
      ctx.beginPath();
      for (let ray = 0; ray < 8; ray++) {
        const angle = (ray * Math.PI) / 4;
        ctx.moveTo(30 * Math.cos(angle), 30 * Math.sin(angle));
        ctx.lineTo(44 * Math.cos(angle), 44 * Math.sin(angle));
      }
      ctx.stroke();
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, 2 * Math.PI);
      ctx.fill();
    };
    // A dark rim under the glyph keeps it readable on a light backdrop.
    draw("#0a0e19", 14, "#0a0e19", 24);
    draw("#ffd45c", 7, "#ffd45c", 19);
  });
  const label = guideSprite(72, 28, -0.65);
  drawGuideLabel(label, "Light", "ffd45c");
  const root = new THREE.Group();
  root.add(arrow, sun.entry.sprite, label.entry.sprite);
  const zAxis = new THREE.Vector3(0, 0, 1);
  return {
    root,
    sprites: [sun.entry, label.entry],
    update({ azimuth, elevation, center, radius }) {
      const toLight = new THREE.Vector3(...lightDirection(azimuth, elevation));
      root.position.fromArray(center).addScaledVector(toLight, radius * 1.1);
      arrow.quaternion.setFromUnitVectors(zAxis, toLight.negate());
      arrow.scale.setScalar(radius * 0.35);
    },
  };
}

/** A true-size disk and emitting-normal arrow in displayed world space.
 * The label marks even a very small or edge-on disk. These are editor aids,
 * not emitting geometry or an approximation of a beam's spread. At most two
 * live for the page lifetime; slider edits only update their pose/materials,
 * avoiding geometry uploads, texture churn and shader re-links per input. */
function surfaceLightGuide(index: number): {
  root: THREE.Group;
  sprites: GuideSprite[];
  update: (light: SurfaceDiskLight) => void;
} {
  const guide = new THREE.Group();
  const face = new THREE.Group();
  const disk = new THREE.Group();
  guide.add(face);
  const fillMaterial = new THREE.MeshBasicMaterial({
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
    fog: false,
  });
  const lineMaterial = new THREE.LineBasicMaterial({ transparent: true });
  const headMaterial = new THREE.MeshBasicMaterial({ transparent: true });
  disk.add(new THREE.Mesh(new THREE.CircleGeometry(1, 64), fillMaterial));
  const ring = Array.from({ length: 64 }, (_, i) => {
    const angle = (i * Math.PI) / 32;
    return new THREE.Vector3(Math.cos(angle), Math.sin(angle), 0);
  });
  disk.add(
    new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(ring),
      lineMaterial,
    ),
    new THREE.LineSegments(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(-1, 0, 0),
        new THREE.Vector3(1, 0, 0),
        new THREE.Vector3(0, -1, 0),
        new THREE.Vector3(0, 1, 0),
      ]),
      lineMaterial,
    ),
  );
  const arrow = guideArrow(lineMaterial, headMaterial);
  face.add(disk, arrow);
  const label = guideSprite(72, 28, -0.35);
  guide.add(label.entry.sprite);
  const zAxis = new THREE.Vector3(0, 0, 1);
  const normal = new THREE.Vector3();
  let labelKey = "";
  return {
    root: guide,
    sprites: [label.entry],
    update(light) {
      guide.position.fromArray(light.position);
      face.quaternion.setFromUnitVectors(zAxis, normal.fromArray(light.normal));
      disk.scale.setScalar(light.radius);
      arrow.scale.setScalar(Math.max(0.35, light.radius * 2.5));
      const peak = Math.max(1, ...light.color);
      const tint = color(
        light.color.map((channel) =>
          Math.max(0.2, Math.pow(channel / peak, 1 / 2.2)),
        ) as Vec3,
      );
      const opacity = light.intensity > 0 ? 0.95 : 0.4;
      for (const material of [fillMaterial, lineMaterial, headMaterial]) {
        material.color.copy(tint);
        material.opacity = material === fillMaterial ? opacity * 0.16 : opacity;
      }
      const hex = tint.getHexString();
      const key = `${hex}:${light.intensity === 0}`;
      if (key === labelKey) return;
      labelKey = key;
      drawGuideLabel(
        label,
        `${index === 0 ? "Key" : "Rim"}${light.intensity === 0 ? " · off" : ""}`,
        hex,
      );
    },
  };
}

/**
 * Build a guide cell's wireframe edges + translucent faces. Any shear is baked
 * into the vertices, so a sheared map's cell renders as the parallelepiped it
 * sends the unit cube to rather than an upright box. The edges are taken from
 * the pristine cube (a guaranteed 12) and then sheared, so the wireframe is
 * exact for any shear magnitude.
 */
function guideCellGeometry(shear: Vec3 | undefined): {
  edges: THREE.BufferGeometry;
  faces: THREE.BufferGeometry;
} {
  const faces: THREE.BufferGeometry = new THREE.BoxGeometry(1, 1, 1);
  const edges: THREE.BufferGeometry = new THREE.EdgesGeometry(faces);
  if (shear && (shear[0] !== 0 || shear[1] !== 0 || shear[2] !== 0)) {
    const u = shearMatrix4(shear);
    faces.applyMatrix4(u);
    edges.applyMatrix4(u);
  }
  return { edges, faces };
}

/**
 * The shear factor {@link shearMatrix} as a Three.js Matrix4. `Matrix4.set` and
 * `shearMatrix` are both row-major, so the 3x3 maps straight into the upper-left
 * block with an identity translation row/column.
 */
function shearMatrix4(shear: Vec3): THREE.Matrix4 {
  const u = shearMatrix(shear);
  // prettier-ignore
  return new THREE.Matrix4().set(
    u[0], u[1], u[2], 0,
    u[3], u[4], u[5], 0,
    u[6], u[7], u[8], 0,
    0,    0,    0,    1,
  );
}

function disableFog(material: THREE.Material | THREE.Material[]): void {
  // `fog` lives on concrete material subclasses, not the base `Material` type.
  const list = Array.isArray(material) ? material : [material];
  for (const m of list) {
    (m as { fog?: boolean }).fog = false;
  }
}

/** Render a helper's lines translucent so they read as quiet reference, not UI. */
function fadeLines(
  material: THREE.Material | THREE.Material[],
  opacity: number,
): void {
  const list = Array.isArray(material) ? material : [material];
  for (const m of list) {
    m.transparent = true;
    m.opacity = opacity;
  }
}

function disposeTree(root: THREE.Object3D): void {
  root.traverse((child) => {
    const node = child as Partial<THREE.Mesh>;
    node.geometry?.dispose();
    if (node.material) disposeMaterial(node.material);
  });
}

function disposeMaterial(material: THREE.Material | THREE.Material[]): void {
  if (Array.isArray(material)) {
    for (const m of material) m.dispose();
  } else {
    material.dispose();
  }
}
