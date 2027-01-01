# `src/glass/` — the renderer that grows glass on the shape

The skin and the light of rounded glass, on the processor and on the graphics card.

- `glass.ts` — the rounded skin, one definition for 3D and 4D and the oracle
  for `glass-gpu.ts`. `docs/rounded-glass.md` has the method and figures.
  `glassFit` sizes a system ONCE PER EDIT in its own frame: never refit it per
  frame, or the glass swells as it turns. `radius` scales the recipe, `extent`
  is how far out a point gets glass; both move continuously with the cloud.
  Points past the extent are dropped, not clipped, so the skin stays closed.
  EVERY POINT OFFERS A COST TO ITS EIGHT NEAREST CELLS. One point kept per
  cell shimmers in a 4D turn, and more points do not cure it. The distance
  from the slice enters as `dw²`, measured under the bare rotor.
  `glassMeasure` returns the fit with the Height and Radius ramps from the
  same cloud, in the object's frame (Points' definitions: raw Y; radius
  from the origin in 3D, from the 4D bounding-box center in 4D). A ramp
  label is a 256-entry table index in the map-number bits.
- `glass-core.ts` — the Sealed inclusion in both dimensions. Lattice sites
  retain the maximum of the spatial footprint weighted by distance to the
  slice, packed as eight four-bit values per word. A settled close-up places
  finer cells around visible points and retains a whole-object grid for
  refracted rays. The scalar sampler, crossing and matte shading are the
  oracle for the same WGSL operations. See `docs/rounded-glass.md`.
- `glass-formula.ts` — smooth formula offers in the same fixed-point field
  as point offers. Escape-time 4D samples a fixed object-space lattice
  and projects the columns crossing the live slice band. Other families
  sample the slice directly. CPU and WGSL share the costs and bounds.
  Sealed uses the native formula for the first inclusion hit; a trap that
  only colors the skin is left out of that kernel. The 4D
  escape and sphairahedron families filter secondary normals. See
  `docs/rounded-glass.md` for shimmer and fill costs.
- `glass-optics.ts` — the light's reference: camera, cubic crossing and
  normal, Beer, Fresnel split, floor light, `traceGlass`. Index and Fresnel
  come from `surface-dielectric.ts`. `GLASS_STUDIO` is the approved floor; its
  glow belongs to the look. A room without `light` and `fog` is the studio;
  with them it is lit and fogged by Surface's formula, and a camera with a
  `lens` blurs what is not at its focus (`glassCameraRay`). `glassPlace` is the
  place that a camera's ray shows, for the click that picks the focus. Reads the
  grid by an explicit 64-tap spline, on purpose not the eight hardware reads of
  the WGSL.
- `glass-gpu.ts` — WGSL mirrors. The point kernels are DERIVED from Flame's by
  replacing the deposit, with Flame's own text untouched, and throw when the
  text they replace is missing. The grid has its own uniform
  (576 bytes). All original offsets retain their layout. The appended
  lanes carry floor albedo, camera shift, the backdrop-image flag and the
  shared pentagrid wire, then the Sealed core at byte 432, then the point
  color (center, offset, scale, mode, the trap's decay) at byte 464 and
  the orbit window's length at byte 496, then from byte 500 the room's
  ambient light, the lens and its focus, the floor's tint, the fog and the
  light map's axis and stretch. Mode 0 keeps the map number, so
  an absent source deposits exactly as before; 1 and 2 are Height and
  Radius, 3 to 5 the orbit trap, rings and sheets. The orbit sources hook
  each chaos-game step, before `pos = np`, into a private window of up to
  `GLASS_ORBIT_STEPS_MAX` steps and read each map's trap value from
  binding 11. The frame number `GLASS_PLACE` asks the trace for a pixel's place
  instead of its light. Flame and Surface buffers retain their own layouts.
  Pinned by `npm run bench:gpu -- --glass-only`.
- `glass.ts` owns the intrinsic fit, projection, cost offers,
  and the separable minimum and blur passes.
  `glass-optics.ts` traces the rounded field and studio, with a hook for
  the sharp core. `glass-core.ts` mirrors the occupancy and tracing
  oracles in WGSL. `glass-formula.ts` uses Surface estimators to seed
  the same field and trace sharp formula cores. `glass-gpu.ts` shares
  the Flame orbit kernels, replaces the deposit and mirrors the field
  and transport. See `docs/rounded-glass.md` for units and gates.
- `glass-compute.ts` owns the rounded Glass device, field rebuilds, preview
  quality and capture bands. Shape and lighting have independent cache keys.
  GPU destruction drains pending submissions. `glass-source.ts` resolves
  point and formula subjects and builds the exact same 4D view for the
  source oracle and the GPU packer. See `docs/rounded-glass.md`.
- `glass-device.ts` — one Glass session's device, its named buffers and
  textures and compiled pipelines. It runs one job at a time and defers
  `device.destroy()` until that job unwinds. The job's drain fence, dispatch
  fences and staging readback use the shared `gpuDone` wait.
- `glass-compute.ts` — the rounded-glass engine's passes
  (`docs/rounded-glass.md`), over a `GlassDevice`.
  `GlassCompute` keeps skin, floor light and picture under separate keys, so a
  camera move reuses the skin outside a settled Sealed close-up. The
  focused inclusion's descriptor participates in the shape key. Strips
  follow the measured pace, and
  `SUBMISSION_PIXELS` applies last (`glassStripRows`).
  The 4D escape fill clears the atomic grid and dispatches bounded
  groups of lattice columns. The trace pipeline key distinguishes
  secondary normal footprints. A finished picture can go on to more samples
  (`resume`) and is shown on its way (`refined`); `placeAt` tells which place a
  pixel shows, by the same trace kernel. A trap with a mesh shape brings its
  baked distances (`meshView`), in one texture until another shape is chosen.
- `glass-schedule.ts` — which picture rounded Glass draws next, a quick one or the
  finished one, and how coarse the next quick one is. Pure and tested. `glass-session.ts`
  asks it every frame. Exact glass has Surface's `render-tier.ts`.
