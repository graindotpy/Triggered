import test from "node:test";
import assert from "node:assert/strict";
import { amount, parseColor, study, unmix } from "../scripts/frame.mjs";
import { outline, pose } from "../scripts/rip.mjs";

const GREEN = [0, 0.5, 0], BLUE = [0, 0, 1], WHITE = [1, 1, 1], BLACK = [0, 0, 0], RED = [0.85, 0, 0];
const mix = (a, b, n) => a.map((v, i) => (v * (1 - n)) + (b[i] * n));
const near = (a, b, by = 0.02) => assert.ok(Math.abs(a - b) <= by, `${a} should be ${b}`);

/** A picture of one colour with a box of another in it. */
function sample(time, back, box, color, alpha = 255) {
  const width = 40, height = 20, data = new Uint8ClampedArray(width * height * 4);
  for ( let y = 0; y < height; y++ ) for ( let x = 0; x < width; x++ ) {
    const inside = box && (x >= box[0]) && (x < box[2]) && (y >= box[1]) && (y < box[3]);
    (inside ? color : back).forEach((v, k) => data[(((y * width) + x) * 4) + k] = v * 255);
    data[(((y * width) + x) * 4) + 3] = inside ? 255 : alpha;
  }
  return { data, width, height, time };
}

test("each key colour is measured exactly, through soft edges and fades", () => {
  const key = unmix(GREEN, BLUE);
  const both = c => [amount(c, key.cut, key.apart), amount(c, key.fill, key.apart)];
  for ( const [color, cut, fill] of [[GREEN, 1, 0], [BLUE, 0, 1], [WHITE, 0, 0], [BLACK, 0, 0], [RED, 0, 0],
    [mix(GREEN, WHITE, 0.5), 0.5, 0], [mix(BLUE, BLACK, 0.25), 0, 0.75], [mix(GREEN, BLUE, 0.4), 0.6, 0.4]] ) {
    const [c, f] = both(color);
    near(c, cut);
    near(f, fill);
  }
});

test("opposite colours, such as green and magenta, can be told apart too", () => {
  const green = [0, 1, 0], magenta = [1, 0, 1], key = unmix(green, magenta);
  assert.equal(key.apart, false);
  near(amount(green, key.cut, false), 1);
  near(amount(magenta, key.fill, false), 1);
  near(amount(magenta, key.cut, false), 0);
  near(amount(WHITE, key.fill, false), 0);
});

test("the background, the art's place and the fullest moment are found", () => {
  const found = study([sample(0, GREEN), sample(1, GREEN, [10, 5, 20, 10], BLUE), sample(2, GREEN, [10, 5, 30, 15], BLUE), sample(3, GREEN, [4, 5, 8, 7], RED)]);
  found.cut.forEach((v, i) => near(v, GREEN[i]));
  found.fill.forEach((v, i) => near(v, BLUE[i]));
  assert.deepEqual(found.area, { left: 0.25, top: 0.25, width: 0.5, height: 0.5 });
  assert.equal(found.at, 2);
});

test("a see-through background needs no colour removed", () => {
  const found = study([sample(0, BLACK, [10, 5, 30, 15], BLUE, 0)]);
  assert.equal(found.cut, null);
  assert.ok(found.fill);
});

test("chosen colours win, and an animation with no place for art still plays", () => {
  assert.deepEqual(study([sample(0, GREEN, [10, 5, 30, 15], BLUE)], { fill: RED }).fill, RED);
  const none = study([sample(0, GREEN, [10, 5, 30, 15], WHITE)]);
  assert.equal(none.fill, null);
  assert.deepEqual(none.area, { left: 0, top: 0, width: 1, height: 1 });
});

test("colours are read from text", () => {
  assert.deepEqual(parseColor("#ff0000"), [1, 0, 0]);
  for ( const bad of ["", null, undefined, "red", "#fff"] ) assert.equal(parseColor(bad), null);
});

test("Rip opens, holds and leaves in the time it's given", () => {
  for ( const length of [0.8, 1.4, 4] ) {
    assert.ok(pose(0, length).open < 0.1);
    const held = pose(length - 0.31, length);
    assert.deepEqual([held.from, held.words, held.leaving], [0, 1, 0]);
    near(held.open, 1, 0.13);
    assert.ok(pose(length, length).from >= 1);
  }
  const held = pose(0.5, 1.4);
  assert.deepEqual(outline(held, { seed: 4 }), outline(held, { seed: 4 }), "the same drawing on every screen");
  assert.ok(outline(held, { seed: 4 }).flat().every(Number.isFinite));
});

test("Rip's edges stay on its canvas while it holds", () => {
  const held = pose(0.35, 1.4);
  for ( let seed = 1; seed < 200; seed++ ) for ( const [x, y] of outline(held, { seed, grow: 0.052, teeth: 0.07 }) ) {
    if ( (x >= 0) && (x <= 1) ) assert.ok((y > 0) && (y + 0.012 < 1), `seed ${seed}: ${x}, ${y}`);
  }
});
