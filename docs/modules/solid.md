# `src/solid/` — the renderer that counts points per voxel

The accumulators, their worker, and the drawing of the voxels.

- `voxel.ts` — solid render: `accumulateVoxels` → 3D density grid →
  `voxelTextureData` (RGBA8 volume). `buildColorModeLUT` reuses `color.ts`.
- `voxel-4d.ts` — 4D twin; slices with `0` floor (not flame's `0.06`).
- `solid-placement.ts` chooses the floor and echo balls. The floor uses
  the landed sphere in 3D and full origin radius in 4D. A finite tiling
  supplies its certified radius. The 4D echo follows the installed grid's
  projected origin until the grid changes.
- `solid-scene.ts` owns the installed grid and matching hierarchy, voxel
  uniforms, tiling, center density check, floor, drawing and capture price.
  The host supplies the live camera and renderer, projection and scale
  overrides, shared sphere and overlays. A grid or threshold change clears
  the price. Camera movement keeps it.
- `voxel-worker.ts` / `voxel-worker-core.ts` — solid render worker (transfer
  only). Its non-flat session shares Flame's retained-geometry,
  restart-on-settled-`setFourDView` contract.
- `voxel-material.ts` — the Solid raymarcher's Three.js side: material,
  uniforms, volume and hierarchy textures, floor, tiling and balloon setters.
- `voxel-shader.ts` — the one authority over the Solid program matrix, its
  refusals and cache. Balloon, hierarchy, tiling and floor/environment are
  built by their `voxel-shader-*` module out of `voxel-shader-base.ts`'s exact
  seams; no Three.js. Every program's text is pinned by digest
  (`voxel-shader-digest.test.ts`): a moved byte is deliberate or a bug.
