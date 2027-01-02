/**
 * Every bind group over a frame's buffers: each sample's march, shade and seed
 * groups, and a joint frame's transport group over the whole arenas. The
 * binding numbers are `surface-compute-layouts.ts`'s.
 */

import { SURFACE_GPU_BLOCKS_BINDING } from "../distance/surface-de-gpu-layout";
import type {
  SurfaceComputeFrameBindGroups,
  SurfaceComputeFrameBufferSet,
  SurfaceComputeSampleBindGroups,
} from "./surface-compute-frame-buffers";
import {
  SURFACE_COMPUTE_RAY_STATE_BYTES,
  SURFACE_COMPUTE_TRANSPORT_RECORD_BYTES,
} from "./surface-compute-raster";

/** The session's handles the bind groups are made from, as they stand at
 * the moment of making: a swap replaces the map buffers, a new backdrop size
 * its texture. */
export interface SurfaceComputeBindSources {
  marchLayout: GPUBindGroupLayout;
  shadeLayout: GPUBindGroupLayout;
  seedLayout: GPUBindGroupLayout;
  paramsBuf: GPUBuffer;
  shadeBuf: GPUBuffer;
  /** The seed's 16-byte `SeedParams` uniform. */
  seedBuf: GPUBuffer;
  mapsBuf: GPUBuffer;
  shadeMapsBuf: GPUBuffer;
  opticsMapsBuf: GPUBuffer | null;
  blockTreeBuf?: GPUBuffer | null;
  lutTex: GPUTexture;
  balloonLutTex: GPUTexture | null;
  meshSdfTex: GPUTexture | null;
  lightingBackgroundTex: GPUTexture | null;
  lutSamp: GPUSampler;
  /** Authored lighting is compiled in: color is vec4f radiance. */
  lighting: boolean;
  /** The optical transport continues across submissions on binding 16. */
  sphereInversionWork: boolean;
}

/** A per-ray arena's sub-range, in rays. */
interface ArenaRange {
  offset: number;
  size: number;
}

/** A buffer binding over `range` of `buffer`, whose rays are
 * `bytesPerRay` wide; no range binds the whole buffer. */
function arenaResource(
  buffer: GPUBuffer,
  bytesPerRay: number,
  range?: ArenaRange,
): GPUBufferBinding {
  return range
    ? {
        buffer,
        offset: range.offset * bytesPerRay,
        size: range.size * bytesPerRay,
      }
    : { buffer };
}

function blockTreeEntries(
  from: SurfaceComputeBindSources,
): GPUBindGroupEntry[] {
  return from.blockTreeBuf
    ? [
        {
          binding: SURFACE_GPU_BLOCKS_BINDING,
          resource: { buffer: from.blockTreeBuf },
        },
      ]
    : [];
}

/** Every bind group over a frame's buffers. One sample slot binds the
 * whole buffers, the pre-joint groups exactly. A joint frame binds each
 * sample's arena sub-range for its march, shade and seed (sample 0's as
 * the frame's own groups, so every single-sample path is unchanged) and
 * the WHOLE arenas for the joint pool's transport. */
export function surfaceComputeFrameBindGroups(
  device: GPUDevice,
  from: SurfaceComputeBindSources,
  frame: SurfaceComputeFrameBufferSet,
): SurfaceComputeFrameBindGroups {
  const groupsFor = (range?: ArenaRange): SurfaceComputeSampleBindGroups => ({
    marchBindGroup: device.createBindGroup({
      layout: from.marchLayout,
      entries: [
        { binding: 0, resource: { buffer: from.paramsBuf } },
        { binding: 1, resource: { buffer: from.mapsBuf } },
        { binding: 2, resource: { buffer: frame.active } },
        {
          binding: 3,
          resource: arenaResource(
            frame.states,
            SURFACE_COMPUTE_RAY_STATE_BYTES,
            range,
          ),
        },
        { binding: 4, resource: { buffer: from.shadeBuf } },
        { binding: 5, resource: { buffer: frame.status } },
        ...blockTreeEntries(from),
        ...(from.meshSdfTex
          ? [
              {
                binding: 11,
                resource: from.meshSdfTex.createView({ dimension: "3d" }),
              },
            ]
          : []),
      ],
    }),
    shadeBindGroup: shadeBindGroup(device, from, frame, range),
    // After the march and shade groups, so their creation order is
    // unchanged.
    seedBindGroup: seedBindGroup(device, from, frame, range),
  });
  if (frame.sampleSlots <= 1) return { ...groupsFor(), sampleGroups: [] };
  const sampleGroups: SurfaceComputeSampleBindGroups[] = [];
  for (let s = 0; s < frame.sampleSlots; s++)
    sampleGroups.push(
      groupsFor({ offset: s * frame.sampleStride, size: frame.sampleStride }),
    );
  return {
    ...sampleGroups[0],
    sampleGroups,
    jointShadeBindGroup: shadeBindGroup(device, from, frame),
  };
}

function shadeBindGroup(
  device: GPUDevice,
  from: SurfaceComputeBindSources,
  frame: SurfaceComputeFrameBufferSet,
  range?: ArenaRange,
): GPUBindGroup {
  const {
    active,
    states,
    color,
    layer,
    transportState,
    transportStatus,
    transportWork,
  } = frame;
  const colorStride = from.lighting ? 16 : 4;
  const siWork = from.sphereInversionWork ? transportWork : undefined;
  return device.createBindGroup({
    layout: from.shadeLayout,
    entries: [
      { binding: 0, resource: { buffer: from.paramsBuf } },
      {
        binding: 1,
        resource: { buffer: from.mapsBuf },
      },
      { binding: 2, resource: { buffer: active } },
      {
        binding: 3,
        resource: arenaResource(states, SURFACE_COMPUTE_RAY_STATE_BYTES, range),
      },
      { binding: 4, resource: { buffer: from.shadeBuf } },
      { binding: 5, resource: { buffer: from.shadeMapsBuf } },
      { binding: 6, resource: arenaResource(color, colorStride, range) },
      { binding: 7, resource: from.lutTex.createView() },
      { binding: 8, resource: from.lutSamp },
      { binding: 9, resource: arenaResource(layer, 4, range) },
      ...(from.lightingBackgroundTex
        ? [{ binding: 12, resource: from.lightingBackgroundTex.createView() }]
        : []),
      ...(from.balloonLutTex
        ? [
            {
              binding: 10,
              resource: from.balloonLutTex.createView(),
            },
          ]
        : []),
      ...(from.meshSdfTex
        ? [
            {
              binding: 11,
              resource: from.meshSdfTex.createView({ dimension: "3d" }),
            },
          ]
        : []),
      ...blockTreeEntries(from),
      ...(transportState && transportStatus && from.opticsMapsBuf
        ? [
            {
              binding: 13,
              resource: { buffer: from.opticsMapsBuf },
            },
            {
              binding: 14,
              resource: arenaResource(
                transportState,
                SURFACE_COMPUTE_TRANSPORT_RECORD_BYTES,
                range,
              ),
            },
            { binding: 15, resource: { buffer: transportStatus } },
            ...(siWork ? [{ binding: 16, resource: { buffer: siWork } }] : []),
            ...(frame.transportLogIndex && frame.transportLogData
              ? [
                  {
                    binding: 19,
                    resource: { buffer: frame.transportLogIndex },
                  },
                  {
                    binding: 20,
                    resource: { buffer: frame.transportLogData },
                  },
                ]
              : []),
          ]
        : []),
    ],
  });
}

/** The frame seed's bind group, at the shade kernel's binding numbers
 * (`surfaceComputeSeedWgsl`'s doc). It binds the session's own shade
 * uniform, and — lit — the same backdrop texture and sampler the shade
 * group does, so a new backdrop texture rebuilds both. */
function seedBindGroup(
  device: GPUDevice,
  from: SurfaceComputeBindSources,
  frame: SurfaceComputeFrameBufferSet,
  range?: ArenaRange,
): GPUBindGroup {
  const { states, color, layer, transportState } = frame;
  return device.createBindGroup({
    layout: from.seedLayout,
    entries: [
      { binding: 0, resource: { buffer: from.seedBuf } },
      {
        binding: 3,
        resource: arenaResource(states, SURFACE_COMPUTE_RAY_STATE_BYTES, range),
      },
      { binding: 4, resource: { buffer: from.shadeBuf } },
      {
        binding: 6,
        resource: arenaResource(color, from.lighting ? 16 : 4, range),
      },
      { binding: 9, resource: arenaResource(layer, 4, range) },
      ...(transportState
        ? [
            {
              binding: 14,
              resource: arenaResource(
                transportState,
                SURFACE_COMPUTE_TRANSPORT_RECORD_BYTES,
                range,
              ),
            },
          ]
        : []),
      ...(from.lightingBackgroundTex
        ? [
            { binding: 8, resource: from.lutSamp },
            {
              binding: 12,
              resource: from.lightingBackgroundTex.createView(),
            },
          ]
        : []),
    ],
  });
}
