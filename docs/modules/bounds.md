# `src/bounds/` — how strongly the maps shrink

Also the ball that every point stays in.

- `bulb-system.ts` — whether a system is a Mandelbulb at all
  (`analyzeBulbSystem`): one map that is a pure triplex power, with the reason
  when it is not. It stands apart from the estimator because the
  mutations and the scene's description ask it and estimate nothing.
- `balloon-ball.ts` — THE ONE BALLOON SPHERE. Points, Flame and Solid
  invert through Surface's own ball (`surfaceBalloonBall`: `balloonBall` /
  `balloonBall4` of the prepared system), never through the
  landed cloud's bounding sphere. An echo's shape IS its inversion centre:
  three.js's sphere is centred on the bounding BOX, which on the Sierpinski
  tetrahedron lies 0.09 from the set where the true centre lies 0.44 from
  it, so at 1.6× the two echoes reached about 120 and 18 units. A system
  with no estimator (or a live depth lift, which Surface ignores) gets the
  same padded fit-or-origin rule read off the landed cloud
  (`cloudBalloonBall`), so crossing the eligibility line does not jump the
  echo to another convention. A 4D ball is centred on the 4D ORIGIN, which
  the renderers that tumble about the cloud's pivot display at
  `project4.ts`'s `projectedOrigin4`: Points re-poses it per tumble tick,
  the Flame worker per settled view, and each Solid grid reports its own.
  Asking `prepareSurface` instead of building the estimator leaves out the
  native-pattern pilot, which is nearly all of a build's cost (about 175 ms on
  hyperkifs), and the estimator itself. Solid's centre-density refusal
  reads this centre too, so it can admit or refuse a system the box centre
  answered the other way.
- `surface-de-state.ts`, `surface-de-transforms.ts`, `surface-de-bounds.ts`,
  `surface-de-inverses.ts`, `surface-de-prepare.ts`, `surface-de-build.ts`,
  `surface-de-query.ts` — the parts of `surface-de.ts`. State: the prepared descriptor, the fold radii and the
  constants the 4D twin imports. Transforms: singular values, fold and
  variation classification and the whole-system refusals. Bounds: probe
  windows, fitted and origin balls, the analytic closure, component frames,
  schedule depth bounds and the enclosure. Inverses: recursive, schedule and
  emitter records, chaos masks and the final lens. Prepare: eligibility and
  `prepareSurface`, together because a swirl lens's eligibility measures the raw
  system. Up to here nothing knows the estimator, so Points, Flame, Solid and
  Glass ask it for the ball (`balloon-ball.ts`, the two tiling sessions,
  `glassOrbitFrame`). Build: `buildSurfaceDE`, the prepared system and the
  calibration of the patterns that follow its orbit, which takes the descent;
  `patternless` leaves that out. Query: the rules every descent asks. The 4D twins carry the
  same names with `-4d`, import what has one definition in both dimensions,
  and keep the 4D arithmetic and its reduction order.
