/** Exact paired transform edits around a fixed document and view. */
import type { Transform } from "../shape/types";
import { clone3 } from "../shape/vec";
import { MAX_GUIDE_SCALE } from "./constants";
import { degToRad, radToDeg } from "./editor-axis";
import type { SceneSnapshot } from "./scene-snapshot";
import { MAX_W_ANGLE, MIN_W_ANGLE } from "./state-params";

interface SweepParameter {
  id: string;
  label: string;
  degrees: boolean;
  defaultStep: number;
  range?: readonly [number, number];
  fourD?: true;
  read(map: Transform): number;
  write(map: Transform, value: number): Transform;
}

export type SweepTarget = number | "final";

export interface SweepAxis {
  parameter: string;
  step: number;
}

export interface SweepCell {
  x: number;
  y: number;
  scene: SceneSnapshot | null;
  reason?: string;
}

const OFFSETS = [-2, -1, 0, 1, 2] as const;
export const SWEEP_CENTER = 12;

const CARTESIAN = [
  ["position", "Position", false, 0.05],
  ["rotation", "Rotation", true, 5],
  ["scale", "Scale", false, 0.05],
] as const;

const PARAMETERS: readonly SweepParameter[] = [
  ...CARTESIAN.flatMap(([field, label, degrees, defaultStep]) =>
    (["X", "Y", "Z"] as const).map<SweepParameter>((axis, index) => ({
      id: `${field}-${axis.toLowerCase()}`,
      label: `${label} ${axis}`,
      degrees,
      defaultStep,
      ...(field === "scale"
        ? { range: [-MAX_GUIDE_SCALE, MAX_GUIDE_SCALE] }
        : {}),
      read: (map) => map[field][index],
      write: (map, value) => {
        const channel = clone3(map[field]);
        channel[index] = value;
        return { ...map, [field]: channel };
      },
    })),
  ),
  {
    id: "position-w",
    label: "Position W",
    degrees: false,
    defaultStep: 0.05,
    fourD: true,
    read: (map) => map.w?.position ?? 0,
    write: (map, position) => ({ ...map, w: { ...map.w, position } }),
  },
  ...(["xw", "yw", "zw"] as const).map<SweepParameter>((plane) => ({
    id: `rotation-${plane}`,
    label: `Rotation ${plane.toUpperCase()}`,
    degrees: true,
    defaultStep: 5,
    range: [MIN_W_ANGLE, MAX_W_ANGLE],
    fourD: true,
    read: (map) => map.w?.rotation?.[plane] ?? 0,
    write: (map, value) => ({
      ...map,
      w: { ...map.w, rotation: { ...map.w?.rotation, [plane]: value } },
    }),
  })),
];

export function sweepParameters(
  scene: SceneSnapshot,
): readonly SweepParameter[] {
  return PARAMETERS.filter(
    (parameter) => !parameter.fourD || scene.fourD !== undefined,
  );
}

export function sweepMap(
  scene: SceneSnapshot,
  target: SweepTarget,
): Transform | undefined {
  return (
    (target === "final" ? scene.finalTransform : scene.transforms[target]) ??
    undefined
  );
}

function series(map: Transform, parameter: SweepParameter, step: number) {
  const center = parameter.read(map);
  const modelStep = parameter.degrees ? degToRad(step) : step;
  return OFFSETS.map((offset) => {
    const value = offset === 0 ? center : center + offset * modelStep;
    const display = parameter.degrees ? radToDeg(value) : value;
    const range = parameter.range;
    const valid =
      Number.isFinite(display) &&
      (offset === 0 || !range || (value >= range[0] && value <= range[1]));
    return {
      offset,
      value,
      valid,
      display,
    };
  });
}

/** Each column changes the horizontal setting and each row the vertical one.
 * Offset zero preserves the exact authored value, including absent fields. */
export function parameterSweep(
  scene: SceneSnapshot,
  target: SweepTarget,
  horizontal: SweepAxis,
  vertical: SweepAxis,
): SweepCell[] {
  const map = sweepMap(scene, target);
  const options = sweepParameters(scene);
  const x = options.find((option) => option.id === horizontal.parameter);
  const y = options.find((option) => option.id === vertical.parameter);
  if (
    !map ||
    !x ||
    !y ||
    x === y ||
    ![horizontal.step, vertical.step].every(
      (step) => Number.isFinite(step) && step > 0,
    )
  ) {
    return [];
  }
  const columns = series(map, x, horizontal.step);
  const rows = series(map, y, vertical.step).reverse();
  return rows.flatMap((row) =>
    columns.map((column): SweepCell => {
      const values = { x: column.display, y: row.display };
      const invalid = !column.valid ? x : !row.valid ? y : null;
      if (invalid) {
        return {
          ...values,
          scene: null,
          reason: `${invalid.label} is outside its range.`,
        };
      }
      if (column.offset === 0 && row.offset === 0) return { ...values, scene };
      const across = column.offset === 0 ? map : x.write(map, column.value);
      const changed = row.offset === 0 ? across : y.write(across, row.value);
      const candidate =
        target === "final"
          ? { ...scene, finalTransform: changed }
          : {
              ...scene,
              transforms: scene.transforms.map((entry, index) =>
                index === target ? changed : entry,
              ),
            };
      return { ...values, scene: candidate };
    }),
  );
}
