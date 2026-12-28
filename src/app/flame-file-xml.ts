/** How the `.flame` codec writes a number or a string into XML and reads a
 * number back. */

/** Format a number for XML output: 6 decimals, no trailing zeros, no `-0`. */
export function fmt(v: number): string {
  const r = Math.round(v * 1e6) / 1e6;
  return Object.is(r, -0) ? "0" : String(r);
}

/** Escape a string for use inside a double-quoted XML attribute. */
export function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Parse an attribute as a finite number, or `undefined`. */
export function attrNumber(el: Element, name: string): number | undefined {
  const raw = el.getAttribute(name);
  if (raw === null) return undefined;
  const n = Number.parseFloat(raw);
  return Number.isFinite(n) ? n : undefined;
}

/** Clamp into `[0, 1]` — the range `Transform.colorIndex` and
 * `Transform.colorSpeed` are both defined on. */
export function clampUnit(v: number): number {
  return Math.min(1, Math.max(0, v));
}
