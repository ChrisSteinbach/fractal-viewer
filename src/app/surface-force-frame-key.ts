import { DEFAULT_BACKGROUND_SHAPE_CENTER } from "../fractal/background-shape";
import { resolveFloorPentagrid } from "../fractal/pentagrid-floor";
import { resolveShapeTrap } from "../fractal/shape-trap";
import type { SphereInversionConstruction } from "../fractal/sphere-inversion";
import type { SphairahedronConstruction } from "../fractal/sphairahedron";
import { surfaceLightingLanes } from "../fractal/surface-lighting";
import type { SurfaceComputeFrameSpec } from "./surface-compute";

/**
 * The offline-export force-frame memo key (`ensureSurfaceComputeForceFrame`,
 * main.ts), pulled out of main.ts's closure so it can be tested without the
 * app's whole boot sequence — `capture-cost.ts`'s pattern applied to the
 * force-frame door: the function was already a pure `(spec) => string`, so
 * extraction cost nothing but the move.
 *
 * `ensureSurfaceComputeForceFrame` re-presents the LAST traced frame instead
 * of re-tracing whenever this key comes back unchanged, so the key's whole
 * job is to change exactly when the shaded pixels would. Missing a field
 * here does not throw or warn — it silently re-presents a stale frame for as
 * long as that field is the only thing moving, which is how the
 * stale-atmosphere-leg bug was found: `fogDensity`/`fogTint`/
 * `fogTintStrength`, `envLight` and the backdrop SHAPE triple
 * `bgShape`/`bgCenter`/`bgScale` all landed on
 * {@link SurfaceComputeFrameSpec} after this key did, and none of the three
 * ever got added to it. A timeline leg that changes only one of those under
 * a parked camera — an atmosphere-only leg, not a rare shape — exported the
 * PREVIOUS leg's frame for its whole dwell.
 *
 * THE COLLISION HAZARD: this is a plain array `.join("|")`, so appending
 * fields blind can make two DIFFERENT specs key IDENTICALLY. Two properties
 * keep it safe. First, no field ever contributes a string containing `"|"` —
 * every element is either a plain JS number, a comma-joined tuple of numbers,
 * or a short lowercase tag literal — so the join is injective over the
 * ordered element list (splitting the result on `"|"` always recovers exactly
 * the list that was joined; there is no second way to have produced the same
 * string). Second, every OPTIONAL block (`view4`, `balloon`, `groundPlane`,
 * `bgShape`, `shapeTrap`, `sphereInversion`, `sphairahedron` — whose one
 * word-valued elements are fixed lowercase literals: the family ids and the
 * absent-moduli sentinel "default", none of which is another block's tag)
 * is fixed-length when present and zero-length when
 * absent, and every one of them but `view4` (whose contents are always
 * numeric, so it can never start with a word) opens with a tag literal that
 * no numeric field, and no other block's tag, can ever equal. So no
 * combination of present/absent optional blocks can be re-partitioned into a
 * DIFFERENT combination that reads the same —
 * `surface-force-frame-key.test.ts`'s collision case pins exactly that for
 * the new `bgShape` block against its neighbors. The per-slot `finish`,
 * `optics` and `pattern` blocks relax "fixed-length when present" to
 * SELF-DELIMITING: each opens with its tag and then its own slot COUNT, so a
 * parse knows exactly where it ends however many slots a session has — the
 * same injectivity, one indirection later. An optics block's per-slot
 * element is either the tag literal "none" or a comma-tuple of numbers, so
 * no element can masquerade as the next block's tag. Pattern's calibration
 * is a separately tagged fixed quartet inside the pattern-only region. The
 * `sphereInversion` and `sphairahedron` blocks are self-delimiting the same
 * way (tag, then COUNTS before their tuples).
 *
 * THE CAMERA EXPOSURE IS THE ONE LOOK FIELD LEFT OUT, on purpose. Like the
 * depth-of-field switch it belongs to the present, not the trace: a forced
 * frame keeps its light and is presented again on every tick, so a leg that
 * moves only the exposure exports correctly from one traced frame
 * (`surfaceLightingLanes` does not carry the field, so it cannot leak in).
 *
 * THE TARGET REVISION leads the list: the renderer's
 * `SurfaceComputeRenderer.targetRevision`, which changes whenever the
 * session's geometry changes in place (a continuous-motion block's system
 * swap, a live lattice scale) and never repeats across sessions. The spec
 * carries none of that state, so without it a swap under a parked camera
 * re-presents the previous system's frame. It is always present and always
 * a number, so it keeps the join injective. A caller with no session state
 * to key (the tests) takes the default 0.
 */
export function surfaceComputeForceFrameKey(
  spec: SurfaceComputeFrameSpec,
  sphereInversion: SphereInversionConstruction | null = null,
  sphairahedron: SphairahedronConstruction | null = null,
  targetRevision = 0,
): string {
  return [
    targetRevision,
    Array.from(spec.invProjView).join(","),
    // The tracer now also emits autofocus metadata. These are presentation
    // inputs only after the trace exists, but a memoized force frame must
    // retain metadata for the exact camera-aligned plane it was traced with.
    spec.camForward.join(","),
    spec.focusDepth,
    spec.width,
    spec.height,
    spec.lutVersion,
    spec.ambient,
    // Environment light: tints the shade entry's AMBIENT term toward the
    // sampled backdrop, changing hit pixels exactly like ambient itself —
    // keyed beside it for the same reason. Defaults to 0 (untinted),
    // matching packSurfaceGpuShade's own envStrength default.
    spec.envLight ?? 0,
    spec.colorSource,
    spec.colorSpeed,
    spec.lightDir.join(","),
    // The backdrop stops: a background change/crossfade must re-trace the
    // memoized force frame — miss pixels carry the gradient.
    spec.bgTop.join(","),
    spec.bgBottom.join(","),
    // Depth fog: the shade kernel's fog attenuates every distant hit and
    // blends toward fogTint, so a density/tint/strength change repaints
    // hit pixels the same way a bgTop/bgBottom change repaints misses —
    // the stops' own rationale, one level down. Defaults match
    // packSurfaceGpuShade's own: density 1 (the fixed fog it replaced),
    // tint white, strength 0 (fog toward the pixel's own backdrop alone).
    spec.fogDensity ?? 1,
    (spec.fogTint ?? [1, 1, 1]).join(","),
    spec.fogTintStrength ?? 0,
    // Lighting changes repaint every shaded terminal. The shared packed
    // lanes resolve every authored/default domain exactly as the GPU does,
    // and every one of them is keyed: the medium's dispatch-scheduling
    // lanes, which the renderer owned and this key had to exclude, are gone
    // with the medium itself.
    ...(spec.lighting
      ? [
          "lighting",
          Array.from(
            surfaceLightingLanes(spec.lighting, spec.lightingRuntime),
          ).join(","),
          (spec.bgOffset ?? [0, 0]).join(","),
          (spec.bgExtent ?? [spec.width, spec.height]).join(","),
          ...(spec.lightingBackground
            ? [
                "lightingBackground",
                spec.lightingBackground.width,
                spec.lightingBackground.height,
                spec.lightingBackground.revision,
              ]
            : []),
        ]
      : []),
    ...(spec.realLight
      ? [
          "realLight",
          spec.realLight,
          spec.mist ?? 0,
          spec.lensBlur ?? 0,
          spec.blurOwed ?? 1,
        ]
      : []),
    // The session's authored finishes: a timeline leg whose document
    // authors a different finish on some transform repaints every hit
    // pixel under a parked camera — fog's own rationale, per slot. Keyed
    // on spec.materials' finish gate, which matches the shadeMaps
    // packer's absent default exactly (absent spec = the classic kernels
    // = the pre-finish buffer); the RESOLVED six-number lanes per slot
    // need no further defaulting because resolution is total. Tag + slot
    // COUNT then one comma-tuple per slot — self-delimiting rather than
    // fixed-length; see the module doc's collision argument.
    ...(spec.materials?.finish
      ? [
          "finish",
          spec.materials.slots.length,
          ...spec.materials.slots.map(({ finish: f }) =>
            [
              f.specular,
              f.shininess,
              f.metalness,
              f.reflect,
              f.transmit,
              f.reflectionTint,
            ].join(","),
          ),
        ]
      : []),
    // The optical-model gate: a timeline leg re-authoring a slot's optics
    // (model, scale or distortion) under a parked camera must re-trace once
    // the transport backends consume it, and the key's own rule is to change
    // whenever the session's resolved material changes — the finish block's
    // reason, one gate over. Keyed on spec.materials' optics gate; the
    // resolved six-number lanes per slot need no further defaulting because
    // resolution is total (distortion resolves to 0 — the straight state —
    // when the authored field is absent, so an absent distortion and an
    // explicit zero key the same). Tag + slot COUNT then one comma-tuple per
    // slot — the finish block's self-delimiting shape. Until a backend
    // consumes the model this forces a re-trace of pixels that did not
    // change; that is the safe direction (the stale-frame bug class this key
    // exists for is silent staleness, never a wasted re-trace).
    ...(spec.materials?.optics
      ? [
          "optics",
          spec.materials.slots.length,
          ...spec.materials.slots.map(({ optics }) =>
            optics === undefined
              ? "none"
              : [
                  optics.ior,
                  optics.radius,
                  optics.absorption[0],
                  optics.absorption[1],
                  optics.absorption[2],
                  optics.distortion,
                ].join(","),
          ),
        ]
      : []),
    // Pattern authoring is independently gated from finish. The per-slot
    // block carries canonical resolved fields rather than only packed lanes,
    // so every authored family/orientation/strength/scale edit invalidates a
    // parked-camera force frame. tracePixelEps belongs here because the
    // accepted pattern detail gate reads the pixel footprint; it is irrelevant
    // (and therefore preserves the legacy key) when pattern is off.
    ...(spec.materials?.pattern
      ? [
          "pattern",
          spec.materials.slots.length,
          spec.tracePixelEps,
          ...spec.materials.slots.map(({ pattern }) =>
            [pattern.kind, pattern.axis, pattern.strength, pattern.scale].join(
              ",",
            ),
          ),
          // One quartet owned by the built DE/session, never repeated per
          // material slot. Presence is guaranteed by SurfaceMaterialSlots'
          // discriminated type.
          "patternCalibration",
          [
            spec.materials.patternCalibration.ringsLow,
            spec.materials.patternCalibration.ringsInvSpan,
            spec.materials.patternCalibration.sheetsLow,
            spec.materials.patternCalibration.sheetsInvSpan,
          ].join(","),
        ]
      : []),
    // The background SHAPE: linear vs radial, or a radial
    // recenter/rescale, changes every miss and fog-blended pixel exactly
    // like the stops above. A distinct "bgShape" tag plus a fixed
    // 4-element count (tag, kind, center, scale) when present — the module
    // doc's collision argument — so it can never be re-read as part of the
    // view4/balloon/groundPlane blocks below, or vice versa. Keyed on
    // spec.bgShape's OWN presence, matching their precedent; center/scale
    // default the same way packSurfaceGpuShade's own absent-field
    // resolution does.
    ...(spec.bgShape
      ? [
          "bgShape",
          spec.bgShape.kind,
          (spec.bgShape.center ?? DEFAULT_BACKGROUND_SHAPE_CENTER).join(","),
          (spec.bgShape.scale ?? [1, 1]).join(","),
        ]
      : []),
    // The 4D pose: a timeline leg glides rotor/slice with the camera
    // parked, so a key without them would re-present a stale pose across
    // every dwell frame of the glide.
    ...(spec.view4
      ? [
          Array.from(spec.view4.rotor).join(","),
          spec.view4.w0,
          spec.view4.sliceHalfW,
        ]
      : []),
    // The balloon block: a parked camera with an R sweep must never
    // re-present a stale frame — the 4D pose-triple precedent. The
    // "balloon" literal is the on-flag; the block exists exactly when
    // the session's kernels carry the wrapper.
    ...(spec.balloon
      ? [
          "balloon",
          spec.balloon.center.join(","),
          spec.balloon.rho,
          spec.balloon.R,
          spec.balloon.far,
          // Balloon tint: INSIDE this block, not a sibling — without the
          // wrapper the kernel emits no mix at all, so a tint change
          // means nothing outside a balloon session. The offline-export
          // memo must not re-present a stale frame when a timeline leg
          // changes the tint under a parked camera — the balloon block's
          // own reason above. balloonTint/ balloonTintStrength are
          // optional on the spec type (like fogTint/fogTintStrength);
          // default the same way packSurfaceGpuShade's own absent-field
          // default does (fractal/surface-de-gpu.ts).
          (spec.balloonTint ?? [0, 0, 0]).join(","),
          spec.balloonTintStrength ?? 0,
          // Independent balloon palette: inherit is a stable sentinel;
          // otherwise the scene's monotonic revision invalidates a parked
          // force-frame without conflating it with the primary LUT version.
          spec.balloonLut ? (spec.balloonLutVersion ?? 0) : "inherit",
        ]
      : []),
    // The ground plane block: the balloon block's own precedent one
    // level up — a parked camera with the floor toggled must never
    // re-present a stale frame. The "groundPlane" literal is the
    // on-flag; the block exists exactly when the session's kernels
    // carry the plane arm (never alongside "balloon" above — the two
    // are mutually exclusive by construction). The pentagrid fields are
    // INSIDE it, not a sibling — without the plane arm the kernel emits
    // no floor at all, so a pentagrid edit means nothing outside a floor
    // session — keyed on the RESOLVED block (the wire's own form: the
    // production spec always packs the wire from this resolution, so an
    // absent-default field and its explicit default key identically,
    // exactly as the packer sees them). Keying it while the pattern is
    // checker forces a re-trace, the safe direction.
    ...(spec.groundPlane
      ? [
          "groundPlane",
          spec.groundPlane.y,
          spec.groundPlane.fadeStart,
          spec.groundPlane.fadeEnd,
          spec.groundPlane.ballCenter.join(","),
          spec.groundPlane.ballRadius,
          spec.groundPlane.albedo.join(","),
          spec.groundPlane.pattern ?? 0,
          spec.groundPlane.tileScale ?? 0.64,
          spec.groundPlane.emission ?? 0,
          "pentagrid",
          ...(() => {
            const pg = resolveFloorPentagrid(spec.groundPlane?.pentagrid);
            return [
              pg.rotationDeg,
              ...pg.shifts,
              pg.colorRule,
              pg.palette,
              pg.grout,
            ];
          })(),
        ]
      : []),
    // The shape-trap block: a timeline leg that authors a different trap
    // pose/mode — or a different SHAPE — under a parked camera repaints
    // every hit pixel, the balloon/plane blocks' reason again. Keyed
    // through resolveShapeTrap, the packers' OWN resolver, so every
    // absent-field default here IS what the params block packs — the
    // module doc's defaults-must-match rule by construction rather than
    // by a parallel list. The shape's identity is its JSON (pipe-free:
    // the spec's strings are fixed kind/combine literals), fixed-length
    // when present behind the "shapeTrap" tag.
    ...(spec.shapeTrap
      ? (() => {
          const rt = resolveShapeTrap(spec.shapeTrap);
          return [
            "shapeTrap",
            JSON.stringify(rt.spec),
            rt.invRot.join(","),
            rt.position.join(","),
            rt.invScale,
            rt.mode,
            rt.threshold,
            rt.fade,
          ];
        })()
      : []),
    // The sphere-inversion construction: session-frozen renderer state
    // (the kernel tables pack from it once, at create), passed by the
    // caller rather than riding the frame spec. A construction edit
    // restarts the session, and the restart already clears the memo — this
    // block makes the key say so on its own, so a leg that changes only the
    // block under a parked camera can never re-present the previous
    // construction's frame even if a future cut keeps the session alive.
    // Keyed on the RESOLVED construction, so an absent-default field and
    // its explicit default key identically, exactly as the packer sees
    // them. Tag, dimension, depth, then the generator and seed COUNTS before
    // their comma-tuples: self-delimiting like the finish block, and every
    // element is numeric after the tag, so no element can read as a tag.
    ...(sphereInversion
      ? [
          "sphereInversion",
          sphereInversion.dim,
          sphereInversion.depth,
          sphereInversion.generators.length,
          ...sphereInversion.generators.map((g) =>
            [...g.center, g.radius].join(","),
          ),
          sphereInversion.seed.length,
          ...sphereInversion.seed.map((m) =>
            [...m.center, m.radius, m.complement ? 1 : 0].join(","),
          ),
        ]
      : []),
    // The sphairahedron construction: the sphere-inversion block's own
    // precedent one family over — session-frozen renderer state (the
    // face/term/piece tables pack from it once, at create), passed by the
    // caller rather than riding the frame spec. A construction edit
    // restarts the session, and the restart already clears the memo; this
    // block makes the key say so on its own. Keyed on the RESOLVED
    // construction, so an absent-default modulus and its explicit default
    // key identically, exactly as the packer sees them. Tag, dimension,
    // family, then the moduli the family reads, then the face/term
    // COUNTS before their comma-tuples: self-delimiting like the
    // sphere-inversion block, and every element is numeric after the tag,
    // so no element can read as a tag.
    ...(sphairahedron
      ? [
          "sphairahedron",
          sphairahedron.dim,
          sphairahedron.family,
          ...(["za", "zb", "z2"] as const).map((k) =>
            sphairahedron.moduli[k] === undefined
              ? "default"
              : String(sphairahedron.moduli[k]),
          ),
          // The finite/infinite split and the sphere itself: the packer's
          // own inputs (the tables carry the IMAGE faces).
          sphairahedron.finite ? 1 : 0,
          ...(sphairahedron.inversion
            ? [...sphairahedron.inversion.c, sphairahedron.inversion.r].map(
                (v) => String(v),
              )
            : []),
          // The fold faces at the packer's own resolution — the table
          // wire's rows (kind + the dim-generic data lanes).
          sphairahedron.foldFaces.length,
          ...sphairahedron.foldFaces.map(({ face }) =>
            face.kind === "sphere"
              ? ["sphere", ...face.sphere.c, face.sphere.r].join(",")
              : ["plane", ...face.plane.n, face.plane.h].join(","),
          ),
          sphairahedron.pieces.length,
          ...sphairahedron.pieces.flatMap((piece) => [
            piece.terms.length,
            ...piece.terms.map((term) =>
              term.kind === "sphere"
                ? ["sphere", ...term.c, term.r, term.inside ? 1 : 0].join(",")
                : ["plane", ...term.n, term.h, term.above ? 1 : 0].join(","),
            ),
          ]),
        ]
      : []),
  ].join("|");
}
