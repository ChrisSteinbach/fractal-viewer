/** Sparse W pre- and post-affine controls for maps and final lenses. */
import { meanContraction } from "../fractal/affine4";

import { type AxisControl, syncLinearEditorValue } from "./editor-range";

import type { WExtension, WPostExtension } from "../fractal/types";
import {
  MAX_W_ANGLE,
  MAX_W_POSITION,
  MAX_W_SCALE,
  MAX_W_SHEAR,
  MIN_W_ANGLE,
  MIN_W_POSITION,
  MIN_W_SCALE,
  MIN_W_SHEAR,
} from "./state-params";

import {
  type AxisRows,
  EXACT_LINEAR_PRECISION,
  EXACT_DEGREE_PRECISION,
  exactDegrees,
  displayDegrees,
  degToRad,
  radToDeg,
  type Widen,
} from "./editor-axis";
import type { TransformDraft } from "./editor-draft";
/** The three w-mixing planes shared by `WExtension.rotation`/`.shear` (see
 * `types.ts`'s `Rotation4`/`Shear4`), in the 4D group's row order. One array
 * drives both the Rotation W and Shear W row-builders below since the two
 * genuinely share the same three plane keys. */
const W_PLANES = ["xw", "yw", "zw"] as const;
const W_PLANE_LABELS = ["XW", "YW", "ZW"];
/** Position W and Post Position W, like the 3D position: any finite value. */
const W_POSITION_WIDEN: Widen = {};
/** Scale W down to a flat 0, up to what a saved file keeps. */
const W_SCALE_WIDEN: Widen = { limit: { min: 0, max: MAX_W_SCALE } };
/**
 * Live handles into the collapsed "4D" group's eight rows — one per
 * {@link WExtension} field, since unlike the plain Vec3 channels each
 * binds to an independently-optional field rather than a shared indexed
 * array. Rotation/Shear W hold their XW/YW/ZW rows in that order.
 */
interface FourDControls {
  positionW: AxisControl;
  scaleW: AxisControl;
  /** Explain why an automatic value cannot be authored explicitly. */
  scaleWNote: HTMLElement;
  /** The Scale W group's mirror toggle: pressed ⇔ the explicit `w.scale`
   * is negative. Never pressed while auto — the derived mean is always
   * positive. */
  mirrorW: HTMLButtonElement;
  rotationW: AxisControl[];
  shearW: AxisControl[];
  /** The post's w-plane rows (`WExtension.post`), the same four channels
   * one stage later: Position W, Scale W (+ its mirror), Rotation and
   * Shear XW/YW/ZW. Scale W reads 1 while absent, the post's identity. */
  post: {
    positionW: AxisControl;
    scaleW: AxisControl;
    mirrorW: HTMLButtonElement;
    rotationW: AxisControl[];
    shearW: AxisControl[];
  };
}
/** The automatic scale may follow XYZ above the explicit W wire domain. */
function canAuthorScaleW(value: number): boolean {
  return Math.abs(value) <= MAX_W_SCALE;
}

export class WEditor {
  private readonly fourD: FourDControls;

  constructor(
    private readonly rows: AxisRows,
    private readonly draft: TransformDraft,
  ) {
    this.fourD = this.buildFourDGroup();
  }

  /**
   * Build the collapsed "4D" group: the only UI that can create or
   * edit a transform's optional `w` extension (see `types.ts`'s
   * `WExtension`). Always built — never conditionally omitted — so every
   * other editor interaction keeps working uniformly whether or not this
   * particular transform is currently non-flat.
   *
   * This was the editor's only collapsible group until all eight became
   * collapsible and exclusive, so the open/closed decision moved out to
   * the enclosing editor — under one shared `name` only one group can win, and
   * that has to be decided in one place. The rule this group contributed
   * survives there: `transform.w` already present (flat/trivial or not) opens
   * 4D, so a system authored via preset or URL hash shows its 4D values
   * instead of hiding them a click away. Only a fresh selection decides —
   * {@link sync} never touches `.open`, so a user's manual
   * toggle is never fought mid-session.
   */
  private buildFourDGroup(): FourDControls {
    const transform = this.draft.geometry;
    const details = this.rows.host.group("4D");

    const w = transform.w;

    const positionGroup = this.rows.subgroup(details, "Position W");
    const positionW = this.rows.axis(
      positionGroup,
      "W",
      "Position W",
      MIN_W_POSITION,
      MAX_W_POSITION,
      0.01,
      w?.position ?? 0,
      (v) => v,
      (v) => v,
      (v) => v.toFixed(2),
      (model) => {
        this.mutateW((block) => {
          block.position = model;
        });
        this.rows.host.input();
      },
      EXACT_LINEAR_PRECISION,
      W_POSITION_WIDEN,
    );

    const scaleGroup = this.rows.subgroup(details, "Scale W");
    const scaleWAuto = w?.scale === undefined;
    const scaleWInitial = w?.scale ?? meanContraction(transform.scale);
    const scaleW = this.rows.axis(
      scaleGroup,
      "W",
      "Scale W",
      MIN_W_SCALE,
      MAX_W_SCALE,
      0.01,
      scaleWInitial,
      (v) => Math.abs(v),
      // Magnitude-only slider (the Scale group's own channel treatment one
      // dimension up): re-apply the sign of the CURRENT model value, read at
      // input time. buildFourDRow's input listener calls fromSlider BEFORE
      // onModelChange writes the new value, so this sees the pre-drag sign;
      // unset (auto) means the derived mean, which is always positive.
      (v) => ((this.draft.geometry.w?.scale ?? 1) < 0 ? -v : v),
      (v) => v.toFixed(2),
      (model) => {
        // Number-key Arrow steps also pass here. The display may include a
        // smaller automatic value, but an explicit W must survive reload.
        if (!canAuthorScaleW(model)) {
          this.refuseScaleWEdit();
          return;
        }
        this.mutateW((block) => {
          block.scale = model;
        });
        this.syncScaleWControl(this.fourD, model, false);
        this.rows.host.input();
      },
      EXACT_LINEAR_PRECISION,
      W_SCALE_WIDEN,
    );

    // The Scale W slider above is magnitude-only, so this single toggle is
    // the editor's only way to create or clear a 4D reflection — the exact
    // counterpart of the 3D Scale group's Mirror row.
    const [mirrorW] = this.rows.mirror(scaleGroup, [
      {
        label: "W",
        ariaLabel: "Mirror Scale W",
        pressed: scaleWInitial < 0,
        onToggle: () => this.onMirrorWToggle(),
      },
    ]);
    const scaleWNote = this.rows.doc.createElement("p");
    scaleWNote.id = "transformScaleWNote";
    scaleWNote.className = "flame-hint";
    scaleWNote.setAttribute("aria-live", "polite");
    scaleGroup.appendChild(scaleWNote);
    for (const input of [scaleW.slider, scaleW.numeric.numberInput, mirrorW]) {
      input.setAttribute(
        "aria-describedby",
        [input.getAttribute("aria-describedby"), scaleWNote.id]
          .filter(Boolean)
          .join(" "),
      );
    }
    this.syncScaleWControl(
      { scaleW, scaleWNote, mirrorW },
      scaleWInitial,
      scaleWAuto,
    );
    // Stop refused drafts before the shared numeric primitive accepts them
    // or the editor's delegated change/keyup listener settles them. Capturing
    // range input also prevents its numeric listener from re-accepting a
    // browser-rounded copy of the restored automatic value.
    const guardExplicitScaleW = (event: Event): void => {
      const input = event.currentTarget as HTMLInputElement;
      const value = Number(input.value);
      if (
        input.value.trim() === "" ||
        !Number.isFinite(value) ||
        (value >= 0 && value <= MAX_W_SCALE)
      ) {
        return;
      }
      this.refuseScaleWEdit();
      event.stopImmediatePropagation();
    };
    scaleW.slider.addEventListener("input", guardExplicitScaleW, true);
    scaleW.slider.addEventListener("change", guardExplicitScaleW, true);
    scaleW.numeric.numberInput.addEventListener(
      "change",
      guardExplicitScaleW,
      true,
    );
    scaleW.numeric.numberInput.addEventListener(
      "keyup",
      (event) => {
        if (event.key === "ArrowUp" || event.key === "ArrowDown") {
          guardExplicitScaleW(event);
        }
      },
      true,
    );

    // Rotation/Shear W share the same three plane keys (see W_PLANES) and the
    // same MIN_W_ANGLE/MAX_W_ANGLE range persist.ts clamps against on decode
    // (state-params.ts's doc) — deriving the slider's degree bounds from those
    // radian constants, rather than repeating -180/180 as a bare literal,
    // keeps the wire format and this widget sharing one source.
    const rotationGroup = this.rows.subgroup(details, "Rotation W");
    const minAngleDeg = radToDeg(MIN_W_ANGLE);
    const maxAngleDeg = radToDeg(MAX_W_ANGLE);
    const rotationW = W_PLANES.map((plane, i) =>
      this.rows.axis(
        rotationGroup,
        W_PLANE_LABELS[i],
        `Rotation ${W_PLANE_LABELS[i]}`,
        minAngleDeg,
        maxAngleDeg,
        1,
        w?.rotation?.[plane] ?? 0,
        exactDegrees,
        degToRad,
        (v) => `${displayDegrees(v)}°`,
        (model) => {
          this.mutateW((block) => {
            const rotation: NonNullable<WExtension["rotation"]> =
              block.rotation ?? {};
            rotation[plane] = model;
            block.rotation = rotation;
          });
          this.rows.host.input();
        },
        EXACT_DEGREE_PRECISION,
      ),
    );

    const shearGroup = this.rows.subgroup(details, "Shear W");
    const shearW = W_PLANES.map((plane, i) =>
      this.rows.axis(
        shearGroup,
        W_PLANE_LABELS[i],
        `Shear ${W_PLANE_LABELS[i]}`,
        MIN_W_SHEAR,
        MAX_W_SHEAR,
        0.01,
        w?.shear?.[plane] ?? 0,
        (v) => v,
        (v) => v,
        (v) => v.toFixed(2),
        (model) => {
          this.mutateW((block) => {
            const shear: NonNullable<WExtension["shear"]> = block.shear ?? {};
            shear[plane] = model;
            block.shear = shear;
          });
          this.rows.host.input();
        },
      ),
    );

    const post = this.buildPostWRows(details, w?.post);

    this.rows.root.appendChild(details);
    return { positionW, scaleW, scaleWNote, mirrorW, rotationW, shearW, post };
  }

  /**
   * The 4D group's "Post W" rows: the post-affine's own w-plane terms
   * (`WExtension.post`, see `types.ts`'s `WPostExtension`). They live in
   * the 4D group, the editor's one home for `w` fields, rather than in
   * Post, whose rows are the 3D matrix. Writes are sparse through
   * {@link mutateWPost}; returning a row to its identity leaves an
   * identity entry that persist and the flatness rule both read as absent.
   */
  private buildPostWRows(
    details: HTMLElement,
    wPost: WPostExtension | undefined,
  ): FourDControls["post"] {
    const positionGroup = this.rows.subgroup(details, "Post Position W");
    const positionW = this.rows.axis(
      positionGroup,
      "W",
      "Post Position W",
      MIN_W_POSITION,
      MAX_W_POSITION,
      0.01,
      wPost?.position ?? 0,
      (v) => v,
      (v) => v,
      (v) => v.toFixed(2),
      (model) => {
        this.mutateWPost((p) => {
          p.position = model;
        });
        this.rows.host.input();
      },
      EXACT_LINEAR_PRECISION,
      W_POSITION_WIDEN,
    );

    const scaleGroup = this.rows.subgroup(details, "Post Scale W");
    const scaleInitial = wPost?.scale ?? 1;
    const scaleW = this.rows.axis(
      scaleGroup,
      "W",
      "Post Scale W",
      MIN_W_SCALE,
      MAX_W_SCALE,
      0.01,
      scaleInitial,
      (v) => Math.abs(v),
      // Magnitude-only, like Scale W: keep the current sign.
      (v) => ((this.draft.geometry.w?.post?.scale ?? 1) < 0 ? -v : v),
      (v) => v.toFixed(2),
      (model) => {
        this.mutateWPost((p) => {
          p.scale = model;
        });
        this.rows.host.input();
      },
    );
    const [mirrorW] = this.rows.mirror(scaleGroup, [
      {
        label: "W",
        ariaLabel: "Mirror Post Scale W",
        pressed: scaleInitial < 0,
        onToggle: () => {
          const model = -(this.draft.geometry.w?.post?.scale ?? 1);
          this.mutateWPost((p) => {
            p.scale = model;
          });
          this.sync();
          this.rows.host.publishAndCommit();
        },
      },
    ]);

    const rotationGroup = this.rows.subgroup(details, "Post Rotation W");
    const rotationW = W_PLANES.map((plane, i) =>
      this.rows.axis(
        rotationGroup,
        W_PLANE_LABELS[i],
        `Post Rotation ${W_PLANE_LABELS[i]}`,
        radToDeg(MIN_W_ANGLE),
        radToDeg(MAX_W_ANGLE),
        1,
        wPost?.rotation?.[plane] ?? 0,
        exactDegrees,
        degToRad,
        (v) => `${displayDegrees(v)}°`,
        (model) => {
          this.mutateWPost((p) => {
            p.rotation = { ...p.rotation, [plane]: model };
          });
          this.rows.host.input();
        },
        EXACT_DEGREE_PRECISION,
      ),
    );

    const shearGroup = this.rows.subgroup(details, "Post Shear W");
    const shearW = W_PLANES.map((plane, i) =>
      this.rows.axis(
        shearGroup,
        W_PLANE_LABELS[i],
        `Post Shear ${W_PLANE_LABELS[i]}`,
        MIN_W_SHEAR,
        MAX_W_SHEAR,
        0.01,
        wPost?.shear?.[plane] ?? 0,
        (v) => v,
        (v) => v,
        (v) => v.toFixed(2),
        (model) => {
          this.mutateWPost((p) => {
            p.shear = { ...p.shear, [plane]: model };
          });
          this.rows.host.input();
        },
      ),
    );
    return { positionW, scaleW, mirrorW, rotationW, shearW };
  }

  /** {@link mutateW} for the post's w-plane block: materializes `w` and
   * `w.post` only as the fired row needs them. */
  private mutateWPost(mutate: (p: WPostExtension) => void): void {
    this.mutateW((block) => {
      const post: WPostExtension = block.post ?? {};
      mutate(post);
      block.post = post;
    });
  }

  /**
   * Ensure the working `w` block exists, then run `mutate` to set exactly the
   * one field the fired slider owns — the sparse-write contract: untouched
   * fields must never be materialized, since their absence is what keeps an
   * unrelated edit from dragging a flat transform's `w` into existence, and
   * what lets `w.scale` keep meaning "derived" until the user actually sets
   * it (see `WExtension.scale`'s doc).
   */
  private mutateW(mutate: (w: WExtension) => void): void {
    const w: WExtension = this.draft.geometry.w ?? {};
    mutate(w);
    this.draft.geometry.w = w;
  }

  /**
   * Keep the Scale W row tracking the live mean 3D contraction while
   * `w.scale` is UNSET (see `WExtension.scale`'s doc) — called after every 3D
   * scale slider edit; a no-op once the user has set an explicit Scale W,
   * since then it no longer derives from the 3D scale at all.
   */
  refreshScaleWIfAuto(): void {
    if (this.draft.geometry.w?.scale !== undefined) return;
    const derived = meanContraction(this.draft.geometry.scale);
    this.syncScaleWControl(this.fourD, derived, true);
  }

  /** Keep the auto readout editable while guarding explicit W materialization. */
  private syncScaleWControl(
    controls: Pick<FourDControls, "scaleW" | "scaleWNote" | "mirrorW">,
    value: number,
    auto: boolean,
    refused = false,
  ): void {
    const { scaleW, scaleWNote, mirrorW } = controls;
    syncLinearEditorValue(scaleW, Math.abs(value), {
      min: MIN_W_SCALE,
      max: MAX_W_SCALE,
      step: 0.01,
    });
    if (refused) scaleW.numeric.setValue(Math.abs(value), { force: true });
    scaleW.readout.textContent = auto
      ? `${value.toFixed(2)} (auto)`
      : value.toFixed(2);
    const flat = value === 0;
    const canMirror = !flat && canAuthorScaleW(value);
    mirrorW.disabled = !canMirror;
    mirrorW.setAttribute("aria-pressed", String(value < 0));
    const domain = `0 to ${MAX_W_SCALE.toFixed(2)}`;
    scaleWNote.textContent =
      (refused
        ? `Scale W was not changed. Enter a magnitude from ${domain}. `
        : "") +
      (flat
        ? "A flat W axis has nothing to mirror."
        : !canMirror
          ? `To mirror W, first enter a Scale W magnitude from ${domain}. The ${auto ? "automatic" : "current"} value is unchanged.`
          : "");
  }

  private refuseScaleWEdit(): void {
    this.syncScaleWControl(
      this.fourD,
      this.draft.geometry.w?.scale ??
        meanContraction(this.draft.geometry.scale),
      this.draft.geometry.w?.scale === undefined,
      true,
    );
  }

  /** Re-sync the 4D group's sliders/readouts to the current working geometry
   * — the 4D counterpart to the Position/Rotation/Scale/Shear loop and the
   * weight control's own re-sync in {@link syncEditor}. Never touches the
   * `<details>` open/closed state — see {@link buildFourDGroup}'s doc. */
  sync(): void {
    const { w } = this.draft.geometry;
    const { fourD } = this;

    const posV = w?.position ?? 0;
    syncLinearEditorValue(fourD.positionW, posV, {
      min: MIN_W_POSITION,
      max: MAX_W_POSITION,
      step: 0.01,
    });
    fourD.positionW.readout.textContent = posV.toFixed(2);

    const scaleAuto = w?.scale === undefined;
    const scaleV = w?.scale ?? meanContraction(this.draft.geometry.scale);
    this.syncScaleWControl(fourD, scaleV, scaleAuto);

    W_PLANES.forEach((plane, i) => {
      const rad = w?.rotation?.[plane] ?? 0;
      fourD.rotationW[i].numeric.setValue(exactDegrees(rad));
      fourD.rotationW[i].readout.textContent = `${displayDegrees(rad)}°`;
    });
    W_PLANES.forEach((plane, i) => {
      const val = w?.shear?.[plane] ?? 0;
      fourD.shearW[i].numeric.setValue(val);
      fourD.shearW[i].readout.textContent = val.toFixed(2);
    });

    const post = w?.post;
    const postPos = post?.position ?? 0;
    syncLinearEditorValue(fourD.post.positionW, postPos, {
      min: MIN_W_POSITION,
      max: MAX_W_POSITION,
      step: 0.01,
    });
    fourD.post.positionW.readout.textContent = postPos.toFixed(2);
    const postScale = post?.scale ?? 1;
    syncLinearEditorValue(fourD.post.scaleW, Math.abs(postScale), {
      min: MIN_W_SCALE,
      max: MAX_W_SCALE,
      step: 0.01,
    });
    fourD.post.scaleW.readout.textContent = postScale.toFixed(2);
    fourD.post.mirrorW.setAttribute("aria-pressed", String(postScale < 0));
    W_PLANES.forEach((plane, i) => {
      const rad = post?.rotation?.[plane] ?? 0;
      fourD.post.rotationW[i].numeric.setValue(exactDegrees(rad));
      fourD.post.rotationW[i].readout.textContent = `${displayDegrees(rad)}°`;
      const val = post?.shear?.[plane] ?? 0;
      fourD.post.shearW[i].numeric.setValue(val);
      fourD.post.shearW[i].readout.textContent = val.toFixed(2);
    });
  }
  /** Flip Scale W's sign — the 4D group's counterpart to
   * the XYZ mirror toggle. While `w.scale` is unset (auto), this negates
   * the DERIVED mean and materializes it as the explicit value, exactly
   * like a slider nudge would: "derived but mirrored" isn't representable
   * in the sparse model, whose absent-scale state always means the
   * positive mean (see `WExtension.scale`). */
  private onMirrorWToggle(): void {
    const current =
      this.draft.geometry.w?.scale ??
      meanContraction(this.draft.geometry.scale);
    if (!canAuthorScaleW(current)) {
      this.refuseScaleWEdit();
      return;
    }
    const model = -current;
    this.mutateW((block) => {
      block.scale = model;
    });
    this.syncScaleWControl(this.fourD, model, false);
    this.rows.host.publishAndCommit();
  }
}
