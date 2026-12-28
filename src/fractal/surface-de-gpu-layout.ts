/**
 * BYTE LAYOUT CONTRACT (pinned by surface-de-gpu.test.ts):
 *
 * Params uniform — {@link SURFACE_GPU_PARAMS_BYTES} = 288 bytes:
 *   offset  0  vec3f boundCenter          12  f32 boundingRadius
 *          16  f32  escapeRadius          20  f32 stepScale
 *              (per-core meaning: the descent/bulb cores' outer-sphere
 *              2R versus the escape cores' ORBIT BAILOUT
 *              ESCAPE_TIME_RADIUS — the one per-step test that may not
 *              read the grown ball)
 *          24  f32  visibleRadius         28  f32 slowestSigma
 *          32  f32  stepCos               36  f32 stepSin
 *          40  u32  symOrder              44  u32 symPlane (0=yz,1=xz,2=xy)
 *          48  u32  mapCount              52  u32 maxDepth
 *          56  u32  itemCount             60  u32 stepsThisPass
 *          64  f32  cutoff                68  f32 footprint (0 = off)
 *          72  u32  marchSteps            76  f32 pixelEps
 *          80  f32  hitFloorEps           84  u32 rasterWidth
 *          88  u32  rasterHeight          92  f32 focusDepth
 *          96  vec3f finalM row0         108  f32 finalT.x
 *         112  vec3f finalM row1         124  f32 finalT.y
 *         128  vec3f finalM row2         140  f32 finalT.z
 *         144  vec3f ro                  156  f32 finalSigmaMin
 *         160  vec3f right               172  f32 tanHalf
 *         176  vec3f up                  188  f32 aspect
 *         192  vec3f fwd                 204  f32 fogDensity (former
 *              pad1 — the depth-fog density multiplier every core's
 *              shade entry reads, {@link SurfaceGpuRunParams.fogDensity}
 *              defaulting to 1 when the caller omits it)
 *         208..287 — the VARIANT block, keyed on the kernel config
 *              (mutually exclusive by construction; zeros when neither
 *              variant is active, and the plain kernels' Params struct
 *              still ends at 208 — binding the larger buffer is valid,
 *              a struct never reads past its own size):
 *          · `lens: true`:
 *              208 vec3f lensM row0   220 f32 lensT.x
 *              224 vec3f lensM row1   236 f32 lensT.y
 *              240 vec3f lensM row2   252 f32 lensT.z
 *              256 vec4f lensParams — (foldKind as f32, invW, absW,
 *                  sigmaMin), the GLSL `uLensParams` order.
 *              272 vec4f lensFold — the lens fold's three
 *                  AUTHORED lengths (minRadius, fixedRadius, boxLimit)
 *                  plus postSigmaMin (1 when no post), `resolveFoldRadii`'s
 *                  own output plus the outer-space scale for fold region
 *                  floors. The wrapper re-derives the branch algebra
 *                  through the generated `foldRadiiOf`, which is
 *                  `surfaceFoldRadii` field for field; zeros when there
 *                  is no lens, which the wrapper never reads.
 *          · `core: "escape"` — the HEAD LINK's forward map in
 *              the same interleave:
 *              208 vec3f escM row0    220 f32 escT.x
 *              224 vec3f escM row1    236 f32 escT.y
 *              240 vec3f escM row2    252 f32 escT.z
 *              256 vec4f escParams — (kind as f32, w, derivGrowth,
 *                  logEstimate as f32), the GLSL `uEscParams` order plus
 *                  the slot that spare word was reserved for. `escT` is
 *                  the map's PRE-fold offset; the per-iteration offset is
 *                  the query point itself (the Mandelbrot form),
 *                  so no wire field carries it. The `.w` lane is the ONE
 *                  live word of this block — 0 reads the
 *                  terminal radius as `r / dr`, 1 as the Böttcher
 *                  `0.5·r·ln r / dr` (`EscapeDE.logEstimate`, true
 *                  exactly when some link is a POWER map). It belongs
 *                  HERE and not on the maps binding because it is one
 *                  number per CHAIN, read once after the orbit: making it
 *                  depend on which link happened to terminate would put a
 *                  step across every boundary between the two forms.
 *              272 vec4f padF — the lens block's fold-lengths slot, PAD
 *                  here: this core's links carry their own lengths on the
 *                  maps binding, and the slot exists so the shared
 *                  plane/balloon block below lands at ONE offset across
 *                  every 3D core.
 *              The KERNEL reads every link — the head
 *              included — from the maps storage binding below, and this
 *              block is layout ballast: its offsets are frozen (the
 *              ground-plane block lands at 288 behind it) and it cannot
 *              drift from the list, `EscapeDE`'s flat fields being
 *              `links[0]`'s by construction. `symOrder`/`symPlane` in the
 *              frozen block carry the query-space wedge fold (not a
 *              sector sweep — the `stepCos`/`stepSin` pair stays inert),
 *              and `mapCount` the LINK COUNT the orbit cycles through.
 *          · `core: "bulb"` — the escape block's interleave
 *              one formula over, and the whole `BulbDE` fits it: the
 *              map is `m`/`t` and everything else is two scalars, so
 *              the block ends at the frozen 272 exactly like escape's:
 *              208 vec3f bulbM row0   220 f32 bulbT.x
 *              224 vec3f bulbM row1   236 f32 bulbT.y
 *              240 vec3f bulbM row2   252 f32 bulbT.z
 *              256 vec4f bulbParams — (sigmaMax, bailout, 0, 0), the
 *                  GLSL `uBulbParams` order plus two packed-zero
 *                  spares. `bulbT` is the map's PRE-power offset (the
 *                  textbook Mandelbulb is `t = 0`); the per-iteration
 *                  offset is `y_0 = M p + t`, derived in the body from
 *                  the query point itself (the Mandelbrot form), so no
 *                  wire field carries it. `bailout` is the ORBIT's ball
 *                  and is NOT the frozen block's `boundingRadius`,
 *                  which stays the query-space marching ball
 *                  (`BulbDE.boundingRadius`, ~1.1-1.35) — the one place
 *                  this core's wire differs from escape's, where the
 *                  two happened to be the same number. `BULB_POWER` is
 *                  baked into the body, never packed (triplex
 *                  multiplication is not associative, so every power
 *                  needs its own closed form — bulb-de.ts's
 *                  `BULB_POWER` doc).
 *              272 vec4f padF — the escape core's pad again; the bulb has
 *                  no fold at all.
 *          · `core: "menger"` — the carve construction's variant block,
 *              the escape head-link lanes' own interleave:
 *              208 vec3f menM row0    220 f32 menT.x (twistB.x)
 *              224 vec3f menM row1    236 f32 menT.y
 *              240 vec3f menM row2    252 f32 menT.z
 *              256 vec4f menParams — (levels as f32, twistFlag, 0, 0).
 *                  The rows ALWAYS pack (they are the construction, and
 *                  the family's default twist is never the identity); the
 *                  flag reads 0 exactly when the resolved twist is
 *                  trivial (the classic sponge), the flag-lane lesson's
 *                  own rule. `levels` is the FULL carve depth the
 *                  hit-info's trap normalizes the winning level by —
 *                  the preview-clamped `maxDepth` in the frozen block is
 *                  the LOOP budget, a different number under the preview
 *                  tier.
 *              272 vec4f padF — the escape core's pad again; the carve
 *                  has no fold and no lens.
 *          · `core: "menger4"` — the SAME 464..575 region, the
 *              4D VARIANT block's other occupant beside escape4, exactly
 *              {@link SURFACE_GPU_PARAMS4_ESCAPE_BYTES} = 576 bytes:
 *              464 vec4f men4Params — (levels as f32, twistFlag, 0, 0),
 *                  the 3D word one dimension up.
 *              480 vec4f men4TwistR0..R3 (..543) — the SO(4) rows,
 *                  ROW-MAJOR bytes of the matrix the body applies
 *                  (`q <- R q + b` per level).
 *              544 vec4f men4TwistB (..559) — the offset in `q <- R q + b`
 *                  form (b = R·off, the DE's own pre-composition).
 *              560..575 pad — so the shared plane block lands at 576 for
 *                  every 4D core. `lens` and `balloon` throw, and
 *                  `sliceHalfW` packs 0 with a nonzero THROW at pack (the
 *                  carve estimator has no segment cover).
 *          · `balloon: true` — the 3D block GROWS: {@link
 *              SURFACE_GPU_PARAMS_BALLOON_BYTES} = 320 bytes total. The
 *              struct declares the lens variant block UNCONDITIONALLY
 *              (zero-filled by the packer when no lens — the buffer was
 *              always the full base size; only the struct declaration
 *              ended early), so these land at the FROZEN offset 288
 *              (the lensFold quartet moved it up from 272):
 *              288 vec3f balloonCenter
 *              300 f32  balloonRho — MARGINED (`buildBalloon`'s divisor)
 *              304 f32  balloonR — world units
 *              308 f32  balloonFar — BALLOON_FAR_CAP_RHO · raw ball
 *                  radius (the march far cap past the center)
 *              312 f32  padB0        316 f32 padB1   (packed zero)
 *              Never combined with the escape or 4D variants (codegen
 *              throws).
 *          · `core: "affine4"` (the 4D cut) — the variant block
 *              GROWS: {@link SURFACE_GPU_PARAMS4_BYTES} = 464 bytes
 *              total. Every matrix is four row-vec4s holding the
 *              ROW-MAJOR bytes of the matrix the body APPLIES
 *              (`dot(rowN, v)` — no column-major reasoning anywhere;
 *              the packer performs the one real transpose, pose rotor →
 *              world-to-attractor, exactly `setSurfaceView4`'s dance):
 *              208 vec4f rotorInv row0..row3   (..271)
 *              272 vec4f stepBack4 row0..row3  (..335)
 *              336 vec4f final4M row0..row3    (..399) — identity when
 *                  no final, like the 3D finalM rows
 *              400 vec4f final4T
 *              416 f32 w0             420 f32 sliceHalfW
 *              424 f32 final4SigmaMin 428 f32 visRadius4
 *              432 vec4f radiusCenter4
 *              448 f32 radiusMinD     452 f32 radiusInvRange
 *              456 f32 pad4a          460 f32 pad4b   (packed zero)
 *              In this core the frozen block's `visibleRadius` carries
 *              the SLICE-ADJUSTED sliceVisR (the slab's widest 3D
 *              shadow, surface-material-4d-glsl-march.ts's march gate — what the
 *              sphere gate, shadow clamp and fog want), `visRadius4`
 *              keeps the FULL 4D visible radius (the HEIGHT color
 *              source's slice-INVARIANT normalizer, and
 *              `descendLens4`'s visible ball), the radiusCenter4/
 *              radiusMinD/radiusInvRange trio is `SurfaceDE4.radiusBand`
 *              on the wire (the RADIUS color source normalizes
 *              the hit's center-relative 4D distance over the visible
 *              set's own [minD, maxD] band, `buildColors4`'s radius
 *              convention — still slice/rotor-invariant, the band is an
 *              attractor-frame constant), and `boundCenter` packs
 *              the origin (the 4D oracle is origin-anchored by
 *              construction).
 *          · a 4D core under `lens: true` — the tail
 *              GROWS again, APPENDED past 464: {@link
 *              SURFACE_GPU_PARAMS4_LENS_BYTES} = 576 bytes total, and
 *              {@link packSurface4GpuParams} returns exactly this size
 *              for a post-free `foldFinal`:
 *              464 vec4f lens4M row0..row3   (..527)
 *              528 vec4f lens4T
 *              544 vec4f lens4Params — (foldKind as f32, invW, absW,
 *                  sigmaMin), the GLSL `uLensParams` order again.
 *              560 vec4f lens4Fold — the 3D `lensFold` quartet
 *                  at the 4D block's own offset.
 *              The cores' own final4M/final4T rows still pack
 *              IDENTITY/0 here (`final` is null whenever `foldFinal` is
 *              set), so the core bodies run their no-lens arithmetic
 *              and the wrapper alone applies the lens.
 *          · `lensPost: true` — the fold-final post inverse is appended
 *              LAST, after every older enabled feature tail. With no other
 *              optional tail its offsets/totals are:
 *              3D: 288 vec3f row0 + invT.x, 304 row1 + invT.y,
 *                  320 row2 + invT.z; 336 bytes total.
 *              4D: 576 vec4f rows0..3, 640 vec4f invT; 656 bytes total.
 *              Absent post means no bytes and byte-identical source.
 *          · `core: "escape4"` — the SAME 464..575 region, the
 *              4D VARIANT block's other occupant, {@link
 *              SURFACE_GPU_PARAMS4_ESCAPE_BYTES} = 576 bytes total:
 *              464 vec4f esc4Params — (logEstimate as f32, 0, 0, 0). One
 *                  number per CHAIN, read once after the orbit, exactly
 *                  as the 3D core's `escParams.w` is; the links
 *                  themselves ride the maps binding
 *                  ({@link packEscape4GpuMaps}) and nothing is packed
 *                  here as head-link ballast, because this block was
 *                  written after the chain reached the shader mirrors
 *                  rather than frozen before it.
 *              480..575 pad (packed zero) — the block's tail, so the
 *                  shared plane block below lands at ONE offset across
 *                  every 4D core, the `padF` argument of the 3D cores
 *                  one dimension up. Mutually exclusive with lens4 by
 *                  construction: an escape chain has no final transform.
 *              In this core the tail's `stepBack4` rows and
 *              `final4M`/`final4T` pack IDENTITY (no sector sweep — the
 *              kaleidoscope is a query-space wedge fold off
 *              `symOrder`/`symPlane` in the frozen block — and no final
 *              lens), and `sliceHalfW` packs 0: a forward orbit cannot
 *              thread a segment, so the app clamps the slice thickness
 *              for these sessions (`escape-de-4d.ts`'s NO SLAB
 *              paragraph). `visibleRadius` and `visRadius4` both carry
 *              the bailout ball, slice-adjusted and full respectively,
 *              exactly as they do for a descent core.
 *          · `balloon: true` on a 4D core — the 3D balloon
 *              block at the 4D block's own offset, {@link
 *              SURFACE_GPU_PARAMS4_BALLOON_BYTES} = 608 bytes total,
 *              with the variant block above declared UNCONDITIONALLY
 *              (zero-filled by the packer when there is no lens) so it
 *              lands at the frozen 576:
 *              576 vec3f balloonCenter   588 f32 balloonRho
 *              592 f32  balloonR         596 f32 balloonFar
 *              600 f32  padB0            604 f32 padB1
 *              The inversion is a 3D operation on the MARCHED point,
 *              before the body's rotor lift — the slice-then-invert
 *              semantics the 4D lift decided on (the explorer echo's),
 *              which is also why the wrapper text is the 3D one
 *              unchanged.
 *          · `groundPlane: true` on a 4D core — the 3D plane
 *              block at that same frozen 576, {@link
 *              SURFACE_GPU_PARAMS4_PLANE_BYTES} = 624 bytes total, and
 *              sharing the offset with the balloon block exactly as in
 *              3D (the pair throws). The floor is a world-space plane in
 *              the SLICED 3D space, so every 3D certificate holds
 *              verbatim once a ball is chosen; the app chooses the
 *              origin and the FULL 4D visible radius, so the floor does
 *              not slide as the slice scrubs.
 *          · `shapeTrap` (the escape family's shape-trap color channel,
 *              FORWARD cores only — descent cores throw) — the trap's
 *              LIVE pose/mode block, appended past the PLANE block at ONE
 *              offset per dimension: 336 for the 3D forward cores
 *              (escape, bulb), 624 for escape4. The plane block region is
 *              declared UNCONDITIONALLY under the trap (zero-filled by
 *              the packer when there is no floor) so the trap keeps that
 *              one offset — the lens4-under-balloon rule again — and the
 *              4D chain additionally forces the whole 464..575 variant
 *              region declared (`tail4Block`) for the same reason.
 *              Layout, both dimensions (offsets 336.. / 624..):
 *              +0  vec4f trapR0 — Rᵀ row0, .w = trap position.x
 *              +16 vec4f trapR1 — Rᵀ row1, .w = trap position.y
 *              +32 vec4f trapR2 — Rᵀ row2, .w = trap position.z
 *              +48 vec4f trapP — (invScale, mode, threshold, fade),
 *                  `resolveShapeTrap`'s own fields. The shape SPEC is
 *                  never on this wire: it is BAKED at codegen
 *                  (`shapeSdfSource`), with the normalizer `invNorm` a
 *                  baked literal beside it (`shapeTrapInvNorm` — the ONE
 *                  definition the resolver shares). Optional trap geometry
 *                  reuses this pose block; its inclusive level band is baked
 *                  by `shapeTrapGeometry`, so the frozen wire does not grow.
 *                  Totals: {@link
 *                  SURFACE_GPU_PARAMS_TRAP_BYTES} = 400, {@link
 *                  SURFACE_GPU_PARAMS4_TRAP_BYTES} = 688. COLOR ONLY: the
 *                  march/eval bodies never read the block when geometry is
 *                  off (their structs
 *                  merely declare it, so one options object builds a
 *                  session's pair); only the shade hit-info orbits do.
 *
 * Maps storage — {@link SURFACE_GPU_MAP_VEC4} vec4f per map ({@link
 * SURFACE_GPU_MAP_STRIDE_BYTES} bytes), matching WGSL `struct GpuMap`:
 *   r0  = invM row0 xyz, invT.x        r1 = invM row1 xyz, invT.y
 *   r2  = invM row2 xyz, invT.z
 *   p0  = sigmaMin, foldInvW, foldSigma, foldKind (0/1/2/3 as f32)
 *   bnb = bnbDir xyz, invTNorm
 *   p1  = invMSigmaMin, rootHidden (1, else 0), 0, 0
 *   fold = minRadius, fixedRadius, boxLimit, postSigmaMin — the map's
 *          three AUTHORED fold lengths plus the fold-region scale in outer
 *          space (1 when no post). The
 *          body re-derives the branch algebra from them through the
 *          generated `foldRadiiOf` (`surfaceFoldRadii` field for field)
 *          rather than reading eight packed combinations; a plain-affine
 *          slot carries the classic (0.5, 1, 1) and never reads them.
 * Under the `stateBounds` option one more vec4f appends after the post
 * tail (`stateBound` = the per-component fit centre xyz + radius w, zero
 * radius meaning the global ball) and the affine ladder's ball operands
 * read the per-state accessors; every other core's source text is
 * byte-identical to the pre-lane emission (module doc,
 * docs/surface-gpu-kernels.md).
 * `core: "escape"` shares that layout for its formula CHAIN
 * ({@link packEscapeGpuMaps}) — one entry per LINK in document order,
 * carrying FORWARD affines in r0/r1/r2 and the GLSL `uEscParams` quartet
 * (kind, w, derivGrowth, 0) in p0 — `kind` being `escape-de.ts`'s
 * `EscapeLinkKind`, the three folds plus the two POWER maps at 4
 * and 5, where a descent core's own `p0.w` carries a `SurfaceFoldKind`
 * that never leaves {0, 1, 2, 3} — with bnb/p1 zero: the same
 * "one layout, lanes a core may ignore" contract the affine cores already
 * ride. Its `fold` lane says something DIFFERENT from the descent cores' —
 * (minRadius², fixedRadius², boxLimit, 0), the form `EscapeLink` keeps and
 * the form the forward orbit's `fR²/clamp(r², mR², fR²)` wants — exactly
 * as its `p0` already differs from theirs. Each packer transfers its own
 * oracle's numbers rather than recomputing them, which is the whole reason
 * a lane may mean two things here.
 *
 * 4D maps storage (`core: "affine4"` / `core: "fold4"`) — {@link
 * SURFACE_GPU_MAP4_VEC4} vec4f per map, matching WGSL `struct GpuMap4`:
 *   r0..r3 = invM rows 0..3 (row-major)    t = invT
 *   p0     = sigmaMin, foldInvW, foldSigma, foldKind (0/1/2/3 as f32)
 *   bnb    = bnbDir (a whole vec4 up here — 3D squeezes invTNorm into
 *            its .w; in 4D the direction fills the lane)
 *   p1     = invTNorm, invMSigmaMin, rootHidden (1, else 0), 0
 *   fold   = the 3D lane exactly (minRadius, fixedRadius, boxLimit,
 *            postSigmaMin):
 *            `SurfaceFoldRadii` is SHARED by the two oracles, so a 3D
 *            system and its 4D lift cannot disagree about what an absent
 *            field means
 * Under the `stateBounds` option TWO more vec4f append after the post
 * tail (`stateBound` = the 4D fit centre xyzw, `stateRadius.x` = its
 * radius, zero meaning the global ball) — the centre is itself four
 * components, so one lane cannot hold centre and radius. Every other
 * core's source text is byte-identical to the pre-lane emission.
 * ONE layout for all three 4D cores, exactly as the 3D GpuMap carries the
 * fold lanes for a core ("affine") that never reads them: the affine4 body
 * reads `p0.x` alone, the fold4 body reads the whole `p0`, and NEITHER
 * reads `bnb`/`p1` per branch (the stage-2 skips measured 1.4-1.6x SLOWER
 * GPU-side in 3D); their one reader is the covered fold4 body's GROUP skip
 * (`slabCover`). `core: "escape4"` shares it for its formula CHAIN the way `core: "escape"`
 * shares the 3D one ({@link packEscape4GpuMaps}) — one entry per LINK in
 * document order, r0..r3/t carrying the FORWARD 4x4 affine, `p0` the (kind,
 * w, derivGrowth, 0) quartet and `fold` the SQUARED sphere radii (mR², fR²,
 * wall, 0), each divergence being its 3D twin's.
 *
 * March state — one vec4f per ray: (t, status, steps, lastD), host-
 * initialized to `(-1, 0, 0, 0)`; `t < 0` means the sphere gate has not
 * run yet. Status vocabulary: {@link SURFACE_GPU_RAY_ACTIVE} /
 * `_HIT` / `_MISS` / `_EXHAUSTED`, plus `_PLANE` in `groundPlane: true`
 * kernels — a MISS the march classified as crossing the
 * ground plane inside its fade band, shaded by the shade entry's plane
 * arm and priced host-side WITH the hits (it pays a hit's shadow/AO
 * probe evals). Ground-plane params ride the {@link
 * SURFACE_GPU_PARAMS_PLANE_BYTES} block (layout on the constant's doc).
 *
 * Shade uniform (march "unproject" + mode "shade") — {@link
 * SURFACE_GPU_SHADE_BYTES} = 224 bytes, WGSL `struct ShadeParams`:
 *   offset 0..63 mat4x4f invProjView (column-major, the exact
 *                THREE.Matrix4.elements scene.ts uploads as uInvProjView)
 *          64  vec3f lightDir          76  f32 ambient
 *          80  vec3f bgTop             92  f32 colorSpeed
 *          96  vec3f bgBottom         108  f32 tracePixelEps
 *         112  u32  colorSource       116  u32 shadowSteps
 *         120  u32  aoTaps            124  u32 flags (bit0 = dither,
 *                                             bit1 = balloon palette)
 *         128  vec3f fogTint          140  f32 fogTintStrength
 *         144  vec2f pixelJitter      152  f32 envStrength
 *         160  vec2f bgOffset         168  vec2f bgExtent
 *         176  vec2f bgCenter         184  vec2f bgScale
 *         192  u32  bgShape (+ a 196..207 pad no vec3f can use)
 *         208  vec3f balloonTint      220  f32 balloonTintStrength
 * fogTint/fogTintStrength retarget the shade entry's fog blend
 * to mix(bg, fogTint, fogTintStrength) — strength 0 (the default) is the
 * identity (fog blends toward bg alone), and misses never read it.
 * pixelJitter is the sub-pixel position every ray derivation
 * aims at inside its pixel; its default (0.5, 0.5) is the pixel centre
 * those derivations used to spell as a literal, so an unset jitter is the
 * pre-supersampling kernel value for value.
 * envStrength landed in the FORMER alignment pad at 152 — the
 * struct's byte size at the time (160) was unchanged. It is how far the
 * shade entry's AMBIENT term is tinted toward the backdrop sampled along
 * the shading normal (`envTint` at both `lit` sites): default/absent 0 is
 * the bit-exact pre-environment-light identity (mix returns `vec3f(1.0)`
 * at t=0).
 * bgOffset/bgExtent are the shared background shape's pixel
 * offset within, and pixel size of, the FULL image being traced —
 * `background-shape.ts`'s coordinate contract, read by the emitted
 * `backgroundShapeT` — REQUIRED on {@link SurfaceGpuShadeParams} (no safe
 * default exists: an absent extent divides by zero or by one). An
 * ordinary frame packs offset (0, 0) and extent (rasterWidth,
 * rasterHeight); a capture band packs offset (0, bandBottom) and extent
 * (fullWidth, fullHeight) — see `surface-compute-uniforms.ts`.
 * bgCenter/bgScale/bgShape are the shared background shape's own
 * geometry, appended past bgExtent following the SAME required-no-default
 * precedent: bgShape 0 selects "linear" (bgCenter/bgScale unread), 1
 * selects "radial", whose center/scale the host must have already
 * resolved through `background-shape.ts`'s `backgroundRadialScale` for
 * whatever full image bgExtent names — there is no safe default for a
 * shape-dependent scale either. All three ride the shared emitted
 * `backgroundShapeT` (`BACKGROUND_SHAPE_WGSL`'s `field` accessor reads
 * them as `shade.bgCenter`/`shade.bgScale`/`shade.bgShape`).
 *  balloonTint/balloonTintStrength are the ECHO's own colour: the
 *  shade entry mixes `base = mix(base, balloonTint, strength * hi.shell)`
 *  at the base-albedo site, BEFORE lighting — so the shell still shades as
 *  geometry and the specular stays untinted (the `envTint` note's rule) —
 *  and `hi.shell` restricts it to the rays the union's argmin gave to the
 *  inverted term, leaving a fractal-term hit untouched at any strength.
 *  Strength 0, the default and the absent-field value, is `mix(x, y, 0)` =
 *  x exactly: today's frame byte for byte. The pair rides THIS struct and
 *  NOT the frozen balloon DE params block (288 in 3D, 576 in 4D) because it
 *  LIGHTS a hit rather than moving geometry — the block those offsets
 *  belong to is read by the march, which must stay untouched, and the
 *  struct is declared unconditionally so a `balloon: false` kernel's own
 *  shade text is unchanged.
 *  The pattern calibration quartet (`patternCalibration`, at 224, closing
 *  the struct at 240 — {@link SURFACE_GPU_SHADE_PATTERN_BYTES}) is the
 *  pattern arm's native-carrier clamp `(ringsLow, ringsInvSpan,
 *  sheetsLow, sheetsInvSpan)`, the GLSL `uPatternCalibration` order. It is
 *  declared ONLY under shade mode + the pattern gate: a pattern-enabled
 *  MARCH kernel's text must stay byte-identical (the acceptance sweep),
 *  and the march never reads the member — its struct still ends at 224
 *  while the shade kernel's is 240, which is a legal pair because the host
 *  binds one 240-byte buffer to both pipelines of a patterned session (a
 *  struct never reads past its own size). Absent — every caller predating
 *  the pattern bead — keeps the 224-byte layout byte for byte.
 *
 * A balloon shade kernel also declares binding 10, a second 256x1 RGBA8
 * LUT for the balloon alone. Non-balloon targets do not create, bind, or
 * declare it; explicit inherit clears flags bit1, so even a balloon kernel
 * retains the existing base-colour path without sampling it.
 *
 * Shade maps storage (mode "shade") — one vec4f per map slot:
 * (uMapColor rgb, uFoldParams.w trapIndex); one zero stride when empty,
 * like {@link packSurfaceGpuMaps}. Under `finish: true` OR `pattern: true` the stride is
 * THREE vec4f per slot instead — `[0]` the pair above unchanged, `[1]` =
 * (specular, shininess, metalness, reflect) and `[2]` = (transmit,
 * reflectionTint, patternConfig, scale), `surfaceMaterialLanes`' A/B order
 * — packed by {@link packSurfaceGpuShadeMaps}' `materials` argument, whose
 * presence must match the OR of the two kernel flags (the
 * binding stays a runtime-sized `array<vec4f>`, so the stride is a
 * convention the two sides keep in sync, `slabExt`'s host-contract
 * shape).
 *
 * Bindings per mode — eval and march "pose" bind 0-3 (params, maps, the
 * mode's own pair at 2/3); march "unproject" binds 0-4, the march set
 * plus shade: ShadeParams (rays + dither inputs only — it declares none
 * of shadeMaps/colorOut/lutTex/lutSamp/layerOut); mode "shade" binds 0-9,
 * plus binding 10 only for a balloon target's independent LUT. A kernel
 * whose trap/condensation shape contains a catalog mesh also declares
 * binding 11 in every mode that evaluates that shape: an unfilterable
 * R32F `texture_3d` sampled through eight explicit loads. It appends no
 * params bytes. The
 * BULB core never declares binding 1 (maps) in any mode — its one forward
 * map rides the params variant block — so its hosts skip that buffer;
 * the ESCAPE core DOES declare it (its chain is a list of forward maps,
 * one `GpuMap` per link); the AFFINE4 core declares binding 1 as
 * `array<GpuMap4>` (pack with {@link packSurfaceGpuMaps4}), and under
 * `mapsUniform: true` (the refuted 4D maps-uniform probe, option doc)
 * that binding becomes a fixed-size UNIFORM array — `array<GpuMap4, `{@link
 * SURFACE_GPU_UNIFORM_MAP_SLOTS}`>` — with the matching host-side
 * usage/layout/size obligations; every other binding is identical. Mode
 * "shade" binds:
 *   @binding(4) var<uniform> shade: ShadeParams
 *   @binding(5) var<storage, read> shadeMaps: array<vec4f>
 *   @binding(6) var<storage, read_write> colorOut: array<u32> — one RGBA8
 *               pixel per ray via pack4x8unorm (x lands in byte 0, so a
 *               readback Uint8Array is RGBA order). The HOST MUST SEED
 *               the buffer with the background — on the device, through
 *               {@link surfaceComputeSeedWgsl}, never a staged upload: a
 *               ray still ACTIVE at frame abort is never queued into a
 *               shade batch, writes nothing, and keeps the seed.
 *   @binding(7) var lutTex: texture_2d<f32> — the 256x1 rgba8unorm LUT
 *   @binding(8) var lutSamp: sampler — FILTERING, linear + clamp-to-edge,
 *               so textureSampleLevel(lutTex, lutSamp, vec2f(u, 0.5), 0.0)
 *               is exact parity with GLSL texture(uColorLUT, vec2(u, 0.5))
 *               on the same Uint8-quantized texture.
 *   @binding(9) var<storage, read_write> layerOut: array<u32> — the
 *               background-composite sidecar packed as RGBA8: R coverage,
 *               G fog, B beta = 1 - coverage + coverage * fog *
 *               (1 - fogTintStrength), A 1. `colorOut` remains the immutable
 *               legacy reference; the sidecar lets presentation apply a
 *               backdrop delta without changing those bytes.
 *   @binding(10) var balloonLutTex: texture_2d<f32> — BALLOON SHADE ONLY;
 *                the independent 256x1 RGBA8 gradient, sampled at the
 *                pre-inversion source-radius coordinate when flags bit1 is
 *                set. Non-balloon targets neither declare nor bind it.
 *   @binding(11) var shapeMeshSdfTex: texture_3d<f32> — MESH SHAPES ONLY;
 *                the conservative R32F active-scene atlas (shader dispatch
 *                still uses stable catalog ids), manually interpolated so
 *                filtering support cannot change its lower-bound contract.
 */
import { SURFACE_LIGHTING_LANE_COUNT } from "./surface-lighting";

/** Mirror of `surface-material-limits.ts`'s `SURFACE_FULL_HIT_FLOOR` (1e-5) —
 * duplicated like the harness emulators do, because `src/fractal/` must
 * stay free of `src/app/` imports. */
export const SURFACE_GPU_HIT_FLOOR = 1.0e-5;

export const SURFACE_GPU_PARAMS_BYTES = 288;
/** A live fold-final post-affine appends its inverse as three
 * `vec3f + f32` rows after every pre-existing 3D params tail. It is
 * compile-gated (`lensPost`) and absent posts append nothing, preserving
 * both the old buffer bytes and generated source. */
export const SURFACE_GPU_LENS_POST_BYTES = 48;
/** Every `SURFACE_GPU_PARAMS*` feature constant below names the preserved
 * prefix size. A live fold-final post adds the dimension's lens-post bytes
 * after all feature, chaos and tiling tails; no older constant or offset
 * moves. */
/** Params size under `balloon: true`: the 288-byte 3D block
 * — variant members declared unconditionally, zero-filled when no lens —
 * plus the appended balloon block at the frozen offset 288 (layout
 * contract in the module doc). Without a live fold-final post,
 * {@link packSurfaceGpuParams} returns THIS size exactly when its `balloon`
 * argument is non-null, and the 288-byte buffer byte for byte when it is
 * null — a no-balloon kernel's struct
 * ends at 208/288 and never reads past it, but a BALLOON kernel's struct
 * is 320 bytes, so its hosts must bind a buffer packed with the balloon
 * argument. */
export const SURFACE_GPU_PARAMS_BALLOON_BYTES = 320;
/** Params size under `groundPlane: true`: the 288-byte 3D
 * block — variant members declared unconditionally, zero-filled when no
 * lens (or carrying the escape core's forward map) — plus the appended
 * plane block at the frozen offset 288, which the plane and balloon
 * blocks SHARE (the escape/lens 208..271 precedent: the two features are
 * mutually exclusive by construction — both the codegen and the packers
 * throw on the pair). Layout: y 288, fadeStart 292, fadeEnd 296,
 * ballRadius 300, ballCenter vec3f 304, albedo vec3f 320.
 * Without a live fold-final post, {@link packSurfaceGpuParams} returns THIS
 * size exactly when `groundPlane` is non-null; forward packers cannot carry
 * a lens. */
export const SURFACE_GPU_PARAMS_PLANE_BYTES = 336;
/** Params sizes when condensation appends its four-u32 control block after
 * the last enabled 3D feature block. The pre-existing prefixes and their
 * frozen offsets are unchanged. */
export const SURFACE_GPU_PARAMS_CONDENSATION_BYTES = 304;
export const SURFACE_GPU_PARAMS_BALLOON_CONDENSATION_BYTES = 336;
export const SURFACE_GPU_PARAMS_PLANE_CONDENSATION_BYTES = 352;
/** A hybrid-prefix schedule appends one vec4u control lane and five
 * vec4f inner bounds after every pre-existing feature tail. The root
 * bound remains in the frozen 0..31 prefix. */
export const SURFACE_GPU_SCHEDULE_MAX_DEPTH = 5;
export const SURFACE_GPU_PARAMS_SCHEDULE_BYTES = 384;
export const SURFACE_GPU_PARAMS_BALLOON_SCHEDULE_BYTES = 416;
export const SURFACE_GPU_PARAMS_PLANE_SCHEDULE_BYTES = 432;
export const SURFACE_GPU_PARAMS_SCHEDULE_CONDENSATION_BYTES = 400;
export const SURFACE_GPU_PARAMS_BALLOON_SCHEDULE_CONDENSATION_BYTES = 432;
export const SURFACE_GPU_PARAMS_PLANE_SCHEDULE_CONDENSATION_BYTES = 448;
/** Graph-directed Surface appends 24 predecessor masks as six `vec4u`
 * lanes after every other enabled params tail. Only the first
 * `activeStateCount` words are live; the fixed 24-word footprint keeps one
 * WGSL struct shape for every eligible system while preserving every
 * chaos-absent byte and offset. */
export const SURFACE_GPU_CHAOS_BYTES = 24 * 4;
export const SURFACE_GPU_PARAMS_CHAOS_BYTES =
  SURFACE_GPU_PARAMS_BYTES + SURFACE_GPU_CHAOS_BYTES;
/** The one chaos COMBINATION with a reader: surface-de-gpu.test.ts's
 * mask-placement test asserts {@link packSurfaceGpuParams}' byte length
 * against this exact size. The sibling BALLOON/PLANE/CONDENSATION/SCHEDULE
 * chaos sums had no references anywhere in the repo and are gone. */
export const SURFACE_GPU_PARAMS_SCHEDULE_CONDENSATION_CHAOS_BYTES =
  SURFACE_GPU_PARAMS_SCHEDULE_CONDENSATION_BYTES + SURFACE_GPU_CHAOS_BYTES;
/** Params size for `core: "affine4"` — the frozen 0..207 block plus the
 * 4D variant tail (layout contract in the module doc). The other cores'
 * structs still end at 208/288; binding the larger buffer to them would
 * be valid, but hosts size per core. */
export const SURFACE_GPU_PARAMS4_BYTES = 464;
/** Params size for a 4D core under `lens: true`: the
 * 464-byte tail above plus the appended lens4 block (layout contract in
 * the module doc). {@link packSurface4GpuParams} returns THIS size for a
 * post-free `foldFinal`; a post-bearing lens appends
 * {@link SURFACE_GPU_LENS4_POST_BYTES}. It returns the 464-byte buffer byte
 * for byte when no lens exists — a no-lens kernel's struct ends at 464 and
 * never reads past it. */
export const SURFACE_GPU_PARAMS4_LENS_BYTES = 576;
/** The 4D fold-final post-affine tail: four inverse-matrix rows plus one
 * inverse-translation vec4f, appended after every pre-existing params tail.
 * As in 3D, the absent case appends nothing. */
export const SURFACE_GPU_LENS4_POST_BYTES = 80;
/** Params size for `core: "escape4"` — the 464-byte 4D tail plus
 * the 4D VARIANT block, which is the lens4 block's own 464..575 region
 * carrying the chain's scalars instead. The two are mutually exclusive by
 * construction (`analyzeEscapeSystem4` refuses a final transform, so an
 * escape chain never has a lens), exactly as the 3D escape core shares the
 * lens's 208..271 block — and sizing it identically is what keeps the
 * shared plane/balloon block at ONE offset (576) across every 4D core. */
export const SURFACE_GPU_PARAMS4_ESCAPE_BYTES = SURFACE_GPU_PARAMS4_LENS_BYTES;
/** The params uniform for `core: "sphereInv"` without a ground plane: the
 * 208..271 variant block carries (siCounts, siRadii, siFlags, pad) and the
 * 272..287 slot is the escape/bulb pad, so the shared plane block keeps its
 * frozen 288 ({@link SURFACE_GPU_PARAMS_PLANE_BYTES} with a floor). */
export const SURFACE_GPU_PARAMS_SPHERE_INV_BYTES = 288;
/** The params uniform for `core: "sphereInv4"` without a ground plane: the
 * affine4 tail, then (siCounts, siRadii, siFlags) at 464..511 inside the
 * lens4 block's region, padded to 576 so the plane block keeps its frozen 576
 * ({@link SURFACE_GPU_PARAMS4_PLANE_BYTES} with a floor). */
export const SURFACE_GPU_PARAMS4_SPHERE_INV_BYTES = 576;
/** The params uniform for `core: "sphaira"` without a ground plane: the
 * 208..223 counts vec4 (faceCount, termCount, pieceCount, 0), then the
 * variant region's remaining 224..271 pad and the escape/bulb 272..287 pad
 * declared as one fixed array, so the shared plane/balloon block keeps its
 * frozen 288. The face/term/piece tables ride binding 1, never here. */
export const SURFACE_GPU_PARAMS_SPHAIRA_BYTES = 288;
/** The params uniform for `core: "sphaira4"` without a ground plane: the
 * counts vec4 at 464..479 inside the lens4 block's region, padded to 576
 * so the plane block keeps its frozen 576 — the sphereInv4 shape one core
 * over. */
export const SURFACE_GPU_PARAMS4_SPHAIRA_BYTES = 576;
/** Params size for a 4D core under `balloon: true`: the 576-byte
 * 4D block — variant members declared unconditionally, zero-filled by the
 * packer when there is no lens — plus the appended balloon block at the
 * frozen offset 576. The 3D pattern one dimension up, and the same host
 * contract: a balloon kernel's struct is this size, so its hosts must bind
 * a buffer packed with the balloon argument. */
export const SURFACE_GPU_PARAMS4_BALLOON_BYTES =
  SURFACE_GPU_PARAMS4_LENS_BYTES + 32;
/** Params size for a 4D core under `groundPlane: true`: the
 * 576-byte 4D block plus the appended plane block at 576, which the plane
 * and balloon blocks SHARE one dimension up exactly as they do in 3D (the
 * pair throws at codegen and at pack). Layout is the 3D plane block's,
 * offset by 288: y 576, fadeStart 580, fadeEnd 584, ballRadius 588,
 * ballCenter vec3f 592, albedo vec3f 608. */
export const SURFACE_GPU_PARAMS4_PLANE_BYTES =
  SURFACE_GPU_PARAMS4_LENS_BYTES + 48;
/** 4D condensation sizes: its four-u32 control block follows the forced
 * 576-byte variant prefix, or the existing balloon/plane feature tail. */
export const SURFACE_GPU_PARAMS4_CONDENSATION_BYTES = 592;
export const SURFACE_GPU_PARAMS4_BALLOON_CONDENSATION_BYTES = 624;
export const SURFACE_GPU_PARAMS4_PLANE_CONDENSATION_BYTES = 640;
export const SURFACE_GPU_PARAMS4_SCHEDULE_BYTES = 672;
export const SURFACE_GPU_PARAMS4_BALLOON_SCHEDULE_BYTES = 704;
export const SURFACE_GPU_PARAMS4_PLANE_SCHEDULE_BYTES = 720;
export const SURFACE_GPU_PARAMS4_SCHEDULE_CONDENSATION_BYTES = 688;
export const SURFACE_GPU_PARAMS4_BALLOON_SCHEDULE_CONDENSATION_BYTES = 720;
export const SURFACE_GPU_PARAMS4_PLANE_SCHEDULE_CONDENSATION_BYTES = 736;
export const SURFACE_GPU_PARAMS4_CHAOS_BYTES =
  SURFACE_GPU_PARAMS4_LENS_BYTES + SURFACE_GPU_CHAOS_BYTES;
export const SURFACE_GPU_PARAMS4_SCHEDULE_CONDENSATION_CHAOS_BYTES =
  SURFACE_GPU_PARAMS4_SCHEDULE_CONDENSATION_BYTES + SURFACE_GPU_CHAOS_BYTES;
/** Params size for a 3D FORWARD core (escape, bulb) under `shapeTrap`: the
 * 336-byte plane-bearing block — the plane region declared unconditionally
 * under the trap and zero-filled when there is no floor, which is what
 * keeps the trap block at ONE offset (336) whether or not the session has
 * one — plus the appended 64-byte trap pose/mode block (layout contract in
 * the module doc). {@link packEscapeGpuParams}/{@link packBulbGpuParams}
 * return THIS size exactly when their `shapeTrap` argument is non-null. */
export const SURFACE_GPU_PARAMS_TRAP_BYTES =
  SURFACE_GPU_PARAMS_PLANE_BYTES + 64;
/** Params size for `core: "escape4"` under `shapeTrap`: the 624-byte
 * plane-bearing 4D block — variant region and plane block both declared
 * unconditionally under the trap, zero-filled when absent — plus the same
 * 64-byte trap block at the frozen 624. {@link packEscape4GpuParams}
 * returns THIS size exactly when its `shapeTrap` argument is non-null.
 * (A block appended at 576 would land INSIDE the plane region exactly the
 * way the recorded lens4Fold corruption landed inside that quartet —
 * the offset is 624 and the pads under it are the guarantee.) */
export const SURFACE_GPU_PARAMS4_TRAP_BYTES =
  SURFACE_GPU_PARAMS4_PLANE_BYTES + 64;
/** Finite tiling appends one live group-id `u32` after EVERY existing legal
 * params tail, plus the 12 zero bytes required to round the uniform struct's
 * size back to its 16-byte alignment. Roots and the optional analytic clip
 * are baked into the compiled source; the word is a stale-source/wire guard,
 * with 0 reserved for the absent case. Finite Balloon combinations append
 * after the existing Balloon/condensation/schedule/chaos tails as well;
 * infinite lattice content remains refused because it has no enclosing ball. */
export const SURFACE_GPU_TILING_BYTES = 16;

// 3D tiling tail: the plain 288-byte prefix (lens shares it) plus the
// tiling word — asserted by surface-compute.test.ts's expectedBytes. The
// other legal-combination sums (plane x condensation x schedule x chaos,
// plus the forward trap tail) had no references anywhere in the repo and
// are gone; the live audit is the packer tests against real buffers.
export const SURFACE_GPU_PARAMS_TILING_BYTES =
  SURFACE_GPU_PARAMS_BYTES + SURFACE_GPU_TILING_BYTES;

// 4D tiling tails: the plain descent appends at 464; escape4 appends at
// its frozen 576-byte variant tail — the two combinations
// surface-compute.test.ts's expectedBytes assert. The remaining
// legal-combination sums (lens, plane, condensation, schedule, chaos,
// trap) had no references anywhere in the repo and are gone.
export const SURFACE_GPU_PARAMS4_TILING_BYTES =
  SURFACE_GPU_PARAMS4_BYTES + SURFACE_GPU_TILING_BYTES;
export const SURFACE_GPU_PARAMS4_ESCAPE_TILING_BYTES =
  SURFACE_GPU_PARAMS4_ESCAPE_BYTES + SURFACE_GPU_TILING_BYTES;
export const SURFACE_GPU_MAP_VEC4 = 10;
/** vec4f slots of the 3D map's POST-AFFINE-inverse tail (`postI0..2`): the
 * per-map post's inverse 3x3 with its translation in the rows' `.w`
 * lanes — identity/zero packed for every map that authors none (the
 * unconditional apply is value-exact). APPENDED at the struct's end, the
 * fold lane's own growth discipline, so every pre-post offset is
 * unchanged. */
export const SURFACE_GPU_MAP_POST_VEC4 = 3;
/** vec4f slots of the OPTIONAL per-map STATE-BOUND lane (`stateBound`),
 * appended after the post tail when {@link SurfaceGpuKernelOptions.stateBounds}
 * is on and packed by {@link packSurfaceGpuMaps} under the same option:
 * `xyz` = `SurfaceDEMap.stateBoundCenter`, `w` = `stateBoundRadius`
 * (zero/absent = the global ball, so a zero lane is value-exact). The
 * affine ladders read it in place of the global ball wherever the CPU's
 * `descend`/`refinedCertValue` do; no other core declares it. */
export const SURFACE_GPU_MAP_STATE_VEC4 = 1;
export const SURFACE_GPU_MAP_STRIDE_BYTES = SURFACE_GPU_MAP_VEC4 * 16;
/** Under an explicit state-bounds pack: one appended lane. */
export const SURFACE_GPU_MAP_STATE_STRIDE_VEC4 =
  SURFACE_GPU_MAP_VEC4 + SURFACE_GPU_MAP_STATE_VEC4;
/** vec4f slots per 4D map (`struct GpuMap4`): four invM rows, invT, and
 * the three parameter lanes p0/bnb/p1 (the 4D fold-branch sweep grew it
 * from 6 — the fold lanes the fold4 core decodes, plus the stage-2 lanes
 * only the covered fold4 body's group skip reads). The field layout is its
 * own contract; nothing shares sizing math with the 3D
 * {@link SURFACE_GPU_MAP_VEC4}. */
export const SURFACE_GPU_MAP4_VEC4 = 14;
/** vec4f slots of the 4D map's POST-AFFINE-inverse tail: the inverse 4x4
 * rows (4 vec4f) plus the inverse translation (1 vec4f), appended at the
 * struct's end like the 3D tail. */
export const SURFACE_GPU_MAP4_POST_VEC4 = 5;
/** Under an explicit state-bounds pack: one appended lane, the 3D
 * {@link SURFACE_GPU_MAP_STATE_VEC4} one dimension up — except the 4D
 * fit centre is itself four components, so the lane pair carries the
 * centre (xyzw) and the radius (next lane's `.x`). */
export const SURFACE_GPU_MAP4_STATE_VEC4 = 2;
export const SURFACE_GPU_MAP4_STATE_STRIDE_VEC4 =
  SURFACE_GPU_MAP4_VEC4 + SURFACE_GPU_MAP4_STATE_VEC4;
/** Where real light's kernels find the shape as a tree of boxes
 * (`packBlocks`), all zero for a shape that is none. */
export const SURFACE_GPU_BLOCKS_BINDING = 13;
/** Byte size of the ShadeParams uniform (march "unproject" + mode
 * "shade"; layout contract in the module doc). 144 through the fog tint
 * pair, then 160 with `pixelJitter` at 144 — a WGSL uniform struct rounds
 * to its largest member's 16-byte alignment, so the vec2f costs a full
 * stride, leaving a 152..159 pad `envStrength` filled at 152 — then 176
 * with the `bgOffset`/`bgExtent` vec2f pair appended at 160/168, then 208
 * with the `bgCenter`/`bgScale` vec2f pair at 176/184 plus `bgShape` u32 at
 * 192: 192 + 4 = 196, rounded up to the next 16-byte multiple. And now 224
 * with the `balloonTint`/`balloonTintStrength` pair. That 196 tail is where
 * the growth comes from: the 12 bytes it left are unusable by a `vec3f`
 * (AlignOf 16, and 196 % 16 != 0 — the `envStrength` trick of filling a pad
 * in place does not repeat here), so the tint lands at the next 16-aligned
 * offset, 208, with its f32 strength at 220 closing the struct exactly
 * at 224 with no pad at all. Under shade + the pattern gate a fourth
 * vec4f (`patternCalibration`) appends at 224, closing at 240 — see
 * {@link SURFACE_GPU_SHADE_PATTERN_BYTES}. */
export const SURFACE_GPU_SHADE_BYTES = 224;
/** Map slots a `mapsUniform: true` 4D kernel declares (the refuted
 * maps-uniform probe): uniform-address-space arrays need a
 * creation-fixed footprint, so the binding becomes
 * `array<GpuMap4, 24>` and the HOST must bind a buffer of
 * at least `SURFACE_GPU_UNIFORM_MAP_SLOTS * SURFACE_GPU_MAP4_VEC4 * 16`
 * = 3456 bytes (WebGPU validates the full type size at bind-group
 * creation; slots past `params.mapCount` are never read, and WebGPU
 * zero-fills fresh buffers, so a short `packSurfaceGpuMaps4` write into a
 * full-size buffer is complete). The array is the PROBE's own limit, not a
 * wire-wide one: the production storage maps binding is runtime-sized and
 * carries {@link SURFACE_COMPUTE_MAX_MAPS} records, so a mapsUniform
 * pipeline must pack against 24 whatever the compute route admits — the
 * record validations below take the probe's cap whenever `mapsUniform` is
 * set, so a >24 pack into it refuses instead of silently truncating. */
export const SURFACE_GPU_UNIFORM_MAP_SLOTS = 24;
/**
 * The compute route's record cap, BOTH dimensions: the production STORAGE
 * maps wire is runtime-sized (`array<GpuMap>` / `array<GpuMap4>`, one
 * 160-byte 3D / 224-byte 4D stride per record, sized by
 * {@link packSurfaceGpuMaps} / {@link packSurfaceGpuMaps4} from the DE's own
 * record count), so its capacity is a CHOICE — 48, exactly the 48-record
 * constructions the fixed uniform-block tracers refuse (the 4D hyper-Menger
 * presets' `SURFACE4_MAX_MAPS = 24` and the 3D GLSL tracer's
 * `SURFACE_MAX_MAPS = 24`, both surface-material*.ts). surface-eligibility's
 * records/links gates admit 25..48-record systems on the compute route and
 * refuse them without compute ("compute-only past 24"); past this count no
 * tracer carries the system and the gate refuses outright. The
 * maps-uniform probe keeps its fixed 24: its kernel declares
 * `array<GpuMap4, 24>` and cannot address more, so a mapsUniform pipeline
 * packs against {@link SURFACE_GPU_UNIFORM_MAP_SLOTS} whatever this constant
 * says. */
export const SURFACE_COMPUTE_MAX_MAPS = 48;

/** Shade uniform size under the pattern gate (shade mode): the 224-byte
 * layout plus the calibration quartet at the frozen offset 224 (layout
 * contract in the module doc). Only a shade kernel generated with
 * `pattern: true` declares the member, so a patterned session's host binds
 * THIS size to BOTH pipelines of the pair (a march struct ending at 224
 * reading a 240-byte buffer is valid WebGPU). {@link packSurfaceGpuShade}
 * returns this size exactly when its `patternCalibration` argument is
 * present, and the 224-byte buffer byte for byte when it is absent. */
export const SURFACE_GPU_SHADE_PATTERN_BYTES = 240;
/** Optional lighting tail starts after the frozen pattern quartet even
 * when pattern is absent. Existing 224/240-byte packs remain unchanged. */
export const SURFACE_GPU_SHADE_LIGHTING_BYTES =
  SURFACE_GPU_SHADE_PATTERN_BYTES + SURFACE_LIGHTING_LANE_COUNT * 16;

/**
 * The optical transport's ShadeParams member: ONE vec4f — `(replayPass, 0,
 * 0, 0)`, the current replay-pass index the transport dispatch was built
 * with — appended after the pattern quartet (at 240) when both gates are
 * live, at 224 when pattern is absent, and never with the lighting tail
 * (the transport and the cinematic entry both own the hit path, so a
 * kernel that declares one refuses the other at codegen). The member
 * exists only under shade + the optics gate; every kernel predating it
 * packs byte for byte. A shade kernel generated with optics and no
 * pattern is {@link SURFACE_GPU_SHADE_PATTERN_BYTES} (240) bytes — the
 * transport member lands exactly where the calibration quartet would —
 * and with pattern it is this constant (256).
 */
export const SURFACE_GPU_SHADE_OPTICS_BYTES =
  SURFACE_GPU_SHADE_PATTERN_BYTES + 16;

/** The pentagrid floor's gated shade tail: EIGHT vec4f — the 32-float wire
 * `packFloorPentagridUniforms` packs — declared as the shade struct's
 * `floorPentagrid` member ONLY under shade mode + the `floorPattern` gate,
 * APPENDED LAST in the struct's conditional chain (after the pattern
 * calibration, the lighting tail and the optics member), so no earlier
 * member's offset ever moves. The member's own offset is whatever the
 * conditional members before it close at — the packer mirrors the same
 * arithmetic; with none of them live the struct ends at
 * {@link SURFACE_GPU_SHADE_BYTES} + this. */
export const SURFACE_GPU_SHADE_FLOOR_TAIL_BYTES = 8 * 16;

/** Transport-lane runtime work caps (the contract keeps work budgets OUT
 * of material identity — these are the runtime's, not the document's).
 * The distance-estimator boundary query costs an order of magnitude more
 * per path than the qualified fixture's DDA, so the production path caps
 * the per-sample path/interface budget below the oracle's own defaults;
 * a capped sample is unresolved and replays at the next pass's halved
 * theta, and the bench legs measure the real distribution. Never raised
 * to make a failing row green. */
export const SURFACE_GPU_TRANSPORT_MAX_PROCESSED_PATHS = 2048;
export const SURFACE_GPU_TRANSPORT_MAX_INTERFACES = 2048;

/** The closed-solid floor corridor's straight shadow-visibility march
 * step budget (`transportShadowVisibility`, one ray per call — the
 * rear-scene task's corridor fix). The strides step the certified
 * field's |f| on both sides — no stride can overshoot the boundary —
 * so a normal-incidence lobe traversal costs a handful of steps and
 * the budget paces the outside approach plus the grazing tail. 48 is
 * MEASURED, not tuned: the honest march of the grazing TIR control
 * (a unit sphere at x = 0.9, entry cos 0.44) spends 36 steps between
 * its entry and exit bands — the interior strides shrink as |f| near
 * both grazing faces — and the old 24 was sized under the band
 * mis-pairing that zeroed such rays at their ENTRY band, a defect the
 * pairing fix removed. The caps are the runtime's, not the document's
 * — never raised to make a failing row green. */
export const SURFACE_GPU_TRANSPORT_SHADOW_STEPS = 48;

/** Per-ray transport record status codes (transportState[ray*2+1].x, as
 * f32 values of these). PENDING re-traces from scratch at the next
 * replay pass; COMPLETE/RESIDUAL are accepted outcomes (the residual
 * gate is checked host-side per sample); UNRESOLVED and INVALID are
 * final for the frame — an invalid sample is never retried and neither
 * is ever presented as background (the pixel goes black and the frame's
 * counts disclose it). */
export const SURFACE_GPU_TRANSPORT_PENDING = 0;
export const SURFACE_GPU_TRANSPORT_COMPLETE = 1;
export const SURFACE_GPU_TRANSPORT_RESIDUAL = 2;
export const SURFACE_GPU_TRANSPORT_UNRESOLVED = 3;
export const SURFACE_GPU_TRANSPORT_INVALID = 4;
/** The status side-channel's "this ray is not the transport's" code: a
 * HIT whose slot resolves no optics — shadeRays owns the pixel. The host
 * reads it to keep later replay passes from re-paying the skip's
 * hit-info. */
export const SURFACE_GPU_TRANSPORT_SKIPPED = 5;

/** Failure kinds riding the record's second word (the oracle's
 * `DielectricTraceFailureKind`, enumerated for the f32 wire). */
/** Bisection steps of the sphere-inversion glass query's membership-crossed
 * branch (the query's doc): the bracket starts at one march stride and halves
 * each step, locating the crossing to a stride/4096 — far below the crossing
 * scale. Shared with the f64 twin, which imports it. */
export const SURFACE_GPU_TRANSPORT_MEMBERSHIP_BISECT_STEPS = 12;

export const SURFACE_GPU_TRANSPORT_FAILURE_NONE = 0;
export const SURFACE_GPU_TRANSPORT_FAILURE_PROCESSED = 1;
export const SURFACE_GPU_TRANSPORT_FAILURE_INTERFACES = 2;
export const SURFACE_GPU_TRANSPORT_FAILURE_STACK = 3;
export const SURFACE_GPU_TRANSPORT_FAILURE_TRAVERSAL = 4;
export const SURFACE_GPU_TRANSPORT_FAILURE_INSIDE_MISS = 5;

/** The chain dump's ring cap per dispatch slot
 * (opts.transportChainDump): past it the trace keeps walking but stops
 * recording — a cycled chain reports its first events, which is the
 * divergence's window (the cycle's period is a handful of events; 64
 * covers entry plus two periods, and keeps the bench's padded dispatch
 * buffer under ~1 MB). */
export const SURFACE_GPU_TRANSPORT_CHAIN_CAP = 64;
/** The chain record's vec4f count per event: the query state (origin,
 * dir, claim, the full anchor, interfaces, bound), the answer's
 * kind/reason/t/normal + media transition, and the anchor out. */
export const SURFACE_GPU_TRANSPORT_CHAIN_RECORD_VECS = 12;

/** Boundary-query refusal reasons riding the record's third word (the
 * oracle's refusal vocabulary, enumerated). STATE_MISMATCH belongs to the
 * closed-solid backend: the signed field's membership contradicts the
 * caller-carried medium beyond the anchor envelope. */
export const SURFACE_GPU_TRANSPORT_REASON_NONE = 0;
export const SURFACE_GPU_TRANSPORT_REASON_VISIT_CAP = 1;
export const SURFACE_GPU_TRANSPORT_REASON_INVALID_INPUT = 2;
export const SURFACE_GPU_TRANSPORT_REASON_STATE_MISMATCH = 3;

/** Ray-state status codes (the `y` component of a march state vec4).
 * PLANE exists only in `groundPlane: true` kernels: a MISS
 * whose ray crosses the ground plane inside the fade band — the host
 * prices these WITH the hits (they pay the shadow/AO probe evals a hit
 * pays), where plain misses stay one background write. */
export const SURFACE_GPU_RAY_ACTIVE = 0;
export const SURFACE_GPU_RAY_HIT = 1;
export const SURFACE_GPU_RAY_MISS = 2;
export const SURFACE_GPU_RAY_EXHAUSTED = 3;
export const SURFACE_GPU_RAY_PLANE = 4;

/** How many f32 words of frontier state one descent keeps per thread:
 * the oracle's 14 scratch arrays (6 current-frontier + 8 next-level). */
export const SURFACE_GPU_FRONTIER_ARRAYS = 14;
