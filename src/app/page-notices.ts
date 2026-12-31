/**
 * What the page says when something goes wrong or changes under it: the fatal
 * error box, the "Render failed" notice, the update banner and the report of
 * an uncaught error.
 */

/** Replace the loading screen with an error that ends the start-up. */
export function showError(message: string): void {
  const loading = document.getElementById("loading");
  const error = document.getElementById("error");
  if (loading) loading.style.display = "none";
  if (error) {
    error.textContent = message;
    error.style.display = "block";
  }
  console.error("Fractal Explorer:", message);
}

/**
 * Shown when register-sw.ts reports an update. Usually that means the new
 * worker is still WAITING for this page to say go — so the banner now
 * appears before anything breaks, not after — but it also still covers the
 * rarer took-over-without-asking case (another tab already accepted).
 * Reload hands off to register-sw.ts's accept dance: message the waiting
 * worker and reload once it takes over, or, in the already-took-over case,
 * just reload. Dismissible either way; never forces the reload.
 */
export function showUpdateBanner(acceptUpdate: () => void): void {
  const banner = document.getElementById("updateBanner");
  const reload = document.getElementById("updateReloadBtn");
  const dismiss = document.getElementById("updateDismissBtn");
  if (!banner || !reload || !dismiss) return;
  // onclick assignment (not addEventListener) so repeated controllerchange
  // events — one per deploy landing while this tab stays open — rewire
  // idempotently instead of stacking duplicate listeners.
  reload.onclick = () => acceptUpdate();
  dismiss.onclick = () => banner.classList.add("hidden");
  banner.classList.remove("hidden");
}

let renderErrorRevision = 0;

/** At render entry, capture the notice its first picture can dismiss. */
export function renderErrorRecovery(): () => void {
  const revision = renderErrorRevision;
  return () => {
    if (revision === renderErrorRevision) {
      document.getElementById("renderError")?.classList.add("hidden");
    }
  };
}

/**
 * Small dismissible notice (top-center, so it never overlaps the bottom-
 * center update banner) shown when a renderer fails. When a failure returns
 * to the explorer, the notice explains why the requested renderer went away.
 * Two forms of the message:
 *
 *  - Default ("try reloading"): a worker that fails to LOAD or
 *    crashes (`worker.onerror`). A reload often clears this (a stale-deploy
 *    404 — which the update banner also covers proactively — or a
 *    transient load fault). The bare load-failure Event carries nothing
 *    worker-specific to show, so the fixed hint is all we can offer.
 *  - Custom: a loaded worker posts an "error" event because an
 *    accumulate step failed at runtime. A reload won't reliably fix a compute
 *    fault, so callers pass a message that states what happened. (The
 *    technical detail stays in the console.error alongside the call.)
 *
 * The span text is set on every call so a custom message can never stick and
 * mislabel a later default (load-failure) notice.
 */
export function showRenderError(
  message = "Render failed — try reloading.",
): void {
  const notice = document.getElementById("renderError");
  const dismiss = document.getElementById("renderErrorDismissBtn");
  if (!notice || !dismiss) return;
  renderErrorRevision++;
  const text = notice.querySelector("span");
  if (text) text.textContent = message;
  // onclick (not addEventListener) so repeated worker failures rewire the
  // dismiss handler idempotently instead of stacking duplicate listeners.
  dismiss.onclick = () => notice.classList.add("hidden");
  notice.classList.remove("hidden");
}

/** The words for a thrown or rejected value, short enough for the error box. */
function describeCrash(value: unknown): string {
  try {
    if (value instanceof Error) return value.message;
    if (typeof value === "string") return value;
    if (typeof value === "number" || typeof value === "boolean") {
      return String(value);
    }
    if (typeof value === "object" && value !== null) {
      // JSON.stringify returns undefined for exotic objects (a toJSON that
      // yields one), and an unbounded reason would flood the box.
      const text = JSON.stringify(value) ?? "";
      if (!text) return "unknown error";
      return text.length > 200 ? `${text.slice(0, 200)}…` : text;
    }
    return "unknown error";
  } catch {
    return "unknown error";
  }
}

/**
 * Put a session's first uncaught error or unhandled rejection in the error
 * box. Start-up failures are main()'s own to catch; without this a later one
 * reaches only the console. Only the FIRST one shows, so a mid-session storm
 * cannot spam it (and a healthy start must never show it: the live-site gate
 * asserts #error empty). Neither handler calls preventDefault, so the
 * browser's own console report is untouched, and both must never throw.
 */
export function installCrashReporting(target: Window = window): void {
  let latched = false;
  const report = (value: unknown): void => {
    if (latched) return;
    latched = true;
    showError(`Something went wrong: ${describeCrash(value)}`);
  };
  target.addEventListener("error", (event) => {
    report(event.message || event.error);
  });
  target.addEventListener("unhandledrejection", (event) => {
    report(event.reason);
  });
}
