/**
 * Settings. DESIGN.md §9.
 *
 * `revealHidden` is read from `Token#isVisible`, so it is held in a module variable rather than
 * read through `game.settings.get` per call.
 */

import { MODULE_ID } from "./const.mjs";
import { refreshAllRuled } from "./refresh.mjs";

export const KEYS = Object.freeze({
  revealHidden: "revealHidden",
  allLevels: "allLevels",
});

let revealHiddenCache = true;

export const revealHidden = () => revealHiddenCache;

export function registerSettings() {
  game.settings.register(MODULE_ID, KEYS.revealHidden, {
    name: "PF1SV.Settings.RevealHidden.Name",
    hint: "PF1SV.Settings.RevealHidden.Hint",
    scope: "world",
    config: true,
    type: Boolean,
    default: true,
    onChange: (value) => {
      revealHiddenCache = !!value;
      refreshAllRuled();
    },
  });

  // Set from the apply panel's checkbox.
  game.settings.register(MODULE_ID, KEYS.allLevels, {
    scope: "user",
    config: false,
    type: Boolean,
    default: true,
  });
}

/** After registration; `onChange` keeps it current from then on. */
export function primeSettingsCache() {
  revealHiddenCache = !!game.settings.get(MODULE_ID, KEYS.revealHidden);
}
