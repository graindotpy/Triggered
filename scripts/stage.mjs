/**
 * Draws effects over the screen: the cut-in strips and full-screen clips. Only needs a page, no Foundry globals.
 * One effect shows at a time; a few more wait their turn.
 */
import { drawFrame, loadFrame } from "./frame.mjs";
import { RIP_VIEW, drawRip } from "./rip.mjs";
import { ART, CUT_INS, isVideo, placeArt } from "./rules.mjs";

/** Effects waiting beyond this are dropped, so a dozen rolls at once don't take over the screen. */
const MAX_WAITING = 2;
/** Longest a clip may run, and longest to wait for one to load, in ms. */
const MAX_CLIP = 12000;
const MAX_LOAD = 4000;
/** How long a clip's own flick on and off the screen takes, and how long a still picture stays, in ms. */
const FLICK = 260;

/** Effects drawn on a canvas, frame by frame. The others are elements moved by the stylesheet. */
const PAINTED = ["rip", "frame"];
const LENGTH = 1.4;

const waiting = [];
let running = false;

/**
 * @typedef {object} Effect
 * @property {string} effect     "rip", "slash", "cleave", "topple", "frame" or "screen".
 * @property {string} size
 * @property {number} [scale]    Percent of that size.
 * @property {string} [text]     The big words of a cut-in.
 * @property {string} [name]     The character's name, under the words.
 * @property {string} [color]
 * @property {string} [image]    The cut-in's art.
 * @property {number} [artX]     Where the art sits; see placeArt in rules.mjs.
 * @property {number} [artY]
 * @property {number} [zoom]
 * @property {string} [clip]     The file to play for "screen" and "frame".
 * @property {string} [cut]      For "frame": the colour to remove, and the one to put the art in. Empty finds them.
 * @property {string} [fill]
 * @property {number} [volume]   For a clip's own sound.
 * @property {number} [length]   Seconds a cut-in lasts.
 * @property {boolean} [gentle]  Fade in and out, without movement.
 * @property {() => void} [onStart]
 */

/**
 * Show an effect, after any that are already showing.
 * @param {Effect} effect
 * @returns {Promise<boolean>}  Once it's over. False if it was dropped or couldn't be shown.
 */
export function show(effect) {
  if ( running && waiting.length >= MAX_WAITING ) return Promise.resolve(false);
  return new Promise(resolve => {
    waiting.push({ effect, resolve });
    if ( !running ) next();
  });
}

/** Take everything off the screen. */
export function clear() {
  for ( const { resolve } of waiting.splice(0) ) resolve(false);
  document.querySelectorAll(".triggered-stage").forEach(e => e.dispatchEvent(new CustomEvent("triggered-stop")));
}

async function next() {
  const job = waiting.shift();
  running = !!job;
  if ( !job ) return;
  let ok = false;
  const way = PAINTED.includes(job.effect.effect) ? painted : CUT_INS.includes(job.effect.effect) ? cutIn : clip;
  try { ok = await way(job.effect); }
  catch (e) { console.error("Triggered | The effect couldn't be shown.", e); }
  job.resolve(ok);
  next();
}

const wait = ms => new Promise(r => setTimeout(r, ms));
const el = (className, parent) => {
  const e = document.createElement("div");
  e.className = className;
  parent?.append(e);
  return e;
};

function stage(effect) {
  const root = el(`triggered-stage tr-${effect.effect === "frame" ? "own" : effect.effect} tr-size-${effect.size}`);
  root.classList.toggle("tr-gentle", !!effect.gentle);
  const scale = (effect.scale ?? 100) / 100;
  root.style.setProperty("--tr-scale", scale);
  // Animations made to run off the sides of the screen would stop dead at a smaller size.
  root.classList.toggle("tr-soft", (effect.effect === "frame") && ((effect.size !== "full") || (scale < 1)));
  root.setAttribute("aria-hidden", "true");
  if ( effect.color ) root.style.setProperty("--tr-color", effect.color);
  const stopped = new Promise(r => root.addEventListener("triggered-stop", r, { once: true }));
  return { root, stopped };
}

/** An image or silent looping video, ready to be shown. Null if it doesn't load. */
async function loadArt(src, { readable = false } = {}) {
  if ( !src ) return null;
  const video = isVideo(src);
  const art = document.createElement(video ? "video" : "img");
  // The browser only lets WebGL use a picture from another server if that server allows it.
  if ( readable ) art.crossOrigin = "anonymous";
  if ( video ) Object.assign(art, { muted: true, loop: true, autoplay: true, playsInline: true });
  const loaded = new Promise(resolve => {
    art.addEventListener(video ? "loadeddata" : "load", () => resolve(true), { once: true });
    art.addEventListener("error", () => resolve(false), { once: true });
  });
  art.src = src;
  return await Promise.race([loaded, wait(MAX_LOAD)]) ? art : null;
}

/** One painted strip, with the art and the words in it. */
function strip(effect, art) {
  const s = el("tr-strip");
  el("tr-shadow", s);
  const band = el("tr-band", s);
  el("tr-streaks", band);
  if ( art ) el("tr-art", band).append(art);
  else s.classList.add("tr-no-art");
  // Without words, the art takes their room too.
  if ( !effect.text && !effect.name ) { s.classList.add("tr-no-words"); return s; }
  const words = el("tr-words", s);
  el("tr-text", words).textContent = effect.text ?? "";
  el("tr-name", words).textContent = effect.name ?? "";
  // On its own, the name is the big line.
  if ( !effect.text ) words.classList.add("tr-name-only");
  // Long lines shrink to fit instead of running under the art.
  words.style.setProperty("--tr-fit", Math.min(1, 11 / Math.max(1, (effect.text || effect.name).length)));
  return s;
}

/** How much of the art's own size fades out at an edge that shows, and how small the copy behind it is drawn, in pixels. */
const FADE = 0.18, BLUR = 24;

/** The art's edges that show inside its window, because it's zoomed out. Null if it fills the window. */
function gaps({ left, top, width, height }) {
  const at = [left > 0.05, left + width < 99.95, top > 0.05, top + height < 99.95];
  return at.some(Boolean) ? { across: at[0] || at[1], first: at[0] || at[2], last: at[1] || at[3] } : null;
}

/** A blurred copy of the art that fills the window behind it: tiny, for the browser to smooth as it's stretched. */
function backdrop(art, picture, view) {
  const small = document.createElement("canvas"), g = small.getContext("2d");
  small.width = BLUR;
  small.height = Math.max(2, Math.round(BLUR * view.height / view.width));
  const p = placeArt(picture, view, { artX: 50, artY: 50, zoom: 1 });
  const x = small.width / 100, y = small.height / 100;
  g.imageSmoothingQuality = "high";
  g.drawImage(art, p.left * x, p.top * y, p.width * x, p.height * y);
  return small;
}

/** Art that's zoomed out, with its edges fading into a blurred copy of itself. Null if it fills the window anyway. */
function mounted(art, placed, view) {
  const open = gaps(placed);
  if ( !open ) return null;
  const width = Math.max(1, Math.round(view.width)), height = Math.max(1, Math.round(view.height));
  const canvas = () => Object.assign(document.createElement("canvas"), { width, height });
  const front = canvas(), f = front.getContext("2d"), whole = canvas(), w = whole.getContext("2d");
  const small = backdrop(art, sizeOf(art), view);
  const [x, y, wide, tall] = [placed.left * width / 100, placed.top * height / 100, placed.width * width / 100, placed.height * height / 100];
  return () => {
    f.globalCompositeOperation = "source-over";
    f.clearRect(0, 0, width, height);
    f.drawImage(art, x, y, wide, tall);
    const fade = open.across ? f.createLinearGradient(x, 0, x + wide, 0) : f.createLinearGradient(0, y, 0, y + tall);
    if ( open.first ) fade.addColorStop(0, "#0000");
    fade.addColorStop(open.first ? FADE : 0, "#000");
    fade.addColorStop(open.last ? 1 - FADE : 1, "#000");
    if ( open.last ) fade.addColorStop(1, "#0000");
    f.globalCompositeOperation = "destination-in";
    f.fillStyle = fade;
    f.fillRect(0, 0, width, height);
    w.clearRect(0, 0, width, height);
    w.imageSmoothingQuality = "high";
    w.drawImage(small, 0, 0, width, height);
    w.drawImage(front, 0, 0);
    return whole;
  };
}

/** Put the art in its place, in every strip on this stage. Only works once the stage is on the page. */
function arrange(root, picture, { artX = ART.artX, artY = ART.artY, zoom = ART.zoom }) {
  let placed = null;
  for ( const view of root.querySelectorAll(".tr-art") ) {
    placed = placeArt(picture, { width: view.clientWidth || 1, height: view.clientHeight || 1 }, { artX, artY, zoom });
    for ( const side of ["left", "top", "width", "height"] ) view.firstElementChild.style[side] = `${placed[side]}%`;
    // Slash moves and scales the art: around the point it looks at, and by the window's width, however far it's zoomed.
    view.firstElementChild.style.transformOrigin = `${placed.artX}% ${placed.artY}%`;
    view.firstElementChild.style.setProperty("--tr-wide", placed.width / 100);
    view.querySelector(".tr-behind")?.remove();
    const open = gaps(placed);
    view.firstElementChild.style.maskImage = !open ? "" : `linear-gradient(${open.across ? "90deg" : "180deg"}, ${
      open.first ? `#0000, #000 ${FADE * 100}%` : "#000"}, ${open.last ? `#000 ${100 - (FADE * 100)}%, #0000` : "#000"})`;
    if ( !open ) continue;
    const behind = backdrop(view.firstElementChild, picture, { width: view.clientWidth || 1, height: view.clientHeight || 1 });
    behind.className = "tr-behind";
    view.append(behind);
  }
  return placed;
}

/** A picture's or video's own size. Some SVG files have none and count as square. */
const sizeOf = art => ({ width: art?.videoWidth || art?.naturalWidth || 1, height: art?.videoHeight || art?.naturalHeight || 1 });

/** What a drawn effect needs before it can start. Null if its animation can't be played. */
async function loadFiles(effect) {
  const own = effect.effect === "frame";
  let frame = null;
  if ( own ) {
    if ( !effect.clip ) return null;
    try { frame = await loadFrame(effect.clip, effect); }
    catch (e) { console.warn(`Triggered | ${e.message}`); return null; }
  }
  const [art, video] = await Promise.all([loadArt(effect.image, { readable: own }), frame?.video(frame.at)]);
  return own && !video ? null : { frame, art, video };
}

/**
 * An effect drawn on a canvas, ready to be put on a stage. Null if its animation can't be played.
 * @param {Effect} effect
 * @param {Promise<object|null>} [files]  From loadFiles, to use them again.
 * @returns {Promise<{canvas: HTMLCanvasElement, rest: number, video: HTMLVideoElement|null, length: number,
 *   hasArt: boolean, arrange: (art: object) => object, paint: (time: number) => void}|null>}
 *   `rest`: the moment to show when it's held still. `arrange` also sizes the canvas, so it has to be on the page.
 */
async function painter(effect, files = loadFiles(effect)) {
  const own = effect.effect === "frame";
  const loaded = await files;
  if ( !loaded ) return null;
  const { frame, art, video } = loaded;
  const canvas = document.createElement("canvas"), g = canvas.getContext("2d");
  canvas.className = "tr-canvas";
  const length = own ? frame.length : effect.length ?? LENGTH;
  const area = own ? frame.area : RIP_VIEW;
  if ( own ) canvas.style.setProperty("--tr-shape", frame.width / frame.height);
  const still = !(art instanceof HTMLVideoElement);
  let placed = null, mount = null, drawn = null, font = "sans-serif", room = { width: 1, height: 1 };
  return {
    canvas, video, length, rest: own ? frame.at : length / 2, hasArt: !!art && (!own || !!frame.fill),
    arrange({ artX = ART.artX, artY = ART.artY, zoom = ART.zoom }) {
      const wide = canvas.clientWidth || 1, tall = canvas.clientHeight || 1;
      const sharp = Math.min(devicePixelRatio || 1, 2, (own ? Math.max(1280, frame.width) : 2560) / wide);
      canvas.width = Math.round(wide * sharp);
      canvas.height = Math.round(tall * sharp);
      font = getComputedStyle(canvas).fontFamily;
      room = { width: area.width * wide, height: area.height * tall };
      placed = placeArt(sizeOf(art), room, { artX, artY, zoom });
      mount = art ? mounted(art, placed, { width: room.width * sharp, height: room.height * sharp }) : null;
      drawn = null;
      return { ...placed, pixels: { width: placed.width * room.width / 100, height: placed.height * room.height / 100 } };
    },
    paint(time) {
      // A picture is mounted once, a video for every drawing.
      if ( mount && (!drawn || !still) ) drawn = mount();
      const shown = drawn ?? art, where = drawn ? { left: 0, top: 0, width: 100, height: 100 } : placed;
      if ( own ) drawFrame(g, frame, video, shown, where, effect.color);
      else drawRip(g, time, { length, art: shown, placed: where, color: effect.color || "#b8862b", text: effect.text ?? "", font });
    }
  };
}

/** Wait for a canvas's font: unlike text on the page, what's drawn doesn't change once the font arrives. */
const fontFor = (canvas, text) => Promise.race([wait(1000),
  Promise.resolve(document.fonts?.load(`700 40px ${getComputedStyle(canvas).fontFamily}`, text || "A")).catch(() => {})]);

/** Play an effect that's drawn on a canvas. */
async function painted(effect) {
  const paint = await painter(effect);
  if ( !paint ) return false;
  const { root, stopped } = stage(effect);
  const { video } = paint;
  root.append(paint.canvas);
  // Gentle: one still moment that fades in and out.
  const length = effect.gentle ? effect.length ?? LENGTH : paint.length;
  root.style.setProperty("--tr-length", `${length}s`);
  document.body.append(root);
  try {
    await fontFor(paint.canvas, effect.text);
    paint.arrange(effect);
    if ( effect.gentle ) paint.paint(paint.rest);
    let over;
    const ended = new Promise(r => over = r);
    if ( video ) {
      video.currentTime = 0;
      video.addEventListener("ended", over, { once: true });
      Object.assign(video, { muted: false, volume: Math.min(1, Math.max(0, effect.volume ?? 1)) });
      try { await video.play(); }
      catch {
        // The browser won't play sound before the first click on the page.
        video.muted = true;
        try { await video.play(); } catch { return false; }
      }
    }
    effect.onStart?.();
    const start = performance.now();
    let going = !effect.gentle;
    const step = () => {
      if ( !going ) return;
      paint.paint((performance.now() - start) / 1000);
      requestAnimationFrame(step);
    };
    step();
    // A loading hiccup may make a video run a little over its length.
    await Promise.race([stopped, ...(video && !effect.gentle ? [ended, wait((length * 1000) + 1500)] : [wait(length * 1000)])]);
    going = false;
  }
  finally {
    video?.pause();
    root.remove();
  }
  return true;
}

/**
 * A cut-in held still, for the editor. Fills whatever it's put in, as wide as the screen would be.
 * @param {HTMLElement} frame
 * @returns {{draw: (effect: Effect) => Promise<boolean>, arrange: (art: object) => object|null, view: () => object|null}}
 */
export function still(frame) {
  let root = null, art = null, src = null, turn = 0, paint = null, placed = null, files = null, filesFor = "", size = 1;
  const fit = () => {
    const win = frame.ownerDocument.defaultView;
    const scale = frame.clientWidth / win.innerWidth;
    // The strip and its tilt, with a little room above and below.
    const tall = paint ? paint.canvas.offsetHeight : root.querySelector(".tr-strip").offsetHeight + (win.innerWidth * 0.075);
    // A smaller effect leaves room around it, so it looks smaller, and the window doesn't move under the slider.
    frame.style.height = `${Math.round(tall * scale / Math.min(1, size))}px`;
    root.style.transform = `translate(-50%, -50%) scale(${scale})`;
  };
  // Follow the window when it's resized.
  let width = 0;
  new ResizeObserver(() => {
    if ( !root || (frame.clientWidth === width) ) return;
    width = frame.clientWidth;
    fit();
  }).observe(frame);
  return {
    /** Draw the cut-in anew. False if a later call overtook this one. */
    async draw(effect) {
      const mine = ++turn;
      if ( PAINTED.includes(effect.effect) ) {
        // The files stay for as long as they're the same, so words, colours and sizes can change quickly.
        const needs = JSON.stringify([effect.effect, effect.image, ...(effect.effect === "frame" ? [effect.clip, effect.cut, effect.fill] : [])]);
        if ( needs !== filesFor ) {
          files?.then(old => old?.video?.removeAttribute("src"));
          files = loadFiles(effect);
          filesFor = needs;
        }
        const made = await painter(effect, files);
        if ( made ) await fontFor(frame, effect.text);
        if ( mine !== turn ) return false;
        root?.remove();
        root = null;
        paint = made;
        // A file that couldn't be read is tried again next time.
        if ( !paint ) { filesFor = ""; frame.style.height = "0"; return true; }
        ({ root } = stage(effect));
        size = (effect.scale ?? 100) / 100;
        root.classList.add("tr-still");
        root.append(paint.canvas);
        frame.append(root);
        fit();
        placed = paint.arrange(effect);
        paint.paint(paint.rest);
        return true;
      }
      if ( effect.image !== src ) {
        const loaded = await loadArt(effect.image);
        if ( mine !== turn ) return false;
        art = loaded;
        src = effect.image;
        if ( art ) art.draggable = false;
      }
      root?.remove();
      paint = null;
      ({ root } = stage(effect));
      size = (effect.scale ?? 100) / 100;
      root.classList.add("tr-still");
      root.append(strip(effect, art));
      frame.append(root);
      fit();
      arrange(root, sizeOf(art), effect);
      return true;
    },
    /** Move or zoom the art without redrawing. Gives back where it ended up. */
    arrange(where) {
      if ( paint ) {
        if ( !paint.hasArt ) return null;
        placed = paint.arrange(where);
        paint.paint(paint.rest);
        return placed;
      }
      return root && art ? arrange(root, sizeOf(art), where) : null;
    },
    /** The art's window and the art in it, in the strip's own pixels, and how much smaller the preview is. */
    view() {
      const scale = frame.clientWidth / frame.ownerDocument.defaultView.innerWidth;
      if ( paint ) return paint.hasArt ? { element: paint.canvas, scale, ...placed.pixels } : null;
      const view = root?.querySelector(".tr-art");
      return view ? { element: view, scale,
        width: view.firstElementChild.offsetWidth, height: view.firstElementChild.offsetHeight } : null;
    }
  };
}

async function cutIn(effect) {
  const { root, stopped } = stage(effect);
  const art = await loadArt(effect.image);
  root.style.setProperty("--tr-length", `${effect.length ?? LENGTH}s`);
  if ( (effect.effect === "cleave") && !effect.gentle ) {
    const copy = art?.cloneNode(true);
    if ( copy ) copy.muted = true;
    el("tr-half tr-upper", root).append(strip(effect, art));
    el("tr-half tr-lower", root).append(strip(effect, copy));
    el("tr-cut", root);
  }
  else root.append(strip(effect, art));

  document.body.append(root);
  arrange(root, sizeOf(art), effect);
  effect.onStart?.();
  await Promise.race([wait((effect.length ?? LENGTH) * 1000), stopped]);
  root.remove();
  return true;
}

async function clip(effect) {
  if ( !effect.clip ) return false;
  const { root, stopped } = stage(effect);
  const video = isVideo(effect.clip);
  const media = document.createElement(video ? "video" : "img");
  media.className = "tr-clip";
  let over;
  const ended = new Promise(r => over = r);
  const ready = new Promise(resolve => {
    media.addEventListener(video ? "canplaythrough" : "load", () => resolve(true), { once: true });
    media.addEventListener("error", () => { resolve(false); over(); });
  });
  if ( video ) {
    Object.assign(media, { playsInline: true, preload: "auto", volume: Math.min(1, Math.max(0, effect.volume ?? 1)) });
    media.addEventListener("ended", over, { once: true });
  }
  media.src = effect.clip;
  // A slow connection still gets the clip: it starts once it can, or after MAX_LOAD with what there is.
  if ( await Promise.race([ready, wait(MAX_LOAD).then(() => media.readyState !== 0)]) === false ) {
    console.warn(`Triggered | Couldn't load ${effect.clip}`);
    return false;
  }
  if ( effect.size === "full" ) {
    // Fill the screen when the shapes nearly match; otherwise show the whole clip rather than cropping it hard.
    const shape = (media.videoWidth || media.naturalWidth) / (media.videoHeight || media.naturalHeight);
    const screen = window.innerWidth / window.innerHeight;
    media.style.objectFit = Math.abs(Math.log(shape / screen)) < 0.3 ? "cover" : "contain";
  }
  root.style.setProperty("--tr-flick", `${FLICK}ms`);
  root.append(media);
  document.body.append(root);
  effect.onStart?.();
  if ( video ) {
    try { await media.play(); }
    catch {
      // The browser won't play sound before the first click on the page.
      media.muted = true;
      try { await media.play(); } catch { over(); }
    }
    // Leave as the clip finishes, not after it: a still last frame looks like it's stuck.
    const left = Math.min(MAX_CLIP, (Number.isFinite(media.duration) ? media.duration * 1000 : MAX_CLIP));
    await Promise.race([ended, stopped, wait(Math.max(0, left - FLICK))]);
  }
  else await Promise.race([wait(1800), stopped]);
  root.classList.add("tr-leaving");
  await wait(FLICK);
  media.pause?.();
  root.remove();
  return true;
}

const kept = new Map();
/** Fetch files ahead of time, so the first effect of the night doesn't lag. */
export function preload(paths) {
  const wanted = new Set(paths.filter(Boolean));
  for ( const [path, media] of kept ) if ( !wanted.has(path) ) { media.removeAttribute("src"); kept.delete(path); }
  for ( const path of wanted ) {
    if ( kept.has(path) ) continue;
    const media = isVideo(path) ? Object.assign(document.createElement("video"), { preload: "auto", muted: true }) : new Image();
    media.src = path;
    kept.set(path, media);
  }
}
