/**
 * The time that everything on the way to a picture runs by: the timeline, the
 * glides of camera and 4D view, the morphs. It is real time, except while a
 * clip is made frame by frame. Then it stands still at the frame that is being
 * drawn, so a slow computer, or a tab in the background, cannot change what a
 * frame shows.
 */
export class AppClock {
  private frame: number | null = null;

  /** In ms, on the scale of `performance.now()`. */
  readonly now = (): number => this.frame ?? performance.now();

  /** Stand still at `ms`. */
  standAt(ms: number): void {
    this.frame = ms;
  }

  /** Go on in real time, which may well be earlier. */
  release(): void {
    this.frame = null;
  }
}
