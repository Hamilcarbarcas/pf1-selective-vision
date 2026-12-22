/**
 * Token config entry point: a Selective Vision section on the Vision tab. DESIGN.md §7.1.
 */

import { CSS, MODULE_ID } from "./const.mjs";
import { liveRuleCount } from "./rules.mjs";
import { ApplyPanel } from "./apps/apply-panel.mjs";

const SECTION = `${CSS}token-config`;

function countText(doc) {
  const count = liveRuleCount(doc);
  return count
    ? game.i18n.format("PF1SV.TokenConfig.Count", { count })
    : game.i18n.localize("PF1SV.TokenConfig.None");
}

function onRenderTokenConfig(app, html) {
  if (!game.user.isGM) return;
  const doc = app.document;
  // Rules live on placed tokens; a prototype has no scene to hold observers.
  if (!(doc instanceof foundry.documents.TokenDocument) || !doc.parent) return;
  // Runs on every render: a partial render of the vision part drops the section.
  const tab = html.querySelector('.tab[data-tab="vision"]');
  if (!tab || tab.querySelector(`.${SECTION}`)) return;

  // The window may be detached into its own browser window.
  const section = html.ownerDocument.createElement("fieldset");
  section.className = SECTION;
  section.innerHTML = `
    <legend>${game.i18n.localize("PF1SV.TokenConfig.Legend")}</legend>
    <div class="form-group">
      <label>${game.i18n.localize("PF1SV.TokenConfig.Rules")}</label>
      <div class="form-fields">
        <span class="${CSS}tc-count"></span>
        <button type="button" class="${CSS}tc-open">
          <i class="fa-solid fa-eye-low-vision" inert></i> ${game.i18n.localize("PF1SV.TokenConfig.Open")}
        </button>
      </div>
    </div>`;
  section.querySelector(`.${CSS}tc-count`).textContent = countText(doc);
  section.querySelector(`.${CSS}tc-open`).addEventListener("click", (event) => {
    event.preventDefault();
    ApplyPanel.open(doc);
  });
  tab.append(section);
}

/** Keep the count current while the config stays open beside the apply panel. */
function onUpdateToken(doc, changes) {
  if (changes.flags?.[MODULE_ID] === undefined) return;
  for (const app of foundry.applications.instances.values()) {
    if (app.document !== doc || !app.rendered) continue;
    const span = app.element.querySelector(`.${SECTION} .${CSS}tc-count`);
    if (span) span.textContent = countText(doc);
  }
}

export function registerTokenConfig() {
  Hooks.on("renderTokenConfig", onRenderTokenConfig);
  Hooks.on("updateToken", onUpdateToken);
}
