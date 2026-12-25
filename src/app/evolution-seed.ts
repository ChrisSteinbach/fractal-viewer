/** One 32-bit seed out of several parts. Each part is framed by its length, so
 * no two lists read alike, and every stream of the Evolution Lab (quality
 * probes, breeding, previews) names itself in the first part to stay
 * independent of the others. */
export function deriveEvolutionSeed(
  parts: readonly (number | string)[],
): number {
  let hash = 0x811c9dc5;
  for (const part of parts) {
    const value = String(part);
    const framed = `${String(value.length)}:${value}`;
    for (let index = 0; index < framed.length; index++) {
      hash ^= framed.charCodeAt(index);
      hash = Math.imul(hash, 0x01000193);
    }
  }
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x7feb352d);
  hash ^= hash >>> 15;
  hash = Math.imul(hash, 0x846ca68b);
  return (hash ^ (hash >>> 16)) >>> 0;
}
