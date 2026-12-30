# `.flame` interop

How Fractal Explorer's scene vocabulary maps onto the flam3/Apophysis `.flame` XML
format, and exactly where the mapping is lossy. Implemented by
`src/app/flame-file-import.ts` (`decodeFlameFile`) and
`src/app/flame-file-export.ts` (`encodeFlameFile`), with what both use in the
`flame-file-*.ts` modules beside them, reachable through the same panel buttons and drag-drop as the JSON scene files.

## Why the mapping is mostly exact

Five facts line the two vocabularies up better than they first appear:

1. **The affine group matches.** A flame xform's `coefs="a b c d e f"` is an
   arbitrary 2D affine map (`x' = a·x + c·y + e`, `y' = b·x + d·y + f` —
   column order, like an SVG matrix). Our `Transform` is
   `M = R·diag(scale)·U` — rotation, per-axis scale, and a unit
   upper-triangular shear — which parameterizes the _full_ affine group. So
   any coefs matrix imports exactly by QR decomposition:

   ```
   θ  = atan2(b, a)            rotation  [0, 0, θ]
   sx = |(a, b)|               scale     [sx, sy, 0]
   sy = det / sx
   k  = (a·c + b·d) / sx²      shear     [k, 0, 0]
   ```

   (Degenerate first column: θ comes from the second column instead, which
   spans those rank-deficient matrices exactly.) Round-trip error is only
   `persist.ts`'s 4-decimal rounding.

2. **The variations match by name — for ninety-nine of them, every one
   flam3 3.1.1 defines.** Ninety-nine of
   our `VARIATION_TYPES` — linear, sinusoidal, spherical, swirl, horseshoe,
   polar, handkerchief, heart, disc, spiral, bubble, julia, and the parametric
   julian, juliascope, curl, plus bipolar, diamond, ex, pdj and rings, plus
   batch 1's fisheye, waves, gaussian_blur, rectangles, blur and cylinder,
   plus batch 2's hyperbolic, rings2, eyefish, radial_blur, perspective and
   exponential, plus batch 3's noise, super_shape, fan, power, bent and
   cross, plus batch 5's cosine, popcorn, parabola, waves2, disc2, secant2
   and arch, plus batch 4's flower, blob, pre_blur, ngon, fan2 and pie,
   plus batch 6's rays, tangent, blade, conic, split, twintrian, bent2 and
   wedge_sph, plus batch 7's complex functions exp, log, sin, cos, tan,
   sec, csc, cot, sinh, cosh, tanh, sech, csch and coth, plus batch 8's
   square, boarders, butterfly, edisc, elliptic, foci, loonie, polar2 and
   scry, plus batch 9's cell, escher, modulus, splits, stripes, whorl and
   flux, plus batch 10's cpow, curve, lazysusan, oscilloscope, popcorn2,
   separation, wedge, wedge_julia, auger and mobius — are flam3's
   variation _attribute names_, with the same formulas at nonsingular `z = 0`
   points (`variations.ts` lifts the radial ones through the 3D radius, which
   equals the planar radius at `z = 0`, and carries `z` through the angular
   ones). Thirty-nine parameter-bearing ones carry flam3's own parameters through their own
   attribute names (`julian_power`, `julian_dist`, `juliascope_power`,
   `juliascope_dist`, `curl_c1`, `curl_c2`, `bipolar_shift`,
   `pdj_a`/`pdj_b`/`pdj_c`/`pdj_d`, `rectangles_x`/`rectangles_y`,
   `rings2_val`, `radial_blur_angle`, `perspective_angle`/
   `perspective_dist`, super_shape's six `super_shape_rnd`/`_m`/`_n1`/
   `_n2`/`_n3`/`_holes`, `parabola_height`/`_width`, the four
   `waves2_scalex`/`_scaley`/`_freqx`/`_freqy`, `disc2_rot`/`_twist`,
   `flower_petals`/`_holes`, `blob_low`/`_high`/`_waves`, `ngon_sides`/
   `_power`/`_corners`/`_circle`, `fan2_x`/`_y`, `pie_slices`/
   `_rotation`/`_thickness`, `conic_eccentricity`/`_holes`, `split_xsize`/
   `_ysize`, `bent2_x`/`_y`, and `wedge_sph_angle`/`_hole`/`_count`/
   `_swirl`)
   — see the import/export notes below. flam3 precalcs
   four of them (radial_blur's spin/zoom = sin/cos of `angle·π/2`,
   perspective's `vsin`/`vfcos`, super_shape's `m/4` and `-1/n1`, disc2's
   `timespi`/`sinadd`/`cosadd`);
   `variations.ts`'s resolvers run those precalcs, so the document stores
   only flam3's raw attribute values. flam3's parser clamps
   `super_shape_rnd` to [0, 1]; the resolver applies the same clamp. Legacy `rings` is coupled to the xform's
   pre-affine x translation exactly as flam3 is, and `waves` to its y column
   and both translations (flam3's `c[1][0]`, `c[1][1]`, `c[2][0]`,
   `c[2][1]`), `fan` to both translations (`c[2][0]` sets its sector
   width, `c[2][1]` its phase), and `popcorn` to both translations as its
   two amplitudes; none has a separate parameter attribute. `fisheye` is ported
   as flam3 has it — output written `(y, x)`, swapped relative to its own
   comment and to `eyefish` — and `gaussian_blur`/`blur` draw from the orbit's
   own RNG (five and two draws), so their GPU bench rows compare density,
   never points. `radial_blur` is the one entry whose contribution is not
   proportional to its weight — flam3 scales its pseudo-gaussian (four
   draws) by the weight and adds the result unscaled — so its composed
   closure is bound to its own weight, and the WGSL lane reads it too.
   `rings2` keeps flam3's x86 `(int)` overflow: at the default
   `rings2_val = 0` the cast of `(r+dx)/(2dx)` is out of range and reads
   INT_MIN, which is what flam3 actually draws. `noise` draws twice (angle,
   then radius) and `super_shape` once — even at `super_shape_rnd = 0`,
   exactly as flam3 does. `fan` uses flam3's swapped `atan2(x, y)` and C's
   `fmod` sign (the dividend's). `secant2` and `arch` are flam3's two
   self-declared "non-standard" users of the weight: it sits inside the
   cosine (`cos(w·r)`) and the drawn angle (`U·w·π`), so each composed
   closure is bound to its own weight, as radial_blur's is. `parabola`
   draws twice (height's first) and `arch` once. `pre_blur` is not a summed
   term at all: flam3 jitters the affine output by it (five draws) before
   every other variation reads the point, and adds nothing for it — so a
   pre_blur-only xform maps to the origin. The composers lift it out of
   the sum, wherever it is listed, and the GPU carries it as a per-slot
   stage weight rather than a lane. `fan2` and `pie` keep flam3's x86
   `(int)` cast. Batch 6 adds three more "non-standard" weight users —
   `rays` (the weight inside the drawn angle `U·w·π` AND the radius
   `w/(r²+EPS)`), `blade` and `twintrian` (inside the drawn radius
   `U·w·r`) — each bound to its own weight; all three and `conic` draw
   once. `blade` and `twintrian` read `x` in BOTH outputs, and
   `twintrian`'s `log10(sin²)` keeps flam3's `badvalue` replacement (−30)
   where the sine is zero — flam3's quirks, kept. Batch 7's complex
   functions map `x + iy` through the named function, spelled with flam3's
   double-angle denominators; `coth` writes `+sin 2y` where the function
   has `−sin 2y`, so flam3's (and ours) is `coth(x − iy)` — the one name of
   the fourteen that is not its own function, kept. Batch 8 is
   parameterless: `square` draws twice and ignores its input; `boarders`
   draws once, BEFORE its branch, and snaps with C's `rint` (ties to even,
   `rintHalfEven` — `Math.round` would send `2.5` the other way); `loonie`
   (its circle is `r < w`) and `scry` (flam3 never multiplies it by the
   weight, so it is returned over it) are each bound to their own weight.
   `edisc` and `elliptic` clamp their focal radicands and `x/xmax` back into
   range where rounding crosses `xmax ≥ 1` on the focal segment — flam3's
   own value there is NaN by an ulp, not by the formula. `composeVariations` is
   flam3's own semantics: an unnormalized weighted sum that replaces the
   affine point. Imported maps pin `scale.z = 0` and every z field to 0, so
   the orbit lives in the `z = 0` plane and our 3D engine reproduces flam3's
   ordinary planar dynamics exactly. At isolated analytic poles, the project's
   standing totality rule returns a finite extension instead of flam3's
   NaN/Infinity (`bipolar` at `(±1,0)`, `diamond`/`rings`/`hyperbolic`/
   `rings2`/`power`/`super_shape`/`flower`/`blob`/`conic` at the origin, `perspective` on its pole line `y·vsin = dist` —
   the whole plane at flam3's default `dist = 0` — batch 7's `log` at the
   origin and its eight quotients wherever their double-angle denominator
   is exactly 0 (`tan`/`sec` at `(π/2 + kπ, 0)`, `csc`/`cot` at `(kπ, 0)`,
   `tanh`/`sech` at `(0, π/2 + kπ)`, `csch`/`coth` at `(0, kπ)`) — and the
   older `curl` pole, and batch 8's: `boarders` at a lattice point on its
   shear branch (`0/0`), `foci` at `(0, 2kπ)`, `loonie`, `polar2` and `scry`
   at the origin, and `scry` on the circle `r² = −1/(w + EPS)` for a
   negative weight), each planar zero. Overflow far from a pole (`exp`,
   `sinh`, `cosh` past `|t| ≈ 355`, a quotient's `cosh 2t` past `|t| ≈
177`) is not a pole: it escapes and reseeds, as `exponential`'s does. (The other five — `boxfold`, `spherefold`,
   `mandelbox`, `qsquare`, and `bulb` — are ours, not flam3's; see "A
   deliberate deviation" below.)

3. **The lens matches.** flam3's `<finalxform>` is applied at plot time and
   never fed back into the orbit — precisely our `finalTransform`, color
   included. Its `color` / `color_speed` blend the PLOTTED point's palette
   coordinate (`pc = c·(1 − speed) + color·speed`), never the orbit's, so the
   lens recolors without moving the walk (flam3's `apply_xform` on the final
   writes `q`, and the orbit continues from `p`). `chaos-game-prepare.ts`'s
   `resolveFinalColor` is the one definition. Its absent speed is **0, not
   0.5**: a lens that authors none never recolored before the field was read
   and must still render byte for byte. flam3's own absent final speed is
   0.5 (`initialize_xforms`), so import writes 0.5 for a `<finalxform>` that
   carries neither `color_speed` nor `symmetry`; its absent `color` is the
   xform index's parity in flam3 and 0 here. Every one of the 23,059
   finalxforms in the local corpus carries both attributes, so neither
   default is reached in practice. 4,005 genomes (7.2%) recolor through the
   final (2,256 by `color_speed > 0`, 1,749 by legacy `symmetry < 1`). The
   depth lift keys on the orbit's coordinate, so a recoloring lens moves no
   point. Points color by map identity and never read it; Surface's lens is
   not a slot and never reads it either.

4. **The per-xform color matches.** A flame xform's `color` is a
   palette _coordinate_, not an RGB triple: the slot the orbit's color
   coordinate is pulled toward whenever that map is picked, at the map's
   `color_speed` (`c ← c·(1 - speed) + color·speed`). That is exactly
   `Transform.colorIndex` / `Transform.colorSpeed` — same `[0, 1]` range, same
   blend, same "keyed on the base map, so every kaleidoscope copy colors as
   the map it copies" rule (`flame.ts`'s `accumulateFlame`). flam3's older
   spelling of the speed is the deprecated `symmetry` attribute:

   ```
   color_speed = (1 - symmetry) / 2        symmetry = 1 - 2·color_speed
   ```

   The conversion checks out on both landmarks: flam3's default `symmetry="0"`
   is speed `0.5` — `chaos-game-prepare.ts`'s `DEFAULT_COLOR_SPEED`, and the halfway
   blend every flame render hard-coded before the fields existed — and a
   flam3 "symmetry xform" (`symmetry="1"`, which shades without recoloring)
   is speed `0`, our pinned coordinate.

   Both attributes are optional in both directions: an imported xform that
   carries neither leaves the keys absent, so the derived even spread
   (`derivedColorIndex`) and `DEFAULT_COLOR_SPEED` apply and the file renders
   as it always did.

5. **The per-xform opacity matches.** An xform's `opacity` in `[0, 1]` is
   `Transform.opacity`. The map still iterates and still walks the color
   coordinate; only the deposit of each point it plots is weighted. flam3
   does not weight it linearly: `xform_precalc` stores
   `vis_adjusted = adjust_percentage(opacity)` (interpolation.c),
   `10^(−log2(1/opacity))` = `10^log2(opacity)`, as the sample's fourth
   component, and rect.c scales BOTH the bucket's color and its count by it
   (skipping the bucket outright at exactly 0). So 0.5 deposits at 0.1 and
   0.25 at 0.01. `chaos-game-prepare.ts`'s `resolvePlotWeight` is that curve and the
   one definition; the CPU accumulators and both GPU packers resolve through
   it. Keyed on the base map, so every kaleidoscope copy plots as its map.
   Absent is 1 and the deposit is the pre-feature one bit for bit.

   Weight cannot stand in for it. Weight changes how often a map is picked,
   which reshapes the attractor at every scale (weight 0 removes the map:
   Sierpinski minus one map collapses to a segment). Opacity leaves the
   orbit alone: it hides the top-level piece `f_k(A)` while that piece's
   images under the other maps still plot. Authors use opacity 0 for helper
   maps that steer the orbit without showing up. 969 of the 55,288 local
   corpus genomes (1.8%) use an xform opacity below 1: 569 at 0, 436
   fractional (a genome can do both).

   The density renders read it as a deposit weight: Flame and Solid, in 3D
   and 4D, under every color mode. The point cloud has no deposit to weigh,
   so it draws that FRACTION of the map's points instead: point `i` shows
   iff a fixed hash of `i` falls below the weight (`visiblePointIndices`,
   applied by the cloud worker in 3D, 4D and tiled). A hidden helper map's
   points vanish from Points as from Flame, and a half-visible map keeps a
   tenth of its dots. The hash draws no rng, so the orbit and the morph's
   pinned-seed correspondence are untouched.

   Surface descends maps rather than plotting them, so it has no deposit
   either. At opacity 0 an IFS Surface drops the map from the first level of
   its descent (`surface-de-query.ts`'s `surfaceRootHides`), which is the same set
   Flame shows: `f_k(A)` gone, its images under the other maps kept. A
   fractional opacity is the share of what is behind that the piece covers,
   the raw value rather than flam3's curve (`surface-opacity.ts`): 0.5
   covers half there and deposits a tenth here. Routes with no per-map
   descent (escape-time, the Mandelbulb) read none of it.

   A `<finalxform>`'s `opacity` is something else in flam3: the probability
   of applying the lens at all (`flam3_iterate`), with the plotted sample
   keeping the picked xform's visibility. Our lens always applies, so import
   warns on a final opacity below 1 and stores none. 39 of the 23,059
   corpus finalxforms (0.07% of genomes) carry one.

## A deliberate deviation: the fold family isn't flam3's

Fact 2 above has a carve-out. Ninety-nine of our one hundred and four `VARIATION_TYPES` are
flam3's own attribute names; five are ours — the Mandelbox fold family,
`boxfold`/`spherefold`/`mandelbox`, and the two escape-time power
maps, `qsquare` and `bulb`. flam3 and Apophysis have
no plain variation attributes by any of these five names — the fold family's
Mandelbox-adjacent look lives in separately parameterized plugins with
different names and different formulas, not a drop-in match, and
`qsquare`/`bulb` have no flam3 analogue at all — so there was no existing
name being claimed or collided with when any of the five was added.

Two consequences follow, both accepted on purpose rather than discovered
after the fact:

- **Export.** A scene using one of the five writes a
  `boxfold`/`spherefold`/`mandelbox`/`qsquare`/`bulb` attribute no other
  flam3/Apophysis tool defines — the shape degrades there exactly as any
  unrecognized variation would. Our own importer round-trips it exactly,
  because it's reading its own name back.
- **Import.** A foreign `.flame` file that happens to carry an attribute
  literally named one of the five — essentially never from a genuine
  flam3/Apophysis export, conceivably from a hand-edited file or another
  tool's own extension — is read as our variation, not flagged as
  unsupported. It no longer contributes to the aggregated
  unknown-variations warning, because the name-matching import path can't
  tell it apart from a real one.
- **Custom radii.** A fold variation's `minRadius`/`fixedRadius`/
  `boxLimit` have no flam3 attribute to live in — flam3's per-variation
  parameters exist only where a variation/plugin defines them (the
  parameter-bearing families' attributes below), and no fold-shaped plugin's
  parameter names match ours. Export therefore always writes the bare
  `type="weight"` attribute,
  regardless of the document's lengths, and warns whenever they would render
  differently than what a `.flame` reader (ours re-importing included) sees:
  absent lengths, or lengths present but numerically equal to the classic
  Mandelbox values, export silently, since nothing about the shape changes;
  anything else warns, because the exported file always reads back at the
  classic lengths. Import has nothing to recover — there is nowhere in the
  XML the value could have come from, so a re-imported fold variation is
  always unparameterized. (`qsquare`/`bulb` carry no per-variation
  parameters of their own — this bullet is fold-only, unlike the two above.
  The parameter-bearing flam3 variations DO carry parameters, and theirs
  round-trip losslessly through flam3's own attributes — see the import and
  export notes below.)

`VARIATION_NAMES` (the set `decodeFlameFile`/`encodeFlameFile` match against)
stays mechanically derived from `VARIATION_TYPES` — one array, not a
flam3-only subset — by design: special-casing the fold family out of
import/export would trade away our own round-trip fidelity for strict
flam3-name purity, and round-tripping our own exports exactly was judged the
more valuable property to protect.

## Import (`.flame` → scene)

| flame                                                       | explorer                                                                                                                                  |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `coefs`                                                     | QR → position/rotation/scale/shear (exact)                                                                                                |
| pure `linear="w"` blend                                     | folded into the affine (`w·A`, `w·t`), list omitted (exact)                                                                               |
| known variation attrs                                       | `variations: [{type, weight}]` by name (exact)                                                                                            |
| `julian_power`/`julian_dist` beside `julian`                | `julianPower`/`julianDist` on the matched entry (exact; absent ⇒ classic)                                                                 |
| `juliascope_power`/`juliascope_dist` beside `juliascope`    | `juliascopePower`/`juliascopeDist` on the matched entry (exact; absent ⇒ classic)                                                         |
| `curl_c1`/`curl_c2` beside `curl`                           | `curlC1`/`curlC2` on the matched entry (exact; absent ⇒ classic)                                                                          |
| `bipolar_shift` beside `bipolar`                            | `bipolarShift` on the matched entry (exact; absent ⇒ 0)                                                                                   |
| `pdj_a`/`pdj_b`/`pdj_c`/`pdj_d` beside `pdj`                | `pdjA`/`pdjB`/`pdjC`/`pdjD` on the matched entry (exact; absent ⇒ 0)                                                                      |
| `rings`                                                     | legacy rings warp; its radius bands read the imported `coefs` x translation live (finite extension at the origin)                         |
| `rectangles_x`/`rectangles_y` beside `rectangles`           | `rectanglesX`/`rectanglesY` on the matched entry (exact; absent ⇒ 1, flam3's default; 0 passes the axis through)                          |
| `waves`                                                     | waves warp; reads the imported `coefs` y column and translation live, as flam3 var15 does                                                 |
| `rings2_val` beside `rings2`                                | `rings2Val` on the matched entry (exact; absent ⇒ 0, flam3's default)                                                                     |
| `radial_blur_angle` beside `radial_blur`                    | `radialBlurAngle` on the matched entry (exact, raw; absent ⇒ 0); spin/zoom precalc'd by the resolver                                      |
| `perspective_angle`/`perspective_dist` beside `perspective` | `perspectiveAngle`/`perspectiveDist` on the matched entry (exact, raw; absent ⇒ 0); vsin/vfcos precalc'd by the resolver                  |
| `super_shape_*` (six) beside `super_shape`                  | `superShapeRnd`/`M`/`N1`/`N2`/`N3`/`Holes` (exact, raw; absent ⇒ flam3's 0/0/1/1/1/0)                                                     |
| `fan`                                                       | fan warp; reads the imported `coefs` translations live, as flam3 var22 does                                                               |
| `parabola_height`/`parabola_width` beside `parabola`        | `parabolaHeight`/`parabolaWidth` on the matched entry (exact; absent ⇒ 0, the zero map)                                                   |
| `waves2_scalex`/`_scaley`/`_freqx`/`_freqy` beside `waves2` | `waves2ScaleX`/`ScaleY`/`FreqX`/`FreqY` (exact; absent ⇒ 0, the identity)                                                                 |
| `disc2_rot`/`disc2_twist` beside `disc2`                    | `disc2Rot`/`disc2Twist` (exact, raw; absent ⇒ 0); timespi/sinadd/cosadd precalc'd by the resolver                                         |
| `popcorn`                                                   | popcorn warp; reads the imported `coefs` translations live, as flam3 var17 does                                                           |
| `flower_*`, `blob_*`, `ngon_*`, `fan2_*`, `pie_*` (batch 4) | their camelCase fields on the matched entry (exact; absent ⇒ flam3's initializer)                                                         |
| `pre_blur`                                                  | a `pre_blur` entry: applied before every other variation, never summed                                                                    |
| `conic_*`, `split_*`, `bent2_*`, `wedge_sph_*` (batch 6)    | their camelCase fields on the matched entry (exact; absent ⇒ flam3's initializer)                                                         |
| `post` on a purely affine map                               | composed into the affine (exact)                                                                                                          |
| `post` on a nonlinear map                                   | `Transform.post` — the map's own post-affine, lifted with the identity z row/column (exact; applied before the symmetry post-rotation)    |
| unknown variations/parameters                               | **ignored + one aggregated warning** naming the attributes                                                                                |
| `weight`                                                    | `Transform.weight`; all-equal weights omitted (uniform)                                                                                   |
| `weight ≤ 0` xform                                          | **skipped + warning**                                                                                                                     |
| `chaos` (xaos)                                              | `Transform.chaos` row: sanitized, pad/truncated to the base xform count, reindexed around any dropped xform — see "Xaos" below            |
| `opacity`                                                   | `Transform.opacity`, clamped to `[0, 1]`; `1` or absent ⇒ key omitted (fact 5)                                                            |
| `opacity` on `<finalxform>` below 1                         | **ignored + warning** (flam3's lens-application probability; ours always applies)                                                         |
| `color`                                                     | `Transform.colorIndex`, clamped to `[0, 1]`; absent ⇒ key omitted                                                                         |
| `color_speed`                                               | `Transform.colorSpeed`, clamped to `[0, 1]`; wins over `symmetry` when both appear                                                        |
| `symmetry` (deprecated)                                     | `Transform.colorSpeed = (1 - symmetry) / 2`, clamped                                                                                      |
| `<finalxform>`                                              | `finalTransform` (same rules; its weight ignored)                                                                                         |
| palette (`<palette>` hex block or `<color>` entries)        | preserved at full entry count as a `RampPalette` (`customPalette.kind = "ramp"`); `flame.paletteId` and `rampPaletteId` become `"custom"` |
| `brightness` / `gamma` / `vibrancy`                         | `flame.exposure = (κ·brightness)^(1/gamma)`, κ from `size`/`scale` (see "Brightness" below) / `gamma` / `vibrancy`, clamped to our ranges |
| `supersample`/`oversample`, `estimator_*`                   | the matching `FlameParams` fields, clamped                                                                                                |
| `size`/`center`/`scale`/`zoom`/`rotate`                     | the document's `camera` pose: flam3's own crop, seen from −z with a roll (see "Camera" below); absent `size`/`scale` ⇒ no pose, auto-fit  |

"Known variation attrs" matches any of our one hundred and four `VARIATION_TYPES` by name
— the fold family and the two power maps included, per the deviation above.
A genuine flam3/Apophysis file essentially never carries a
`boxfold`/`spherefold`/`mandelbox`/`qsquare`/`bulb` attribute, but one that
does gets read as our variation rather than flagged as an unsupported
feature.

The parameter-bearing variations' attributes are read by explicit name
beside their own variation's weight, so attribute ORDER never matters (a
`julian_power` listed before its `julian` still lands on the entry). Absent
parameter attributes leave the field absent, which resolves to the classic
value exactly as if the attribute had never been written — flam3's own
absent-means-default convention, resolved through `variations.ts`'s shared
family resolvers. A parameter attribute on an xform WITHOUT its
variation is silently skipped (it is known, so it raises no warning; it has
nothing to attach to). `rings` and `waves` have no such attribute: editing or
morphing the pre-affine changes the ring spacing or wave frequency
immediately, so no duplicate snapshot can go stale.

Everything else about the imported scene (point count, render style, color
mode, …) takes the app's defaults. A file with several `<flame>` elements
imports every one (capped at the collection size); the UI loads a single
flame as the current scene and merges a multi-flame file into the collection.
Electric Sheep's genome servers served several complete `<flame>` roots back
to back with no enclosing `<flames>` element, which XML rejects for having
more than one root; the parser repairs that shape by wrapping the text in
`<flames>` before reading it, so those files import too.

### The palette is preserved whole

Both palette forms — the Apophysis `<palette count format="RGB">` hex block
and flam3's `<color index rgb="…"/>` entries — import as a full-resolution
`RampPalette` (`palette.ts`), NOT an 8-stop point sample. Earlier versions
downsampled every gradient onto the 8-stop `CustomPalette` the gradient
editor authors, which interpolated straight across exactly what makes these
gradients look the way they do: narrow bright bands, hard hue jumps and dark
gaps. The imported ramp rides the scene's usual Custom palette slots
(`snapshot.customPalette` + `paletteId`/`rampPaletteId` → `"custom"`) and
renders through the same 256-wide LUT every renderer already samples, so no
render path changes; entries past `MAX_RAMP_ENTRIES` (4096) truncate without
a warning (a palette is cosmetic), and fewer than two usable entries leaves
the default palette. On the wire the ramp encodes as one concatenated hex
string (see `persist-look.ts`'s `encodePaletteWire`). The ramp is also the
form the panel AUTHORS: the Custom editor (`ramp-editor.ts` over
`palette-ramp.ts`) edits it by operations — seed from a named palette,
paste a hex block or `<color>` list (the same entry parsers import uses),
sample an image path, hue/saturation/brightness/offset, reverse, range fill —
and every operation keeps an imported ramp's entry count and blend. Nothing
converts a ramp back to the old 8-stop gradient. Shape decided with the owner
(2026-12-02) over a free-position stop editor (electricsheep.247.26977 has
65 hard jumps, so about 130 stops) and over keeping the stop editor
alongside: a ramp represents any flam3 palette exactly, and the sampled
palettes behind the flam3 look come from operations, not placed stops.

### palette_mode: step is the classic lookup, linear is a ramp flag

flam3's rect.c reads the color coordinate `c` two ways. **step** takes entry
`floor(256·c)` clamped to 255; **linear** blends that entry toward the next
by the fractional part. Every renderer here looks up the 256-wide LUT by
`min(255, floor(256·c))`, so a 256-entry ramp has always rendered as flam3
**step**, exactly. The local Electric Sheep corpus (generations
242/243/244/247) writes `palette_mode="linear"` on 46,582 genomes and
`"step"` on 1,732; the rest omit it, which flam3 reads as step. Linear is the
common case, so it is now carried: `RampPalette.blend = "linear"`, written
by import for `palette_mode="linear"` and by the editor's Blend control, and
ABSENT for step (absent means classic: every ramp saved before this renders
as it did).

The blend is built INTO the LUT rather than taught to the renderers: bin
`i` holds the exact mean of flam3's linear lookup over that bin's own `c`
interval, which at 256 entries is `(e[i] + e[i+1]) / 2` with bin 255 =
`e[255]` (`palette.ts`'s `buildLinearRampLUT`). A pixel's accumulated color
is linear in the looked-up color, so this matches flam3's accumulation
whenever the samples in a bin spread evenly across it, and it is never
further from flam3 than the nearest-entry value, which is the bin's left
edge, half an entry off. The cost of exactness, a wider LUT through every CPU
loop and both frozen flame slot layouts, buys at most that half-entry
smoothing at a hard jump; not worth paying.

Export writes a 256-entry ramp's entries verbatim (not its LUT, which for a
linear ramp holds bin means) with `palette_mode="linear"` when it carries
the blend, so a linear genome round-trips exactly. Every other palette is
written as its LUT with `palette_mode="step"`, which is how it renders here.

### No bundled palette library

flam3 ships its standard palettes as `flam3-palettes.xml`, and flam3 is
GPL-3.0; this project is ISC, so that data is not bundled. Any palette can be
pasted into the editor, and every imported genome carries its own.

`decodeFlameFile` is a never-throwing trust boundary like `scene-file.ts`'s
`decodeImportFile`: unusable input returns `null` (not a flame file) or drops
individual flames with warnings, and every returned `encoded` string has
already passed `decodeScene` — a returned scene is genuinely loadable.

## Export (scene → `.flame`)

The export writes the system's **XY shadow**:

- Exact for z-flat systems — in particular, anything that was imported from a
  `.flame` round-trips exactly (up to 4-decimal rounding), the one exception
  being a final xform's color speed (see below).
- A genuinely 3D system (any map whose composed affine writes z: `m₂₀`,
  `m₂₁`, or `t_z` nonzero) or 4D system exports its projection with a
  warning. The 2D dynamics is the shadow of the 3D dynamics only when the
  attractor is confined to a z-plane, so expect a different (often still
  pleasing) figure in Apophysis.
- Kaleidoscope copies are baked into explicit xforms, the same way flam3's
  own symmetry macro materializes them: an affine map's copy with NO post
  composes the copy rotation straight into `coefs` (the cheapest exact
  spelling); a nonlinear map keeps its base `coefs` and carries the
  rotation as `post` (our copy rotation applies to the variation _output_,
  which is exactly flam3's `post` slot). Whenever a map carries its own
  post-affine — imported from a nonlinear xform's `post=` — the affine
  shortcut is OFF (a post in the way would flip the composition order) and
  the one `post=` slot carries the COMPOSED stage `Rot_k ∘ P`: the copy
  rotation OUTER, matching the engine ordering (affine → variation sum →
  post → copy rotation). flam3 has one `post=` slot, so the two must ride
  it together; the affine-only import folds it back out exactly, so the
  round trip stays exact. A z-axis kaleidoscope of a z-flat system
  therefore exports exactly; x/y-axis kaleidoscopes flatten with a
  warning. A `finalxform` carries its lens's own post the same way (no
  copy rotation — symmetry never rotates the lens).
- `chaos` rows export when the system carries any non-trivial one
  (`systemHasChaos`) — see "Xaos" below for the write gate, the
  kaleidoscope-copy expansion, and the final-transform exclusion.
- `finalTransform` → `<finalxform>`; variations pass through by name (merged
  by type — XML attributes must be unique); weights pass through as-is.
  The parameter-bearing variations additionally write their RESOLVED
  parameters beside the weight (`julian_power="3" julian_dist="1"`,
  `curl_c1="0.5" curl_c2="0"`, `bipolar_shift="0.25"`,
  `pdj_a="1" pdj_b="2" pdj_c="3" pdj_d="4"`, `rectangles_x="0.5"`,
  `rings2_val="0.6"`, `radial_blur_angle="0.5"`,
  `perspective_angle="0.3" perspective_dist="2.2"`,
  `super_shape_m="6" super_shape_n1="2"`, `waves2_freqy="20"`,
  `disc2_twist="0.4"`, `ngon_corners="1.5"`, `pie_rotation="1"`,
  `wedge_sph_angle="0.7"` — the raw values, never
  the precalcs) whenever they are anything but the classic
  defaults — resolved, so an out-of-domain authored value exports in the
  form the render actually uses and re-imports to the same shape. Lossless:
  no export-loss warning is needed, unlike the fold radii below. A
  classic-parameterized entry writes the bare weight only, matching flam3's
  own absent-means-default convention.
- Per-xform colors are written **resolved**: a map's authored
  `colorIndex`/`colorSpeed`, else the same fallbacks the render resolves
  through — `derivedColorIndex`'s even spread `i / (n - 1)` (`0.5` for a lone
  map) and `DEFAULT_COLOR_SPEED`. The file therefore states what we draw
  rather than what we store, and re-importing an export reproduces the same
  colors as explicit values. Each baked kaleidoscope copy carries its **base**
  map's color, matching the render's `idx % baseTransformCount` rule.
- The speed is written in **both** spellings — `color_speed="s"` and
  `symmetry="1 - 2·s"`, which is flam3's own legacy-format formula (see
  "Verified conventions"). flam3 writes one or the other depending on target
  version; writing both is the superset that satisfies either reader
  generation (flam3 and Fractorium read `color_speed`; older Apophysis builds
  only knew `symmetry`). They agree by construction, so no reader can be
  misled by preferring either, and flam3's document-ordered parser lands on
  the same value whichever it sees last. Its one side effect lines up: that
  parser also derives `animate` from `symmetry`, so a `color_speed="0"` map
  writes `symmetry="1"` and is left out of rotational animation — exactly as
  a flam3 symmetry xform should be.
- A map's `opacity` is written when it is below 1, onto every baked
  kaleidoscope copy of the map; flam3 reads an absent one as 1.
- `<finalxform>` is written with its RESOLVED color pair
  (`resolveFinalColor`): an authored speed as is, an absent one as
  `color_speed="0"`. Leaving the attribute off would let flam3 read its own
  default 0.5 and pull every plotted point halfway toward the slot.
- The 256-entry palette block is the scene's resolved gradient palette
  (`resolvePalette` → `buildPaletteLUT`), or the per-transform hues laid out
  as equal blocks for the `"legacy"` palette.
- The header frames the image the camera SHOWS whenever flam3 can show it —
  a straight-on view of the `z = 0` plane from −z, which is every imported
  genome's pose (see "Camera" below): `center`, `scale`, `rotate` and a
  `size` of the canvas's aspect with its longer side 1024. Any other view
  (oblique, or from the front, which flam3 could only draw mirrored)
  re-fits from a short seeded chaos probe's trimmed 2D bounds into a
  1024×1024 frame, with a note. The tone-map maps back:
  `brightness = exposure^gamma / κ` (κ from the exported frame's own
  `size`/`scale`, so flam3 renders the file at our brightness and a
  re-import recovers the exposure exactly), `gamma`, `vibrancy`,
  `supersample`, `estimator_*`.

## Camera

flam3's camera is a 2D crop: rect.c (3.1.1) rotates each plotted point about
`center` by `R(rotate)` (`rot = [[cos, −sin], [sin, cos]]`), and lays it into
a `size` image at `ppu = scale · 2^zoom` pixels per unit with image rows
running DOWN in world y:

```
NDC = diag(2·ppu/W, −2·ppu/H) · R(rotate) · (p − center)
```

That form, built into our projection matrix, reproduced flam3-render's
framing of electricsheep.247.26977 pixel for pixel (2026-11-30), and it is
the camera `scripts/flame-brightness.harness.ts` calibrates κ on.

THE MAPPING (`flam3CameraPose` / `flam3CameraFromPose`,
`flame-file-framing.ts`).
The `diag(1, −1)` makes flam3's image a mirror of a front view, and no proper
camera mirrors. A camera looking from BEHIND the plane (orbit `theta = π`,
`phi = π/2`) sees `diag(−1, 1)·(p − c)`, and
`diag(1, −1)·R(θ) = R(π − θ)·diag(−1, 1)`, so the crop is exactly that
camera rolled by `roll = θ − π` about its line of sight. Target = `center`
on `z = 0`. Distance: the frame's world height `H/ppu` fills the vertical
field of view, so a canvas of the genome's own aspect shows flam3's crop to
the pixel. A wider canvas shows more beside it and a narrower one crops the
sides: the vertical scale is what is kept. A frame closer than the orbit's
minimum radius narrows the lens (continuous zoom) instead, keeping the crop
exact. Pinned by `flame-file.test.ts`, which projects points through both
cameras and compares NDC.

DECISION: THE FRAMING LIVES IN THE DOCUMENT, not only in the initial view.
The scene document already carries a camera: the
optional `camera` field (`CameraPose`) that every saved / shared / collection
document writes and undo snapshots never do. So an imported genome's pose is
written there, and a multi-flame batch's collection entries keep their
framing. "The scene document is not the browser's" is untouched: the pose was
always document state, and per-browser preferences still never ride it. The
pose gained ONE optional field, `roll` (radians, `(−π, π]`). Absent means
upright and is never written for 0, so every pre-existing document keeps its
bytes. No gesture changes the roll. Orbit drags are turned back into the
unrolled axes so they still follow the finger. Pose glides interpolate roll
by the nearest turn. A FIT GLIDE (a whole-system landing, Reset view) eases it
back to upright: that is the way out of a rotated import. The roll rides
Three's `camera.up` through `lookAt`, so every renderer that reads the
camera's matrices sees it without per-path work.

Rejected: baking `rotate` (and the mirror) into a synthetic final transform.
It needs no camera change, but it rewrites the SUBJECT to express a VIEW. The
panel would show a lens the author never wrote, a reflection would enter the
3D cloud, and export would have to undo it.

FALLBACK. No usable `size`/`scale` (or a `center` past the document's camera
bound): no pose, so the load auto-fits the attractor exactly as before.
`center`, `rotate` and `zoom` default as flam3's parser does (0 0, 0, 0).

4D. An imported genome is z- and w-flat, so it lands in the 3D view
(`viewIs4D` is false) and the pose above is the whole framing. A later edit
that gives it w content opens the 4D view on the identity rotor, which
projects xyz unchanged, so the same orbit pose frames the same crop. No 4D
twin is owed: the mapping is a camera pose shared by both views, not a
per-dimension kernel.

## Brightness

flam3 puts `brightness` INSIDE its gamma curve; our `exposure` multiplies
AFTER ours. From `rect.c`:

```
k1    = contrast · brightness · PREFILTER_WHITE · 268/256
k2    = 1 / (contrast · area · WHITE_LEVEL · sample_density)   (one batch)
alpha = (k1 · log(1 + c[3]·k2) / PREFILTER_WHITE) ^ (1/gamma)
```

against `tonemapFlame`'s `exposure · (log1p(h/mean) / log1p(32)) ^ (1/gamma)`.
Equal pixels need `exposure^gamma = κ · brightness`, so the importer writes
`exposure = (κ · brightness)^(1/gamma)` and the exporter inverts it at the
exported frame. The old linear `brightness / 4` ignored gamma and overexposed
every hot genome: electricsheep.247.26977 (brightness 15, gamma 3.5) imported
×3.75 and washed to yellow-white under per-channel clipping.

κ is the ratio of the two log-density anchors. flam3's `k2` normalizes per
WORLD-UNIT area of its frame (`area = W·H/ppu²`, `ppu = scale·2^zoom`); ours
normalizes on the mean deposited density of the frame on screen, which since
the camera import IS flam3's frame (the one the calibration below was
measured on). So κ falls with the genome's frame area. The importer uses `κ = FLAM3_BRIGHTNESS_AREA_GAIN / area`
(`flame-file-framing.ts`), falling back to `FLAM3_BRIGHTNESS_KAPPA_FALLBACK` when
`size` or `scale` is missing or unusable (e.g. `scale="nan"`).

CALIBRATION (2026-11-30, `scripts/flame-brightness.harness.ts`, flam3-render
3.1.1 from the distro, Electric Sheep generation 247 corpus, 20 clean
genomes from a seeded shuffle, 15 bright enough to fit). Both sides render
320×180 at 40 samples/px on flam3's own camera (center, scale, rotate built
into our projection), with density estimation and supersampling off on both
sides, flam3's `highlight_power` forced to -1 (plain clip, like ours) and its
`gamma_threshold` set to ours. Per genome and per cell of a brightness
{1, 4, 15, 40} × gamma {2, 3.5, 5} grid, the best exposure E* minimizes the
L1 distance between the two images' sorted luminance. Findings:

- THE FORM HOLDS. Within a genome, implied κ = E*^gamma / brightness stays
  within about ±15% of its median across the grid (e.g. 0.85–1.06,
  0.15–0.20), straying only at brightness 1 with gamma 5, where flam3's
  linear-threshold blend near zero density differs from ours. A linear
  post-gamma exposure would instead need κ to drift with brightness.
- κ IS PER-GENOME, AND AREA EXPLAINS MOST OF IT. Across genomes κ spread
  58× (0.033–1.94); κ·area spread about 5× (1.4–7.0) bar one outlier at
  0.28. Median κ·area 2.31 (the shipped gain); median κ 0.44 (the fallback).
  The median κ error is ×1.6 with the area model and ×2.3 with a constant κ;
  at gamma 4 that is a ~13% vs ~23% exposure error.
- ERROR. Median quantile L1 over 180 cells (0–255 luminance): 2.30 at the
  per-cell best exposure, 18.83 at the old `brightness / 4`, 5.00 at the
  shipped mapping.
- 26977 itself (its waves2 swapped for linear on both sides so it imports
  clean): κ·area 2.00 — the area model predicts it within 15%, where the
  constant fallback would be 5× off. At brightness 15, gamma 3.5 its best
  tone-curve exposure is 2.75; the shipped mapping imports it at 2.68 (old:
  3.75).

DENSITY ESTIMATION WAS A SEPARATE RESIDUAL, and the calibration above was
measured with it off for that reason: with DE on, our render was visibly
hazier than flam3's on the same camera, and the haze biased the first
brightness fit badly (some genomes' κ dropped 5–10×; an earlier spot
measurement on 26977 that matched at exposure ~1.8 was taken with DE on).
The haze is now corrected — see the next section — and a DE-ON re-fit
(2026-12-01, `FLAME_BRIGHT_DE=1`: flam3 at each genome's own estimator
attributes, ours through `adaptiveDownsampleFlame` at the imported params)
leaves the mapping alone. Paired against a DE-off control on the same 20-
genome cohort, DE on moves a genome's κ·area by a median ×0.953 (range
0.83–1.02), about −1.2% exposure at gamma 4. The constants stay: the same
run's DE-off cohort reads κ·area 2.78 against the shipped 2.31 (later
variation batches changed which genomes import clean), +4.7% exposure at
gamma 4 and inside the measured error above — a re-fit would chase cohort
noise. Numbers: `docs/harness-sheets.md`, flame-brightness.

## Density estimation

`flame-adaptive.ts`'s `adaptiveDownsampleFlame` is flam3's density estimation
(rect.c `de_thread`, filters.c `flam3_create_de_filters`), and the importer
maps `estimator_radius` / `estimator_minimum` / `estimator_curve` onto its
three parameters with flam3's meanings.

THE HAZE (measured 2026-12-01, `scripts/flame-differential.harness.ts` leg
B: distro flam3 3.1.1, 12 clean Electric Sheep genomes at 320×180 on flam3's
own camera, DE on both sides). Our side read as a soft glow where flam3 draws
crisp filaments: lit coverage 59.5% vs flam3's 41.6% (medians), ours wider in
11 of 12 pairs. Two differences from flam3, both structural:

- GATHER VS SCATTER — the dominant one. flam3 SCATTERS: every bucket spreads
  its own mass with a kernel whose width its OWN count selects, so a dense
  filament spreads narrowly and nothing reaches into the dark beside it. Ours
  GATHERED: every output cell chose a radius from its own count and averaged
  its neighborhood, so an empty cell next to a filament took the WIDEST
  radius and pulled the filament into itself — a halo of the widest kernel
  around every structure.
- KERNEL WIDTH. flam3's width `h` is where the kernel is CUT: the Gaussian
  filter `exp(-2x²)` at `x = 1.5·d/h`, i.e. `exp(-4.5·d²/h²)`, sigma `h/3`,
  nonzero to `ceil(h) - 1` buckets. Ours used the radius as the SIGMA and cut
  at 3 sigma — three times flam3's kernel. flam3 also adds one bucket to both
  widths (`comp_max_radius = estimator_radius·ss + 1`).

The first hypothesis — that ours keyed the radius on density relative to
the mean, so radii stayed wide at production quality — was REFUTED by
reading the code: the count was already absolute.

ISOLATING THEM (same leg, prototypes in the harness; lit-coverage median,
MAD median, pairs where ours is wider; flam3 41.6%): the shipped gather
59.5% / 26.96 / 11; no DE at all 32.7% / 25.41 / 1; flam3's kernel width
kept as a gather 45.4% / 28.82 / 8; the flam3 scatter 42.5% / 26.27 / 6.
The kernel fix alone gets most of the coverage back but RAISES the MAD; the
scatter fixes both. Spreading flam3's log-scaled values (de_thread applies
`k1·log(1 + c·k2)` before spreading) instead of linear counts moved every
pair's MAD by at most 0.63 and lit coverage by at most 0.4 points — linear stays,
keeping `tonemapFlame` the only tone stage.

THE SHIPPED PASS is the scatter with flam3's width curve and kernel,
fused with the supersample downsample. Leg B after: lit coverage 42.5% vs
flam3's 41.6%, MAD median 26.27 (from 26.96), ours wider in 6 of 12. At
flam3 quality 100 (`FLAME_DIFF_QUALITY=100`, since flam3's widths are
count-driven) the gather read 59.5% vs flam3's 39.1% (MAD 28.29, wider in
11 of 12) and the scatter reads 39.8% (MAD 25.17, wider in 6 of 12). The
residual MAD is the framing and tone residuals the sheet discloses, not
haze: the contact sheets now show flam3's filaments on our side.

DELIBERATE DIFFERENCES that remain, each measured or bounded:

- The kernel is a SEPARABLE square, where flam3 cuts a disc; the corners it
  keeps carry at most `exp(-4.5)` ≈ 1% weight.
- Widths are quantized to 0.5 output pixels (classes shared by both
  engines); flam3 indexes by whole hit counts.
- A source's density is its output cell's home-block sum (an aligned
  ss × ss block); flam3 sums a centred `(2·floor(ss/2) + 1)²` window,
  rescaled for even ss.
- No gutter. flam3 accumulates real samples past the frame's edge and
  spreads them back in; we have none, so a source near the edge renormalizes
  its kernel over the cells it reaches and keeps its whole mass on the frame.
- Linear counts, not log-scaled values, are spread (measured above).

THE GPU port computes the same sum as a gather (WGSL has no f32 atomics):
each output cell visits every source within the widest class's reach and
weights each by that SOURCE's class. The CPU job stays the oracle;
`npm run bench:gpu`'s adaptive leg pins the two.

## Highlight power

flam3's `highlight_power` imports as the optional `flame.highlightPower`
(`TonemapParams.highlightPower`, read through `resolveHighlightPower` in
`flame.ts`). ABSENT is the classic per-channel clip, byte for byte; flam3
defaults an absent attribute to -1 and treats every negative value as the
same plain clip, so a negative import also stays absent. The export always
writes `highlight_power` (-1 when absent), since other renderers need not
share flam3's default.

THE RULE (palettes.c `flam3_calc_newrgb`, rect.c's caller). It acts on the
VIVID term only (`vibrancy · color · alpha · exposure`), before the flat
`(1 - vibrancy)` term is added. When that term's largest channel `peak`
passes full scale, the color is rescaled so its largest channel is exactly
1, then its HSV saturation is multiplied by `(1 / peak) ^ highlight_power`.
At value 1 every channel is `1 - S·w(hue)`, so the shipped form is the
closed `1 - k·(1 - c / max c)` with no HSV round trip; `flame.test.ts` pins
it against an explicit HSV round trip. Power 0 keeps the hue fully
saturated; larger powers whiten hot buckets faster.

NO GPU MIRROR IS OWED: the flame tone-map runs only on the CPU, on the
readback histogram (`tonemapFlame` in both the worker and `main.ts`), for 3D
and 4D alike. The panel's **Keep hue in highlights** switch (Flame → Scene
color) writes or removes the field, with **Highlight power** (0–4) as its
dependent slider; an import past 4 is kept exactly until the slider moves.

MEASURED (2026-12-01, `FLAME_BRIGHT_HIGHLIGHT=1 FLAME_BRIGHT_DE=1
FLAME_BRIGHT_GENOMES=20` on `scripts/flame-brightness.harness.ts`, flam3
3.1.1, generation 247). For each clean genome at its own gamma and
vibrancy, with brightness 15 and 40 and `highlight_power` 0 and 1, flam3
renders on its own camera. Our render of the same histogram is fitted twice,
classic clip and highlight, each at its own best exposure. The metric is
mean |RGB| over flam3's hot pixels (a channel ≥ 250). 14 of 20 genomes
reached the 200-hot-pixel floor (28 cells per power):

- power 0: median 32.64 classic → 26.15 highlight, closer in 21/28; flam3's
  own power-0 image differs from its plain clip there by a median 19.03.
- power 1: median 42.90 → 35.42, closer in 21/28; flam3's own change 12.62.
- The other 7 cells per power are ties (our side barely clips there) or
  within 1.5 of a tie. The largest gains are on hot genomes: 247.11408 at
  B40 goes 18.80 → 1.55 at power 0 and 47.33 → 11.13 at power 1.

The remaining hot-pixel error is the framing, density-estimation and
exposure-fit residuals that the classic column shares. The power-1 residual
is larger than power 0's because `k` depends on how far `peak` overshoots,
so it inherits the exposure mapping's error. The power-0 rescale does not.

## Xaos (per-transform chaos rows)

flam3's xaos — Mauldin–Williams graph-directed selection — round-trips
through `Transform.chaos` (`chaos-game.ts`'s vocabulary; see its own doc
comment for the row/column convention and `resolveChaosEntry`/
`chaosRowIsNonTrivial`, the ONE definitions this module reuses rather than
restates).

- **Attribute form.** `chaos="s0 s1 s2 …"` on a standard `<xform>`: entry `j`
  scales the probability of picking base xform `j` (document order) as the
  NEXT map, when THIS xform was the one just applied — flam3's row-is-FROM,
  entry-is-TOWARD convention, unchanged.
- **Pad/truncate.** flam3's own parser rule: entries missing past the end of
  the list default to `1`; entries past the file's base-xform count are
  ignored. Both fall out of `resolveChaosEntry`'s "absent reads as 1" rule
  for free — import never pads or truncates the array by hand, it just reads
  whichever index the base count asks for.
- **Sanitize, at this trust boundary.** A `chaos` attribute comes from
  untrusted file text, so each parsed entry is resolved through
  `resolveChaosEntry` immediately: a non-finite token (unparseable text, or a
  literal `nan`/`inf`) reads as `1` (the domain's own "absent means 1" rule,
  rather than a second one invented for this file), and a negative entry
  clamps to `0` (`resolveChaosEntry`'s own domain — a negative scale has no
  probability meaning). A stored `Transform.chaos` entry is therefore always
  a finite number `>= 0` on import, which also sidesteps a real hazard:
  `persist.ts`'s wire is JSON, where `NaN`/`Infinity` serialize as `null` and
  would silently drop the WHOLE row on the next decode (`decodeChaosRow`'s
  whole-row-or-nothing rule) — sanitizing at the parse boundary means that
  failure mode never reaches the encoded scene at all.
- **The ordering hazard.** flame-file's import folds pure-linear blends,
  drops malformed/non-positive-weight xforms, and truncates past
  `MAX_TRANSFORMS` — any of which changes what column `j` in a surviving row
  means. The rule: an xform the import drops loses BOTH its own row and its
  column in every surviving row; the survivors keep document order and their
  columns close back up around the gap. Implemented as a two-pass reindex:
  parse every surviving xform's row in RAW file-column order first, then once
  every xform has been visited and the survivors are known, remap each row
  through the list of raw indices that survived (a raw column past the row's
  own length still resolves through `resolveChaosEntry`'s pad rule, so pad,
  truncate and the column-drop are one mechanism, not three).
- **Final xforms sit outside selection**, exactly as in flam3: no row is read
  off a `<finalxform>`'s `chaos` attribute (if a hand-edited file even
  carries one), and no base row's column ever addresses the final transform
  — the base-xform column space only ever spans the standard `<xform>` list,
  in both directions.
- **Trivial rows.** A row that resolves to all-`1`s — absent, explicit
  `"1 1 1"`, or truncated down to nothing but `1`s — is OMITTED from the
  imported `Transform`, exactly `chaosRowIsNonTrivial`'s definition of
  trivial: it selects exactly as no row at all, so storing it would be
  noise.
- **Export gate.** A `chaos` attribute is written on an xform only when the
  SYSTEM carries at least one non-trivial row (`systemHasChaos`) — flam3's
  own `flam3_check_unity_chaos` disabling, and our absent-means-classic
  convention agreeing for once by construction. When the gate is on, EVERY
  exported xform gets a `chaos="…"` attribute, including one whose own row
  is trivial (written as explicit `1`s) — matching flam3's writer, which
  emits the full per-xform array once any xform in the genome uses one,
  rather than mixing explicit and implicit rows in one file. When the gate
  is off, no xform anywhere gets the attribute — an unauthored document
  exports byte-identically to one predating chi.
- **Kaleidoscope-baked export.** Our kaleidoscope copies bake into explicit
  xforms (see "Export" above); chi selection lives at the BASE-map level
  (the sector sweep that picks a copy is orthogonal to it), so every copy of
  a base map inherits that base's row verbatim, and the row itself EXPANDS:
  the column toward every copy of base `j` carries base `j`'s entry,
  regardless of which copy. A 2-map, order-2 system's base-0 row `[a, b]`
  therefore exports as the 4-entry row `[a, b, a, b]` on BOTH copies of base
  0 (and base 1's row the same way on both of its copies) — reproducing the
  base-level selection graph exactly, since a copy's own identity never
  affects which BASE map gets picked next.
- **Round-trip.** Import → export → import preserves `Transform.chaos` rows
  exactly (up to the wire's usual 4-decimal rounding): nothing about a row
  is approximated in either direction, unlike the fold radii or the schedule
  block.

## Depth lift (popping a genome into 3D and 4D)

An imported genome is z- and w-flat by construction (every z field 0, the
orbit on `z = 0`). The depth lift (`depth-lift.ts`, the scene's optional
`depthLift: {z?, w?}`, panel section **Depth lift**) gives it depth WITHOUT
changing the image flam3 draws:

- **Relief (z)** adds `z · (c − ½)` to every PLOTTED point, `c` the flam3
  color coordinate. flam3's color update `c ← c·(1 − speed) + color·speed` is
  itself a one-axis affine IFS, so `c` is a passenger coordinate the orbit
  already carries: the palette's structure becomes physical layers. Seen
  straight on (the imported camera), nothing moves.
- **4D sheets (w)** adds `w · (spread − ½)` for the BASE map that produced
  the point (`derivedColorIndex`'s even spread), splitting the attractor
  into its first-level pieces `A = ∪ fᵢ(A)`, one parallel sheet per map. A
  nonzero w makes the scene 4D.

WHY NOT A Z ROW ON THE MAPS: it would ride the variation sum. The 3D-radius
warps (`spherical` — the archive's second most common variation, ~12k of the
13,782 local genomes' xforms — `bubble`, `swirl`) would couple z into xy,
and carried-z warps scale z by the xform's weight sum (per-xform Σ|w|:
median 1.0, p90 2.68), so z diverges. Plot time is the only place an offset
cannot feed back.

THE W PIN. A flat genome reaches the 4D engines only through its lift, and
`toTransform4` gives each flat map a w scale of mean(|sx|, |sy|, |sz|) —
above 1 for typical genomes. Unpinned, the orbit's w grew to the escape wall
and the sheets smeared into streaks (the first `flame-depth-lift` sheet's
x–w column, rows 07690 and 21160). So when nothing couples w to xyz, both
4D preparers zero the maps' w rows and the orbit steps at w = 0; the plotted
w is the sheet alone and xyz match the 3D renderers.

EXACTNESS RECORD (`scripts/flame-depth-lift.harness.ts`, 2026-12-01): over
seven generation-247 genomes through the production `accumulateFlame`, the
z-lifted head-on histogram equals the unlifted one hit for hit (asserted).
LOOK (owner gate, open): relief separates palette bands into readable
layers on every genome sampled; the sheets read as distinct copies after
the pin. Many-map genomes give many overlapping sheets in a single fixed
x–w view; the 4D rotor is the intended way to look at them.

Export: flam3 cannot store depth. The `.flame` writer drops the block with
a warning; the file holds exactly the flat image the lift was built on.

## Inflate (a genuinely 3D/4D genome)

The depth lift's two INFLATE amounts (`depth-inflate.ts`; `inflateZ` /
`inflateW` in the same block, sliders **Inflate (z)** and **Inflate 4D (w)**)
change the genome itself: each map's output is tilted out of the plane by
the amount (radians, sign alternating per map, tilt axis at `i·golden
angle`), so each map's 2D image becomes a tilted 3D piece and the attractor
assembles in depth. Zero is the original genome; any nonzero tilt changes
the straight-on image too.

PLACEMENT. Tilting the map's affine INPUT to the variations (the other
placement prototyped) escaped about as often but scrambled the pieces;
tilting the OUTPUT keeps each map's image rigid. Depth needs a contraction
of its own: a flat map's z scale becomes `min(1, sqrt|sx·sy|) ·
min(1, 1/Σ|v|)` — carried-z warps multiply z by the weight sum each step —
and a flat final lens passes depth through (`1/Σ|v|`). Before the lens
term, `.flame` import's z-flat lens pressed every plotted point back onto
the plane: the first measurement's median z extent was 0.000.

RECORD (`scripts/flame-inflate.harness.ts`, 60 generation-247 genomes,
40k steps each, 2026-12-02):

| case         | mean escape | genomes > 1% | worse than flat by > 1 pt | median z/xy extent |
| ------------ | ----------- | ------------ | ------------------------- | ------------------ |
| flat         | 2.50%       | 5/60         | —                         | —                  |
| inflate 0.15 | 2.52%       | 5/60         | 1/60                      | 0.351              |
| inflate 0.35 | 2.91%       | 5/60         | 2/60                      | 0.639              |
| inflate 0.7  | 3.00%       | 6/60         | 2/60                      | 0.880              |
| inflate 1.2  | 3.43%       | 6/60         | 2/60                      | 0.982              |

So the contraction holds: inflation adds almost no escapes, and no genome
was found that "does not inflate". LOOK (owner gate, open): at 0.35 the
straight-on view stays recognizably the genome (the flower grows thick
petals, the dipole keeps its field lines) and oblique views show real
depth; by 0.7 most genomes are new 3D objects that share the original's
vocabulary. Many flam3 variations warp each z-slice alike, so some genomes
read as twisted sheets rather than solids — the bead's expected failure
look, visible on the sheet's lattice row.

Export: flam3 cannot iterate in 3D. The `.flame` writer drops the inflate
with its own warning; the file holds the uninflated genome.

## Known losses (by design)

- z / w structure (projection — warned), including the depth lift and
  inflate.
- Animation/motion attributes.
- A final xform's opacity (import — warned; see fact 5).
- The ~90 flam3/Apophysis variations we don't implement (import — warned,
  aggregated). The affine skeleton still imports, which often preserves the
  large-scale composition.
- The reverse case (export — no warning, since nothing about the written XML
  is invalid): our Mandelbox fold family and the two power maps aren't flam3
  variations at all, so a `boxfold`/`spherefold`/`mandelbox`/`qsquare`/`bulb`
  attribute is inert in every other flam3/Apophysis tool. See "A deliberate
  deviation" above.
- A fold variation's custom `minRadius`/`fixedRadius`/`boxLimit` (export —
  **warned**): flam3 XML has no attribute for them, so the exported
  shape always reads back at the classic Mandelbox lengths. Absent or
  explicitly-classic lengths lose nothing and warn nothing. See "A deliberate
  deviation" above.
- A shape emitter (condensation) (export — **warned**): no faithful flam3
  equivalent exists (the lossy disc-emitter ≈ `gaussian_blur` idea is
  recorded in the epic's brief and deliberately deferred), so an emitter
  transform exports as its plain affine map — weight, color and chaos row
  intact, the stamped shape lost.
- Our kaleidoscope exports as baked xforms, so re-importing an export returns
  plain maps (the symmetry metadata itself doesn't round-trip).
- A 3D camera pose (export — **warned**): flam3 frames only a straight-on
  view of the XY plane from −z; any other view re-fits the framing.
- A canvas aspect unlike the genome's `size` (import): the vertical scale is
  kept, so the crop gains or loses width (see "Camera").

## Verified conventions (for future maintainers)

- `coefs`/`post` order is `a b c d e f` with **columns** `(a, b)`, `(c, d)`,
  translation `(e, f)` — i.e. `x' = a·x + c·y + e`, `y' = b·x + d·y + f`.
  This matches flam3's parser (`c[0][0] c[0][1] c[1][0] c[1][1] c[2][0]
c[2][1]`) and Apophysis' writer; both tools agree, y-up, no flips.
- The xform `symmetry` attribute is _color speed_, not geometric symmetry —
  the pre-2.8 spelling `color_speed`/`animate` superseded. Read from flam3's
  own source: its parser loops the attribute list in document order
  (`for (cur_att = att_ptr; cur_att; cur_att = cur_att->next)`) and maps
  `symmetry` to `color_speed = (1 - value) / 2` **plus**
  `animate = value > 0 ? 0 : 1`, while `color_speed` and `animate` each also
  parse directly. So flam3 has no name precedence between the two — last
  attribute wins — and its writer (`flam3_print_xform`) emits
  `symmetry = 1 - 2·color_speed` for the legacy format, `color_speed`
  otherwise. We prefer `color_speed` on import (order-independent) and write
  both, consistently, on export.
- `weight` is a relative pick probability, like ours.
- `brightness` maps through gamma and the frame area — see "Brightness"
  below.
