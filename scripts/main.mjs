/**
 * [Grainserver] Triggered: watches chat for d20 rolls and plays the effects they set off.
 *
 * Every client reacts to the chat message itself and draws only on its own screen, so an effect is seen once by each
 * person who can see the roll. Macros run on one client only.
 */
import { TriggerList } from "./apps.mjs";
import { MOD, WITH_ART, isFilePath, isVideo, matchTriggers, normalizeTrigger, normalizeTriggers, rollOutcomes } from "./rules.mjs";
import { preloadFrames } from "./frame.mjs";
import * as stage from "./stage.mjs";

/** Longest to wait for Dice So Nice, in ms, in case it never reports that the dice have landed. */
const MAX_DICE = 15000;

export const getTriggers = () => normalizeTriggers(game.settings.get(MOD, "triggers"));

Hooks.once("init", () => {
  game.settings.register(MOD, "triggers", {
    scope: "world", config: false, type: Array, default: [],
    onChange: () => { preload(); TriggerList.refresh(); }
  });
  game.settings.registerMenu(MOD, "configureTriggers", {
    name: "TRIGGERED.Settings.Triggers.Name", hint: "TRIGGERED.Settings.Triggers.Hint", label: "TRIGGERED.Settings.Triggers.Label",
    icon: "fa-solid fa-bolt", type: TriggerList, restricted: true
  });
  game.settings.register(MOD, "length", {
    name: "TRIGGERED.Settings.Length.Name", hint: "TRIGGERED.Settings.Length.Hint", scope: "world", config: true,
    type: new foundry.data.fields.NumberField({ required: true, nullable: false, min: 0.8, max: 4, step: 0.1, initial: 1.4 })
  });
  game.settings.register(MOD, "show", {
    name: "TRIGGERED.Settings.Show.Name", hint: "TRIGGERED.Settings.Show.Hint", scope: "client", config: true,
    type: new foundry.data.fields.StringField({ required: true, blank: false, initial: "full", choices: {
      full: "TRIGGERED.Settings.Show.Full", gentle: "TRIGGERED.Settings.Show.Gentle", off: "TRIGGERED.Settings.Show.Off"
    } }),
    onChange: value => { if ( value === "off" ) stage.clear(); preload(); }
  });
});

Hooks.once("ready", () => {
  game.modules.get(MOD).api = { triggers: getTriggers, play, clear: stage.clear };
  preload();
});

Hooks.on("createChatMessage", message => {
  if ( !message.isRoll || !game.ready ) return;
  react(message).catch(e => console.error("Triggered |", e));
});

async function react(message) {
  const outcomes = rollOutcomes(message);
  if ( !outcomes.length ) return;
  const actor = ChatMessage.implementation.getSpeakerActor(message.speaker);
  if ( !actor ) return;
  const who = { actorId: actor.id, party: actor.hasPlayerOwner, knowsAttacks: game.system.id === "dnd5e" };
  const hits = matchTriggers(getTriggers(), who, outcomes);
  if ( !hits.length ) return;
  await diceLanded(message);
  // Someone who can't see the result isn't told about it by an effect.
  const visible = message.visible && message.isContentVisible;
  const token = canvas.ready ? canvas.tokens.get(message.speaker.token) ?? actor.getActiveTokens()[0] : null;
  for ( const { trigger, outcome } of hits ) {
    if ( visible ) play(trigger, { actor, token, natural: outcome.natural, user: message.author, name: message.alias });
    if ( trigger.macroId && runsMacros(message) ) runMacro(trigger, { actor, token, message, roll: message.rolls[0] });
  }
}

/** Wait until Dice So Nice's dice for this message have come to rest on this screen. */
async function diceLanded(message) {
  if ( !game.dice3d ) return;
  // Dice So Nice marks the message in its own createChatMessage hook, which may run after ours.
  await new Promise(r => setTimeout(r));
  if ( !message._dice3danimating ) return;
  await new Promise(resolve => {
    const done = () => { Hooks.off("diceSoNiceRollComplete", hook); clearTimeout(timer); resolve(); };
    const hook = Hooks.on("diceSoNiceRollComplete", id => { if ( id === message.id ) done(); });
    const timer = setTimeout(done, MAX_DICE);
  });
}

/** One client runs macros: the active GM's, or the roller's when no GM is on. */
function runsMacros(message) {
  return game.users.activeGM ? game.users.activeGM.isSelf : !!message.author?.isSelf;
}

async function runMacro(trigger, scope) {
  const macro = game.macros.get(trigger.macroId);
  if ( !macro ) return void ui.notifications.warn(game.i18n.localize("TRIGGERED.Warn.Macro"));
  try { await macro.execute({ ...scope, token: scope.token ?? undefined, speaker: scope.message.speaker }); }
  catch (e) { console.error(`Triggered | The macro "${macro.name}" failed.`, e); }
}

/**
 * Show a trigger's effect and play its sound, on this screen only. Doesn't run its macro.
 * @param {object} data  A trigger; missing parts get their defaults.
 * @param {object} [context]
 * @param {Actor} [context.actor]
 * @param {Token} [context.token]
 * @param {number} [context.natural]  The number on the d20.
 * @param {User} [context.user]       Who rolled.
 * @param {string} [context.name]     The name on a cut-in; the token's or character's by default.
 * @returns {Promise<boolean>}        Whether an effect was shown.
 */
export async function play(data, { actor = null, token = null, natural = null, user = game.user, name = "" } = {}) {
  const show = game.settings.get(MOD, "show");
  if ( show === "off" ) return false;
  const trigger = normalizeTrigger(data);
  const onStart = () => {
    if ( trigger.sound ) foundry.audio.AudioHelper.play({ src: trigger.sound, volume: trigger.volume, channel: "interface", loop: false }, false);
  };
  if ( trigger.effect === "none" ) { onStart(); return true; }
  if ( trigger.effect === "token" ) { onStart(); return playOnToken(trigger, token); }

  const needsClip = ["screen", "frame"].includes(trigger.effect), clip = needsClip ? clipFile(trigger.clip) : null;
  if ( needsClip && !clip ) { onStart(); return false; }
  return stage.show({
    ...look(trigger, { actor, token, natural, user, name }), clip, onStart,
    volume: trigger.volume * game.settings.get("core", "globalInterfaceVolume"),
    length: game.settings.get(MOD, "length"),
    gentle: show === "gentle" || game.settings.get("core", "photosensitiveMode") || matchMedia("(prefers-reduced-motion: reduce)").matches
  });
}

/** What a cut-in looks like for someone, for the stage to draw. */
export function look(trigger, { actor = null, token = null, natural = null, user = game.user, name = "" } = {}) {
  const player = game.users.find(u => !u.isGM && u.character && u.character.id === actor?.id) ?? user;
  return {
    effect: trigger.effect, size: trigger.size, scale: trigger.scale, artX: trigger.artX, artY: trigger.artY, zoom: trigger.zoom,
    text: trigger.showWords ? trigger.text || defaultText(trigger, natural) : "",
    name: trigger.showName ? name || token?.document?.name || actor?.name || "" : "",
    color: trigger.color || String(player?.color?.css ?? player?.color ?? ""),
    image: trigger.image || actor?.img,
    clip: trigger.clip, cut: trigger.cut, fill: trigger.fill
  };
}

/** The words on a cut-in that has none of its own. */
export function defaultText(trigger, natural) {
  if ( trigger.when === "critical" ) return game.i18n.localize("TRIGGERED.Text.Critical");
  if ( trigger.when === "fumble" ) return game.i18n.localize("TRIGGERED.Text.Fumble");
  return game.i18n.format("TRIGGERED.Text.Natural", { value: natural ?? trigger.value });
}

/** A file for a clip, which may be the name of an entry in Sequencer's database. Null if there's nothing to play. */
function clipFile(clip) {
  if ( !clip || isFilePath(clip) ) return clip || null;
  const files = sequencer()?.Database.entryExists(clip) ? sequencer().Database.getAllFileEntries(clip) : [];
  return files.length ? files[Math.floor(Math.random() * files.length)] : null;
}

const sequencer = () => game.modules.get("sequencer")?.active ? globalThis.Sequencer : null;
const TOKEN_SIZES = { small: 1, medium: 2, large: 4 };

function playOnToken(trigger, token) {
  if ( !trigger.clip || !token?.visible ) return false;
  if ( !sequencer() ) {
    if ( game.user.isGM ) ui.notifications.warn(game.i18n.localize("TRIGGERED.Warn.Sequencer"));
    return false;
  }
  // locally(): each client plays its own copy. Without it, every client would play it for every other.
  const effect = new globalThis.Sequence({ moduleName: "Triggered" }).effect().file(trigger.clip).atLocation(token)
    .volume(trigger.volume).locally();
  if ( TOKEN_SIZES[trigger.size] ) effect.scaleToObject(TOKEN_SIZES[trigger.size] * trigger.scale / 100, { uniform: true });
  else if ( trigger.scale !== 100 ) effect.scale(trigger.scale / 100);
  effect.play();
  return true;
}

function preload() {
  if ( !game.ready ) return;
  const on = game.settings.get(MOD, "show") === "off" ? [] : getTriggers().filter(t => t.enabled);
  preloadFrames(on.filter(t => t.effect === "frame" && isFilePath(t.clip) && isVideo(t.clip)).map(t => t.clip));
  stage.preload(on.flatMap(t => {
    if ( t.effect === "screen" ) return isFilePath(t.clip) ? [t.clip] : [];
    return WITH_ART.includes(t.effect) ? [t.image || game.actors.get(t.actorId)?.img] : [];
  }));
}
