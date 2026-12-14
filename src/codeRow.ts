/**
 * The row under a click in a block of evenly spaced lines.
 *
 * `firstTop` is the top of the first row's text box, in the same coordinates
 * as `clientY`. `halfLeading` is the gap between that box and the line box
 * above it. `step` is the distance from one row's text box to the next.
 */
export function codeRowAt(
  clientY: number,
  firstTop: number,
  step: number,
  rowCount: number,
  halfLeading: number,
): number {
  if (rowCount <= 1 || !(step > 0)) {
    return 0;
  }
  const origin = firstTop - halfLeading;
  const index = Math.floor((clientY - origin) / step);
  if (index < 0) {
    return 0;
  }
  if (index >= rowCount) {
    return rowCount - 1;
  }
  return index;
}
