/**
 * Live test of [Grainserver] Triggered on a private Foundry instance managed by FoundryKeeper's fk-live tool
 * (Adam-PC: ~/Documents/FoundryKeeper/live-test for v13, live-test-v14 for v14). Needs no LegendKeeper access.
 *
 *   node tests/live/run-live.mjs [instance=tr1]
 *
 * Creates the instance on first use (a copy of the test world, with the FoundryKeeper module removed so nothing
 * talks to LegendKeeper), links this checkout in as the chat-trigger module, holds the instance's test
 * lock, runs the checks in a headless Chrome as GM user claude2 plus a temporary player, then stops the server again.
 *
 * Env: FK_LIVE_HOME (default live-test-v14), FOUNDRY_USER (default claude2), HEADED=1,
 *      KEEP_UP=1 (leave the server running), SHOTS (screenshot folder, default <FK_LIVE_HOME>/triggered-shots).
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync, lstatSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const MODULE_DIR = resolve(HERE, "../..");
const HOME = resolve(process.env.FK_LIVE_HOME ?? join(homedir(), "Documents/FoundryKeeper/live-test-v14"));
const FK = join(HOME, "repo/tools/live/fk-live.mjs");
const NAME = process.argv[2] ?? "tr1";
const INST = join(HOME, "instances", NAME);
const SHOTS = resolve(process.env.SHOTS ?? join(HOME, "triggered-shots"));
const USER = process.env.FOUNDRY_USER ?? "claude2";
const PLAYER = "TR Player";
const MOD = "chat-trigger";
const win = process.platform === "win32";

const fk = (...args) => {
  const r = spawnSync(process.execPath, [FK, ...args], { stdio: "inherit", env: { ...process.env, FK_LIVE_HOME: HOME } });
  if (r.status !== 0) throw new Error(`fk-live ${args.join(" ")} failed (${r.status})`);
};
function link(target, at) {
  try { if (lstatSync(at)) rmSync(at, { recursive: false, force: true }); } catch {}
  symlinkSync(resolve(target), at, win ? "junction" : "dir");
}

// 1. Instance: create once, swap FoundryKeeper out for this module.
if ( !existsSync(join(INST, "instance.json")) ) fk("init", NAME);
const fkLink = join(INST, "Data/modules/foundrykeeper");
try { if (lstatSync(fkLink)) rmSync(fkLink, { recursive: false, force: true }); } catch {}
link(MODULE_DIR, join(INST, "Data/modules", MOD));
// Clips on a token need Sequencer. Tested only when an unzipped copy sits beside this checkout or in the home folder.
const SEQ = [join(HOME, "sequencer"), join(HOME, "modules/sequencer")].find(d => existsSync(join(d, "module.json")));
if ( SEQ ) link(SEQ, join(INST, "Data/modules/sequencer"));
const HAS_SEQ = existsSync(join(INST, "Data/modules/sequencer/module.json"));
const meta = JSON.parse(readFileSync(join(INST, "instance.json"), "utf8"));
const URL_ = `http://127.0.0.1:${meta.port}`;

// 2. Lock (same format as fk-live, so `fk-live down` and the idle timer respect it).
const lockFile = join(INST, "test.lock");
const lockText = () => `triggered live test pid ${process.pid} ${new Date().toISOString()}\n`;
try { writeFileSync(lockFile, lockText(), { flag: "wx" }); }
catch (e) {
  if (e.code !== "EEXIST") throw e;
  const pid = Number(/pid (\d+)/.exec(readFileSync(lockFile, "utf8"))?.[1]);
  let alive = false; try { process.kill(pid, 0); alive = true; } catch {}
  if (alive) { console.error(`instance ${NAME} is in use: ${readFileSync(lockFile, "utf8")}`); process.exit(1); }
  writeFileSync(lockFile, lockText());
}
let cleaned = false;
const cleanUp = () => {
  if ( cleaned ) return; cleaned = true;
  rmSync(lockFile, { force: true });
  if ( process.env.KEEP_UP ) { console.log(`KEEP_UP set: server left running (stop with fk-live stop ${NAME})`); return; }
  try { fk("stop", NAME); } catch (e) { console.error(e.message); }
};
process.on("exit", cleanUp);
process.on("SIGINT", () => process.exit(130));

// 3. Run.
const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  ${detail}` : ""}`);
};

/** Counts every effect that appears, and every run of the test macro, on this client. */
const recorder = () => {
  window.trSeen = []; window.trMacro = 0;
  new MutationObserver(list => {
    for ( const m of list ) for ( const n of m.addedNodes ) if ( n.classList?.contains("triggered-stage") && !n.classList.contains("tr-still") ) {
      window.trSeen.push({ cls: n.className, text: n.querySelector(".tr-text")?.textContent, name: n.querySelector(".tr-name")?.textContent,
        art: n.querySelector(".tr-art > *")?.getAttribute("src"), clip: n.querySelector(".tr-clip")?.getAttribute("src"),
        color: n.style.getPropertyValue("--tr-color") });
    }
  }).observe(document, { childList: true, subtree: true });
};

let browser;
try {
  fk("start", NAME);
  mkdirSync(SHOTS, { recursive: true });
  const { chromium } = await import(pathToFileURL(join(HOME, "node_modules/playwright-core/index.mjs")).href);
  browser = await chromium.launch({ channel: "chrome", headless: !process.env.HEADED, args: ["--enable-gpu", "--ignore-gpu-blocklist"] });
  const errors = [], others = new Set();
  let phase = "login";
  const open = async user => {
    const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
    await ctx.addInitScript(recorder);
    const page = await ctx.newPage();
    page.on("pageerror", e => /chat-trigger|triggered/i.test(e.stack ?? "") ? errors.push(`[${phase}] ${e.stack}`) : others.add(`[${phase}] ${e.stack}`));
    page.on("console", m => { if ( ["error", "warning"].includes(m.type()) && /chat-trigger|triggered/i.test(`${m.text()} ${m.location().url}`) ) errors.push(`[${phase}] ${m.text()}`); });
    await login(page, user);
    return page;
  };
  const login = async (page, user) => {
    await page.goto(`${URL_}/join`);
    await page.selectOption('select[name="userid"], select[name="userId"]', { label: user });
    await page.click('button[name="join"]');
    await page.waitForFunction(() => window.game?.ready === true && !canvas.loading, null, { timeout: 120000 });
  };

  const page = await open(USER);
  const turnedOn = await page.evaluate(async ({ MOD, HAS_SEQ }) => {
    const conf = foundry.utils.deepClone(game.settings.get("core", "moduleConfiguration"));
    if ( conf[MOD] && !!conf.sequencer === HAS_SEQ && !conf.foundrykeeper ) return false;
    await game.settings.set("core", "moduleConfiguration", { ...conf, [MOD]: true, sequencer: HAS_SEQ, foundrykeeper: false });
    return true;
  }, { MOD, HAS_SEQ });
  if ( turnedOn ) { await page.waitForTimeout(1000); await login(page, USER); }
  const info = await page.evaluate(MOD => {
    const gl = document.createElement("canvas").getContext("webgl2");
    const ext = gl?.getExtension("WEBGL_debug_renderer_info");
    const m = game.modules.get(MOD);
    return { foundry: game.version, dnd5e: game.system.version, active: m?.active, title: m?.title, api: !!m?.api?.play,
      renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : "unknown", modules: game.modules.filter(m => m.active).map(m => m.id) };
  }, MOD);
  console.log("versions", JSON.stringify(info));
  check("module active with API", info.active && info.api);
  check("title has the [Grainserver] prefix", info.title === "[Grainserver] Triggered", info.title);

  const cleanFixtures = () => page.evaluate(async ({ MOD, PLAYER }) => {
    await game.settings.set(MOD, "triggers", []);
    await game.settings.set(MOD, "length", 1);
    await ChatMessage.deleteDocuments(game.messages.map(m => m.id));
    for ( const c of [game.scenes, game.actors, game.macros] ) for ( const d of c.filter(d => d.name.startsWith("TR ")) ) await d.delete();
    for ( const u of game.users.filter(u => u.name === PLAYER) ) await u.delete();
  }, { MOD, PLAYER });
  await cleanFixtures();

  phase = "fixtures";
  const CLIP = `modules/${MOD}/tests/live/clip.webm`;
  const ids = await page.evaluate(async PLAYER => {
    const user = await User.create({ name: PLAYER, role: CONST.USER_ROLES.PLAYER, color: "#2f7d8c" });
    const make = (name, type, extra) => Actor.create({ name, type, ...extra, items: [{ name: "Longsword", type: "weapon",
      system: { activities: { dnd5eactivity000: { _id: "dnd5eactivity000", type: "attack" } }, type: { value: "martialM" }, damage: { base: { number: 1, denomination: 8, types: ["slashing"] } } } }] });
    const hero = await make("TR Lyra", "character", { img: "systems/dnd5e/tokens/heroes/PaladinSword.webp", ownership: { [user.id]: 3 } });
    const ally = await make("TR Borin", "character", { img: "systems/dnd5e/tokens/heroes/ClericDragonborn.webp", ownership: { [user.id]: 3 } });
    const goblin = await make("TR Goblin", "npc", { img: "systems/dnd5e/tokens/humanoid/Goblin.webp" });
    await user.update({ character: hero.id });
    const macro = await Macro.create({ name: "TR Macro", type: "script", ownership: { default: 0 },
      command: "window.trMacro += 1; window.trScope = [actor?.name, token?.name ?? token?.document?.name, natural(roll)]; function natural(r) { return r.dice[0].total; }" });
    const scene = await Scene.create({ name: "TR Scene", width: 2000, height: 1400, padding: 0, tokenVision: false, ownership: { default: 2 } });
    await scene.createEmbeddedDocuments("Token", [await hero.getTokenDocument({ x: 900, y: 600 }), await goblin.getTokenDocument({ x: 1200, y: 600 })]);
    await scene.activate();
    return { hero: hero.id, ally: ally.id, goblin: goblin.id, macro: macro.id, user: user.id };
  }, PLAYER);
  await page.waitForFunction(() => canvas.scene?.name === "TR Scene" && canvas.ready, null, { timeout: 60000 });
  const player = await open(PLAYER);
  const both = [page, player];

  const setTriggers = async list => {
    await page.evaluate(({ MOD, list }) => game.settings.set(MOD, "triggers", list), { MOD, list });
    await player.waitForFunction(({ MOD, n }) => game.modules.get(MOD).api.triggers().length === n, { MOD, n: list.length });
    await page.waitForTimeout(200);
  };
  const reset = () => Promise.all(both.map(p => p.evaluate(async MOD => {
    game.modules.get(MOD).api.clear();
    while ( document.querySelector("body > .triggered-stage") ) await new Promise(r => setTimeout(r, 30));
    window.trSeen = []; window.trMacro = 0;
  }, MOD)));
  /** Roll on one client with the d20 fixed, and give what appeared on each. */
  const rollOn = async (p, n, { actor = ids.hero, kind = "attack", advantage = false, wait = 1200 } = {}) => {
    await reset();
    await p.evaluate(async ({ n, actor, kind, advantage }) => {
      const real = CONFIG.Dice.randomUniform;
      // The first d20 shows 2 and the second n, for advantage; else every d20 shows n.
      const faces = advantage ? [2, n] : [n];
      let i = 0;
      CONFIG.Dice.randomUniform = () => 1 - ((faces[Math.min(i++, faces.length - 1)] - 0.5) / 20);
      try {
        const a = game.actors.get(actor);
        const quiet = { configure: false };
        if ( kind === "attack" ) await a.items.getName("Longsword").system.activities.getByType("attack")[0].rollAttack({ advantage }, quiet);
        else if ( kind === "damage" ) await a.items.getName("Longsword").system.activities.getByType("attack")[0].rollDamage({ isCritical: true }, quiet);
        else await a.rollSavingThrow({ ability: "dex", advantage }, quiet);
      } finally { CONFIG.Dice.randomUniform = real; }
    }, { n, actor, kind, advantage });
    await page.waitForTimeout(wait);
    return Promise.all(both.map(x => x.evaluate(() => ({ seen: window.trSeen, macro: window.trMacro }))));
  };
  const count = r => r.map(x => x.seen.length).join();
  const say = r => JSON.stringify(r);

  phase = "version 1 triggers";
  await setTriggers([{ actorId: ids.hero, triggerValue: 20, filePath: CLIP, macroId: ids.macro }]);
  let r = await rollOn(player, 20);
  check("a version 1 trigger plays its clip once for the GM and once for the player", count(r) === "1,1", say(r));
  check("the clip crosses the screen, medium size", r[1].seen[0]?.clip === CLIP && /tr-screen/.test(r[1].seen[0]?.cls) && /tr-size-medium/.test(r[1].seen[0]?.cls));
  check("its macro runs once, on the GM's client only", r[0].macro === 1 && r[1].macro === 0, say(r.map(x => x.macro)));
  const scope = await page.evaluate(() => window.trScope);
  check("the macro gets the actor, token and roll", scope?.[0] === "TR Lyra" && scope[1] === "TR Lyra" && scope[2] === 20, say(scope));
  check("the screen is clear again when the clip ends", await page.waitForFunction(() => !document.querySelector(".triggered-stage"), null, { timeout: 5000 }).then(() => true, () => false));

  phase = "rolls";
  const T = x => ({ enabled: true, actorId: "party", when: "critical", rolls: "attack", effect: "slash", size: "medium", volume: 0.5, focus: 25, ...x });
  await setTriggers([T({ id: "c" }), T({ id: "f", when: "fumble", effect: "topple" }), T({ id: "seven", when: "value", value: 7, rolls: "any", effect: "cleave", text: "Lucky" })]);
  r = await rollOn(player, 20);
  check("a critical hit shows the Slash cut-in once each", count(r) === "1,1" && r.every(x => /tr-slash/.test(x.seen[0].cls) && x.seen[0].text === "Critical!"), say(r));
  check("with the character's name, portrait and player colour", r[0].seen[0]?.name === "TR Lyra" && /PaladinSword/.test(r[0].seen[0]?.art) && r[0].seen[0]?.color === "#2f7d8c", say(r[0].seen));
  r = await rollOn(player, 1);
  check("a fumble shows Topple", count(r) === "1,1" && /tr-topple/.test(r[0].seen[0].cls) && r[0].seen[0].text === "Fumble!", say(r));
  r = await rollOn(player, 12);
  check("an ordinary attack shows nothing", count(r) === "0,0", say(r));
  r = await rollOn(player, 20, { advantage: true });
  check("with advantage, the die that counts decides", count(r) === "1,1", say(r));
  r = await rollOn(player, 20, { kind: "save" });
  check("a natural 20 save doesn't set off an attack trigger", count(r) === "0,0", say(r));
  r = await rollOn(player, 7, { kind: "save" });
  check("an any-roll trigger reacts to a save, with its own words", count(r) === "1,1" && r[0].seen[0].text === "Lucky", say(r));
  r = await rollOn(player, 20, { kind: "damage" });
  check("critical damage doesn't play the effect a second time", count(r) === "0,0", say(r));
  r = await rollOn(page, 20, { actor: ids.goblin });
  check("a monster's crit doesn't set off the party's trigger", count(r) === "0,0", say(r));
  r = await rollOn(player, 20, { actor: ids.ally });
  check("a character with no token on the scene still gets a cut-in", count(r) === "1,1" && r[0].seen[0].name === "TR Borin", say(r));

  phase = "own trigger first";
  await setTriggers([T({ id: "p" }), T({ id: "own", actorId: ids.hero, effect: "cleave", color: "#aa2244" }), T({ id: "off", actorId: ids.hero, enabled: false })]);
  r = await rollOn(player, 20, { wait: 1800 });
  check("a character's own trigger replaces the party's; one turned off stays quiet", count(r) === "1,1" && /tr-cleave/.test(r[0].seen[0].cls) && r[0].seen[0].color === "#aa2244", say(r));

  phase = "private rolls";
  await reset();
  await player.evaluate(async hero => {
    const d20 = Roll.fromData({ class: "Roll", formula: "1d20", terms: [{ class: "Die", number: 1, faces: 20, modifiers: [], results: [{ result: 20, active: true }], evaluated: true }], total: 20, evaluated: true });
    const gms = game.users.filter(u => u.isGM).map(u => u.id);
    await ChatMessage.create({ rolls: [d20], whisper: gms, blind: true, speaker: ChatMessage.getSpeaker({ actor: game.actors.get(hero) }), flags: { dnd5e: { roll: { type: "attack" } } } });
  }, ids.hero);
  await page.waitForTimeout(1200);
  r = await Promise.all(both.map(x => x.evaluate(() => ({ seen: window.trSeen }))));
  check("a blind roll's effect is shown to the GM but not to the player who rolled", count(r) === "1,0", say(r));

  phase = "3D dice";
  await Promise.all(both.map(p => p.evaluate(() => {
    game.dice3d = { fake: true };
    window.trDice = Hooks.on("createChatMessage", m => { m._dice3danimating = true; window.trDiceId = m.id; });
  })));
  r = await rollOn(player, 20);
  check("nothing plays while 3D dice are rolling", count(r) === "0,0", say(r));
  await Promise.all(both.map(p => p.evaluate(() => { Hooks.callAll("diceSoNiceRollComplete", "someone-else"); })));
  await page.waitForTimeout(200);
  const early = await page.evaluate(() => window.trSeen.length);
  await Promise.all(both.map(p => p.evaluate(() => { Hooks.callAll("diceSoNiceRollComplete", window.trDiceId); })));
  await page.waitForTimeout(500);
  r = await Promise.all(both.map(x => x.evaluate(() => ({ seen: window.trSeen }))));
  check("it plays when that roll's dice land", early === 0 && count(r) === "1,1", say(r));
  await Promise.all(both.map(p => p.evaluate(() => { delete game.dice3d; Hooks.off("createChatMessage", window.trDice); })));

  phase = "a crowd of rolls";
  await reset();
  const crowd = await page.evaluate(async MOD => {
    const api = game.modules.get(MOD).api;
    const shown = await Promise.all(Array.from({ length: 8 }, () => api.play({ effect: "slash" })));
    return { shown: shown.filter(Boolean).length, seen: window.trSeen.length };
  }, MOD);
  check("eight at once: three play, one after another, and the rest are dropped", crowd.shown === 3 && crowd.seen === 3, say(crowd));

  phase = "a missing clip";
  await reset();
  const missing = await page.evaluate(async MOD => {
    const start = performance.now();
    const ok = await game.modules.get(MOD).api.play({ effect: "screen", clip: "nowhere/none.webm" });
    const after = await game.modules.get(MOD).api.play({ effect: "slash" });
    return { ok, after, ms: Math.round(performance.now() - start) };
  }, MOD);
  // The browser's own 404 and the module's warning about it are expected here.
  for ( let i = errors.length - 1; i >= 0; i-- ) if ( /nowhere|404/.test(errors[i]) ) errors.splice(i, 1);
  check("a missing clip is skipped and doesn't block the next effect", missing.ok === false && missing.after === true, say(missing));

  phase = "each person's setting";
  await setTriggers([T({ id: "c" })]);
  await player.evaluate(MOD => game.settings.set(MOD, "show", "off"), MOD);
  r = await rollOn(player, 20);
  check("a player can turn effects off for themselves only", count(r) === "1,0", say(r));
  await player.evaluate(MOD => game.settings.set(MOD, "show", "gentle"), MOD);
  r = await rollOn(player, 20);
  check("or have a gentle fade", count(r) === "1,1" && /tr-gentle/.test(r[1].seen[0].cls) && !/tr-gentle/.test(r[0].seen[0].cls), say(r));
  await player.evaluate(MOD => game.settings.set(MOD, "show", "full"), MOD);
  await page.evaluate(() => game.settings.set("core", "photosensitiveMode", true));
  r = await rollOn(player, 20);
  check("photosensitive mode always uses the gentle fade", /tr-gentle/.test(r[0].seen[0]?.cls), say(r));
  await page.evaluate(() => game.settings.set("core", "photosensitiveMode", false));

  phase = "windows";
  await setTriggers([{ actorId: ids.hero, triggerValue: 20, filePath: CLIP, macroId: ids.macro }, T({ id: "f", when: "fumble", effect: "topple" })]);
  await page.evaluate(MOD => new (game.settings.menus.get(`${MOD}.configureTriggers`).type)().render({ force: true }), MOD);
  await page.waitForSelector("#triggered-list li");
  const rows = await page.$$eval("#triggered-list li", l => l.map(x => x.querySelector(".tr-what").innerText.replace(/\n+/g, " | ")));
  check("the list describes each trigger in words", rows.length === 2 && rows[0].startsWith("TR Lyra | Natural 20 (any d20 roll)") && rows[1].startsWith("Any player's character | Fumble"), say(rows));
  await page.screenshot({ path: join(SHOTS, "1-list.png") });
  await page.click('#triggered-list li:first-child [data-action="edit"]');
  await page.waitForSelector(".triggered-editor select[name=effect]");
  await page.waitForTimeout(300);
  const shownFields = () => page.$$eval(".triggered-editor .form-group", l => l.filter(e => e.offsetParent).map(e => e.querySelector("label").textContent.trim()));
  const clipFields = await shownFields();
  await page.screenshot({ path: join(SHOTS, "2-editor-clip.png") });
  check("the editor shows a clip's fields for a clip", clipFields.includes("Clip") && clipFields.includes("Number") && !clipFields.includes("Colour"), say(clipFields));
  await page.selectOption(".triggered-editor select[name=effect]", "cleave");
  await page.selectOption(".triggered-editor select[name=when]", "critical");
  await page.waitForTimeout(300);
  const cutFields = await shownFields();
  check("and a cut-in's fields for a cut-in", cutFields.includes("Colour") && cutFields.includes("Words") && !cutFields.includes("Clip") && !cutFields.includes("Number"), say(cutFields));
  await page.fill(".triggered-editor input[name=text]", "Smite!");
  await page.screenshot({ path: join(SHOTS, "3-editor-cut-in.png") });
  const saveButton = await page.$eval('.triggered-editor button[type="submit"]', e => {
    const r = e.getBoundingClientRect(), at = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return { bottom: r.bottom, screen: innerHeight, onTop: e.contains(at) };
  });
  check("the editor's buttons are in view without scrolling", saveButton.onTop && saveButton.bottom <= saveButton.screen, say(saveButton));
  // Framing the art: drag, scroll, reset.
  const art = () => page.evaluate(() => {
    const e = document.querySelector(".triggered-editor"), a = e.querySelector(".tr-art > *");
    return a && { x: Number(e.elements.artX.value), y: Number(e.elements.artY.value), zoom: Number(e.elements.zoom.value),
      left: parseFloat(a.style.left), top: parseFloat(a.style.top), width: parseFloat(a.style.width), height: parseFloat(a.style.height),
      src: a.getAttribute("src"), text: e.querySelector(".tr-text").textContent, example: e.querySelector(".tr-example").textContent };
  });
  await page.waitForFunction(() => document.querySelector(".triggered-editor .tr-art > *")?.style.width);
  const first = await art();
  check("the preview shows the character's art and words", /PaladinSword/.test(first.src) && first.text === "Smite!" && /TR Lyra/.test(first.example), say(first));
  const spot = await page.$eval(".triggered-editor .tr-art", e => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  await page.mouse.move(spot.x, spot.y);
  for ( let n = 0; n < 12; n++ ) await page.mouse.wheel(0, -100);
  await page.waitForTimeout(200);
  const closer = await art();
  check("scrolling zooms in on the same point", closer.zoom > 2.5 && closer.width > first.width * 2.5 && Math.abs(closer.y - first.y) < 1, say(closer));
  await page.mouse.down();
  await page.mouse.move(spot.x + 40, spot.y + 15, { steps: 5 });
  await page.mouse.up();
  const dragged = await art();
  check("dragging moves the art with the pointer", dragged.left > closer.left && dragged.top > closer.top && dragged.x < closer.x && dragged.y < closer.y, say(dragged));
  await page.mouse.down();
  await page.mouse.move(spot.x + 40, spot.y + 700, { steps: 5 });
  await page.mouse.up();
  const edge = await art();
  check("the art can't be dragged out of the strip", edge.top <= 0.01 && edge.top + edge.height >= 99.99 && edge.left <= 0.01 && edge.left + edge.width >= 99.99, say(edge));
  await page.focus(".triggered-editor .tr-frame");
  await page.keyboard.press("ArrowUp");
  const nudged = await art();
  check("the arrow keys move it too", nudged.y > edge.y, say(nudged));
  await page.click('.triggered-editor [data-action="reset"]');
  const back = await art();
  check("Reset art puts it back", back.zoom === 1 && Math.abs(back.x - 50) < 0.1 && Math.abs(back.y - 32) < 0.1, say(back));
  // Zoomed out, the whole picture fits, with a blurred copy around it.
  await page.mouse.move(spot.x, spot.y);
  for ( let n = 0; n < 30; n++ ) await page.mouse.wheel(0, 100);
  await page.waitForTimeout(200);
  const whole = await art();
  const behind = await page.$eval(".triggered-editor .tr-art", e => ({ copies: e.querySelectorAll("canvas.tr-behind").length, mask: e.firstElementChild.style.maskImage }));
  check("scrolling out shows the whole picture, over a blurred copy", whole.zoom < 0.9 && whole.left >= -0.01 && whole.top >= -0.01 && whole.left + whole.width <= 100.01
    && whole.top + whole.height <= 100.01 && behind.copies === 1 && /gradient/.test(behind.mask), say({ whole, behind }));
  await page.locator(".triggered-editor .tr-preview").screenshot({ path: join(SHOTS, "3f-editor-zoomed-out.png") }).catch(() => {});
  await page.click('.triggered-editor [data-action="reset"]');
  check("and back in, the copy is gone", (await art()).zoom === 1 && await page.$$eval(".triggered-editor .tr-behind", e => e.length) === 0);
  await page.mouse.move(spot.x, spot.y);
  for ( let n = 0; n < 10; n++ ) await page.mouse.wheel(0, -100);
  await page.mouse.down();
  await page.mouse.move(spot.x + 25, spot.y + 5, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(200);
  const framed = await art();
  await page.screenshot({ path: join(SHOTS, "3b-editor-framed.png") });
  await reset();
  await page.click('.triggered-editor [data-action="try"]');
  await page.waitForFunction(() => document.querySelector("body > .triggered-stage .tr-art > *")?.style.width);
  const played = await page.evaluate(() => [...document.querySelectorAll("body > .triggered-stage .tr-art > *")].map(a => ["left", "top", "width", "height"].map(k => parseFloat(a.style[k]))));
  check("the cut-in plays with the framing from the preview", played.length === 2 && played.every(p => ["left", "top", "width", "height"].every((k, i) => Math.abs(p[i] - framed[k]) < 0.5)), say({ played, framed }));
  await page.waitForTimeout(500);
  r = await Promise.all(both.map(x => x.evaluate(() => ({ seen: window.trSeen }))));
  check("Try it plays unsaved changes on the GM's screen only", count(r) === "1,0" && r[0].seen[0].text === "Smite!", say(r));
  await page.click('.triggered-editor button[type="submit"]');
  await page.waitForFunction(() => !document.querySelector(".triggered-editor"));
  await page.waitForTimeout(400);
  let saved = await page.evaluate(MOD => game.settings.get(MOD, "triggers"), MOD);
  check("saving keeps the change and the other trigger", saved.length === 2 && saved[0].effect === "cleave" && saved[0].text === "Smite!" && saved[0].when === "critical" && saved[0].color === "" && saved[1].id === "f", say(saved));
  check("and the art's framing", Math.abs(saved[0].zoom - framed.zoom) < 0.001 && Math.abs(saved[0].artX - framed.x) < 0.01 && Math.abs(saved[0].artY - framed.y) < 0.01, say(saved[0]));
  await page.click('#triggered-list li:first-child input[type="checkbox"]');
  await page.waitForTimeout(400);
  saved = await page.evaluate(MOD => game.settings.get(MOD, "triggers"), MOD);
  const box = await page.$eval('#triggered-list li:first-child input[type="checkbox"]', e => e.checked);
  check("the switch turns a trigger off", saved[0].enabled === false && box === false, say({ enabled: saved[0].enabled, box }));
  await page.click('#triggered-list li:first-child [data-action="copy"]');
  await page.waitForFunction(() => document.querySelectorAll("#triggered-list li").length === 3);
  for ( let n = 3; n > 0; n-- ) {
    await page.click('#triggered-list li:first-child [data-action="remove"]');
    await page.click('dialog button[data-action="yes"]');
    await page.waitForFunction(n => document.querySelectorAll("#triggered-list li").length === n, n - 1);
  }
  saved = await page.evaluate(MOD => game.settings.get(MOD, "triggers"), MOD);
  check("triggers can be duplicated and every one deleted", saved.length === 0, say(saved));
  await page.click('#triggered-list [data-action="add"]');
  await page.waitForSelector(".triggered-editor select[name=effect]");
  await page.click('.triggered-editor button[type="submit"]');
  await page.waitForSelector("#triggered-list li");
  saved = await page.evaluate(MOD => game.settings.get(MOD, "triggers"), MOD);
  check("a new trigger starts as any player's critical hit with Rip", saved.length === 1 && saved[0].actorId === "party" && saved[0].when === "critical" && saved[0].effect === "rip", say(saved));
  await page.evaluate(() => { for ( const a of foundry.applications.instances.values() ) if ( /^triggered/.test(a.id) ) a.close(); });

  phase = "no words";
  await setTriggers([T({ id: "c", showWords: false, showName: false, text: "Hidden" })]);
  r = await rollOn(player, 20);
  check("a cut-in can play without words or a name", count(r) === "1,1" && r.every(x => !x.seen[0].text && !x.seen[0].name && /PaladinSword/.test(x.seen[0].art)), say(r));
  await setTriggers([T({ id: "c", showWords: false }), T({ id: "f", when: "fumble", showName: false })]);
  r = await rollOn(player, 20);
  const only = [r[0].seen[0], (await rollOn(player, 1))[0].seen[0]];
  check("or with just one of them", !only[0].text && only[0].name === "TR Lyra" && only[1].text === "Fumble!" && !only[1].name, say(only));
  await setTriggers([T({ id: "c", showWords: false, showName: false, text: "Hidden" })]);
  await page.evaluate(MOD => new (game.settings.menus.get(`${MOD}.configureTriggers`).type)().render({ force: true }), MOD);
  await page.click('#triggered-list li:first-child [data-action="edit"]');
  await page.waitForSelector(".triggered-editor .tr-no-words .tr-art > *");
  const quiet = await shownFields();
  await page.screenshot({ path: join(SHOTS, "3d-editor-no-words.png") });
  await page.check(".triggered-editor input[name=showWords]");
  await page.waitForFunction(() => document.querySelector(".triggered-editor .tr-text")?.textContent === "Hidden", null, { timeout: 5000 }).catch(() => {});
  const loud = await shownFields();
  const wordsBack = await page.evaluate(() => document.querySelector(".triggered-editor .tr-text")?.textContent);
  await page.uncheck(".triggered-editor input[name=showWords]");
  await page.click('.triggered-editor button[type="submit"]');
  await page.waitForFunction(() => !document.querySelector(".triggered-editor"));
  await page.waitForTimeout(400);
  saved = await page.evaluate(MOD => game.settings.get(MOD, "triggers"), MOD);
  check("the editor's checkboxes turn them off and on, and keep the words", quiet.includes("Show name") && !quiet.includes("Words") && loud.includes("Words") && wordsBack === "Hidden" && saved[0].showWords === false && saved[0].showName === false && saved[0].text === "Hidden", say({ quiet, loud, wordsBack, saved: saved[0] }));
  await page.evaluate(() => { for ( const a of foundry.applications.instances.values() ) if ( /^triggered/.test(a.id) ) a.close(); });
  await page.waitForFunction(() => !document.querySelector("#triggered-list"));

  phase = "size slider";
  const heights = await page.evaluate(async MOD => {
    const api = game.modules.get(MOD).api, out = {};
    for ( const effect of ["rip", "slash"] ) for ( const scale of [100, 50] ) {
      api.play({ effect, scale });
      while ( !document.querySelector("body > .triggered-stage") ) await new Promise(r => setTimeout(r, 10));
      out[`${effect}${scale}`] = document.querySelector("body > .triggered-stage :is(.tr-canvas, .tr-strip)").offsetHeight;
      api.clear();
      while ( document.querySelector("body > .triggered-stage") ) await new Promise(r => setTimeout(r, 10));
    }
    return out;
  }, MOD);
  check("half size is half as tall", Math.abs(heights.rip100 - (2 * heights.rip50)) < 3 && Math.abs(heights.slash100 - (2 * heights.slash50)) < 3 && heights.slash50 > 20, say(heights));
  await setTriggers([T({ id: "c", effect: "rip" })]);
  await page.evaluate(MOD => new (game.settings.menus.get(`${MOD}.configureTriggers`).type)().render({ force: true }), MOD);
  await page.click('#triggered-list li:first-child [data-action="edit"]');
  await page.waitForSelector(".triggered-editor .tr-canvas");
  const preview = () => page.evaluate(() => document.querySelector(".triggered-editor .tr-canvas").offsetHeight);
  const wholeSize = await preview();
  // As while dragging: the slider's own input event, before the picker takes the value.
  await page.$eval(".triggered-editor range-picker[name=scale] input[type=range]", e => { e.value = 50; e.dispatchEvent(new Event("input", { bubbles: true })); });
  await page.waitForTimeout(500);
  const dragging = await preview();
  await page.$eval(".triggered-editor range-picker[name=scale] input[type=range]", e => e.dispatchEvent(new Event("change", { bubbles: true })));
  await page.waitForTimeout(500);
  const letGo = await preview();
  await page.screenshot({ path: join(SHOTS, "3e-editor-half-size.png") });
  await page.click('.triggered-editor button[type="submit"]');
  await page.waitForFunction(() => !document.querySelector(".triggered-editor"));
  await page.waitForTimeout(400);
  saved = await page.evaluate(MOD => game.settings.get(MOD, "triggers"), MOD);
  check("the slider resizes the preview while it's dragged, and is saved", Math.abs(wholeSize - (2 * dragging)) < 3 && dragging === letGo && saved[0].scale === 50, say({ wholeSize, dragging, letGo, scale: saved[0].scale }));
  await page.evaluate(() => { for ( const a of foundry.applications.instances.values() ) if ( /^triggered/.test(a.id) ) a.close(); });
  await page.waitForFunction(() => !document.querySelector("#triggered-list"));

  phase = "drawn effects";
  const GS = `modules/${MOD}/tests/live/green-screen.webm`;
  /** What's on the canvas of the effect showing now, at a few spots: red, green, blue and opacity. */
  const spots = p => p.evaluate(async () => {
    const c = document.querySelector("body > .triggered-stage .tr-canvas");
    if ( !c ) return null;
    const copy = Object.assign(document.createElement("canvas"), { width: 100, height: 100 }), g = copy.getContext("2d");
    g.drawImage(c, 0, 0, 100, 100);
    const at = (x, y) => [...g.getImageData(x, y, 1, 1).data];
    const all = g.getImageData(0, 0, 100, 100).data;
    let green = 0, painted = 0;
    for ( let i = 0; i < all.length; i += 4 ) if ( all[i + 3] > 200 ) { painted++; if ( all[i + 1] > 150 && all[i] < 60 && all[i + 2] < 110 ) green++; }
    return { corner: at(2, 2), middle: at(50, 50), painted, green };
  });
  await setTriggers([T({ id: "c", effect: "rip" })]);
  r = await rollOn(player, 20, { wait: 100 });
  await Promise.all(both.map(p => p.waitForSelector("body > .triggered-stage.tr-rip .tr-canvas", { state: "attached", timeout: 3000 }).catch(() => {})));
  await page.waitForTimeout(450);
  let seen = await Promise.all(both.map(spots));
  check("Rip tears open on both screens", seen.every(s => s && s.painted > 1000 && s.corner[3] === 0), say(seen));
  await setTriggers([T({ id: "g", effect: "frame", clip: GS, size: "large", artX: 50, artY: 45, zoom: 1.5 })]);
  await page.waitForTimeout(3000);
  await rollOn(player, 20, { wait: 100 });
  await Promise.all(both.map(p => p.waitForSelector("body > .triggered-stage.tr-own .tr-canvas", { state: "attached", timeout: 3000 }).catch(() => {})));
  await page.waitForTimeout(400);
  seen = await Promise.all(both.map(spots));
  const pink = c => c[0] > 180 && c[1] < 60 && c[2] > 180;
  check("a green-screen animation loses its green, and shows the art", seen.every(s => s && s.painted > 1000 && s.corner[3] === 0 && s.green === 0 && s.middle[3] > 200 && !pink(s.middle)), say(seen));
  await page.waitForTimeout(2500);
  r = await Promise.all(both.map(x => x.evaluate(() => ({ seen: window.trSeen, left: document.querySelectorAll("body > .triggered-stage").length }))));
  check("it plays once each and clears", count(r) === "1,1" && r.every(x => x.left === 0), say(r));
  const lost = await page.evaluate(async MOD => {
    const api = game.modules.get(MOD).api;
    return [await api.play({ effect: "frame", clip: "nowhere/none.webm" }), await api.play({ effect: "rip" })];
  }, MOD);
  for ( let i = errors.length - 1; i >= 0; i-- ) if ( /nowhere|404/.test(errors[i]) ) errors.splice(i, 1);
  check("a missing animation is skipped and doesn't block the next effect", lost.join() === "false,true", say(lost));

  await setTriggers([T({ id: "g" })]);
  await page.evaluate(MOD => new (game.settings.menus.get(`${MOD}.configureTriggers`).type)().render({ force: true }), MOD);
  await page.click('#triggered-list li:first-child [data-action="edit"]');
  await page.waitForSelector(".triggered-editor select[name=effect]");
  await page.selectOption(".triggered-editor select[name=effect]", "frame");
  await page.waitForTimeout(300);
  const ownFields = await shownFields();
  check("the editor shows an animation's own fields", ["Clip", "Colour to remove", "Colour for the art", "Art", "Art zoom"].every(f => ownFields.includes(f)) && !ownFields.includes("Words"), say(ownFields));
  await page.fill(".triggered-editor file-picker[name=clip] input", GS);
  await page.keyboard.press("Tab");
  const drawn = await page.waitForSelector(".triggered-editor .tr-own .tr-canvas", { timeout: 15000 }).then(() => true, () => false);
  await page.waitForTimeout(500);
  const where = () => page.$eval(".triggered-editor", e => ({ x: Number(e.elements.artX.value), y: Number(e.elements.artY.value), zoom: Number(e.elements.zoom.value) }));
  const box2 = await page.$eval(".triggered-editor .tr-frame", e => { const b = e.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; });
  await page.mouse.move(box2.x, box2.y);
  for ( let n = 0; n < 6; n++ ) await page.mouse.wheel(0, -100);
  const before = await where();
  await page.mouse.down();
  await page.mouse.move(box2.x + 30, box2.y + 10, { steps: 4 });
  await page.mouse.up();
  const after = await where();
  check("its art can be dragged and zoomed in the preview", drawn && before.zoom > 1.5 && after.x < before.x && after.y < before.y, say({ drawn, before, after }));
  await page.screenshot({ path: join(SHOTS, "3c-editor-green-screen.png") });
  const inView = await page.$eval('.triggered-editor button[type="submit"]', e => e.getBoundingClientRect().bottom <= innerHeight);
  await page.click('.triggered-editor button[type="submit"]');
  await page.waitForFunction(() => !document.querySelector(".triggered-editor"));
  await page.waitForTimeout(400);
  saved = await page.evaluate(MOD => game.settings.get(MOD, "triggers"), MOD);
  check("and saved, with the buttons still in view", inView && saved[0].effect === "frame" && saved[0].clip === GS && saved[0].cut === "" && Math.abs(saved[0].artX - after.x) < 0.01, say(saved[0]));
  await page.evaluate(() => { for ( const a of foundry.applications.instances.values() ) if ( /^triggered/.test(a.id) ) a.close(); });
  await page.waitForFunction(() => !document.querySelector("#triggered-list"));
  for ( const [name, effect, size] of [["10-rip", "rip", "medium"], ["11-green-screen", "frame", "large"]] ) {
    await reset();
    await page.evaluate(({ MOD, effect, size, clip, hero }) => { game.modules.get(MOD).api.play({ effect, size, clip, zoom: 1.5 }, { actor: game.actors.get(hero) }); }, { MOD, effect, size, clip: GS, hero: ids.hero });
    await page.waitForSelector("body > .triggered-stage .tr-canvas");
    await page.waitForTimeout(400);
    await page.screenshot({ path: join(SHOTS, `${name}.png`) });
  }

  if ( HAS_SEQ ) {
    phase = "on the token";
    await setTriggers([T({ id: "tok", effect: "token", size: "medium", clip: CLIP })]);
    await Promise.all(both.map(p => p.evaluate(() => { window.trSeq = 0; Hooks.on("createSequencerEffect", () => window.trSeq++); })));
    await rollOn(player, 20, { wait: 1500 });
    const seq = await Promise.all(both.map(p => p.evaluate(() => window.trSeq)));
    check("a clip on the token plays once on each screen", seq.join() === "1,1", seq.join());
  } else console.log("SKIP  a clip on the token (no Sequencer here)");

  phase = "pictures";
  await page.evaluate(() => ui.notifications.clear());
  await page.mouse.move(700, 850);
  await page.waitForFunction(() => !document.querySelector("#triggered-list, .triggered-editor"));
  await page.waitForTimeout(500);
  for ( const [name, effect, at, extra] of [["4-slash", "slash", 0.5, {}], ["5-cleave", "cleave", 0.62, { text: "Natural 20" }], ["6-topple", "topple", 0.64, { when: "fumble" }],
    ["7-small", "slash", 0.5, { size: "small" }], ["8-large", "slash", 0.5, { size: "large" }], ["9-long-words", "slash", 0.5, { text: "Vengeance of the Dawn" }]] ) {
    await reset();
    await page.evaluate(async ({ MOD, effect, at, extra, hero }) => {
      game.modules.get(MOD).api.play({ effect, ...extra }, { actor: game.actors.get(hero) });
      while ( !document.querySelector(".triggered-stage") ) await new Promise(r => setTimeout(r, 5));
      for ( const a of document.querySelector(".triggered-stage").getAnimations({ subtree: true }) ) { a.pause(); a.currentTime = 1000 * at; }
    }, { MOD, effect, at, extra, hero: ids.hero });
    await page.screenshot({ path: join(SHOTS, `${name}.png`) });
  }
  const over = await page.evaluate(() => {
    const e = document.querySelector(".triggered-stage"); if ( !e ) return null;
    const words = e.querySelector(".tr-text").getBoundingClientRect(), art = e.querySelector(".tr-art").getBoundingClientRect();
    return { left: words.left, right: words.right, art: art.left, font: document.fonts.check('20px "Modesto Condensed"') };
  });
  check("long words fit between the screen's edge and the art", over && over.left > 0 && over.right < over.art + 100, say(over));
  await reset();

  phase = "clean up";
  await player.context().close();
  await cleanFixtures();
  check("no errors or warnings from the module", !errors.length, errors.join("\n"));
  if ( others.size ) console.log("other page errors (not from this module):", [...others].join(" | "));
  await page.evaluate(() => game.logOut?.());
} catch (e) {
  check("run finished", false, e.stack);
} finally {
  await browser?.close().catch(() => {});
}
const passed = results.filter(r => r.ok).length;
console.log(`\n${passed}/${results.length} checks passed`);
process.exitCode = passed === results.length ? 0 : 1;
