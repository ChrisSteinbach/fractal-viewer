/**
 * The WGSL of focus blur in real light: a camera with a real lens.
 * `real-light-lens-reference.ts` is the plain CPU version this is held to.
 *
 * WHAT IT IS. A camera ray starts at a point of the lens and aims at where the
 * ray through its middle meets the plane that is sharp. Another camera position
 * starts at another point. So what is nearer or further softens, and what a
 * blurred edge hides from one side of the lens shows from the other.
 *
 * FEW CAMERA POSITIONS ARE ENOUGH, because a pixel shares them with its
 * neighbours. The light of each position goes into one of five layers, by how
 * much the lens blurs it: strong and mild blur in front, what is sharp, mild and
 * strong blur behind. At the end every point of a blurred layer is spread over a
 * disc that is a share of its own blur, and the layers are put together from
 * front to back. What is sharp is never touched. With 32 positions such a
 * picture is as free of grain as one without blur is with 16; their plain mean
 * would take about 300.
 *
 * A VIEW THAT MOVES HAS ONE POSITION, the middle of the lens. Its points are
 * spread over all of their blur, which looks nearly the same. Only what a
 * blurred edge hides is not known there, and is filled in from around it.
 *
 * STRONG BLUR IS WORKED OUT IN COARSE CELLS and blended in between, so a large
 * blur costs no more than a small one.
 */
import { REAL_LIGHT_PICTURE_WGSL } from "./real-light-gpu-shape";
import { REAL_LIGHT_TILE } from "./real-light-gpu";

/** Less blur than this, in pixels, is sharp. */
export const REAL_LIGHT_LENS_SHARP = 1;
/** Discs from this many coarse cells on are strong blur. */
export const REAL_LIGHT_LENS_STRONG = 1.5;
/** The smallest disc a point is spread over, in pixels. */
export const REAL_LIGHT_LENS_LEAST = 0.25;
/** Strong blur behind is taken for all there is to see where this share of a
 * disc of it shows. */
export const REAL_LIGHT_LENS_ENOUGH = 0.2;
/** Light is kept in half floats, this many times as bright: the dark parts of
 * one of many camera positions would be rounded away otherwise. */
const SCALE = 32;
const MOST = 6.0e4;

/** More binding numbers in group 1, after those of the lit cells. */
export const REAL_LIGHT_LENS_BINDING = {
  picture: 26,
  front: 27,
  back: 28,
  strong: 29,
  reach: 30,
  spread: 31,
  behind: 32,
} as const;

/** `job.flags` of sorting: the first camera position of a picture. */
export const REAL_LIGHT_LENS_FIRST = 1;

const f = (x: number): string => (Number.isInteger(x) ? `${x}.0` : String(x));
const B = REAL_LIGHT_LENS_BINDING;
const T = REAL_LIGHT_TILE;

/** A finished picture's light is in floats, and one from cells is given out in
 * half floats. Each camera position leaves its own light there, and in the end
 * the blurred picture takes its place. */
const picture = (halves: boolean): string =>
  halves
    ? /* wgsl */ `
@group(1) @binding(${B.picture}) var<storage, read_write> rlPicture: array<u32>;
fn rlTake(at: u32) -> vec3f {
  let light = vec3f(
    unpack2x16float(rlPicture[at * 2u]),
    unpack2x16float(rlPicture[at * 2u + 1u]).x
  );
  return light / rl.weight;
}
fn rlGive(at: u32, light: vec3f) {
  rlPicture[at * 2u] = rlPack(light.xy);
  rlPicture[at * 2u + 1u] = rlPack(vec2f(light.z, 0.0));
}
`
    : /* wgsl */ `
@group(1) @binding(${B.picture}) var<storage, read_write> rlPicture: array<vec4f>;
fn rlTake(at: u32) -> vec3f {
  return rlPicture[at].xyz / rlPicture[at].w;
}
fn rlGive(at: u32, light: vec3f) {
  rlPicture[at] = vec4f(light, 1.0);
}
`;

const LENS_WGSL = /* wgsl */ `
// Mild blur in front: its light, the share of the camera positions that saw it,
// and that share over the radius of their discs. Then the share that saw strong
// blur in front, and red and green of what is sharp.
@group(1) @binding(${B.front}) var<storage, read_write> rlFront: array<vec4u>;
// The same behind. Last come the blue and the share of what is sharp.
@group(1) @binding(${B.back}) var<storage, read_write> rlBack: array<vec4u>;
// Strong blur in front and behind, in turn for every coarse cell.
@group(1) @binding(${B.strong}) var<storage, read_write> rlStrong: array<vec4u>;
// The largest disc of each blurred layer in every tile, from front to back, and
// after them the largest that reaches it from the tiles around.
@group(1) @binding(${B.reach}) var<storage, read_write> rlReach: array<vec4f>;
// Strong blur once it is spread out: light and share.
@group(1) @binding(${B.spread}) var<storage, read_write> rlSpreadOut: array<vec4f>;
// All but strong blur in front, in cells twice as large.
@group(1) @binding(${B.behind}) var<storage, read_write> rlBehind: array<vec4f>;

const RL_FRONT_STRONG = 0u;
const RL_FRONT_MILD = 1u;
const RL_SHARP = 2u;
const RL_BACK_MILD = 3u;
const RL_BACK_STRONG = 4u;
const RL_NOWHERE = 5u;

// How far the lens spreads what a pixel sees, in pixels: below zero for what is
// nearer than the sharp plane.
fn rlBlurOf(px: vec2u, at: u32) -> f32 {
  let g = rlPixels[at];
  if (g.w >> 30u == RL_OPEN) {
    return rl.blur;
  }
  let ray = rlCamera(px);
  let far = dot(ray.ro + ray.rd * bitcast<f32>(g.x) - rl.eye, rl.ahead);
  return rl.blur * (1.0 - rl.focus / max(far, 1.0e-6 * rl.focus));
}
// What a point adds to one so far off, when it is spread over a disc of this
// radius.
fn rlDisc(away: f32, radius: f32) -> f32 {
  return clamp(radius + 0.5 - away, 0.0, 1.0)
    / (3.14159265 * (radius * radius + 1.0 / 12.0));
}
fn rlCoarse() -> vec2u {
  return (rl.raster + rl.coarse - 1u) / rl.coarse;
}
fn rlTiles() -> vec2u {
  return (rl.raster + ${T - 1}u) / ${T}u;
}
// A GPU may cut off what a half float cannot hold, and so many sums would lose
// light: it is rounded first.
fn rlPack(v: vec2f) -> u32 {
  let bits = bitcast<vec2u>(min(v, vec2f(${f(MOST)}))) + 0x1000u;
  return pack2x16float(bitcast<vec2f>(bits & vec2u(0xffffe000u)));
}
fn rlAdd(was: u32, more: vec2f) -> u32 {
  return rlPack(unpack2x16float(was) + more);
}

// The light each pixel of a tile adds and the radius of its disc, and its layer.
var<workgroup> rlTaken: array<vec4f, ${T * T}>;
var<workgroup> rlLayer: array<u32, ${T * T}>;

// Puts one camera position's light into its layer.
@compute @workgroup_size(${T}, ${T})
fn realLightSort(
  @builtin(workgroup_id) wid: vec3u,
  @builtin(local_invocation_id) lid: vec3u,
  @builtin(local_invocation_index) li: u32,
) {
  let tile = rlScattered(wid.x);
  let corner = vec2u(tile % job.across, tile / job.across) * ${T}u;
  let px = corner + lid.xy;
  let first = (job.flags & ${REAL_LIGHT_LENS_FIRST}u) != 0u;
  let share = rl.weight;
  var layer = RL_NOWHERE;
  if (all(px < rl.raster)) {
    let at = px.y * rl.raster.x + px.x;
    let blur = rlBlurOf(px, at);
    let r = clamp(rl.spread * abs(blur), ${REAL_LIGHT_LENS_LEAST}, rl.largest);
    let strong = r >= ${f(REAL_LIGHT_LENS_STRONG)} * f32(rl.coarse);
    let light = rlTake(at) * share * ${f(SCALE)};
    var front = rlFront[at];
    var back = rlBack[at];
    if (first) {
      front = vec4u(0u);
      back = vec4u(0u);
    }
    if (abs(blur) < ${f(REAL_LIGHT_LENS_SHARP)}) {
      layer = RL_SHARP;
      front.w = rlAdd(front.w, light.xy);
      back.w = rlAdd(back.w, vec2f(light.z, share));
    } else if (blur < 0.0) {
      layer = select(RL_FRONT_MILD, RL_FRONT_STRONG, strong);
      if (strong) {
        front.z = rlAdd(front.z, vec2f(0.0, share));
      } else {
        front.x = rlAdd(front.x, light.xy);
        front.y = rlAdd(front.y, vec2f(light.z, share));
        front.z = rlAdd(front.z, vec2f(share / r, 0.0));
      }
    } else {
      layer = select(RL_BACK_MILD, RL_BACK_STRONG, strong);
      if (strong) {
        back.z = rlAdd(back.z, vec2f(0.0, share));
      } else {
        back.x = rlAdd(back.x, light.xy);
        back.y = rlAdd(back.y, vec2f(light.z, share));
        back.z = rlAdd(back.z, vec2f(share / r, 0.0));
      }
    }
    rlFront[at] = front;
    rlBack[at] = back;
    rlTaken[li] = vec4f(light, r);
  }
  rlLayer[li] = layer;
  workgroupBarrier();
  let cells = ${T}u / rl.coarse;
  if (li < cells * cells) {
    let mine = vec2u(li % cells, li / cells);
    let cell = corner / rl.coarse + mine;
    if (all(cell < rlCoarse())) {
      var lights = array<vec3f, 2>();
      var shares = vec2f(0.0);
      var thin = vec2f(0.0);
      var inside = 0.0;
      for (var i = 0u; i < rl.coarse * rl.coarse; i++) {
        let p = mine * rl.coarse + vec2u(i % rl.coarse, i / rl.coarse);
        let one = p.y * ${T}u + p.x;
        let on = rlLayer[one];
        inside += select(1.0, 0.0, on == RL_NOWHERE);
        if (on != RL_FRONT_STRONG && on != RL_BACK_STRONG) {
          continue;
        }
        let side = select(0u, 1u, on == RL_BACK_STRONG);
        lights[side] += rlTaken[one].xyz;
        shares[side] += share;
        thin[side] += share / rlTaken[one].w;
      }
      let at = (cell.y * rlCoarse().x + cell.x) * 2u;
      for (var side = 0u; side < 2u; side++) {
        var was = rlStrong[at + side];
        if (first) {
          was = vec4u(0u);
        }
        let light = lights[side] / inside;
        rlStrong[at + side] = vec4u(
          rlAdd(was.x, light.xy),
          rlAdd(was.y, vec2f(light.z, shares[side] / inside)),
          bitcast<u32>(bitcast<f32>(was.z) + thin[side] / inside),
          0u
        );
      }
    }
  }
  if (li == 0u) {
    var largest = rlReach[tile];
    if (first) {
      largest = vec4f(0.0);
    }
    for (var i = 0u; i < ${T * T}u; i++) {
      let on = rlLayer[i];
      let r = rlTaken[i].w;
      largest = max(
        largest,
        select(
          vec4f(0.0),
          vec4f(r),
          vec4u(on) == vec4u(RL_FRONT_STRONG, RL_FRONT_MILD, RL_BACK_MILD, RL_BACK_STRONG)
        )
      );
    }
    rlReach[tile] = largest;
  }
}

// Which discs of the tiles around reach a tile.
@compute @workgroup_size(64)
fn realLightReach(@builtin(global_invocation_id) gid: vec3u) {
  let i = job.first * 64u + gid.x;
  let tiles = rlTiles();
  if (i >= tiles.x * tiles.y) {
    return;
  }
  let at = vec2i(vec2u(i % tiles.x, i / tiles.x));
  // The middle of a coarse cell may be this much further off than its pixels.
  let slack = f32(rl.coarse);
  let around = i32(ceil((rl.largest + slack) / ${f(T)}));
  var largest = vec4f(0.0);
  for (var y = -around; y <= around; y++) {
    for (var x = -around; x <= around; x++) {
      let there = at + vec2i(x, y);
      if (any(there < vec2i(0)) || any(there >= vec2i(tiles))) {
        continue;
      }
      let gap = ${f(T)} * length(max(abs(vec2f(f32(x), f32(y))) - 1.0, vec2f(0.0)));
      let discs = rlReach[u32(there.y) * tiles.x + u32(there.x)];
      largest = max(largest, select(vec4f(0.0), discs, discs + slack >= vec4f(gap)));
    }
  }
  rlReach[tiles.x * tiles.y + i] = largest;
}

// Spreads strong blur out: what reaches the middle of each coarse cell.
@compute @workgroup_size(${T}, ${T})
fn realLightSmooth(
  @builtin(workgroup_id) wid: vec3u,
  @builtin(local_invocation_id) lid: vec3u,
) {
  let cell = rlPixelOf(wid.x, lid.xy);
  let cells = rlCoarse();
  if (any(cell >= cells)) {
    return;
  }
  let size = f32(rl.coarse);
  let tiles = rlTiles();
  let tile = cell * rl.coarse / ${T}u;
  let reach = rlReach[(tiles.y + tile.y) * tiles.x + tile.x];
  let last = vec2i(cells) - 1;
  for (var side = 0u; side < 2u; side++) {
    let most = select(reach.x, reach.w, side == 1u) / size;
    var light = vec3f(0.0);
    var share = 0.0;
    let around = i32(ceil(most + 0.5));
    for (var i = 0; most > 0.0 && i < (2 * around + 1) * (2 * around + 1); i++) {
      let step = vec2i(i % (2 * around + 1), i / (2 * around + 1)) - around;
      // Past its edge the picture goes on as it ends.
      let there = vec2u(clamp(vec2i(cell) + step, vec2i(0), last));
      let one = rlStrong[(there.y * cells.x + there.x) * 2u + side];
      let more = unpack2x16float(one.y);
      if (more.y <= 0.0) {
        continue;
      }
      let r = max(0.5, more.y / (bitcast<f32>(one.z) * size));
      let e = rlDisc(length(vec2f(step)), r);
      light += e * vec3f(unpack2x16float(one.x), more.x);
      share += e * more.y;
    }
    rlSpreadOut[(cell.y * cells.x + cell.x) * 2u + side] = vec4f(light, share);
  }
}

// What there is behind strong blur in front, very coarse.
@compute @workgroup_size(${T}, ${T})
fn realLightBehind(
  @builtin(workgroup_id) wid: vec3u,
  @builtin(local_invocation_id) lid: vec3u,
) {
  let size = 2u * rl.coarse;
  let cell = rlPixelOf(wid.x, lid.xy);
  let cells = (rl.raster + size - 1u) / size;
  if (any(cell >= cells)) {
    return;
  }
  var sum = vec4f(0.0);
  var inside = 0.0;
  for (var i = 0u; i < size * size; i++) {
    let px = cell * size + vec2u(i % size, i / size);
    if (any(px >= rl.raster)) {
      continue;
    }
    let at = px.y * rl.raster.x + px.x;
    let front = rlFront[at];
    let back = rlBack[at];
    let one = unpack2x16float(front.y);
    let two = unpack2x16float(back.y);
    let sharp = unpack2x16float(back.w);
    sum += vec4f(unpack2x16float(front.x), one)
      + vec4f(unpack2x16float(back.x), two)
      + vec4f(unpack2x16float(front.w), sharp);
    inside += 1.0;
  }
  sum /= inside;
  var strong = vec4f(0.0);
  inside = 0.0;
  for (var i = 0u; i < 4u; i++) {
    let there = cell * 2u + vec2u(i % 2u, i / 2u);
    if (all(there < rlCoarse())) {
      let one = rlStrong[(there.y * rlCoarse().x + there.x) * 2u + 1u];
      strong += vec4f(unpack2x16float(one.x), unpack2x16float(one.y));
      inside += 1.0;
    }
  }
  rlBehind[cell.y * cells.x + cell.x] = sum + strong / inside;
}

// Strong blur at a pixel, blended between the coarse cells around it.
fn rlStrongAt(side: u32, px: vec2u) -> vec4f {
  let cells = rlCoarse();
  let last = vec2i(cells) - 1;
  let p = (vec2f(px) + 0.5) / f32(rl.coarse) - 0.5;
  let low = floor(p);
  let t = p - low;
  var sum = vec4f(0.0);
  for (var i = 0; i < 4; i++) {
    let step = vec2i(i & 1, i >> 1u);
    let there = vec2u(clamp(vec2i(low) + step, vec2i(0), last));
    let e = select(1.0 - t, t, step == vec2i(1));
    sum += e.x * e.y * rlSpreadOut[(there.y * cells.x + there.x) * 2u + side];
  }
  return sum;
}

struct RealLightMild {
  light: vec3f,
  share: f32,
  // What it is weighed against: the share, over the same disc, of everything
  // behind it.
  others: f32,
}
// Mild blur at a pixel, from the pixels around it.
fn rlMildAt(behind: bool, px: vec2u, reach: f32) -> RealLightMild {
  var sum = RealLightMild(vec3f(0.0), 0.0, 0.0);
  if (reach <= 0.0) {
    return sum;
  }
  let last = vec2i(rl.raster) - 1;
  let most = max(reach, 0.5);
  let around = i32(ceil(most + 0.5));
  for (var y = -around; y <= around; y++) {
    for (var x = -around; x <= around; x++) {
      let there = vec2u(clamp(vec2i(px) + vec2i(x, y), vec2i(0), last));
      let at = there.y * rl.raster.x + there.x;
      let away = length(vec2f(f32(x), f32(y)));
      var one = rlFront[at];
      if (behind) {
        one = rlBack[at];
      }
      let more = unpack2x16float(one.y);
      let rest = unpack2x16float(one.z);
      // In front rest.y is the share that something nearer hides this layer
      // from, and behind it is that of what is still further off.
      let others = select(1.0 - rest.y - more.y, rest.y, behind);
      sum.others += others * rlDisc(away, most);
      if (more.y <= 0.0) {
        continue;
      }
      let e = rlDisc(away, max(0.5, more.y / rest.x));
      sum.light += e * vec3f(unpack2x16float(one.x), more.x);
      sum.share += e * more.y;
    }
  }
  return sum;
}

// Puts the layers together, from front to back.
@compute @workgroup_size(${T}, ${T})
fn realLightBlend(
  @builtin(workgroup_id) wid: vec3u,
  @builtin(local_invocation_id) lid: vec3u,
) {
  let px = rlPixelOf(wid.x, lid.xy);
  if (any(px >= rl.raster)) {
    return;
  }
  let at = px.y * rl.raster.x + px.x;
  let tiles = rlTiles();
  let tile = px / ${T}u;
  let reach = rlReach[(tiles.y + tile.y) * tiles.x + tile.x];
  let enough = 1.0e-3;
  let least = 1.0e-5;
  var light = vec3f(0.0);
  // The share that no layer so far hides.
  var left = 1.0;
  let near = rlStrongAt(0u, px);
  if (near.w > least) {
    let hides = min(near.w, 1.0);
    light += near.xyz / near.w * hides;
    left = 1.0 - hides;
  }
  if (left > enough) {
    let mild = rlMildAt(false, px, reach.y);
    if (mild.share > least) {
      let hides = mild.share / (mild.share + max(mild.others, 0.0));
      light += mild.light / mild.share * left * hides;
      left *= 1.0 - hides;
    }
  }
  if (left > enough) {
    let sharp = vec4f(unpack2x16float(rlFront[at].w), unpack2x16float(rlBack[at].w));
    if (sharp.w > 0.0) {
      let further = unpack2x16float(rlBack[at].y).y + unpack2x16float(rlBack[at].z).y;
      let hides = sharp.w / (sharp.w + further);
      light += sharp.xyz / sharp.w * left * hides;
      left *= 1.0 - hides;
    }
  }
  if (left > enough) {
    let mild = rlMildAt(true, px, reach.z);
    if (mild.share > least) {
      let hides = mild.share / (mild.share + mild.others);
      light += mild.light / mild.share * left * hides;
      left *= 1.0 - hides;
    }
  }
  if (left > enough) {
    let far = rlStrongAt(1u, px);
    if (far.w > least) {
      let hides = min(far.w / ${REAL_LIGHT_LENS_ENOUGH}, 1.0);
      light += far.xyz / far.w * left * hides;
      left *= 1.0 - hides;
    }
  }
  if (left > enough) {
    // Nothing is known of what is behind here: what is behind around it.
    let size = 2u * rl.coarse;
    let cells = vec2i((rl.raster + size - 1u) / size);
    let p = (vec2f(px) + 0.5) / f32(size) - 0.5;
    var sum = vec4f(0.0);
    for (var i = 0; i < 16; i++) {
      let there = vec2i(floor(p)) + vec2i(i % 4, i / 4) - 1;
      if (any(there < vec2i(0)) || any(there >= cells)) {
        continue;
      }
      let e = max(1.0 - 0.5 * length(vec2f(there) - p), 0.0);
      sum += e * e * rlBehind[u32(there.y * cells.x + there.x)];
    }
    if (sum.w > enough) {
      light += sum.xyz / sum.w * left;
      left = 0.0;
    }
  }
  rlGive(at, light / max(1.0 - left, 1.0e-6) / ${f(SCALE)});
}
`;

/** The passes of the lens, the same for every shape: for a finished picture, or
 * one from cells, whose light is in half floats. */
export const realLightLensWgsl = (halves: boolean): string =>
  REAL_LIGHT_PICTURE_WGSL + picture(halves) + LENS_WGSL;

/** What the passes keep of a picture of this size, in bytes. */
export function realLightLensBytes(
  width: number,
  height: number,
  cell: number,
): Record<Exclude<keyof typeof REAL_LIGHT_LENS_BINDING, "picture">, number> {
  const over = (size: number): number =>
    Math.ceil(width / size) * Math.ceil(height / size);
  return {
    front: width * height * 16,
    back: width * height * 16,
    strong: over(cell) * 2 * 16,
    reach: over(REAL_LIGHT_TILE) * 2 * 16,
    spread: over(cell) * 2 * 16,
    behind: over(2 * cell) * 16,
  };
}
