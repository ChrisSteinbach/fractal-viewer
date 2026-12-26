/**
 * How far the picture gives way to the panel. On a wide screen the open panel
 * covers the right edge of the canvas, so the view is centered in what is left,
 * and everything that frames a shape does so clear of the panel. It glides there
 * and back as the panel opens and closes.
 */
import type { FrameGap } from "./app-clock";

export interface PanelInsetDeps {
  /** What the panel covers now, in CSS pixels. */
  readonly covered: () => number;
  readonly gap: Pick<FrameGap, "next">;
  readonly reducedMotion: () => boolean;
  readonly show: (px: number) => void;
}

export class PanelInset {
  private shown = 0;

  constructor(private readonly app: PanelInsetDeps) {
    this.snap();
  }

  /** How far it gives way now, in CSS pixels. */
  get px(): number {
    return this.shown;
  }

  /** Be there at once. */
  snap(): void {
    this.move(this.app.covered());
  }

  /** One frame of the page. */
  tick(now: number): void {
    const { covered, gap, reducedMotion } = this.app;
    const seconds = gap.next(now);
    const target = covered();
    const left = target - this.shown;
    if (left === 0) return;
    const there = reducedMotion() || Math.abs(left) < 0.5;
    this.move(
      there ? target : this.shown + left * (1 - Math.exp(-10 * seconds)),
    );
  }

  private move(px: number): void {
    this.shown = px;
    this.app.show(px);
  }
}
