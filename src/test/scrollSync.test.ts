import assert from "node:assert/strict";
import { test } from "node:test";
import {
  markerIndexAtLine,
  ScrollLock,
  sourceLineAtScroll,
  type LineMarker,
  type ScrollClock,
} from "../scrollSync";

const markers: readonly LineMarker[] = [
  { line: 0, top: 24 },
  { line: 4, top: 180 },
  { line: 5, top: 204 },
  { line: 6, top: 228 },
  { line: 12, top: 420 },
];

class FakeClock implements ScrollClock {
  nowMs = 0;
  private readonly queue: {
    at: number;
    run: () => void;
    cancelled: boolean;
  }[] = [];

  now(): number {
    return this.nowMs;
  }

  later(delayMs: number, run: () => void): { cancel(): void } {
    const task = { at: this.nowMs + delayMs, run, cancelled: false };
    this.queue.push(task);
    return {
      cancel: () => {
        task.cancelled = true;
      },
    };
  }

  advance(ms: number): void {
    const target = this.nowMs + ms;
    for (;;) {
      let next: (typeof this.queue)[number] | undefined;
      for (const task of this.queue) {
        if (task.cancelled || task.at > target) {
          continue;
        }
        if (next === undefined || task.at < next.at) {
          next = task;
        }
      }
      if (next === undefined) {
        break;
      }
      this.nowMs = next.at;
      next.cancelled = true;
      next.run();
    }
    this.nowMs = target;
  }
}

test("the top source line is the last marker that reached the viewport", () => {
  assert.equal(sourceLineAtScroll([], 0), undefined);
  assert.equal(sourceLineAtScroll(markers, 0), 0);
  assert.equal(sourceLineAtScroll(markers, 180), 4);
  assert.equal(sourceLineAtScroll(markers, 210), 5);
  assert.equal(sourceLineAtScroll(markers, 900), 12);
});

test("a marker within one pixel of the top still counts as the top line", () => {
  assert.equal(sourceLineAtScroll(markers, 203), 5);
  assert.equal(sourceLineAtScroll(markers, 202), 4);
});

test("a source line scrolls to the last marker at or before that line", () => {
  assert.equal(markerIndexAtLine([], 3), undefined);
  assert.equal(markerIndexAtLine(markers, 0), 0);
  assert.equal(markerIndexAtLine(markers, 3), 0);
  assert.equal(markerIndexAtLine(markers, 6), 3);
  assert.equal(markerIndexAtLine(markers, 40), 4);
});

test("duplicate markers for one line use the later one", () => {
  const duplicates: readonly LineMarker[] = [
    { line: 8, top: 100 },
    { line: 8, top: 128 },
  ];
  assert.equal(markerIndexAtLine(duplicates, 8), 1);
});

test("an editor scroll is followed when the preview did not cause it", () => {
  const clock = new FakeClock();
  const followed: number[] = [];
  const lock = new ScrollLock(400, (line) => followed.push(line), clock);
  assert.equal(lock.noteEditorScroll("editor", 7), 7);
  clock.advance(400);
  assert.deepEqual(followed, []);
});

test("the editor landing after a preview scroll is not sent back", () => {
  const clock = new FakeClock();
  const followed: number[] = [];
  const lock = new ScrollLock(400, (line) => followed.push(line), clock);
  lock.notePreviewScroll(30);
  assert.equal(lock.noteEditorScroll("editor", 18), undefined);
  clock.advance(400);
  assert.equal(lock.noteEditorScroll("editor", 18), undefined);
  assert.deepEqual(followed, []);
});

test("a second editor landing on its own line is not a user scroll", () => {
  const clock = new FakeClock();
  const followed: number[] = [];
  const lock = new ScrollLock(400, (line) => followed.push(line), clock);
  lock.notePreviewScroll(30);
  assert.equal(lock.noteEditorScroll("left", 30), undefined);
  assert.equal(lock.noteEditorScroll("right", 22), undefined);
  clock.advance(400);
  assert.deepEqual(followed, []);
});

test("an editor the user moves during the quiet period is followed afterward", () => {
  const clock = new FakeClock();
  const followed: number[] = [];
  const lock = new ScrollLock(400, (line) => followed.push(line), clock);
  lock.notePreviewScroll(30);
  assert.equal(lock.noteEditorScroll("editor", 30), undefined);
  assert.equal(lock.noteEditorScroll("editor", 44), undefined);
  clock.advance(400);
  assert.deepEqual(followed, [44]);
});

test("a stale editor line followed by the requested line is not followed", () => {
  const clock = new FakeClock();
  const followed: number[] = [];
  const lock = new ScrollLock(400, (line) => followed.push(line), clock);
  lock.notePreviewScroll(30);
  assert.equal(lock.noteEditorScroll("editor", 10), undefined);
  assert.equal(lock.noteEditorScroll("editor", 30), undefined);
  clock.advance(400);
  assert.deepEqual(followed, []);
});

test("a new preview scroll discards the previous editor motion", () => {
  const clock = new FakeClock();
  const followed: number[] = [];
  const lock = new ScrollLock(400, (line) => followed.push(line), clock);
  lock.notePreviewScroll(30);
  lock.noteEditorScroll("editor", 30);
  lock.noteEditorScroll("editor", 44);
  lock.notePreviewScroll(31);
  clock.advance(400);
  assert.deepEqual(followed, []);
});

test("after the quiet period a new editor line is followed immediately", () => {
  const clock = new FakeClock();
  const followed: number[] = [];
  const lock = new ScrollLock(400, (line) => followed.push(line), clock);
  lock.notePreviewScroll(30);
  lock.noteEditorScroll("editor", 30);
  clock.advance(400);
  assert.equal(lock.noteEditorScroll("editor", 12), 12);
  assert.deepEqual(followed, []);
});

test("dispose drops editor motion captured during the quiet period", () => {
  const clock = new FakeClock();
  const followed: number[] = [];
  const lock = new ScrollLock(400, (line) => followed.push(line), clock);
  lock.notePreviewScroll(30);
  lock.noteEditorScroll("editor", 30);
  lock.noteEditorScroll("editor", 44);
  lock.dispose();
  clock.advance(400);
  assert.deepEqual(followed, []);
  assert.equal(lock.noteEditorScroll("editor", 44), 44);
});
