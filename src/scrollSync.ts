/**
 * Scroll positions shared by the source editor and the rendered preview.
 *
 * The preview reports the source line at its top. The editor reports the
 * line at its top. Each side applies the other's position, and `ScrollLock`
 * drops the report that the application itself caused.
 */

export interface LineMarker {
  readonly line: number;
  readonly top: number;
}

/**
 * How long an editor report can still be the landing of a preview scroll.
 *
 * `revealRange` tells us its new top line on a later turn. A remote window
 * can take longer than a local one. A real editor scroll in that span is
 * kept and applied when the span ends.
 */
export const scrollEchoQuietMs = 400;

const topSlackPx = 1;

/**
 * Source line at the top of a preview scrolled to `scrollTop`.
 *
 * `markers` are in document order, with tops measured the same way the
 * preview scrolls. The line is the last marker that has reached the top.
 * Above the first marker, that marker's line is the start of the document.
 */
export function sourceLineAtScroll(
  markers: readonly LineMarker[],
  scrollTop: number,
): number | undefined {
  const first = markers[0];
  if (first === undefined) {
    return undefined;
  }
  let line = first.line;
  const cutoff = scrollTop + topSlackPx;
  for (const marker of markers) {
    if (marker.top > cutoff) {
      break;
    }
    line = marker.line;
  }
  return line;
}

/**
 * Index of the marker the preview should put at the top for source `line`.
 *
 * `markers` are in source order. The choice is the last marker at or
 * before `line`: a row in a code block, or the block that contains a
 * prose line. A line before the first marker has no target.
 */
export function markerIndexAtLine(
  markers: readonly { readonly line: number }[],
  line: number,
): number | undefined {
  let chosen: number | undefined;
  for (let index = 0; index < markers.length; index += 1) {
    const marker = markers[index];
    if (marker === undefined || marker.line > line) {
      break;
    }
    chosen = index;
  }
  return chosen;
}

interface Scheduled {
  cancel(): void;
}

export interface ScrollClock {
  now(): number;
  later(delayMs: number, run: () => void): Scheduled;
}

const systemClock: ScrollClock = {
  now: () => Date.now(),
  later: (delayMs, run) => {
    const handle = setTimeout(run, delayMs);
    return { cancel: () => clearTimeout(handle) };
  },
};

/**
 * Drops the editor report caused by scrolling it from the preview.
 *
 * Each editor has its own landing line. A later line from that same
 * editor, other than the line the preview requested, is the user moving
 * the editor, and it is applied when the quiet period ends. Another
 * preview scroll starts a new period, so a series of landings is not
 * taken for the user.
 */
export class ScrollLock {
  private until = 0;
  private requested: number | undefined;
  private readonly first = new Map<string, number>();
  private readonly latest = new Map<string, number>();
  private pending: Scheduled | undefined;

  constructor(
    private readonly quietMs: number,
    private readonly onUserScroll: (line: number) => void,
    private readonly clock: ScrollClock = systemClock,
  ) {}

  /** The preview is about to put `line` at the top of the editor. */
  notePreviewScroll(line: number): void {
    this.requested = line;
    this.until = this.clock.now() + this.quietMs;
    this.first.clear();
    this.latest.clear();
    this.arm();
  }

  /**
   * Editor `id` now has `line` at the top.
   * The returned line is one the preview should follow.
   */
  noteEditorScroll(id: string, line: number): number | undefined {
    if (this.clock.now() < this.until) {
      if (!this.first.has(id)) {
        this.first.set(id, line);
      }
      this.latest.set(id, line);
      return undefined;
    }
    if (this.first.get(id) === line) {
      return undefined;
    }
    this.first.delete(id);
    this.latest.delete(id);
    return line;
  }

  dispose(): void {
    this.until = 0;
    this.requested = undefined;
    this.first.clear();
    this.latest.clear();
    this.pending?.cancel();
    this.pending = undefined;
  }

  private arm(): void {
    this.pending?.cancel();
    const delay = Math.max(0, this.until - this.clock.now());
    this.pending = this.clock.later(delay, () => {
      this.pending = undefined;
      this.finish();
    });
  }

  private finish(): void {
    const requested = this.requested;
    let userLine: number | undefined;
    for (const [id, line] of this.latest) {
      const landing = this.first.get(id);
      if (landing !== undefined && line !== landing && line !== requested) {
        userLine = line;
      }
    }
    this.until = 0;
    this.requested = undefined;
    this.latest.clear();
    if (userLine !== undefined) {
      this.onUserScroll(userLine);
    }
  }
}
