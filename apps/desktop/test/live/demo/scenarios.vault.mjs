// KAI-298: the Project Vault scenarios (run with `--scenarios`, next to scenarios.mjs). Review with no
// task picked shows the project's Main branch | Worktree | Docs | Vault; these open the Vault tab and
// the Vault Manager on the demo daemon's vault (demo-daemon.mjs, "KAI-298 demo vault"): five entries,
// one agent request and an audit log. `daemon.vault.set` reshapes it before Review reads it.

const skipTour = { clickAll: ".tour-skip" };
const projectView = [skipTour, { clickText: "Review" }, { waitFor: "[aria-label='To pull']" }];
/** Waits up to 5 s for `find` (a JS expression) to return an element, then runs `act` on it as `el`. */
const when = (find, act) => ({ eval: `(async () => { for (let i = 0; i < 50; i++) { const el = ${find}; if (el) { ${act}; return; } await new Promise((r) => setTimeout(r, 100)); } throw new Error("not found: " + ${JSON.stringify(find)}); })()` });
/** Dockview picks a tab on pointerdown; a scripted click alone does not. */
const pressTab = (title) => when(`[...document.querySelectorAll(".dv-tab")].find((t) => t.textContent.trim() === ${JSON.stringify(title)})`,
  `for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) el.dispatchEvent(new (type.startsWith("pointer") ? PointerEvent : MouseEvent)(type, { bubbles: true, cancelable: true, button: 0 }))`);
/** Radix menus open on pointerdown, which a scripted click() does not send. */
const openMenu = (label) => when(`document.querySelector("[aria-label='${label}']")`, `el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerType: "mouse" }))`);
const wait = (ms) => ({ eval: `new Promise((r) => setTimeout(r, ${ms}))` });
const blur = { eval: "document.activeElement?.blur()" };
const vault = (options) => ({ eval: `window.__kairosDemo.daemon.vault.set(window.__kairosDemo.ids.projects.kairos, ${JSON.stringify(options)})` });

const tab = [...projectView, pressTab("Vault")];
const entries = [...tab, { waitFor: ".vault-tab .vault-entry" }, blur];
const revealed = [...entries, { click: ".vault-tab .vault-entry[data-key='OPENAI_API_KEY'] .vault-view" }, { waitFor: ".vault-tab .vault-value.revealed" }, blur];
const manager = [...entries, openMenu("Vault options"), { clickText: "Open Vault Manager" }, { waitFor: ".vault-manager .vault-entry" }, blur];
const managerTab = (label, selector) => [...manager, { clickText: label }, { waitFor: selector }, blur];

export const SCENARIOS = [
  { name: "vault-empty", query: { fresh: 1 }, steps: [vault({ empty: true }), ...tab, { waitFor: ".vault-tab .vault-empty" }] },
  { name: "vault-empty-light", query: { fresh: 1 }, colorScheme: "light", steps: [vault({ empty: true }), ...tab, { waitFor: ".vault-tab .vault-empty" }] },
  { name: "vault-entries", query: { fresh: 1 }, steps: entries },
  { name: "vault-entries-light", query: { fresh: 1 }, colorScheme: "light", steps: entries },
  { name: "vault-revealed", query: { fresh: 1 }, steps: revealed },
  { name: "vault-revealed-light", query: { fresh: 1 }, colorScheme: "light", steps: revealed },
  { name: "vault-row-menu", query: { fresh: 1 }, steps: [...entries, openMenu("Actions for GITHUB_TOKEN"), { waitFor: "[data-slot='menu']" }] },
  { name: "vault-delete-confirm", query: { fresh: 1 }, steps: [...entries, openMenu("Actions for GITHUB_TOKEN"), { clickText: "Delete…" }, { waitFor: ".vault-entry-confirm" }] },
  { name: "vault-add", query: { fresh: 1 }, steps: [...entries, { clickText: "Add" }, { waitFor: ".vault-editor" }, { type: "STRIPE_SECRET_KEY" },
    { eval: "(() => { const v = document.activeElement.value; if (v !== 'STRIPE_SECRET_KEY') throw new Error('the name field holds ' + JSON.stringify(v)); })()" }] },
  { name: "vault-add-request", query: { fresh: 1 }, colorScheme: "light", steps: [...entries, { clickText: "Add value" }, { waitFor: ".vault-editor" }] },
  { name: "vault-locked", query: { fresh: 1 }, steps: [vault({ protection: "passphrase", locked: true }), ...tab, { waitFor: ".vault-tab .vault-lock" }, blur] },
  { name: "vault-locked-light", query: { fresh: 1 }, colorScheme: "light", steps: [vault({ protection: "system_password", locked: true }), ...tab, { waitFor: ".vault-tab .vault-lock" }, blur] },
  { name: "vault-manager", query: { fresh: 1 }, steps: manager },
  { name: "vault-manager-light", query: { fresh: 1 }, colorScheme: "light", steps: manager },
  { name: "vault-manager-revealed", query: { fresh: 1 }, steps: [...manager, { click: ".vault-manager .vault-entry[data-key='NODE_ENV'] .vault-view" }, { waitFor: ".vault-manager .vault-value.revealed" }, blur] },
  { name: "vault-manager-import", query: { fresh: 1 }, steps: [...managerTab("Import .env", ".vault-import-text"), { eval: "document.querySelector('.vault-import-text').focus()" },
    { type: "OPENAI_API_KEY=sk-new\nSENTRY_DSN=https://abc@sentry.io/1\nFEATURE_FLAGS=search,vault\nbad line" }, wait(200), blur] },
  { name: "vault-manager-security", query: { fresh: 1 }, steps: managerTab("Security", ".vault-protection") },
  { name: "vault-manager-security-light", query: { fresh: 1 }, colorScheme: "light", steps: [vault({ protection: "passphrase" }), ...managerTab("Security", ".vault-protection"), { click: ".vault-protection-choice[value='standard']" }, wait(200), blur] },
  { name: "vault-manager-audit", query: { fresh: 1 }, steps: managerTab("Audit Log", ".vault-audit") },
  { name: "vault-manager-locked", query: { fresh: 1 }, colorScheme: "light", steps: [vault({ protection: "passphrase" }), ...manager, { click: ".vault-manager-actions [data-slot='button']" }, { waitFor: ".vault-manager .vault-lock" }, blur] },
];
