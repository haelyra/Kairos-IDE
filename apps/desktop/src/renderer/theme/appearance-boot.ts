// KAI-127 lane 2: applies Settings › Appearance before the first render, in every window this
// bundle loads (the workbench and the compact queue), and follows a change made in another
// window: localStorage's storage event fires in the windows that did not write it.
import { writeStored } from "../storage.js";
import { appearancePrefs } from "./appearance-prefs.js";

appearancePrefs.apply();
// Settings Kairos no longer has. The background could hold a whole image.
for (const key of ["kairos.appearance.accent", "kairos.appearance.opaque", "kairos.appearance.background", "kairos.appearance.highlight", "kairos.queue.layout", "kairos.queue.view", "kairos.queue.layout-overrides"]) writeStored(key, null);
try {
  window.addEventListener("storage", (event) => {
    if (event.key === null || event.key.startsWith("kairos.appearance")) appearancePrefs.refresh();
  });
} catch { /* No window: nothing to follow. */ }
