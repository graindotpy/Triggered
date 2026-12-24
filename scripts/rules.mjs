/**
 * What a trigger is, and which triggers a roll sets off.
 * No Foundry globals here, so tests/rules.test.mjs can run it in Node.
 */

/** The module's id. It predates the "grainserver-" ids and worlds store their triggers under it, so it stays. */
export const MOD = "chat-trigger";

/** Special values of `actorId`: every character a player owns, and everyone. */
export const PARTY = "party";
export const ANYONE = "anyone";

export const WHEN = ["critical", "fumble", "value"];
export const ROLLS = ["attack", "any"];
export const CUT_INS = ["rip", "slash", "cleave", "topple"];
/** Effects with a character's art in them. "frame" is someone's own green-screen animation around it. */
export const WITH_ART = [...CUT_INS, "frame"];
export const EFFECTS = [...WITH_ART, "screen", "token", "none"];
export const SIZES = ["small", "medium", "large", "full", "own"];

/** How a cut-in's art sits until someone moves it: just filling the strip, at the upper middle of the picture. */
export const ART = { artX: 50, artY: 32, zoom: 1 };
/** The least is far below what any picture needs: placeArt stops where the whole picture shows. */
export const MIN_ZOOM = 0.01, MAX_ZOOM = 8;
export const MIN_SCALE = 25, MAX_SCALE = 150;

/**
 * Where a picture goes in the strip's window, in percent of the window. From zoom 1 up it covers the window. Below that
 * it leaves room beside it (or above and below), until the whole picture shows.
 * @param {{width: number, height: number}} picture
 * @param {{width: number, height: number}} view   The window's size.
 * @param {object} art
 * @param {number} art.artX  The point of the picture at the middle of the window, in percent of the picture.
 * @param {number} art.artY
 * @param {number} art.zoom  1 just fills the window, 2 is twice as close.
 * @returns {{left: number, top: number, width: number, height: number, artX: number, artY: number, zoom: number}}
 *   artX, artY and zoom come back as they ended up, after stopping at the picture's edges or at the whole picture.
 */
export function placeArt(picture, view, { artX, artY, zoom }) {
  const across = view.width / (picture.width || 1), down = view.height / (picture.height || 1), cover = Math.max(across, down);
  // The least zoom is a round number to store and show, and stands for exactly the whole picture.
  const whole = Math.min(across, down) / cover, least = Math.ceil(whole * 100) / 100;
  zoom = Math.max(least, zoom);
  const scale = cover * ((zoom === least) && (least < 1) ? whole : zoom);
  const axis = (size, room, point) => {
    // A picture bigger than the window can't leave a gap; a smaller one can't stick out, or leave the window's middle.
    const from = Math.max(Math.min(0, room - size), (room / 2) - size), to = Math.min(Math.max(0, room - size), room / 2);
    const start = Math.min(to, Math.max(from, (room / 2) - (size * point / 100)));
    return { start: start / room * 100, size: size / room * 100, point: ((room / 2) - start) / size * 100 };
  };
  const x = axis((picture.width || 1) * scale, view.width, artX), y = axis((picture.height || 1) * scale, view.height, artY);
  return { left: x.start, top: y.start, width: x.size, height: y.size, artX: x.point, artY: y.point, zoom };
}

/** The sizes that make sense for an effect. */
export function sizesFor(effect) {
  if ( effect === "screen" ) return SIZES;
  if ( effect === "token" ) return ["small", "medium", "large", "own"];
  if ( effect === "frame" ) return ["small", "medium", "large", "full"];
  return ["small", "medium", "large"];
}

const FILE = /\.(webm|mp4|m4v|ogv|webp|gif|png|apng|jpe?g|avif|svg)$/i;
const VIDEO = /\.(webm|mp4|m4v|ogv)$/i;

/** Is this one real file, as opposed to a Sequencer database entry or a wildcard path? */
export const isFilePath = path => FILE.test(String(path ?? "").split("?")[0]) && !String(path).includes("*");
export const isVideo = path => VIDEO.test(String(path ?? "").split("?")[0]);

const text = v => typeof v === "string" ? v.trim() : "";
const oneOf = (v, list, fallback) => list.includes(v) ? v : fallback;
const number = (v, min, max, fallback) => {
  if ( v === null || v === undefined || v === "" ) return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

/**
 * A complete trigger from whatever is stored or submitted. Understands triggers saved by version 1
 * (`{actorId, triggerValue, filePath, macroId}`).
 * @param {object} data
 * @param {() => string} [makeId]  Makes an id for a trigger that has none.
 */
export function normalizeTrigger(data, makeId = () => "") {
  data ??= {};
  let { effect, clip, when, value, rolls, size } = data;
  if ( data.triggerValue !== undefined && when === undefined ) {
    clip = text(data.filePath);
    // Version 1 played everything on the token. Its video files were made to cross the screen; database entries weren't.
    effect = !clip ? "none" : isFilePath(clip) ? "screen" : "token";
    size = effect === "token" ? "own" : "medium";
    when = "value";
    value = data.triggerValue;
    rolls = "any";
  }
  effect = oneOf(effect, EFFECTS, "rip");
  const color = v => /^#[0-9a-f]{6}$/i.test(text(v)) ? text(v).toLowerCase() : "";
  return {
    id: text(data.id) || makeId(),
    enabled: data.enabled !== false,
    actorId: text(data.actorId) || PARTY,
    when: oneOf(when, WHEN, "critical"),
    value: Math.round(number(value, 1, 20, 20)),
    rolls: oneOf(rolls, ROLLS, "attack"),
    effect,
    size: oneOf(size, sizesFor(effect), "medium"),
    // Fine control on top of the size, in percent.
    scale: number(data.scale, MIN_SCALE, MAX_SCALE, 100),
    text: text(data.text),
    showWords: data.showWords !== false,
    showName: data.showName !== false,
    color: color(data.color),
    image: text(data.image),
    // 2.0.1 had only an up-and-down slider, for which part of the art lined up with the strip.
    artX: number(data.artX, 0, 100, ART.artX),
    artY: number(data.artY, 0, 100, data.focus === undefined ? ART.artY : 14.5 + (number(data.focus, 0, 100, 25) * 0.71)),
    zoom: number(data.zoom, MIN_ZOOM, MAX_ZOOM, ART.zoom),
    clip: text(clip),
    // A green-screen animation's colours: the one to remove, and the one to put the art in. Empty finds them.
    cut: color(data.cut),
    fill: color(data.fill),
    sound: text(data.sound),
    volume: number(data.volume, 0, 1, 0.8),
    macroId: text(data.macroId)
  };
}

/** Every stored trigger, complete. Version 1 could also store the list as JSON text. */
export function normalizeTriggers(raw) {
  if ( typeof raw === "string" ) {
    try { raw = JSON.parse(raw); } catch { raw = []; }
  }
  if ( !Array.isArray(raw) ) return [];
  // Ids that don't change between reads, so a trigger saved by version 1 can be edited before it has been resaved.
  return raw.filter(t => t && typeof t === "object").map((t, i) => normalizeTrigger(t, () => `v1-${i}`));
}

/**
 * The number showing on a roll's d20: the one that counts, for advantage and disadvantage.
 * Null for a roll that isn't a single d20 check (no d20, or several added together).
 * @param {Roll} roll
 */
export function naturalD20(roll) {
  const kept = [];
  for ( const die of roll?.dice ?? [] ) {
    if ( die.faces !== 20 ) continue;
    for ( const r of die.results ?? [] ) if ( (r.active !== false) && !r.discarded && !r.rerolled ) kept.push(r.result);
  }
  return kept.length === 1 ? kept[0] : null;
}

/** Is this chat message an attack roll? dnd5e 6 has a message type for it, dnd5e 5 a flag. */
export function isAttackMessage(message) {
  return message?.type === "attack" || message?.flags?.dnd5e?.roll?.type === "attack";
}

/** Is this chat message a damage or healing roll? Those can be "critical" too, but aren't checks. */
export function isDamageMessage(message) {
  const type = message?.flags?.dnd5e?.roll?.type ?? message?.type;
  return type === "damage" || type === "healing";
}

/**
 * What a chat message's roll came to.
 * @param {ChatMessage} message
 * @returns {{natural: number, critical: boolean, fumble: boolean, attack: boolean}[]}  One per d20 check.
 */
export function rollOutcomes(message) {
  if ( isDamageMessage(message) ) return [];
  const attack = isAttackMessage(message);
  const outcomes = [];
  for ( const roll of message?.rolls ?? [] ) {
    const natural = naturalD20(roll);
    if ( natural === null ) continue;
    outcomes.push({
      natural, attack,
      // The system knows about crits on a 19 or 18; elsewhere it's a natural 20 and a natural 1.
      critical: typeof roll.isCritical === "boolean" ? roll.isCritical : natural === 20,
      fumble: typeof roll.isFumble === "boolean" ? roll.isFumble : natural === 1
    });
  }
  return outcomes;
}

/**
 * Does this outcome set the trigger off?
 * @param {boolean} [knowsAttacks]  Whether the game system marks its attack rolls. If not, "attack rolls only" is ignored.
 */
export function outcomeMatches(trigger, outcome, knowsAttacks = true) {
  if ( trigger.rolls === "attack" && knowsAttacks && !outcome.attack ) return false;
  if ( trigger.when === "critical" ) return outcome.critical;
  if ( trigger.when === "fumble" ) return outcome.fumble;
  return outcome.natural === trigger.value;
}

/**
 * The triggers a message sets off. A character's own triggers replace the party's, which replace anyone's.
 * @param {object[]} triggers
 * @param {object} who
 * @param {string} who.actorId
 * @param {boolean} who.party          Is it a player's character?
 * @param {boolean} [who.knowsAttacks]
 * @param {object[]} outcomes          From rollOutcomes.
 * @returns {{trigger: object, outcome: object}[]}
 */
export function matchTriggers(triggers, { actorId, party, knowsAttacks = true }, outcomes) {
  const hits = [];
  for ( const trigger of triggers ) {
    if ( !trigger.enabled ) continue;
    const outcome = outcomes.find(o => outcomeMatches(trigger, o, knowsAttacks));
    if ( outcome ) hits.push({ trigger, outcome });
  }
  for ( const id of [actorId, party ? PARTY : null, ANYONE] ) {
    const level = id ? hits.filter(h => h.trigger.actorId === id) : [];
    if ( level.length ) return level;
  }
  return [];
}
