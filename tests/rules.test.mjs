import test from "node:test";
import assert from "node:assert/strict";
import { ANYONE, PARTY, isFilePath, isVideo, matchTriggers, naturalD20, normalizeTrigger, normalizeTriggers, rollOutcomes, sizesFor }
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
  const t = normalizeTrigger({ effect: "bang", size: "own", value: 99, volume: "", focus: -5, color: "red", when: "x" });
  assert.deepEqual([t.effect, t.size, t.value, t.volume, t.focus, t.color, t.when, t.actorId],
    ["slash", "medium", 20, 0.8, 0, "", "critical", PARTY]);
  assert.equal(normalizeTrigger({ volume: 0 }).volume, 0);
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
