/** What a settle does after a round of the strip queue. A lost context overrides a
 * nominally complete pass, and a faded scene keeps its preview until its first full
 * round is through. */
export function settleAction(
  result: { lost: boolean; done: boolean; present: boolean },
  frame: { readonly surfaceFirstRoundOpen: boolean },
): "lost" | "advance" | "present" | "wait" {
  if (result.lost) return "lost";
  if (result.done) return "advance";
  return result.present && !frame.surfaceFirstRoundOpen ? "present" : "wait";
}
