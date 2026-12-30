/**
 * The exact primitives every domain of the crossover validator is built from.
 * Each one rejects and returns what it was given: it never repairs, clamps,
 * rounds or copies.
 */
import type { PARAM } from "./state-params";

export type Fields<T> = Readonly<Record<keyof T, true>>;

export function object(
  value: unknown,
  path: string,
  fields: Readonly<Record<string, true>>,
): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new TypeError(`${path} must be an object`);
  }
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    throw new TypeError(`${path} must be a plain object`);
  }
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== "string" || !Object.hasOwn(fields, key)) {
      throw new TypeError(`${path}.${String(key)} is not a crossover field`);
    }
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (
      descriptor === undefined ||
      !("value" in descriptor) ||
      !descriptor.enumerable
    ) {
      throw new TypeError(`${path}.${key} must be an enumerable data field`);
    }
  }
  return value as Record<string, unknown>;
}

export function array(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value)) throw new TypeError(`${path} must be an array`);
  if (Object.getPrototypeOf(value) !== Array.prototype) {
    throw new TypeError(`${path} must be a plain array`);
  }
  for (const key of Reflect.ownKeys(value)) {
    if (key === "length") continue;
    if (
      typeof key !== "string" ||
      !/^(0|[1-9][0-9]*)$/.test(key) ||
      Number(key) >= value.length
    ) {
      throw new TypeError(`${path}.${String(key)} is not an array index`);
    }
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (
      descriptor === undefined ||
      !("value" in descriptor) ||
      !descriptor.enumerable
    ) {
      throw new TypeError(`${path}[${key}] must be an enumerable data entry`);
    }
  }
  for (let index = 0; index < value.length; index += 1) {
    if (!Object.hasOwn(value, index)) {
      throw new TypeError(`${path}[${index}] is missing`);
    }
  }
  return value;
}

export function required(
  record: Record<string, unknown>,
  key: string,
  path: string,
): unknown {
  if (!Object.hasOwn(record, key) || record[key] === undefined) {
    throw new TypeError(`${path}.${key} is required`);
  }
  return record[key];
}

export function finite(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new TypeError(`${path} must be a finite number`);
  }
  return value;
}

export function finiteOptional(
  record: Record<string, unknown>,
  key: string,
  path: string,
): void {
  if (record[key] !== undefined) finite(record[key], `${path}.${key}`);
}

export function boolean(value: unknown, path: string): boolean {
  if (typeof value !== "boolean")
    throw new TypeError(`${path} must be a boolean`);
  return value;
}

export function enumeration(
  value: unknown,
  vocabulary: readonly string[],
  path: string,
): string {
  if (typeof value !== "string" || !vocabulary.includes(value)) {
    throw new TypeError(`${path} has an invalid value`);
  }
  return value;
}

export function tuple(
  value: unknown,
  length: number,
  path: string,
  bounds?: readonly [number, number],
): number[] {
  const entries = array(value, path);
  if (entries.length !== length)
    throw new TypeError(`${path} must have length ${length}`);
  return entries.map((entry, index) => {
    const number = finite(entry, `${path}[${index}]`);
    if (bounds && (number < bounds[0] || number > bounds[1])) {
      throw new RangeError(`${path}[${index}] is outside its authored domain`);
    }
    return number;
  });
}

export function param(
  value: unknown,
  spec: (typeof PARAM)[keyof typeof PARAM],
  path: string,
): number {
  const number = finite(value, path);
  if (number < spec.min || number > spec.max) {
    throw new RangeError(`${path} is outside its authored domain`);
  }
  if (spec.round && !Number.isInteger(number)) {
    throw new RangeError(`${path} must be an integer`);
  }
  if (
    spec.snap !== undefined &&
    Math.abs(number / spec.snap - Math.round(number / spec.snap)) > 1e-12
  ) {
    throw new RangeError(`${path} must be on its authored step`);
  }
  return number;
}
