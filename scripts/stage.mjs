/**
 * Draws effects over the screen: the cut-in strips and full-screen clips. Only needs a page, no Foundry globals.
 * One effect shows at a time; a few more wait their turn.
 */
import { CUT_INS, isVideo } from "./rules.mjs";

/** Effects waiting beyond this are dropped, so a dozen rolls at once don't take over the screen. */
const MAX_WAITING = 2;
/** Longest a clip may run, and longest to wait for one to load, in ms. */
const MAX_CLIP = 12000;
const MAX_LOAD = 4000;
/** How long a clip's own flick on and off the screen takes, and how long a still picture stays, in ms. */
const FLICK = 260;

const waiting = [];
let running = false;

/**
 * @typedef {object} Effect
 * @property {string} effect     "slash", "cleave", "topple" or "screen".
 * @property {string} size
 * @property {string} [text]     The big words of a cut-in.
 * @property {string} [name]     The character's name, under the words.
 * @property {string} [color]
 * @property {string} [image]    The cut-in's art.
 * @property {number} [focus]    How far down the art to look, 0 to 100.
 * @property {string} [clip]     The file to play for "screen".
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
  try { ok = await (CUT_INS.includes(job.effect.effect) ? cutIn(job.effect) : clip(job.effect)); }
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
  const root = el(`triggered-stage tr-${effect.effect} tr-size-${effect.size}`);
  root.classList.toggle("tr-gentle", !!effect.gentle);
  root.setAttribute("aria-hidden", "true");
  if ( effect.color ) root.style.setProperty("--tr-color", effect.color);
  const stopped = new Promise(r => root.addEventListener("triggered-stop", r, { once: true }));
  return { root, stopped };
}

/** An image or silent looping video, ready to be shown. Null if it doesn't load. */
async function loadArt(src) {
  if ( !src ) return null;
  const video = isVideo(src);
  const art = document.createElement(video ? "video" : "img");
  if ( video ) Object.assign(art, { muted: true, loop: true, autoplay: true, playsInline: true });
  const loaded = new Promise(resolve => {
    art.addEventListener(video ? "loadeddata" : "load", () => resolve(true), { once: true });
    art.addEventListener("error", () => resolve(false), { once: true });
  });
  art.src = src;
  return await Promise.race([loaded, wait(MAX_LOAD)]) ? art : null;
}

async function cutIn(effect) {
  const { root, stopped } = stage(effect);
  const art = await loadArt(effect.image);
  root.style.setProperty("--tr-length", `${effect.length ?? 1.8}s`);
  root.style.setProperty("--tr-focus", `${effect.focus ?? 25}%`);

  const strip = () => {
    const s = el("tr-strip");
    el("tr-shadow", s);
    const band = el("tr-band", s);
    el("tr-streaks", band);
    if ( art ) {
      const copy = root.querySelector(".tr-art > *") ? art.cloneNode(true) : art;
      copy.muted = true;
      el("tr-art", band).append(copy);
    }
    else s.classList.add("tr-no-art");
    const words = el("tr-words", s);
    el("tr-text", words).textContent = effect.text ?? "";
    el("tr-name", words).textContent = effect.name ?? "";
    // Long lines shrink to fit instead of running under the art.
    words.style.setProperty("--tr-fit", Math.min(1, 11 / Math.max(1, (effect.text ?? "").length)));
    return s;
  };
  if ( (effect.effect === "cleave") && !effect.gentle ) {
    for ( const half of ["tr-upper", "tr-lower"] ) el(`tr-half ${half}`, root).append(strip());
    el("tr-cut", root);
  }
  else root.append(strip());

  document.body.append(root);
  effect.onStart?.();
  await Promise.race([wait((effect.length ?? 1.8) * 1000), stopped]);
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
