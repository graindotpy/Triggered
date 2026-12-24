/**
 * The Rip cut-in: a tear opens across the screen on the character's eyes, holds for a beat, and shreds away.
 * Drawn on a canvas, a new drawing fifteen times a second like hand-made animation. No Foundry globals.
 */

/** Drawings a second. */
const RATE = 15;
/** The tear's middle line, from the left edge to the right, and half its height, as shares of the canvas's height. */
const LEFT = 0.72, RIGHT = 0.36, HALF = 0.19;
const TEETH = 26;

/** Repeatable random numbers from 0 to 1, so a drawing looks the same on every screen. */
export function random(seed) {
  let a = seed * 0x9E3779B1 | 0;
  return () => {
    a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const part = (t, from, to) => clamp((t - from) / (to - from));

/** How long the tear takes to open and to shred away, in seconds. In between it holds. */
const OPENS = 0.3, LEAVES = 0.3;

/**
 * The state of the tear at a moment.
 * @param {number} time    Seconds since the start.
 * @param {number} length  Seconds it lasts altogether.
 * @returns {{open: number, from: number, to: number, words: number, leaving: number}}
 *   `open`: how far it has opened, 1 when held. `from` and `to`: the part of the width it covers.
 *   `words`: 0 before they land, 1 once they have. `leaving`: 0 while held, up to 1.
 */
export function pose(time, length) {
  const t = time / OPENS, opening = part(t, 0.4, 0.95), leaving = part(time, length - LEAVES, length);
  // Opens a little too far, then settles.
  const open = opening < 1 ? 0.05 + ((opening ** 0.6) * 1.07) : 1 + (0.12 * (1 - part(t, 0.95, 1.4)));
  return { open: open * (1 - (leaving * 0.5)), from: (leaving ** 1.4) * 1.05, to: 0.25 + (part(t, 0, 0.45) * 0.8), words: part(t, 0.7, 1.1), leaving };
}

/**
 * One torn outline, as points in shares of the canvas.
 * @param {object} shape
 * @param {number} shape.seed   Another seed is another drawing of the same tear.
 * @param {number} shape.grow   How far outside the tear itself, as a share of the canvas's height.
 * @param {number} shape.teeth  The longest tooth, likewise.
 */
export function outline({ open, from, to, leaving }, { seed, grow = 0, teeth = 0.05 }) {
  const next = random(seed), top = [], bottom = [];
  const start = from - (grow * 0.6) - 0.02, end = Math.min(1.04, to + grow);
  for ( let i = 0; i <= TEETH; i++ ) {
    const u = i / TEETH, x = start + ((end - start) * u);
    // Not a ruled line: it wanders, bulges past the middle, and comes to a point short of the screen's edge.
    const middle = LEFT + ((RIGHT - LEFT) * x) + (0.022 * Math.sin((x * 9) + 0.6));
    const bulge = 0.6 + (0.52 * Math.sin(Math.PI * clamp((x * 0.92) + 0.06))) + (0.09 * Math.sin((x * 17) + 2));
    const tipLeft = leaving || (open < 0.9) ? clamp((x - start) / 0.45) ** 0.7 : 1;
    const tipRight = to < 1 ? clamp((end - x) / 0.3) : 1;
    const half = (HALF * bulge * open * tipLeft * tipRight) + (grow * Math.min(1, 0.25 + (tipLeft * tipRight)));
    // Teeth lean the way the tear runs: a slow rise and a sharp fall.
    const [a, b, c, d] = [next(), next(), next(), next()];
    const size = teeth * Math.min(1, open + 0.15) * (1 + leaving);
    top.push([x + (0.016 * d), middle - half + ((a - 0.5) * size * 0.6)], [x + (0.03 * (0.5 + c)), middle - half - (b ** 4 * size * 2.4)]);
    bottom.push([x + (0.012 * b), middle + half + ((c - 0.5) * size * 0.6)], [x - (0.022 * d), middle + half + (d ** 4 * size * 2.2)]);
  }
  return [...top, ...bottom.reverse()];
}

/** The slivers flying off the tear: each a thin leaf along its direction. */
function slivers(state, seed) {
  const next = random(seed), out = [];
  for ( let i = 0; i < 11; i++ ) {
    const x = next(), above = i % 2 ? 1 : -1, away = 0.05 + (next() * 0.08) + (state.leaving * 0.15), long = 0.012 + (next() ** 2 * 0.05), thick = 0.006 + (next() * 0.016);
    if ( x < state.from ) continue;
    const slope = RIGHT - LEFT, shift = x + (state.leaving * 0.12);
    const y = LEFT + (slope * shift) + (above * ((HALF * state.open) + away));
    out.push([[shift - long, y - (slope * long)], [shift - (long * 0.2), y - thick], [shift + long, y + (slope * long)], [shift + (long * 0.1), y + (thick * 0.7)]]);
  }
  return out;
}

/** The window the art fills, in shares of the canvas. Its middle is left of the screen's, clear of the words. */
export const RIP_VIEW = { left: -0.2, top: 0.12, width: 1.2, height: 0.84 };

/**
 * Draw one moment.
 * @param {CanvasRenderingContext2D} g
 * @param {number} time  Seconds since the start.
 * @param {object} look
 * @param {number} look.length  Seconds it lasts altogether.
 * @param {CanvasImageSource|null} look.art
 * @param {{left: number, top: number, width: number, height: number}|null} look.placed  The art, in percent of the window.
 * @param {string} look.color
 * @param {string} look.text
 * @param {string} look.font
 */
export function drawRip(g, time, { length, art, placed, color, text, font }) {
  const { width: W, height: H } = g.canvas;
  const frame = Math.floor(time * RATE);
  const state = pose((frame + 0.5) / RATE, length);
  g.clearRect(0, 0, W, H);
  if ( state.from >= 1 ) return;
  const trace = points => { g.beginPath(); points.forEach(([x, y], i) => g[i ? "lineTo" : "moveTo"](x * W, y * H)); g.closePath(); };
  // While it's held, three drawings take turns, two frames each.
  const seed = 11 + (state.leaving ? frame : Math.floor(frame / 2) % 3);
  const fill = (points, style) => { trace(points); g.fillStyle = style; g.fill(); };

  if ( state.leaving ) {
    g.save();
    g.translate(-0.05 * W, 0.035 * H);
    fill(outline(state, { seed: seed + 40, grow: 0.045, teeth: 0.1 }), color);
    g.restore();
  }
  g.save();
  g.translate(-0.004 * W, 0.012 * H);
  fill(outline(state, { seed: seed + 10, grow: 0.052, teeth: 0.07 }), "#0b090d");
  g.restore();
  fill(outline(state, { seed: seed + 20, grow: 0.028, teeth: 0.055 }), "#fff");

  if ( state.open > 0.3 ) {
    g.save();
    trace(outline(state, { seed: seed + 30, teeth: 0.03 }));
    g.clip();
    g.fillStyle = color;
    g.fillRect(0, 0, W, H);
    if ( art && placed ) {
      const v = RIP_VIEW, w = v.width * W / 100, h = v.height * H / 100;
      g.drawImage(art, (v.left * W) + (placed.left * w), (v.top * H) + (placed.top * h), placed.width * w, placed.height * h);
    }
    g.restore();
  }
  if ( state.open > 0.8 || state.leaving ) for ( const leaf of slivers(state, 5) ) {
    trace(leaf);
    g.lineJoin = "round";
    g.lineWidth = 0.014 * H;
    g.strokeStyle = "#0b090d";
    g.stroke();
    g.fillStyle = "#fff";
    g.fill();
  }
  if ( text && state.words ) drawWords(g, state, text, font);
}

/** The words, letter by letter: big and uneven, climbing out of the tear's upper right. */
function drawWords(g, state, text, font) {
  const { width: W, height: H } = g.canvas;
  const next = random(3);
  g.save();
  let size = 0.38 * H;
  const set = px => { g.font = `700 ${px}px ${font}`; };
  set(size);
  size *= Math.min(1, 0.33 * W / g.measureText(text).width);
  const slam = 1 + ((1 - state.words) * 0.45);
  g.translate((0.972 + (state.leaving * 0.2)) * W, (0.4 - (state.leaving * 0.1)) * H);
  g.rotate(Math.atan2((RIGHT - LEFT) * H, W) * 1.5);
  g.transform(slam, 0, -0.22, slam * (1 - (state.leaving * 0.75)), 0, 0);
  const letters = [...text].map(letter => {
    const px = size * (0.88 + (next() * 0.3));
    set(px);
    return { letter, px, wide: g.measureText(letter).width * 0.97, drop: (next() - 0.5) * size * 0.12, turn: (next() - 0.5) * 0.12 };
  });
  g.lineJoin = "miter";
  g.miterLimit = 3;
  for ( const pass of ["stroke", "fill"] ) {
    let x = -letters.reduce((sum, l) => sum + l.wide, 0);
    for ( const l of letters ) {
      set(l.px);
      g.save();
      g.translate(x, l.drop);
      g.rotate(l.turn);
      if ( pass === "stroke" ) { g.lineWidth = size * 0.17; g.strokeStyle = "#0b090d"; g.strokeText(l.letter, 0, 0); }
      else { g.fillStyle = "#fff"; g.fillText(l.letter, 0, 0); }
      g.restore();
      x += l.wide;
    }
  }
  g.restore();
}
