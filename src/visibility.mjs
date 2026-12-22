/**
 * Visibility engine. DESIGN.md §4.
 */

import { MODULE_ID } from "./const.mjs";
import { senseFilter, verdictFor } from "./rules.mjs";
import { revealHidden } from "./settings.mjs";

const isToken = (object) => object instanceof foundry.canvas.placeables.Token;
const hasRules = (token) => !!token.document.flags?.[MODULE_ID]?.rules;
const activeSources = () => canvas.effects.visionSources.filter((s) => s.active);

/**
 * Line of sight for a walls-on grant: walls and Level floors block; blindness, darkness, range,
 * vision angle and invisibility don't. Core's `_testCollision` splits the ray between the two
 * Levels (`detection-mode.mjs:211-261`). Kept out of `CONFIG.Canvas.detectionModes`, so it never
 * shows in token settings. §4.2
 */
let grantMode = null;

function buildGrantMode() {
  class GrantMode extends foundry.canvas.perception.DetectionMode {
    _canDetect() {
      return true;
    }

    _testRange() {
      return true;
    }

    // `test.los` is core's cache for normal sight; not written here.
    _testLOS(source, _mode, _target, test) {
      return !this.constructor._testCollision(source, test, {
        type: "sight",
        useThreshold: true,
        angle: 360,
        edgeTypes: { source: false },
      });
    }
  }
  return new GrantMode({
    id: `${MODULE_ID}.grant`,
    label: "PF1SV.Kind.grant",
    walls: true,
    angle: false,
    tokenConfig: false,
  });
}

const GRANT_MODE_DATA = { enabled: true };

/** Walls-off grants show the target on any Level. §4.2 */
function grantPasses(source, rule, config) {
  if (!rule.walls) return true;
  return grantMode.testVisibility(source, GRANT_MODE_DATA, config);
}

/** Active source → grant or deny rule; restore and no-rule sources are absent. */
function verdicts(targetDoc, sources) {
  let map = null;
  for (const source of sources) {
    const observer = source.object?.document;
    if (!observer) continue;
    const rule = verdictFor(targetDoc, observer);
    if (!rule || rule.kind === "restore") continue;
    (map ??= new Map()).set(source, rule);
  }
  return map;
}

/**
 * Core's loop (`groups/visibility.mjs:843-901`) with per-source verdicts. §4.1
 * @this {CanvasVisibility}
 */
function ruledTest(points, options, object, sources, ruled) {
  const open = sources.filter((s) => ruled.get(s)?.kind !== "deny");
  if (!open.length) return false;
  const grants = open.filter((s) => ruled.get(s)?.kind === "grant");
  const config = this._createVisibilityTestConfig(points, options);

  for (const lightSource of canvas.effects.lightSources) {
    if (!lightSource.data.vision || !lightSource.active) continue;
    if (lightSource.testVisibility(config) === true) return true;
  }

  for (const source of grants) {
    const rule = ruled.get(source);
    if (!senseFilter(rule.sense) && grantPasses(source, rule, config)) return true;
  }

  const sr = canvas.dimensions.sceneRect;
  const inBuffer = points.every((p) => !sr.contains(p.x, p.y));
  const regional = open.filter((s) => inBuffer !== sr.contains(s.x, s.y));
  const modes = CONFIG.Canvas.detectionModes;

  for (const source of regional) {
    if (source.isBlinded) continue;
    const token = source.object.document;
    const basic = token.detectionModes.basicSight;
    if (basic && modes.basicSight.testVisibility(source, basic, config) === true) return true;
    const light = token.detectionModes.lightPerception;
    if (light && modes.lightPerception.testVisibility(source, light, config) === true) return true;
  }

  for (const source of regional) {
    const token = source.object.document;
    for (const [id, mode] of Object.entries(token.detectionModes)) {
      if (id === "basicSight" || id === "lightPerception") continue;
      const dm = modes[id];
      if (dm?.testVisibility(source, mode, config) === true) {
        object.detectionFilter = dm.constructor.getDetectionFilter();
        return true;
      }
    }
  }

  for (const source of grants) {
    const rule = ruled.get(source);
    const filter = senseFilter(rule.sense);
    if (filter && grantPasses(source, rule, config)) {
      object.detectionFilter = filter;
      return true;
    }
  }
  return false;
}

function testVisibility(wrapped, points, options = {}) {
  const object = options.object;
  if (!isToken(object) || !hasRules(object)) return wrapped(points, options);
  const sources = activeSources();
  if (!sources.length) return wrapped(points, options);
  const ruled = verdicts(object.document, sources);
  if (!ruled) return wrapped(points, options);
  return ruledTest.call(this, Array.isArray(points) ? points : [points], options, object, sources, ruled);
}

/** Grants alone, for GM-hidden tokens. Same points and tolerance as `Token#isVisible`. §4.3 */
function grantsOnly(token) {
  const sources = activeSources();
  if (!sources.length) return false;
  const ruled = verdicts(token.document, sources);
  if (!ruled) return false;

  const points = token.document.getVisibilityTestPoints();
  const config = canvas.visibility._createVisibilityTestConfig(points, { tolerance: 0, object: token });

  let filtered = null;
  for (const [source, rule] of ruled) {
    if (rule.kind !== "grant" || !grantPasses(source, rule, config)) continue;
    const filter = senseFilter(rule.sense);
    if (!filter) {
      token.detectionFilter = null;
      return true;
    }
    filtered ??= filter;
  }
  if (!filtered) return false;
  token.detectionFilter = filtered;
  return true;
}

function isVisible(wrapped) {
  const visible = wrapped();
  if (visible) return visible;
  // Core's other reasons for "not visible" (`placeables/token.mjs:626-628`); a grant must not override them.
  if (this.isFilteredOut || this._preview?._previewType === "config") return visible;
  const doc = this.document;
  if (!doc.hidden || game.user.isGM || !hasRules(this)) return visible;
  if (!revealHidden() || !canvas.visibility.tokenVision) return visible;
  return grantsOnly(this);
}

export function registerVisibility() {
  grantMode = buildGrantMode();
  libWrapper.register(
    MODULE_ID,
    "foundry.canvas.groups.CanvasVisibility.prototype.testVisibility",
    testVisibility,
    "MIXED",
    { perf_mode: "FAST" }
  );
  libWrapper.register(MODULE_ID, "foundry.canvas.placeables.Token.prototype.isVisible", isVisible, "WRAPPER");
}
