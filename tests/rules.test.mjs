import test from "node:test";
import assert from "node:assert/strict";
import { ANYONE, PARTY, isFilePath, isVideo, matchTriggers, naturalD20, normalizeTrigger, normalizeTriggers, placeArt, rollOutcomes, sizesFor }
  from "../scripts/rules.mjs";

const d20 = (...results) => ({ faces: 20, results: results.map(r => typeof r === "number" ? { result: r, active: true } : r) });
const roll = (dice, extra = {}) => ({ dice, ...extra });
const attack = (n, extra) => ({ flags: { dnd5e: { roll: { type: "attack" } } }, rolls: [roll([d20(n)], extra)] });

test("version 1 triggers carry over", () => {
  const [clip, jb2a, wild, macro] = normalizeTriggers([
    { actorId: "a", triggerValue: 20, filePath: "assets/crit.webm", macroId: "" },
    { actorId: "a", triggerValue: 1, filePath: "jb2a.explosion.01.orange", macroId: "" },
    { actorId: "a", triggerValue: 1, filePath: "fx/boom*.webm", macroId: "" },
    { actorId: "b", triggerValue: "7", filePath: "", macroId: "m1" }
  ]);
  assert.deepEqual([clip.effect, clip.size, clip.clip, clip.when, clip.value, clip.rolls], ["screen", "medium", "assets/crit.webm", "value", 20, "any"]);
  assert.deepEqual([jb2a.effect, jb2a.size, jb2a.clip], ["token", "own", "jb2a.explosion.01.orange"]);
  assert.equal(wild.effect, "token");
  assert.deepEqual([macro.effect, macro.value, macro.macroId], ["none", 7, "m1"]);
});

test("version 1 lists stored as text, and rubbish, are read safely", () => {
  assert.equal(normalizeTriggers('[{"actorId":"a","triggerValue":20}]').length, 1);
  assert.deepEqual(normalizeTriggers("nonsense"), []);
  assert.deepEqual(normalizeTriggers(undefined), []);
  assert.deepEqual(normalizeTriggers([null, 3]), []);
});

test("ids are stable between reads and unique", () => {
  const raw = [{ actorId: "a", triggerValue: 20 }, { actorId: "a", triggerValue: 1 }];
  const ids = normalizeTriggers(raw).map(t => t.id);
  assert.deepEqual(ids, normalizeTriggers(raw).map(t => t.id));
  assert.equal(new Set(ids).size, 2);
});

test("a normalized trigger survives being normalized again", () => {
  const once = normalizeTrigger({ actorId: "a", triggerValue: 20, filePath: "x.webm" }, () => "id1");
  assert.deepEqual(normalizeTrigger(once), once);
});

test("bad values fall back", () => {
  const t = normalizeTrigger({ effect: "bang", size: "own", value: 99, volume: "", zoom: -5, color: "red", when: "x" });
  assert.deepEqual([t.effect, t.size, t.value, t.volume, t.zoom, t.color, t.when, t.actorId],
    ["rip", "medium", 20, 0.8, 0.01, "", "critical", PARTY]);
  assert.equal(normalizeTrigger({ volume: 0 }).volume, 0);
  assert.deepEqual([{}, { scale: 60 }, { scale: 3 }, { scale: "" }].map(t => normalizeTrigger(t).scale), [100, 60, 25, 100]);
  assert.deepEqual([normalizeTrigger({}), normalizeTrigger({ showWords: false }), normalizeTrigger({ showName: false })].map(t => [t.showWords, t.showName]),
    [[true, true], [false, true], [true, false]]);
  assert.ok(!sizesFor("slash").includes("full"));
});

test("file paths and database entries", () => {
  assert.ok(isFilePath("a/b c.WEBM"));
  assert.ok(isFilePath("https://x/y.mp4?1"));
  assert.ok(!isFilePath("jb2a.fire.orange"));
  assert.ok(!isFilePath("a/*.webm"));
  assert.ok(isVideo("a.mp4") && !isVideo("a.webp"));
});

test("the d20 that counts", () => {
  assert.equal(naturalD20(roll([d20(14)])), 14);
  assert.equal(naturalD20(roll([d20({ result: 3, active: false, discarded: true }, 20)])), 20);
  assert.equal(naturalD20(roll([d20({ result: 1, active: false, rerolled: true }, 12)])), 12);
  assert.equal(naturalD20(roll([d20(10, 10)])), null, "two d20s added together");
  assert.equal(naturalD20(roll([{ faces: 6, results: [{ result: 6, active: true }] }])), null);
  assert.equal(naturalD20(roll([d20(9), { faces: 4, results: [{ result: 2, active: true }] }])), 9);
});

test("crits come from the system when it knows, else from the die", () => {
  assert.deepEqual(rollOutcomes(attack(19, { isCritical: true, isFumble: false })),
    [{ natural: 19, attack: true, critical: true, fumble: false }]);
  assert.equal(rollOutcomes(attack(20, { isCritical: undefined }))[0].critical, true);
  assert.equal(rollOutcomes({ type: "attack", rolls: [roll([d20(1)])] })[0].fumble, true);
});

test("critical damage is not a critical hit", () => {
  const rolls = [roll([d20(20)], { isCritical: true })];
  assert.deepEqual(rollOutcomes({ type: "damage", rolls }), []);
  assert.deepEqual(rollOutcomes({ flags: { dnd5e: { roll: { type: "damage" } } }, rolls }), []);
});

test("attack-only triggers ignore saves, unless the system doesn't mark attacks", () => {
  const t = [normalizeTrigger({ actorId: "a" })];
  const save = rollOutcomes({ type: "save", rolls: [roll([d20(20)])] });
  assert.equal(matchTriggers(t, { actorId: "a", party: true }, save).length, 0);
  assert.equal(matchTriggers(t, { actorId: "a", party: true, knowsAttacks: false }, save).length, 1);
  assert.equal(matchTriggers(t, { actorId: "a", party: true }, rollOutcomes(attack(20))).length, 1);
});

test("a character's own trigger replaces the party's, which replaces anyone's", () => {
  const mk = (id, actorId, extra) => normalizeTrigger({ id, actorId, ...extra });
  const list = [mk("any", ANYONE), mk("party", PARTY), mk("own", "a"), mk("fumble", "b", { when: "fumble" })];
  const ids = (who, n) => matchTriggers(list, who, rollOutcomes(attack(n))).map(h => h.trigger.id);
  assert.deepEqual(ids({ actorId: "a", party: true }, 20), ["own"]);
  assert.deepEqual(ids({ actorId: "b", party: true }, 20), ["party"]);
  assert.deepEqual(ids({ actorId: "b", party: true }, 1), ["fumble"]);
  assert.deepEqual(ids({ actorId: "goblin", party: false }, 20), ["any"]);
  assert.deepEqual(ids({ actorId: "a", party: true }, 12), []);
  list[2].enabled = false;
  assert.deepEqual(ids({ actorId: "a", party: true }, 20), ["party"]);
});

test("art fills the strip and stops at the picture's edges", () => {
  const view = { width: 400, height: 100 }, square = { width: 1000, height: 1000 };
  const fill = placeArt(square, view, { artX: 50, artY: 50, zoom: 1 });
  assert.deepEqual([fill.left, fill.top, fill.width, fill.height], [0, -150, 100, 400]);
  const top = placeArt(square, view, { artX: 0, artY: 0, zoom: 1 });
  assert.deepEqual([top.left, top.top, top.artX, top.artY], [0, 0, 50, 12.5]);
  const eyes = placeArt(square, view, { artX: 40, artY: 30, zoom: 4 });
  assert.deepEqual([eyes.width, eyes.height, eyes.artX, eyes.artY], [400, 1600, 40, 30]);
  assert.deepEqual([eyes.left, eyes.top].map(Math.round), [-110, -430]);
  // A strip of another shape still looks at the same point.
  const wide = placeArt(square, { width: 700, height: 100 }, { artX: 40, artY: 30, zoom: 4 });
  assert.deepEqual([wide.artX, wide.artY].map(Math.round), [40, 30]);
  for ( const p of [fill, top, eyes, wide] ) assert.ok(p.left <= 0 && p.top <= 0 && p.left + p.width >= 100 && p.top + p.height >= 100);
});

test("zoomed out, the whole picture can show, and move without leaving the strip", () => {
  const view = { width: 500, height: 100 }, picture = { width: 200, height: 100 };
  const at = art => { const p = placeArt(picture, view, art); return [p.left, p.top, p.width, p.height, p.artX, p.zoom].map(n => Math.round(n * 100) / 100); };
  // Off to one side of the picture, which can't get to the middle of the strip at zoom 1.
  assert.deepEqual(at({ artX: 25, artY: 50, zoom: 1 }), [0, -75, 100, 250, 50, 1]);
  assert.deepEqual(at({ artX: 25, artY: 50, zoom: 0.6 }), [35, -25, 60, 150, 25, 0.6]);
  // It stops shrinking once all of it shows.
  assert.deepEqual(at({ artX: 50, artY: 50, zoom: 0.1 }), [30, 0, 40, 100, 50, 0.4]);
  // Exactly all of it, also when that isn't a round zoom, and again when the round one is read back.
  for ( const zoom of [0.1, 0.25] ) {
    const p = placeArt({ width: 400, height: 400 }, { width: 821, height: 200 }, { artX: 50, artY: 50, zoom });
    assert.deepEqual([p.zoom, Math.round(p.top * 1000), Math.round(p.height * 1000)], [0.25, 0, 100000]);
  }
  // A tall portrait in a small strip without words needs far less than that.
  const tall = placeArt({ width: 400, height: 600 }, { width: 1887, height: 97 }, normalizeTrigger({ zoom: 0 }));
  assert.deepEqual([tall.zoom, Math.round(tall.top * 1000), Math.round(tall.height * 1000)], [0.04, 0, 100000]);
  // Nearly the strip's shape: 1 still fills it.
  assert.ok(placeArt({ width: 500, height: 100.4 }, view, { artX: 50, artY: 50, zoom: 1 }).height >= 100.3);
  // It stays in the strip, and over its middle, so that the stored point is always one on the picture.
  assert.deepEqual(at({ artX: 0, artY: 50, zoom: 0.4 }), [50, 0, 40, 100, 0, 0.4]);
  assert.deepEqual(at({ artX: 100, artY: 50, zoom: 0.6 }), [0, -25, 60, 150, 83.33, 0.6]);
  // A picture of the strip's own shape has nothing more to show.
  assert.equal(placeArt(view, view, { artX: 50, artY: 50, zoom: 0.1 }).zoom, 1);
});

test("art lined up with 2.0.1's slider stays where it was", () => {
  const view = { width: 350, height: 100 }, square = { width: 500, height: 500 };
  for ( const focus of [0, 25, 100] ) {
    const now = placeArt(square, view, normalizeTrigger({ focus }));
    assert.ok(Math.abs(now.top - ((100 - now.height) * focus / 100)) < 3, `${focus}: ${now.top}`);
  }
});
