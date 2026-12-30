/**
 * What a small square picture of a scene shows: the middle of the canvas that
 * the scene would open on, seen by the camera it was saved with.
 */
import type { Bounds } from "../fractal/types";
import type { Vec3 } from "../fractal/vec";
import {
  BOOT_CAMERA_POSITION,
  boundsCenter,
  cameraUpVector,
  deepZoomMagnification,
  DEFAULT_CAMERA_FOV,
  fitRadius,
  sphericalFromCartesian,
  sphericalToCartesian,
  type CameraPose,
} from "./orbit";

/** A canvas, or the part of it that no panel covers, in CSS pixels. */
export interface PictureView {
  width: number;
  height: number;
}

export interface PictureCamera {
  position: Vec3;
  right: Vec3;
  up: Vec3;
  forward: Vec3;
  /** Its distance from what it turns about. */
  radius: number;
  /** Its vertical field of view, in radians: that of the whole canvas. */
  fov: number;
  /** The tangent of half the angle that the picture spans. */
  slope: number;
  /** How much larger things are than through the ordinary lens. */
  zoom: number;
}

const radians = (degrees: number): number => (degrees * Math.PI) / 180;

/** The view of a scene that saved none: what loading it glides to. */
export function openingPose(
  bounds: Bounds,
  { width, height }: PictureView,
): CameraPose {
  const { theta, phi } = sphericalFromCartesian(...BOOT_CAMERA_POSITION);
  return {
    target: boundsCenter(bounds),
    radius: fitRadius(bounds, radians(DEFAULT_CAMERA_FOV), width / height),
    theta,
    phi,
  };
}

export function pictureCamera(
  {
    target,
    radius,
    theta,
    phi,
    fov: degrees = DEFAULT_CAMERA_FOV,
    roll = 0,
  }: CameraPose,
  { width, height }: PictureView,
): PictureCamera {
  const offset = sphericalToCartesian({ radius, theta, phi });
  const position = target.map((t, axis) => t + offset[axis]) as Vec3;
  const forward = unit(offset.map((v) => -v) as Vec3);
  const right = unit(cross(forward, cameraUpVector(position, target, roll)));
  const fov = radians(degrees);
  return {
    position,
    right,
    up: cross(right, forward),
    forward,
    radius,
    fov,
    slope: (Math.tan(fov / 2) * Math.min(width, height)) / height,
    zoom: deepZoomMagnification(degrees),
  };
}

/** Where the picture lies on that canvas, for a picture so many pixels along
 * each edge: the canvas's size in those pixels, and the picture's left bottom
 * corner on it. */
export function pictureOnCanvas(
  { width, height }: PictureView,
  size: number,
): { extent: [number, number]; offset: [number, number] } {
  const scale = size / Math.min(width, height);
  const extent: [number, number] = [width * scale, height * scale];
  return {
    extent,
    offset: [(extent[0] - size) / 2, (extent[1] - size) / 2],
  };
}

const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

const unit = (v: Vec3): Vec3 => {
  const length = Math.hypot(...v) || 1;
  return [v[0] / length, v[1] / length, v[2] / length];
};
