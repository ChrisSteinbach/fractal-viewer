# Exact sphere transport

Glass uses the signed sphere-inversion backend for ball and shell seeds
through generation eight. The view derives optical materials per generation
at entry, leaving the document intact. The scene's authored materials on
Glass Pearls and Glass Cross Pearls provide the same optical settings as the
original compositions. See [Sphere inversion](sphere-inversion-family.md)
for the look, coverage and cost measurements and
[the agreement rows](gpu-bench-surface.md#the-sphere-inversion-glass-transport-rows-opticsbackend-sphereinversion)
for the geometry and transport probes.

`surface-dielectric.ts` owns the boundary and transport vocabulary and the
shared Fresnel and Snell code. Interior traversal uses signed clearance
with the exact membership crossing test. Refracted segments pay Beer
attenuation before the next Fresnel split. Total internal reflection
produces one reflected child. Rays reaching a terminal floor or backdrop
add linear radiance. Budget-exhausted paths stay unresolved. The renderer
resumes owned paths in bounded GPU submissions and cancels in-flight work
when the view changes. Capture bands retain the full-image projection and
seed so a boundary between bands cannot move a ray.

## Review history

The transport qualification accepted on September 29, 2026 and the Glass
starters accepted on October 14, 2026 belonged to the earlier Surface
renderer. The owner replaced that glass on December 17, 2026. The app
ignores the retired scene block and per-map optics on old links, so the
original transforms open as the plain fractal. Exact sphere inversion
continues in 3D and 4D. [Rounded glass](rounded-glass.md) records the
replacement.

## Verification

Run the built-app sphere-inversion Glass gate on the hardware adapter
with `node scripts/sphere-inversion-glass.verify.mjs --mode=x11::0`.
It verifies the preset entries, exact transport, links, live 4D slice and
tiled PNG capture. Run `npm run bench:surface -- --display=:0` for the
Surface agreement suite, including both signed transport cores.
