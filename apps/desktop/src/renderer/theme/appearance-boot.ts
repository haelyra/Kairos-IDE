// KAI-127 lane 2: applies Settings › Appearance before the first render, in every window this
// bundle loads (the workbench and the compact queue), and follows a change made in another
// window: localStorage's storage event fires in the windows that did not write it.
import { writeStored } from "../storage.js";
import { appearancePrefs } from "./appearance-prefs.js";
import { backgroundPrefs } from "./background-theme.js";
import { highlightPrefs } from "./highlight-color.js";
import { surfaceStylePrefs } from "./surface-style.js";

// Each store follows the ones it is drawn over (the background follows Style, the highlight the background).
appearancePrefs.apply();
surfaceStylePrefs.apply();
backgroundPrefs.apply();
highlightPrefs.apply();
// Settings Kairos no longer has.
for (const key of ["kairos.appearance.accent", "kairos.appearance.opaque", "kairos.queue.layout", "kairos.queue.view", "kairos.queue.layout-overrides"]) writeStored(key, null);
try {
  window.addEventListener("storage", (event) => {
    if (event.key === null || event.key.startsWith("kairos.appearance")) {
      appearancePrefs.refresh();
      surfaceStylePrefs.refresh();
      backgroundPrefs.refresh();
      highlightPrefs.refresh();
    }
  });
} catch { /* No window: nothing to follow. */ }
