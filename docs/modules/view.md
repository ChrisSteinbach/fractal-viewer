# `src/view/` — where a scene is seen from

The camera and the turn in 4D.

- `surface-focus.ts` — the arithmetic of it (pure, tested): the place that a
  distance or a clicked pixel stands for, and how far off it is. A picture in the
  ordinary light keeps depth in 127 steps to a radius and no further than one, so
  `depthInOrdinaryLight` draws the clicked pixel again with the focus moved on
  until the thing is in reach.
- `orbit.ts` — spherical orbit-camera math (pure, tested). `CameraPose.roll`
  (optional, `(−π, π]`, absent = upright and never written for 0) turns the
  view about its line of sight through `cameraUpVector` → Three's
  `camera.up`; only an imported flam3 genome authors one
  (`docs/flame-interop.md` "Camera"). Drags are un-rolled before orbiting.
  A restored pose or directed pose glide uses `squareFramingFov` in portrait.
  The saved vertical half-angle becomes the horizontal half-angle on a tall
  screen. Orbit, zoom and persistence keep the canonical lens. An automatic
  fit or chase already uses the viewport aspect and ends saved framing.
- `camera-tween.ts` — three mutually exclusive camera motions (pure, tested,
  injected clock): smoothstep GLIDE (auto-frame on load; also eases roll
  back to upright, the one exit from a rolled view), exponential CHASE
  (follow morphing bounds; leaves roll alone), directed POSE GLIDE to a saved
  `CameraPose` (moves theta/phi/roll, nearest-turn). All honor reduced
  motion.
- `framing-bounds.ts` — trimmed-quantile bounds (`frameBounds`/`frameRadius`)
  and the 4D tumble `pivot`, computed worker-side so nonlinear outliers
  neither inflate fits nor drag the pivot out of the shape. Raw `bounds`
  still used where every point matters (color normalization, culling), and
  its midpoint (`center`) stays the zero of the 4D signed-w signal, so the
  pivot never moves a slice. Surface's slice has the same zero: it marches
  about the 4D origin, so `four-d-view.ts`'s `sliceMiddle` hands it that
  midpoint. Before, one slider position cut Surface elsewhere on any shape
  off the origin: on the Pentatope Gasket at the identity rotor, by 0.6 of
  the slider's half-range, with nothing drawn below -0.4. Samples are read at a moving position inside
  each stride, never every k-th point: a large Mandelbox map alternates sides
  per step and an even stride sees only one. Pure, tested.
- `four-d-view.ts` — the session-owned live 4D view container. `FourDPose`
  snapshots rotor + slice as Saved-view framing; auto-motion on/off is a
  browser preference and speed is session-only. During non-flat Flame/Solid,
  manual endpoints are sent to the active worker once on release or after the
  interaction quiet period; automatic tumble stays parked. `FourDTween` is
  the directed pose glide (rotor slerp + slice lerp). `sliceMiddle` keeps the
  middle in use while a new cloud agrees with it to within sampling noise:
  every cloud samples its shape anew, and an Undo would move Surface's cut.
- `rotor4.ts` — SO(4) rotation as renormalizable unit-quaternion pair
  (`RotorPair`); `slerpRotorPair` + `normalizeRotorPair`.
