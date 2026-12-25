/**
 * Whether this page may draw on WebGPU, for Surface and for Glass, and how it
 * finds out.
 *
 * That the browser has the API says little: Firefox has it where no graphics
 * card answers, and a scene that only WebGPU can draw would open just to close
 * again. So a card is asked for as the page starts, and asked again a little
 * later, for a fresh page can be quicker than the browser's own graphics
 * process: MEASURED 6 of 6 times on an RX 7900 XTX in Chrome, which left a
 * fast machine on WebGL without a word (surface-compute-reprobe.ts). The door
 * of a Surface session asks once more.
 */
import type { SurfaceComputeBlock } from "./render-backend";
import {
  probeAdapterWithRetries,
  surfaceComputeReprobeDue,
} from "./surface-compute-reprobe";

export interface WebgpuAccessDeps {
  /** Whether the browser has WebGPU at all. */
  readonly supported: () => boolean;
  /** Ask for a graphics card now: whether one answers. */
  readonly askCard: () => Promise<boolean>;
  readonly now: () => number;
  /** What Surface may do here has changed. */
  readonly onSurfaceChanged: () => void;
  /** So may what Glass may do. */
  readonly onGlassChanged: () => void;
}

export class WebgpuAccess {
  private cardAnswers: boolean;
  private block: SurfaceComputeBlock | null;
  /** When a card last failed to answer. */
  private noCardAt = 0;

  /** `refused` is the person's own word (`?surfacegl`), which no later answer
   * overrules. It is about Surface alone. */
  constructor(
    private readonly app: WebgpuAccessDeps,
    refused: boolean,
  ) {
    this.cardAnswers = app.supported();
    this.block = refused ? "flag" : null;
  }

  /** Whether the browser has WebGPU at all. */
  get supported(): boolean {
    return this.app.supported();
  }

  /** For Surface. */
  get available(): boolean {
    return this.block === null && this.app.supported();
  }

  /** For Glass. */
  get card(): boolean {
    return this.cardAnswers;
  }

  /** Why Surface may not, for the progress row. Null where it may. */
  get refusal(): SurfaceComputeBlock | null {
    return this.block;
  }

  /** The page starts. */
  async askAtStart(): Promise<void> {
    if (this.block !== null || !this.app.supported()) {
      if (this.cardAnswers) await this.askForGlass();
      return;
    }
    const answers = await this.ask();
    if (answers) this.recovered();
    else this.noCard();
    this.cardAnswers = answers;
    this.app.onGlassChanged();
  }

  async askForGlass(): Promise<void> {
    this.cardAnswers = await this.ask();
    this.app.onGlassChanged();
  }

  private ask(): Promise<boolean> {
    return probeAdapterWithRetries({ probe: this.app.askCard });
  }

  /** One question, with nobody willing to wait for a second. */
  askOnce(): Promise<boolean> {
    return this.app.askCard();
  }

  /** Whether a Surface session about to start should ask again: no card
   * answered, and that was a while ago. */
  get worthAsking(): boolean {
    return surfaceComputeReprobeDue({
      block: this.block,
      supported: this.app.supported(),
      unavailableAt: this.noCardAt,
      now: this.app.now(),
    });
  }

  /** What the session's door heard. */
  heard(answers: boolean): void {
    if (answers) this.recovered();
    else this.noCardAt = this.app.now();
  }

  /** A session's renderer failed. No card for it may be over in a moment; a
   * card that died does not come back to this page. */
  failed(why: SurfaceComputeBlock): void {
    this.block = why;
    if (why === "unavailable") this.noCardAt = this.app.now();
  }

  private recovered(): void {
    if (this.block !== "unavailable") return;
    this.block = null;
    this.app.onSurfaceChanged();
  }

  private noCard(): void {
    if (this.block === null) {
      this.block = "unavailable";
      this.app.onSurfaceChanged();
    }
    if (this.block === "unavailable") this.noCardAt = this.app.now();
  }
}
