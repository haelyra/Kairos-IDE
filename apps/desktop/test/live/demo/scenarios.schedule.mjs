// KAI-128 lane 3: the Schedule page, opened as a person opens it (Process › Schedule), over
// the demo daemon's schedule data (two projects, a repeating launch, two one-shots, a pending
// resume, a daily and a weekly report, and past runs with every outcome; demo-schedules.mjs).
// `?schedule=1` only seeds the page's preferences: every project, 72 hours.

const skipTour = { clickAll: ".tour-skip" };
const openSchedule = [skipTour, { click: ".toolbar-process" }, { waitFor: ".taskmap-page" }, { clickText: "Schedule" }];

/** Presses the first movable clip and holds it 140 px to the right (no pointerup): a live drag. */
const holdDrag = `(() => {
  const el = document.querySelector(".sch-clip.movable");
  const r = el.getBoundingClientRect();
  const at = (x) => ({ bubbles: true, cancelable: true, pointerId: 1, pointerType: "mouse", isPrimary: true, button: 0, buttons: 1, clientX: x, clientY: r.y + r.height / 2 });
  el.dispatchEvent(new PointerEvent("pointerdown", at(r.x + 12)));
  el.dispatchEvent(new PointerEvent("pointermove", at(r.x + 12 + 40)));
  el.dispatchEvent(new PointerEvent("pointermove", at(r.x + 12 + 140)));
  return true;
})()`;

export const SCENARIOS = [
  { name: "schedule-dark", query: { schedule: "1" }, steps: [...openSchedule, { waitFor: ".sch-clip" }] },
  { name: "schedule-light", query: { schedule: "1" }, colorScheme: "light", steps: [...openSchedule, { waitFor: ".sch-clip" }] },
  { name: "schedule-detail", query: { schedule: "1" }, steps: [...openSchedule, { waitFor: ".sch-clip.kind-timer.movable" }, { click: ".sch-clip.kind-timer.movable" }, { waitFor: ".sch-popover" }] },
  { name: "schedule-drag", query: { schedule: "1" }, steps: [...openSchedule, { waitFor: ".sch-clip.movable" }, { eval: holdDrag }, { waitFor: ".sch-clip.lifted" }] },
  { name: "schedule-builds", query: { schedule: "1", builds: "1" }, steps: [...openSchedule, { waitFor: ".sch-clip.kind-build" }] },
  { name: "schedule-builds-light", query: { schedule: "1", builds: "1" }, colorScheme: "light", steps: [...openSchedule, { waitFor: ".sch-clip.kind-build" }] },
  { name: "schedule-build-detail", query: { schedule: "1", builds: "1" }, steps: [...openSchedule, { waitFor: ".sch-clip.kind-build" }, { click: ".sch-clip.kind-build" }, { waitFor: ".sch-popover" }] },
  { name: "schedule-narrow", query: { schedule: "1" }, width: 880, steps: [...openSchedule, { waitFor: ".sch-clip" }] },
];
