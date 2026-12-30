/**
 * What a subject block does to the rest of the panel. A Sphere inversion, a Menger
 * carve and a Sphairahedron each stand in for the maps (`state-subjects.ts`,
 * `replacingBlock`), so the sections that only the maps read rest while one does:
 * every control stays visible and is off, described by the one note that says how to
 * get it back (docs/panel-ia.md).
 *
 * ORDER. {@link ReplacedSections.release} runs before the owners of those controls
 * paint and {@link ReplacedSections.rest} after them, and again after each part that
 * is built anew. What was turned off here is marked, so that only that is turned on
 * again and an owner's own refusal stays (Remove, with one map left).
 */
import type { AppState } from "./state-model";
import { replacingBlock, type ReplacingBlock } from "./state-subjects";

/** What the panel calls each of them. */
const NAMES: Record<ReplacingBlock, string> = {
  sphereInversion: "Sphere inversion",
  mengerTwist: "Menger carve",
  sphairahedron: "Sphairahedron",
};

/** The one reason that every setting carries which a block leaves unread. It names
 * the way back; the setting's own label says what rests. */
export function turnOffReason(block: ReplacingBlock): string {
  return `Turn off ${NAMES[block]} to edit.`;
}

type Control =
  | HTMLInputElement
  | HTMLSelectElement
  | HTMLButtonElement
  | HTMLTextAreaElement;

/** Auto-update is no part of the maps: it also says when a block's own points are
 * drawn again. */
function controlsOf(section: HTMLElement): Control[] {
  return Array.from(
    section.querySelectorAll<Control>("input, select, button, textarea"),
  ).filter((control) => control.id !== "autoUpdate");
}

function describe(control: Control, by: string, on: boolean): void {
  const ids = (control.getAttribute("aria-describedby") ?? "")
    .split(/\s+/)
    .filter((id) => id !== "" && id !== by);
  if (on) ids.push(by);
  if (ids.length > 0) control.setAttribute("aria-describedby", ids.join(" "));
  else control.removeAttribute("aria-describedby");
}

export class ReplacedSections {
  private readonly sections: readonly {
    section: HTMLElement;
    note: HTMLElement;
  }[];
  private present: ReplacingBlock | null = null;

  constructor(
    byId: <T extends HTMLElement>(id: string) => T,
    /** Writes a note only where it changes (a screen reader reads each write). */
    private readonly write: (note: HTMLElement, text: string) => void,
  ) {
    this.sections = [
      ["transformsSection", "transformsDormantNote"],
      ["xaosSection", "xaosDormantNote"],
      ["symmetrySection", "symmetryDormantNote"],
      ["scheduleSection", "scheduleDormantNote"],
    ].map(([section, note]) => ({ section: byId(section), note: byId(note) }));
  }

  /** What the panel calls the block that stands in for the maps, if one does. */
  get replacedBy(): string | null {
    return this.present && NAMES[this.present];
  }

  /** Why a setting of the maps cannot be edited, or nothing. */
  get reason(): string {
    return this.present ? turnOffReason(this.present) : "";
  }

  /** Whether the points on screen are a block's that has no balloon echo. A Menger
   * carve's have one. */
  get withoutEcho(): boolean {
    return this.present !== null && this.present !== "mengerTwist";
  }

  /** Follow the document, before the owners paint. */
  release(state: AppState): void {
    const block = replacingBlock(state);
    if (block === this.present) return;
    this.present = block;
    for (const { section, note } of this.sections) {
      this.write(note, this.reason);
      note.classList.toggle("hidden", block === null);
      for (const control of controlsOf(section)) {
        if (control.dataset.replaced !== undefined) {
          control.disabled = false;
          delete control.dataset.replaced;
        }
        describe(control, note.id, false);
      }
    }
  }

  /** Turn off what the owners have painted. */
  rest(): void {
    if (this.present === null) return;
    for (const { section, note } of this.sections) {
      for (const control of controlsOf(section)) {
        if (!control.disabled) {
          control.disabled = true;
          control.dataset.replaced = "";
        }
        describe(control, note.id, true);
      }
    }
  }
}
