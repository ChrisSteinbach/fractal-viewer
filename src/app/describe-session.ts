/**
 * The "Describe" dialog's session: the words for the scene on screen, the
 * scene link held while the dialog is open, and what a late short link may
 * still overwrite. `describe.ts` derives the words.
 */
import { mulberry32 } from "../fractal/rng";
import { describeScene } from "./describe";
import type { PanelDialogsHandlers } from "./panel-dialogs";
import type { ShortenOutcome } from "./shorten-url";
import { RENDERER_NAMES, type AppState, type RenderMode } from "./state-model";
import { displayedIsNonFlat } from "./on-screen";
import type { Ui } from "./ui";

export interface DescribeSessionDeps {
  state: () => AppState;
  /** Whether the scene uses a local mesh, which no link can carry. */
  meshScene: () => boolean;
  /** The link Copy link would make now, and the renderer it opens in. */
  linkToScreen: () => { url: string; renderMode: RenderMode };
  shorten: (url: string) => Promise<ShortenOutcome>;
  copy: (text: string) => Promise<boolean>;
  ui: Pick<
    Ui,
    | "paletteNameFor"
    | "openDescribe"
    | "setDescribeText"
    | "describeTextValue"
    | "setDescribeLinkAvailability"
    | "flashToast"
  >;
}

export type DescribeHandlers = Omit<PanelDialogsHandlers, "onWatchBuild">;

export function createDescribeSession(deps: DescribeSessionDeps): {
  handlers: DescribeHandlers;
} {
  const { ui } = deps;
  // A fresh random seed per open and reroll: the reroll's whole point is a
  // new phrasing, and describeScene is deterministic in its seed, so the
  // same seed always re-yields the same text within a session.
  const newSeed = () => Math.floor(Math.random() * 0x7fffffff);
  let seed = 0;
  let includeLink = false;

  // The optional link is the SAME one Copy link makes, but a
  // multi-kilobyte #v1= hash is far past what a microblog post can carry,
  // so it SHORTENS through da.gd (shorten-url.ts; is.gd and v.gd refuse
  // this domain outright — one shared backend, one blocklist, measured).
  // The link is HELD
  // ONCE per dialog session: the describe modal blocks every scene edit,
  // so the pose at hold time is the scene being posted, and the only thing
  // that moves behind the modal is automatic motion — a moving destination
  // must not churn the link (or re-ask the shortener) under the user's
  // composing. The hold carries its own short link once the service
  // answers (rerolls then recompose instantly, same URL), a pending flag
  // so overlapping recomposes never double-ask, and the swap lands only
  // when the user has not edited the textarea meanwhile — their edits beat
  // our refinement, the stale-but-honest rule thumbnail-patch.ts carries.
  let hold: {
    long: string;
    renderMode: RenderMode;
    short: string | null;
    pending: boolean;
  } | null = null;
  let lastDescription = "";
  let lastWritten = "";

  const refresh = (): void => {
    const state = deps.state();
    const description = describeScene({
      state,
      nonFlat: displayedIsNonFlat(state),
      renderMode: state.renderMode,
      paletteName: (control, id) => ui.paletteNameFor(control, id),
      rng: mulberry32(seed),
    });
    lastDescription = description;
    // The link is refused for mesh scenes exactly as Copy link refuses
    // them (the checkbox is disabled there; this guard keeps a stale
    // checked state from shipping one anyway).
    if (!includeLink || deps.meshScene()) {
      hold = null;
      lastWritten = description;
      ui.setDescribeText(description);
      return;
    }
    if (hold === null) {
      const { url, renderMode } = deps.linkToScreen();
      hold = { long: url, renderMode, short: null, pending: false };
    }
    const held = hold;
    const note = (): string | undefined => {
      const facts = [
        held.renderMode === "points"
          ? null
          : `opens in ${RENDERER_NAMES[held.renderMode]}`,
        held.short ? "shortened via da.gd" : null,
      ].filter((fact) => fact !== null);
      return facts.length > 0 ? `link ${facts.join(", ")}` : undefined;
    };
    const text = `${description}\n\n${held.short ?? held.long}`;
    lastWritten = text;
    ui.setDescribeText(text, note());
    if (held.short === null && !held.pending) {
      held.pending = true;
      void deps.shorten(held.long).then((outcome) => {
        held.pending = false;
        if (!outcome.ok) return; // keep the full link for this hold
        held.short = outcome.shortUrl;
        // The swap lands only if the box is still on, this hold is still
        // the dialog's, and the user has not edited the textarea.
        if (
          !includeLink ||
          hold !== held ||
          ui.describeTextValue() !== lastWritten
        ) {
          return;
        }
        const swapped = `${lastDescription}\n\n${held.short}`;
        lastWritten = swapped;
        ui.setDescribeText(swapped, note());
      });
    }
  };

  return {
    handlers: {
      onDescribeOpen: () => {
        seed = newSeed();
        includeLink = false;
        hold = null; // a fresh dialog session re-holds the link
        ui.setDescribeLinkAvailability(!deps.meshScene());
        ui.openDescribe();
        refresh();
      },
      onDescribeReroll: () => {
        seed = newSeed();
        refresh(); // the hold survives: a reroll re-words, not re-links
      },
      onDescribeCopy: () => {
        void deps
          .copy(ui.describeTextValue())
          .then((ok) =>
            ui.flashToast(
              ok ? "Description copied" : "Couldn't copy the description",
            ),
          );
      },
      onDescribeLinkChange: (include) => {
        includeLink = include;
        // Turning the link off (and therefore back on) re-holds at the
        // CURRENT pose — the checkbox is the user's "link to what I see
        // now" gesture, same as Copy link's.
        if (!include) hold = null;
        refresh();
      },
    },
  };
}
