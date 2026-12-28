/**
 * The tracers' JS-side preprocessor and size rule: variant arms are
 * resolved here, and a resolved source past the strip threshold loses its
 * comments and indentation before the driver sees it. Plain string work:
 * no Three.js, no DOM.
 */

/** Strip `//` comments, blank lines and indentation (GLSL has no string
 * literals to confuse this, and the probe body carries no preprocessor
 * directives that would need column 0 to themselves). The probe instance
 * ships stripped because fragment SOURCE SIZE is what Mesa's fold link
 * prices (see resolveVariantArms: ~68KB links in ~25s, ~80KB crashed) —
 * the public instance keeps its commentary and its exact shipped bytes. */
export const stripGlslComments = (glsl: string): string =>
  glsl
    .split("\n")
    .map((line) => {
      const ix = line.indexOf("//");
      return (ix === -1 ? line : line.slice(0, ix)).trim();
    })
    .filter((line) => line.length > 0)
    .join("\n");

/** Whole-source stripper: block comments first (the uniform docs), then
 * {@link stripGlslComments}'s line-comment/blank/indent pass. BORN for the
 * ground-plane variants — the plane arm's text pushed the shared
 * fold/affine source past the measured Mesa crash cliff, and raw SOURCE
 * size is what that compiler prices, comments included (see
 * resolveVariantArms) — and GENERALIZED to the size rule at
 * {@link SURFACE_GLSL_STRIP_BYTES}, which is what a reader has to know
 * before believing the rest of this comment: it runs for every DESCENT
 * variant today, floor or no floor, because every one of them resolves
 * past the threshold. Stripping emits the identical token stream, and the
 * plane variants were NEW programs with no shipped-bytes baseline to
 * preserve — the probe instance's exact precedent, one level up. The arms
 * that stay UNDER the threshold are the ones that keep their commentary
 * verbatim: escape, bulb, and the 4D tracer's plain arm.
 * Driver-side `#` directives survive (they are not comments; leading
 * whitespace before `#` was
 * legal anyway and the trim leaves them at column 0). */
export function stripGlslSource(glsl: string): string {
  return stripGlslComments(glsl.replace(/\/\*[\s\S]*?\*\//g, ""));
}

/**
 * Resolve the SURFACE_ESCAPE / SURFACE_FOLD_LENS preprocessor arms (and,
 * since, the bulb, balloon, ground-plane and finish arms — every key
 * surfaceFragmentResolvedFor passes) JS-SIDE, so the source each variant
 * hands the driver contains ONLY its own bodies. Measured necessity, not tidiness: Mesa's compiler sits on a
 * knife's edge with the fold-frontier variant — the shipped ~68KB source
 * links (in ~25s), but the SAME compiled tokens preceded by the
 * lens/escape variants' preprocessor-dead text pushed the source past 80KB
 * and the compile crashed outright, twice per session (empty info log,
 * lost context — the exact failure signature the fold branch sweep first
 * produced, resurrected by nothing but source growth). SURFACE_FOLDS stays
 * a driver-side define, exactly as shipped and measured. Handles the two
 * names' `#if` / `#else` / `#endif` with proper nesting bookkeeping for
 * every OTHER `#if`-family directive encountered inside their arms (those
 * lines pass through untouched for the driver).
 */
export function resolveVariantArms(
  source: string,
  values: Record<string, number>,
): string {
  const out: string[] = [];
  // Each frame: whether this level is one of OURS, and whether lines at
  // this level are emitted (parent activity folded in).
  const stack: { mine: boolean; active: boolean }[] = [];
  const emitting = () => stack.every((f) => f.active);
  for (const line of source.split("\n")) {
    const directive = /^\s*#(if|ifdef|ifndef|else|elif|endif)\b(.*)$/.exec(
      line,
    );
    if (directive) {
      const [, kind, rest] = directive;
      if (kind === "if") {
        const name = rest.trim();
        if (name in values) {
          stack.push({ mine: true, active: emitting() && values[name] !== 0 });
          continue; // our directive lines never reach the driver
        }
        stack.push({ mine: false, active: emitting() });
        if (emitting()) out.push(line);
        continue;
      }
      if (kind === "ifdef" || kind === "ifndef") {
        stack.push({ mine: false, active: emitting() });
        if (emitting()) out.push(line);
        continue;
      }
      const top = stack[stack.length - 1];
      if (top?.mine) {
        if (kind === "else") {
          const parent = stack.slice(0, -1).every((f) => f.active);
          top.active = parent && !top.active;
        } else if (kind === "endif") {
          stack.pop();
        }
        // elif never appears in our arms.
        continue;
      }
      if (kind === "endif") stack.pop();
      if (emitting() || kind === "endif") {
        // Non-our directives pass through whenever their region emits;
        // the emitting() check above already reflects the post-pop state
        // for endif.
        if (stack.every((f) => f.active)) out.push(line);
      }
      continue;
    }
    if (emitting()) out.push(line);
  }
  return out.join("\n");
}

/**
 * Resolved-source size past which {@link surfaceFragmentFor} strips
 * comments and indentation before handing the driver a program.
 *
 * TWO SIZES, AND EVERY FIGURE IN THIS FILE MUST SAY WHICH IT IS. The
 * RESOLVED source — {@link surfaceFragmentResolvedFor} — is what this
 * threshold is compared against. The EMITTED source —
 * {@link surfaceFragmentFor} — is what the driver walks, and the ONLY
 * size the Mesa cliff applies to. For the descent variants they differ by
 * about 3x, so quoting one against the other's threshold is how a reader
 * concludes there is 1KB of room where there are 50. That mistake was
 * shipped in this file's own comments for weeks: the fold-lens variant
 * was described as "~79KB" against an "~80KB" cliff when it resolves at
 * 86223 B and reaches the driver at 28958 B.
 *
 * The three measurements this file has paid for, all on Mesa/Iris and all
 * of EMITTED source: ~68KB linked (in ~25s), ~80KB was called the cliff,
 * and 82.2KB crashed the compiler outright — empty info log, lost
 * context. All three predate the strip, so for them the two sizes WERE
 * the same number, which is how the distinction got lost. Stripping emits
 * the identical token stream, so the choice is only ever about how many
 * bytes the compiler has to walk.
 *
 * 64KB sits below the first of those, which is what makes the cliff
 * structurally unreachable rather than merely distant: a resolved source
 * under the threshold is emitted whole and so is under 64KB by
 * definition, and one over it is stripped to roughly a third, so reaching
 * 82.2KB emitted would take ~190KB resolved — where the whole UNRESOLVED
 * template, every arm live at once, is 142130 B. The largest emitted
 * source of any variant today is escape+balloon's 64681 B — a
 * measurement-only pairing, since balloon is IFS-only and escape is
 * forward — and it is unstripped precisely because it is under the
 * threshold. With the FINISH arm on that same pairing is the one whose
 * strip status flips (66714 B resolved, emitted stripped at 13180 B),
 * which is the benign event the threshold exists to make benign.
 *
 * So the threshold decides READABILITY, not safety. Every DESCENT variant
 * resolves past it and strips; the two forward-orbit arms stay under it
 * and keep their comments — escape 55845 B (9691 B of headroom), bulb
 * 39357 B (26179 B); with the finish arm on, escape 57878 B (7658 B) and
 * bulb 41390 B (24146 B) — which is where a reader most often wants to
 * see the shipped source. A test gates those two, finish on and off — not
 * the figures, which any edit moves, but the property they buy: "keeps
 * the two shipped forward arms under the strip threshold". It has to read
 * the RESOLVED length to do it, because crossing the threshold turns
 * stripping ON and drops the emitted length to a third, so an
 * emitted-length assertion passes MORE comfortably at exactly the moment
 * the property breaks. Every other
 * current size lives in `docs/surface-glsl-tracers.md`, measured per
 * change — the split that kept the 4D tracer's table right while this
 * file's prose rotted.
 */
export const SURFACE_GLSL_STRIP_BYTES = 64 * 1024;

/** A finite number as a GLSL float literal — `shapes.ts`'s `lit` rule
 * (String round-trips f64 exactly; a bare integer gains `.0`). Used for
 * the trap's baked normalizer. */
export function glslFloatLit(x: number): string {
  if (!Number.isFinite(x)) {
    throw new Error(`surface-material: non-finite baked constant (${x})`);
  }
  const s = String(x);
  return /[.e]/.test(s) ? s : `${s}.0`;
}
