/** Fold run bounds for the 3D and 4D WGSL descents.
 *
 * The box selector advances x first. A run that shares a prefix of slower
 * axes can be skipped if every branch would leave the frontier and best
 * distance alone. Take the least directional term and least squared
 * coordinate on each open axis before testing the existing stage-2 bounds.
 * The region floor keeps only fixed axes. These are lower bounds on all
 * members of the run, and the frontier key and best can only tighten.
 */
export function foldGroupSkipVars(dimension: 3 | 4): string {
  return `          var fanDir = vec${dimension}f(0.0);
          var fanSq = vec${dimension}f(0.0);
`;
}

export function foldGroupSkipText(
  dimension: 3 | 4,
  width: string,
  schedule: boolean,
  guard: string,
): string {
  const floats = `vec${dimension}f`;
  const uints = `vec${dimension}u`;
  const wide = dimension === 3 ? 27 : 81;
  const direction = dimension === 3 ? "m.bnb.xyz" : "m.bnb";
  const translation = dimension === 3 ? "m.bnb.w" : "m.p1.x";
  const sigma = dimension === 3 ? "m.p1.x" : "m.p1.y";
  const selectors =
    dimension === 3
      ? "run, run / 3u, run / 9u"
      : "run, run / 3u, run / 9u, run / 27u";
  const axisWidths = dimension === 3 ? "1u, 3u, 9u" : "1u, 3u, 9u, 27u";
  const secondWidest =
    dimension === 3
      ? ""
      : `
                  } else if (run % 27u == 0u) {
                    runSize = 27u;`;
  return `              if (kind != 2u${guard}) {
                let run = select(b, b % ${wide}u, kind == 3u);
                if (run % 3u == 0u) {
                  if (run == 0u) {
                    fanDir = min(${direction} * pre0, min(${direction} * pre1, ${direction} * pre2));
                    fanSq = min(pre0 * pre0, min(pre1 * pre1, pre2 * pre2));
                  }
                  let sel = ${uints}(${selectors}) % ${uints}(3u);
                  let isId = sel == ${uints}(0u);
                  let isUp = sel == ${uints}(1u);
                  let runPre = select(select(pre2, pre1, isUp), pre0, isId);
                  let runRd = select(select(dDn, dUp, isUp), max(dUp, dDn), isId);
                  let levelR = ${schedule ? "scheduleBound(depth + 1u).w" : "R"};
                  let levelEscape = ${schedule ? "scheduleEscapeRadius(depth + 1u)" : "params.escapeRadius"};
                  let runScale = pScale * m.p0.z * sfSigma;
                  // The widest run that opens at this branch, then its first
                  // sub-runs in turn.
                  var runSize = 3u;
                  if (run == 0u) {
                    runSize = ${wide}u;${secondWidest}
                  } else if (run % 9u == 0u) {
                    runSize = 9u;
                  }
                  var skipRun = false;
                  for (; runSize >= 3u; runSize /= 3u) {
                    let fixedAxis = ${uints}(${axisWidths}) >= ${uints}(runSize);
                    let runFloor = max(
                      pFloor,
                      pScale * absW * m.fold.w * max(
                        sfRd,
                        sfSigma * length(select(${floats}(0.0), runRd, fixedAxis)),
                      ),
                    );
                    // r >= dot(bnb, pre) + |invT| and r >= sigma |pre| - |invT|.
                    let rDir = ${translation} +
                      dot(select(fanDir, ${direction} * runPre, fixedAxis), ${floats}(1.0));
                    let rSig = ${sigma} * sqrt(
                      dot(select(fanSq, runPre * runPre, fixedAxis), ${floats}(1.0)),
                    ) - ${translation};
                    let rLow = max(rDir, rSig);
                    // Past the kept set (escaped, or outside the ball with
                    // a key the full frontier refuses), a child only folds
                    // its certificate.
                    let leavesKept = rLow > levelEscape || (
                      keptCount == ${width} && rLow > levelR &&
                      pScale * (rLow - levelR) >= fnWorstKey
                    );
                    if (
                      (runFloor > 0.0 && runFloor >= best) ||
                      (leavesKept && runScale * (rLow - levelR) >= best)
                    ) {
                      skipRun = true;
                      break;
                    }
                  }
                  if (skipRun) {
                    b += runSize - 1u;
                    continue;
                  }
                }
              }
`;
}
