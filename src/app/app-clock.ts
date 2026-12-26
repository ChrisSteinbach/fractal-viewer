/**
 * The time that everything on the way to a picture runs by: the timeline, the
 * glides of camera and 4D view, the morphs. It is real time, except while a
 * clip is made frame by frame. Then it stands still at the frame that is being
 * drawn, so a slow computer, or a tab in the background, cannot change what a
 * frame shows.
 */
export class AppClock {
  private frame: number | null = null;
  private readonly gaps: FrameGap[] = [];

  /** In ms, on the scale of `performance.now()`. */
  readonly now = (): number => this.frame ?? performance.now();

  /** Stand still at `ms`. */
  standAt(ms: number): void {
    if (this.frame === null) this.jumpTo(ms);
    this.frame = ms;
  }

  /** Go on in real time, which may well be earlier. */
  release(): void {
    this.frame = null;
    this.jumpTo(performance.now());
  }

  /** The time from frame to frame, for something that moves with each. */
  gap(): FrameGap {
    const gap = new FrameGap(this.now());
    this.gaps.push(gap);
    return gap;
  }

  private jumpTo(ms: number): void {
    for (const gap of this.gaps) gap.restart(ms);
  }
}

/** What moves a little with each frame must not jump when the page comes back
 * from the background, nor when a clip begins or ends and the time with it. */
export class FrameGap {
  constructor(private last: number) {}

  /** A frame at `now`: the seconds since the one before, a tenth at most. */
  next(now: number): number {
    const seconds = Math.min((now - this.last) / 1000, 0.1);
    this.last = now;
    return seconds;
  }

  restart(now: number): void {
    this.last = now;
  }
}
