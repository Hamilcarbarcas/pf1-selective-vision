/**
 * GM relay. DESIGN.md §8.3.
 *
 * One generic primitive: update a token's flags inside this module's namespace. Rule logic runs on
 * the writing client. Carried by core's user queries (`User#query`, `CONFIG.queries`).
 */

import { MODULE_ID } from "./const.mjs";

const QUERY = `${MODULE_ID}.writeFlags`;
const TIMEOUT_MS = 15_000;
const FLAG_PREFIX = `flags.${MODULE_ID}.`;

const { OPERATOR_IDENTIFIER, reconstructOperator } = foundry.data.operators;

/** `_del` arrives as its JSON form; rebuild it so the update doesn't depend on schema cleaning. */
function revive(update) {
  for (const [key, value] of Object.entries(update)) {
    if (value && typeof value === "object" && OPERATOR_IDENTIFIER in value) update[key] = reconstructOperator(value);
  }
  return update;
}

async function updateTokenFlags({ uuid, update } = {}) {
  if (!game.user.isGM) throw new Error("not a GM");
  const keys = Object.keys(update ?? {});
  if (!keys.length) return true;
  const outside = keys.find((k) => !k.startsWith(FLAG_PREFIX));
  if (outside) throw new Error(`key outside module flags: "${outside}"`);
  const doc = await fromUuid(uuid);
  if (!(doc instanceof foundry.documents.TokenDocument)) throw new Error(`no token at "${uuid}"`);
  await doc.update(revive(update));
  return true;
}

function report(error) {
  console.error(`${MODULE_ID} | write failed`, error);
  ui.notifications.warn(game.i18n.format("PF1SV.Relay.Failed", { error: error.message ?? String(error) }));
}

/**
 * Write a flag update to a token, directly or through the active GM.
 * @param {TokenDocument} doc
 * @param {object} update  flat keys under `flags.pf1-selective-vision.`
 * @returns {Promise<void>} rejects on failure, already reported
 */
export async function writeFlags(doc, update) {
  if (!Object.keys(update).length) return;
  try {
    if (doc.canUserModify(game.user, "update")) {
      await doc.update(update);
      return;
    }
    const gm = game.users.activeGM;
    if (!gm) throw new Error(game.i18n.localize("PF1SV.Relay.NoGM"));
    await gm.query(QUERY, { uuid: doc.uuid, update }, { timeout: TIMEOUT_MS });
  } catch (err) {
    report(err);
    throw err;
  }
}

export function registerSocket() {
  CONFIG.queries[QUERY] = updateTokenFlags;
}
