// Which rule decides, when a rule ends, and what a write replaces or removes (README: How rules combine, API).
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { addActor, makeDoc, openWorld } from "../../../../tools/test-kit/world.mjs";

await openWorld("pf1-selective-vision");
class TokenDocument {}
class Token { constructor(document) { this.document = document; } }
foundry.documents.TokenDocument = TokenDocument;
foundry.documents.Actor = class Actor {};
foundry.canvas ??= {};
foundry.canvas.placeables = { ...foundry.canvas.placeables, Token };
CONFIG.Canvas = { ...CONFIG.Canvas, detectionModes: {} };
const rules = await import("../../src/rules.mjs");
const ID = "pf1-selective-vision";

let scene, target, pc, orc;
const token = (data) => {
  const doc = makeDoc("Token", { parent: scene, x: 0, y: 0, elevation: 0, level: "a", actorLink: false, ...data });
  Object.setPrototypeOf(doc, TokenDocument.prototype);
  scene.tokens.set(doc.id, doc);
  return doc;
};
beforeEach(() => {
  game.time.worldTime = 0;
  rules.bumpBuffEpoch();
  scene = makeDoc("Scene");
  scene.tokens = new foundry.utils.Collection();
  target = token({ name: "Target" });
  const actor = addActor({ name: "PC" });
  pc = token({ name: "PC", actorLink: true, actorId: actor.id, actor });
  orc = token({ name: "Orc" });
});
/** Applies a rule as the API does. `at` sets when, for telling ties apart. */
const apply = async (kind, observers, { at, replace, ...options } = {}) => {
  const rule = { ...rules.makeRule(kind, options, target), ...(at === undefined ? {} : { applied: at }) };
  const { update, ids } = rules.applyUpdate(target, [observers].flat().map(rules.observerKey), rule, { replace });
  await target.update(update);
  rules.invalidateIndex(target);
  return ids;
};
const verdict = (observer) => rules.verdictFor(target, observer)?.kind ?? null;

test("a linked token stands for its actor, an unlinked one for itself", () => {
  assert.equal(rules.observerKey(pc), `actor-${pc.actorId}`);
  assert.equal(rules.observerKey(orc), `token-${orc.id}`);
  assert.equal(rules.observerKey(new Token(orc)), `token-${orc.id}`);
  assert.equal(rules.observerKey("all"), "all");
  assert.equal(rules.observerKey("nonsense"), null);
});

test("a rule reaches its observer only", async () => {
  await apply("grant", pc);
  assert.deepEqual([verdict(pc), verdict(orc)], ["grant", null]);
});

test("deny everyone at 0, grant one at 1, in either order", async () => {
  await apply("deny", "all", { priority: 0 });
  await apply("grant", pc, { priority: 1 });
  assert.deepEqual([verdict(pc), verdict(orc)], ["grant", "deny"]);
  await target.update({ [`flags.${ID}.rules`]: _del });
  rules.invalidateIndex(target);
  await apply("grant", pc, { priority: 1 });
  await apply("deny", "all", { priority: 0 });
  assert.deepEqual([verdict(pc), verdict(orc)], ["grant", "deny"]);
});

test("ties go to the latest", async () => {
  await apply("grant", pc, { at: 1, tag: "a" });
  await apply("deny", pc, { at: 2, tag: "b" });
  assert.equal(verdict(pc), "deny");
  await apply("grant", "all", { at: 3 });
  assert.equal(verdict(pc), "grant");
});

test("ends when the target moves, changes elevation, or changes level", async () => {
  for (const move of [{ x: 100 }, { elevation: 5 }, { level: "b" }]) {
    Object.assign(target, { x: 0, y: 0, elevation: 0, level: "a" });
    await apply("grant", pc, { lifetime: { targetMoves: true } });
    assert.equal(verdict(pc), "grant");
    Object.assign(target, move);
    assert.equal(verdict(pc), null, JSON.stringify(move));
  }
});

test("ends after its rounds, 6 seconds each", async () => {
  await apply("grant", pc, { lifetime: { rounds: 2 } });
  game.time.worldTime = 11;
  assert.equal(verdict(pc), "grant");
  game.time.worldTime = 12;
  assert.equal(verdict(pc), null);
});

test("lasts while its buff is on; an ended rule uncovers the one below", async () => {
  const actor = addActor({ items: [{ name: "Tracker", type: "buff", system: { active: true } }] });
  const buff = actor.items.contents[0];
  await apply("deny", pc, { priority: 0 });
  await apply("grant", pc, { priority: 50, tag: "track", lifetime: { buff } });
  assert.equal(verdict(pc), "grant");
  buff.system.active = false;
  rules.bumpBuffEpoch();
  assert.equal(verdict(pc), "deny");
  await buff.delete();
  rules.bumpBuffEpoch();
  assert.equal(verdict(pc), "deny", "a deleted buff is off");
});

test("a new rule replaces the same source's rule with the same tag, and only that", async () => {
  await apply("grant", pc, { source: "a", tag: "x" });
  await apply("deny", pc, { source: "a", tag: "x" });
  assert.equal(rules.liveRuleCount(target), 1);
  await apply("deny", pc, { source: "a", tag: "y" });
  await apply("deny", pc, { source: "b", tag: "x" });
  await apply("deny", pc, { source: "a", tag: "x", replace: false });
  assert.equal(rules.liveRuleCount(target), 4);
});

test("the defaults: walls block, priority 0, source api; walls and sense are a grant's", () => {
  const grant = rules.makeRule("grant", {}, target);
  assert.deepEqual([grant.walls, grant.priority, grant.source, grant.tag, grant.sense], [true, 0, "api", "", "sight"]);
  const deny = rules.makeRule("deny", { walls: true, sense: "x" }, target);
  assert.deepEqual([deny.walls, deny.sense], [false, null]);
  assert.throws(() => rules.makeRule("maybe", {}, target));
});

test("removing the last rule leaves no flag behind", async () => {
  const [first] = await apply("grant", pc);
  await apply("deny", orc);
  await target.update(rules.removalUpdate(target, (_rule, id) => id === first));
  assert.deepEqual(Object.keys(target.flags[ID].rules), [`token-${orc.id}`]);
  await target.update(rules.removalUpdate(target, () => true));
  assert.equal(target.flags[ID].rules, undefined);
  assert.deepEqual(rules.removalUpdate(target, () => true), {});
});

test("the sweep takes ended rules and those of observers that are gone", async () => {
  await apply("grant", pc);
  await apply("deny", orc);
  await apply("deny", "all", { lifetime: { rounds: 1 } });
  game.time.worldTime = 6;
  scene.tokens.delete(orc.id);
  await target.update(rules.removalUpdate(target, rules.deadPredicate(target)));
  assert.deepEqual(Object.keys(target.flags[ID].rules), [`actor-${pc.actorId}`]);
});
