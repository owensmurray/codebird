import assert from "node:assert/strict";
import { test } from "node:test";
import { codeRowAt } from "../codeRow";

// Measured from a 14px monospace block with line-height 1.4.
const firstTop = 19.444442749023438;
const step = 19.596355438232422;
const halfLeading = 2.8;
const rowCount = 80;
const origin = firstTop - halfLeading;

test("a click maps to the row whose line box contains it", () => {
  for (let row = 0; row < rowCount; row += 1) {
    const top = origin + row * step;
    for (const y of [top + 0.2, top + step / 2, top + step - 0.2]) {
      assert.equal(
        codeRowAt(y, firstTop, step, rowCount, halfLeading),
        row,
      );
    }
  }
});

test("a click outside the block stays on the first or last row", () => {
  assert.equal(codeRowAt(origin - 4, firstTop, step, rowCount, halfLeading), 0);
  assert.equal(
    codeRowAt(origin + rowCount * step + 8, firstTop, step, rowCount, halfLeading),
    rowCount - 1,
  );
});

test("a single row is the only target", () => {
  assert.equal(codeRowAt(firstTop + 40, firstTop, 0, 1, halfLeading), 0);
});
