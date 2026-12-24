/**
 * Plays someone's own green-screen animation as a frame for a character's art. One of its colours becomes see-through,
 * another becomes the art. Only needs a page, no Foundry globals.
 */

/** Pictures taken along an animation to find its colours, and their width in pixels. */
const SAMPLES = 16, SAMPLE_WIDTH = 240;
/** Longest an animation may run, in seconds. */
export const MAX_FRAME = 12;
/** A colour nearer to grey than this can't be told apart by its hue. */
const VIVID = 0.2;

/** Where a colour lies around grey: two numbers, both 0 for black, white and every grey between. */
const hue = (r, g, b) => [(r - g) * Math.SQRT1_2, (r + g - (2 * b)) / Math.sqrt(6)];
const vivid = color => color && Math.hypot(...hue(...color)) >= VIVID;

/** "#rrggbb" as three numbers from 0 to 1. Null for anything else. */
export function parseColor(text) {
  return /^#[0-9a-f]{6}$/i.test(text ?? "") ? [1, 3, 5].map(i => parseInt(text.slice(i, i + 2), 16) / 255) : null;
}

/**
 * Two weights that turn a pixel's hue into how much of each key colour is mixed into it. Greys count as neither, so
 * white and black edges come out clean.
 * @param {number[]|null} cut   The colour to remove.
 * @param {number[]|null} fill  The colour to replace with the art.
 * @returns {{cut: number[], fill: number[], apart: boolean}}
 *   `apart`: false when the two lie opposite each other or one is missing, and other hues must be held off instead.
 */
export function unmix(cut, fill) {
  const c = vivid(cut) ? hue(...cut) : null, f = vivid(fill) ? hue(...fill) : null;
  const alone = h => h ? h.map(v => v / ((h[0] ** 2) + (h[1] ** 2))) : [0, 0];
  if ( c && f ) {
    const det = (c[0] * f[1]) - (c[1] * f[0]);
    if ( Math.abs(det) > 0.35 * Math.hypot(...c) * Math.hypot(...f) ) {
      return { cut: [f[1] / det, -f[0] / det], fill: [-c[1] / det, c[0] / det], apart: true };
    }
  }
  return { cut: alone(c), fill: alone(f), apart: false };
}

/** How much of a key colour is in a pixel, from 0 to 1. The shader below does the same. */
export function amount([r, g, b], weights, apart) {
  const h = hue(r, g, b);
  let n = (h[0] * weights[0]) + (h[1] * weights[1]);
  if ( !apart ) n -= Math.abs((h[0] * weights[1]) - (h[1] * weights[0]));
  return Math.min(1, Math.max(0, n));
}

/**
 * The colours of an animation, where its art goes, and when the most of that shows.
 * @param {{data: Uint8ClampedArray, width: number, height: number, time: number}[]} samples
 * @param {{cut?: number[]|null, fill?: number[]|null}} [chosen]  Colours to use instead of the ones found.
 * @returns {{cut: number[]|null, fill: number[]|null, area: {left: number, top: number, width: number, height: number}, at: number}}
 *   `area` in shares of the animation. `fill` is null if nothing in it looks like a place for the art.
 */
export function study(samples, chosen = {}) {
  const pixel = (s, i) => [s.data[i] / 255, s.data[i + 1] / 255, s.data[i + 2] / 255];
  let cut = chosen.cut ?? null;
  if ( !cut ) {
    // The background is what the corners show most of the time.
    const seen = new Map();
    for ( const s of samples ) for ( const x of [1, s.width - 2] ) for ( const y of [1, s.height - 2] ) {
      const i = ((y * s.width) + x) * 4, clear = s.data[i + 3] < 128, color = pixel(s, i);
      const key = clear ? "clear" : color.map(v => Math.round(v * 12)).join();
      const entry = seen.get(key) ?? { n: 0, color: clear ? null : color };
      entry.n++;
      seen.set(key, entry);
    }
    cut = [...seen.values()].sort((a, b) => b.n - a.n)[0]?.color ?? null;
    if ( !vivid(cut) ) cut = null;
  }
  let fill = chosen.fill ?? null;
  if ( !fill ) {
    // The art's place is the biggest flat patch of any other strong colour.
    const key = unmix(cut, null), bins = new Map();
    for ( const s of samples ) for ( let i = 0; i < s.data.length; i += 4 ) {
      if ( s.data[i + 3] < 250 ) continue;
      const color = pixel(s, i), high = Math.max(...color);
      if ( (high < 0.35) || (Math.min(...color) > high * 0.4) || (amount(color, key.cut, false) > 0.3) ) continue;
      const bin = color.map(v => Math.round(v * 10)).join();
      const entry = bins.get(bin) ?? { n: 0, sum: [0, 0, 0] };
      entry.n++;
      color.forEach((v, k) => entry.sum[k] += v);
      bins.set(bin, entry);
    }
    const best = [...bins.values()].sort((a, b) => b.n - a.n)[0];
    const size = samples[0] ? samples[0].width * samples[0].height : 1;
    if ( best && (best.n > size * 0.01) ) fill = best.sum.map(v => v / best.n);
  }
  const whole = { left: 0, top: 0, width: 1, height: 1 };
  if ( !vivid(fill) ) return { cut, fill: null, area: whole, at: samples[samples.length >> 1]?.time ?? 0 };

  const key = unmix(cut, fill);
  let most = 0, at = 0, left = 1, top = 1, right = 0, bottom = 0;
  for ( const s of samples ) {
    const columns = new Uint32Array(s.width), rows = new Uint32Array(s.height);
    let n = 0;
    for ( let i = 0, p = 0; i < s.data.length; i += 4, p++ ) {
      if ( s.data[i + 3] < 128 ) continue;
      const much = amount(pixel(s, i), key.fill, key.apart);
      if ( much < 0.5 ) continue;
      // The moment to show has the art at full strength, not fading in.
      if ( much > 0.9 ) n++;
      columns[p % s.width]++;
      rows[Math.floor(p / s.width)]++;
    }
    if ( n > most ) { most = n; at = s.time; }
    // A stray pixel or two doesn't count.
    const ends = counts => [counts.findIndex(c => c > 1), counts.findLastIndex(c => c > 1)];
    const [l, r] = ends(columns), [t, b] = ends(rows);
    if ( (l < 0) || (t < 0) ) continue;
    left = Math.min(left, l / s.width);
    right = Math.max(right, (r + 1) / s.width);
    top = Math.min(top, t / s.height);
    bottom = Math.max(bottom, (b + 1) / s.height);
  }
  const area = (right > left) && (bottom > top) ? { left, top, width: right - left, height: bottom - top } : whole;
  return { cut, fill, area, at };
}

const once = (target, name, ms) => new Promise(resolve => {
  const done = ok => { clearTimeout(timer); target.removeEventListener(name, yes); target.removeEventListener("error", no); resolve(ok); };
  const yes = () => done(true), no = () => done(false), timer = setTimeout(no, ms);
  target.addEventListener(name, yes);
  target.addEventListener("error", no);
});

/** A video element for an animation, standing at a moment. Null if it can't be shown. */
async function videoAt(url, time) {
  const video = Object.assign(document.createElement("video"), { muted: true, playsInline: true, preload: "auto" });
  const loaded = once(video, "loadeddata", 8000);
  video.src = url;
  if ( !await loaded ) return null;
  if ( time ) await seek(video, time);
  return video;
}

function seek(video, time) {
  const there = once(video, "seeked", 2000);
  video.currentTime = time;
  return there;
}

const files = new Map();

/** Fetch an animation once and take samples of it. */
function fetchFile(src) {
  if ( !files.has(src) ) {
    const file = (async () => {
      const response = await fetch(src);
      if ( !response.ok ) throw new Error(`${src}: ${response.status}`);
      const url = URL.createObjectURL(await response.blob());
      const video = await videoAt(url);
      if ( !video?.videoWidth ) { URL.revokeObjectURL(url); throw new Error(`${src} isn't a video this browser can play`); }
      // Recordings can lack a length until they've been read to the end.
      if ( !Number.isFinite(video.duration) ) { await seek(video, 1e7); await seek(video, 0); }
      const length = Math.min(MAX_FRAME, Number.isFinite(video.duration) ? video.duration : MAX_FRAME);
      const canvas = document.createElement("canvas");
      canvas.width = SAMPLE_WIDTH;
      canvas.height = Math.max(4, Math.round(SAMPLE_WIDTH * video.videoHeight / video.videoWidth));
      const g = canvas.getContext("2d", { willReadFrequently: true });
      const samples = [];
      // Closer together at the start, where a short flash in a long file would be.
      for ( let i = 0; i < SAMPLES; i++ ) {
        const time = length * (((i + 0.5) / SAMPLES) ** 1.6);
        await seek(video, time);
        g.clearRect(0, 0, canvas.width, canvas.height);
        g.drawImage(video, 0, 0, canvas.width, canvas.height);
        samples.push({ data: g.getImageData(0, 0, canvas.width, canvas.height).data, width: canvas.width, height: canvas.height, time });
      }
      const file = { url, samples, length, width: video.videoWidth, height: video.videoHeight };
      video.removeAttribute("src");
      return file;
    })();
    files.set(src, file);
    // A failure isn't remembered: the file may be there next time.
    file.catch(() => { if ( files.get(src) === file ) files.delete(src); });
  }
  return files.get(src);
}

/** Fetch animations ahead of time, and let go of any others. */
export function preloadFrames(paths) {
  const wanted = new Set(paths.filter(Boolean));
  for ( const [src, file] of files ) if ( !wanted.has(src) ) {
    files.delete(src);
    file.then(f => URL.revokeObjectURL(f.url), () => {});
  }
  for ( const src of wanted ) fetchFile(src).catch(e => console.warn(`Triggered | ${e.message}`));
}

/**
 * An animation ready to play.
 * @param {string} src
 * @param {{cut?: string, fill?: string}} colors  "#rrggbb", or empty to find them.
 */
export async function loadFrame(src, { cut, fill } = {}) {
  const file = await fetchFile(src);
  const found = study(file.samples, { cut: parseColor(cut), fill: parseColor(fill) });
  return { ...file, ...found, video: time => videoAt(file.url, time) };
}

const VERTEX = `attribute vec2 p; varying vec2 at; void main() { at = p * .5 + .5; gl_Position = vec4(p, 0., 1.); }`;
const FRAGMENT = `precision highp float;
varying vec2 at;
uniform sampler2D film, art;
uniform vec3 cut, fill, back;
uniform vec4 place;
uniform vec2 cutBy, fillBy;
uniform bool apart, hasArt;
vec2 hue(vec3 c) { return vec2((c.r - c.g) * .70710678, (c.r + c.g - 2. * c.b) * .40824829); }
float amount(vec2 h, vec2 w) { return clamp(dot(h, w) - (apart ? 0. : abs(h.x * w.y - h.y * w.x)), 0., 1.); }
// Compressed video is never quite flat, so nearly none is none and nearly all is all.
float firm(float n) { return clamp((n - .08) / .84, 0., 1.); }
void main() {
  vec2 uv = vec2(at.x, 1. - at.y);
  vec4 c = texture2D(film, uv);
  vec2 h = hue(c.rgb);
  float x = amount(h, cutBy), f = amount(h, fillBy), gone = min(c.a, firm(x)), shown = min(c.a - gone, firm(f));
  float rest = c.a - gone - shown;
  vec3 line = clamp(c.rgb - cut * x - fill * f, 0., rest);
  vec4 a = hasArt ? texture2D(art, (uv - place.xy) / place.zw) : vec4(0.);
  gl_FragColor = vec4(line + shown * (a.rgb + back * (1. - a.a)), c.a - gone);
}`;

let gl = null, set = null;

/** One WebGL canvas for all of them: browsers allow only a few, and Foundry's map needs its own. */
function start() {
  if ( gl && !gl.isContextLost() ) return true;
  gl = document.createElement("canvas").getContext("webgl", { premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: false });
  if ( !gl ) return false;
  const program = gl.createProgram();
  for ( const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] ) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if ( !gl.getProgramParameter(program, gl.LINK_STATUS) ) throw new Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const corner = gl.getAttribLocation(program, "p");
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  set = Object.fromEntries(["film", "art", "cut", "fill", "back", "cutBy", "fillBy", "place", "apart", "hasArt"].map(n => [n, gl.getUniformLocation(program, n)]));
  for ( const unit of [0, 1] ) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for ( const wrap of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T] ) gl.texParameteri(gl.TEXTURE_2D, wrap, gl.CLAMP_TO_EDGE);
    for ( const filter of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER] ) gl.texParameteri(gl.TEXTURE_2D, filter, gl.LINEAR);
  }
  gl.uniform1i(set.film, 0);
  gl.uniform1i(set.art, 1);
  return true;
}

/**
 * Draw the animation's present moment, with the art in it.
 * @param {CanvasRenderingContext2D} g
 * @param {object} frame               From loadFrame.
 * @param {HTMLVideoElement} video     From frame.video().
 * @param {TexImageSource|null} art
 * @param {{left: number, top: number, width: number, height: number}|null} placed  The art, in percent of the area.
 * @param {string} color               Behind the art, as "#rrggbb".
 */
export function drawFrame(g, frame, video, art, placed, color) {
  if ( !start() ) return;
  const { width, height } = g.canvas;
  if ( (gl.canvas.width !== width) || (gl.canvas.height !== height) ) Object.assign(gl.canvas, { width, height });
  gl.viewport(0, 0, width, height);
  const load = (unit, source) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  };
  load(0, video);
  const show = !!(art && placed);
  if ( show ) load(1, art);
  const key = unmix(frame.cut, frame.fill), { area } = frame;
  gl.uniform3fv(set.cut, key.cut.some(Boolean) ? frame.cut : [0, 0, 0]);
  gl.uniform3fv(set.fill, key.fill.some(Boolean) ? frame.fill : [0, 0, 0]);
  gl.uniform2fv(set.cutBy, key.cut);
  gl.uniform2fv(set.fillBy, key.fill);
  gl.uniform1i(set.apart, key.apart ? 1 : 0);
  gl.uniform1i(set.hasArt, show ? 1 : 0);
  gl.uniform3fv(set.back, parseColor(color) ?? [0.11, 0.08, 0.13]);
  if ( show ) gl.uniform4f(set.place, area.left + (placed.left / 100 * area.width), area.top + (placed.top / 100 * area.height),
    placed.width / 100 * area.width, placed.height / 100 * area.height);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  g.clearRect(0, 0, width, height);
  g.drawImage(gl.canvas, 0, 0);
}
