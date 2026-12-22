// The layout audit screenshot.mjs runs on every scenario after its PNG is taken. A screenshot shows
// one scroll position; these defects show only in others, or are too small to see at a glance:
//
// - sticky:   a sticky header or bar with a strip between it and its scroller's edge that content
//             scrolls through (the queue rail's header once let task titles show above it, because a
//             sticky offset counts from inside the scroller's padding). Checked halfway and at the end
//             of every scroller, vertically and horizontally.
// - clipped:  single-line text cut off by overflow: hidden with no ellipsis.
// - cut:      text cut off at the side by an ancestor that hides overflow, neither scrolls nor ends it
//             with an ellipsis (a mode switch wider than its rail showed "App ass"): the rest is unreachable.
// - overlap:  two pieces of text drawn over each other (only their visible parts: text cut by an
//             ellipsis or a line clamp counts as its visible box), compared line by line, so two
//             wrapped texts that share a bounding box but no line do not count.
// - page:     the whole page wider than the window (a horizontal scrollbar on the app).
// - column:   the same icon control repeated down a list (every row's ⋯) drawn in two or more
//             columns a few pixels apart, where the eye expects one. Controls that only show on hover
//             count too, since the user sees them one row at a time.
// - edge:     two texts stacked one above the other in one region (a list, a dialog, a menu) whose
//             left edges are 1 to 3 px apart: meant to share an edge and missing it, like a link
//             button's border pushing its word 1 px past the text above. Further apart is an indent.
//             Text placed by data (absolutely positioned, like Schedule clips) and text that follows
//             other text on its line (a count after a name) are left out; text after an icon counts.
//             Both texts are in the same scroll container: a fixed header and the list scrolling under
//             it are not compared.
//
// It returns strings, one per finding; an empty list is a pass. The audit scrolls and restores each
// scroller, so it must run after the capture.
export const LAYOUT_AUDIT = String.raw`(async () => {
  const frames = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  const name = (el) => el.tagName.toLowerCase() + (typeof el.className === "string" && el.className.trim() ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".") : "");
  // checkVisibility also leaves out what a hidden ancestor skips: a closed <details> (content-visibility).
  const shown = (el) => { const box = el.getBoundingClientRect(); return box.width > 0 && box.height > 0 && el.checkVisibility({ visibilityProperty: true, opacityProperty: true, contentVisibilityAuto: true }); };
  // Text for screen readers only (VisuallyHidden, Dockview's live region) is a 1 px box on purpose.
  const forReadersOnly = (el) => { const box = el.getBoundingClientRect(); return box.width <= 1 || box.height <= 1; };
  const text = (el) => JSON.stringify(el.textContent.trim().slice(0, 32));
  const findings = [];

  // ---------------------------------------------------------------- sticky
  const scrolls = (style) => /(auto|scroll)/.test(style.overflowY + " " + style.overflowX);
  const scrollers = [...document.querySelectorAll("body *")].filter((el) => {
    const style = getComputedStyle(el);
    return scrolls(style) && (el.scrollHeight > el.clientHeight + 4 || el.scrollWidth > el.clientWidth + 4) && shown(el) && !el.closest(".xterm");
  });
  for (const scroller of scrollers) {
    const saved = [scroller.scrollTop, scroller.scrollLeft];
    const stickies = [...scroller.querySelectorAll("*")].filter((el) => {
      if (getComputedStyle(el).position !== "sticky" || !shown(el)) return false;
      let parent = el.parentElement;
      while (parent !== null && parent !== scroller && getComputedStyle(parent).overflowY === "visible" && getComputedStyle(parent).overflowX === "visible") parent = parent.parentElement;
      return parent === scroller;
    });
    if (stickies.length === 0) continue;
    for (const at of [0.5, 1]) {
      scroller.scrollTop = (scroller.scrollHeight - scroller.clientHeight) * at;
      scroller.scrollLeft = (scroller.scrollWidth - scroller.clientWidth) * at;
      await frames();
      const outer = scroller.getBoundingClientRect();
      const s = getComputedStyle(scroller);
      const edge = { top: outer.top + parseFloat(s.borderTopWidth), bottom: outer.bottom - parseFloat(s.borderBottomWidth), left: outer.left + parseFloat(s.borderLeftWidth) };
      for (const sticky of stickies) {
        const box = sticky.getBoundingClientRect();
        const style = getComputedStyle(sticky);
        const foreign = (x, y) => {
          const hit = document.elementFromPoint(x, y);
          return hit !== null && hit !== scroller && scroller.contains(hit) && !sticky.contains(hit) && (hit.textContent.trim() !== "" || hit.tagName === "svg" || hit.tagName === "IMG") ? hit : null;
        };
        const report = (side, gap, hit) => findings.push("sticky: " + name(sticky) + " in " + name(scroller) + " leaves " + gap.toFixed(0) + " px " + side + " it where " + name(hit) + " scrolls through (scrolled " + (at * 100) + "%)");
        const across = [0.1, 0.5, 0.9];
        if (style.top !== "auto") {
          const gap = box.top - edge.top;
          if (gap > 0.5 && gap < 60) for (const f of across) { const hit = foreign(box.left + box.width * f, edge.top + gap / 2); if (hit) { report("above", gap, hit); break; } }
        }
        if (style.bottom !== "auto") {
          const gap = edge.bottom - box.bottom;
          if (gap > 0.5 && gap < 60) for (const f of across) { const hit = foreign(box.left + box.width * f, box.bottom + gap / 2); if (hit) { report("below", gap, hit); break; } }
        }
        if (style.left !== "auto") {
          const gap = box.left - edge.left;
          if (gap > 0.5 && gap < 60) { const hit = foreign(edge.left + gap / 2, box.top + box.height / 2); if (hit) report("left of", gap, hit); }
        }
      }
    }
    scroller.scrollTop = saved[0];
    scroller.scrollLeft = saved[1];
  }
  await frames();

  // ---------------------------------------------------------------- clipped and overlap
  const leaves = [...document.querySelectorAll("body *")].filter((el) => shown(el) && !forReadersOnly(el) && !el.closest(".xterm, svg, [aria-hidden=true]")
    && [...el.childNodes].some((node) => node.nodeType === 3 && node.textContent.trim() !== ""));
  // text-overflow does nothing for the loose text in a flex or grid row.
  const endsInDots = (style) => style.textOverflow === "ellipsis" && !/flex|grid/.test(style.display);
  for (const el of leaves) {
    const style = getComputedStyle(el);
    if ((style.overflow === "hidden" || style.overflowX === "hidden") && style.whiteSpace === "nowrap" && !endsInDots(style) && el.scrollWidth > el.clientWidth + 1) {
      findings.push("clipped: " + name(el) + " " + text(el) + " is cut off with no ellipsis");
    }
  }
  // The part of a text a reader can see: its box, cut by every ancestor that clips.
  // Text inside a screen-reader-only box still measures its full width, so it is left out.
  const hiddenWithin = (node, el) => { for (let p = node.parentElement; p !== null; p = p.parentElement) { if (forReadersOnly(p)) return true; if (p === el) return false; } return false; };
  const textExtent = (el) => {
    let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      if (node.textContent.trim() === "" || hiddenWithin(node, el)) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const r = range.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      left = Math.min(left, r.left); top = Math.min(top, r.top); right = Math.max(right, r.right); bottom = Math.max(bottom, r.bottom);
    }
    return { left, top, right, bottom };
  };
  const visibleBox = (el) => {
    let { left, top, right, bottom } = textExtent(el);
    for (let p = el; p !== null && p !== document.documentElement; p = p.parentElement) {
      const style = getComputedStyle(p);
      if (style.overflowX !== "visible" || style.overflowY !== "visible") {
        const clip = p.getBoundingClientRect();
        left = Math.max(left, clip.left); top = Math.max(top, clip.top); right = Math.min(right, clip.right); bottom = Math.min(bottom, clip.bottom);
      }
    }
    return { left, top, right, bottom };
  };
  // Each line of a text, cut like visibleBox: two wrapped texts side by side share a bounding box
  // but not a line, so overlap compares lines.
  const lineBoxes = (el) => {
    const clips = [];
    for (let p = el; p !== null && p !== document.documentElement; p = p.parentElement) {
      const style = getComputedStyle(p);
      if (style.overflowX !== "visible" || style.overflowY !== "visible") clips.push(p.getBoundingClientRect());
    }
    const lines = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      if (node.textContent.trim() === "" || hiddenWithin(node, el)) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const r of range.getClientRects()) {
        let [left, top, right, bottom] = [r.left, r.top, r.right, r.bottom];
        for (const c of clips) { left = Math.max(left, c.left); top = Math.max(top, c.top); right = Math.min(right, c.right); bottom = Math.min(bottom, c.bottom); }
        if (right - left > 1 && bottom - top > 1) lines.push({ left, top, right, bottom });
      }
    }
    return lines;
  };
  const related = (el, hit) => hit !== null && (el === hit || el.contains(hit) || hit.contains(el));
  // Opaque: a background a reader cannot see through (rgb(), rgba(... 1), color(... / 1)).
  const opaque = (el) => {
    const bg = getComputedStyle(el).backgroundColor;
    if (bg === "transparent") return false;
    const alpha = /\/\s*([0-9.]+)\s*\)$/.exec(bg)?.[1] ?? /^rgba\(.*,\s*([0-9.]+)\)$/.exec(bg)?.[1];
    return alpha === undefined || Number(alpha) >= 0.99;
  };
  // Two texts overlap for a reader when, where they meet, one is on top and the other shows through.
  // Not when something else covers that spot (a page, a menu), and not when the one on top sits on
  // an opaque sticky or fixed bar, which is meant to cover the list scrolling under it. Any other
  // box on top, opaque or not, is a defect: a button covering a label still hides it.
  const drawnOver = (a, b, ra, rb) => {
    const hit = document.elementFromPoint((Math.max(ra.left, rb.left) + Math.min(ra.right, rb.right)) / 2, (Math.max(ra.top, rb.top) + Math.min(ra.bottom, rb.bottom)) / 2);
    const [top, under] = related(a, hit) ? [a, b] : related(b, hit) ? [b, a] : [null, null];
    if (top === null) return false;
    for (let el = top; el !== null && !el.contains(under); el = el.parentElement) {
      const position = getComputedStyle(el).position;
      if ((position === "sticky" || position === "fixed") && opaque(el)) return false;
    }
    return true;
  };
  const boxes = leaves.map((el) => [el, visibleBox(el)]).filter(([, b]) => b.right - b.left > 1 && b.bottom - b.top > 1 && b.top < innerHeight && b.bottom > 0);
  // A popover, menu, dialog, hover card, page or floating rail over the workbench (a page is whatever
  // holds a PageHeader) lies over what is under it by design: text is compared only with text in its layer.
  // KAI-240's notices sit over a terminal's top rows on purpose, so the terminal never resizes.
  const LAYERS = '[data-radix-popper-content-wrapper], [role="dialog"], [role="tooltip"], [data-slot="menu"], .sch-card, .sch-clip.lifted, :has(> [data-slot="page-header"]), .terminal-over, .shell-sidebar.floating';
  const layer = (el) => el.closest(LAYERS);
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      const [a, ra] = boxes[i];
      const [b, rb] = boxes[j];
      if (a.contains(b) || b.contains(a)) continue;
      if (layer(a) !== layer(b)) continue;
      const meet = (p, q) => [Math.min(p.right, q.right) - Math.max(p.left, q.left), Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top)];
      const [bx, by] = meet(ra, rb);
      if (bx <= 3 || by <= 3) continue;
      const la = lineBoxes(a), lb = lineBoxes(b);
      const hit = la.flatMap((p) => lb.map((q) => [p, q])).find(([p, q]) => { const [x, y] = meet(p, q); return x > 3 && y > 3; });
      if (hit === undefined) continue;
      const [x, y] = meet(hit[0], hit[1]);
      if (drawnOver(a, b, hit[0], hit[1])) findings.push("overlap: " + name(a) + " " + text(a) + " and " + name(b) + " " + text(b) + " (" + x.toFixed(0) + "x" + y.toFixed(0) + " px)");
    }
  }

  // ---------------------------------------------------------------- cut
  for (const el of leaves) {
    if (el.closest(".cm-editor, .dv-tabs-container")) continue;
    const extent = textExtent(el);
    if (!(extent.right > extent.left) || extent.bottom < 0 || extent.top > innerHeight) continue;
    for (let p = el; p !== null && p !== document.documentElement; p = p.parentElement) {
      const style = getComputedStyle(p);
      if (style.overflowX === "visible") continue;
      const box = p.getBoundingClientRect();
      const inner = { left: box.left + parseFloat(style.borderLeftWidth), right: box.right - parseFloat(style.borderRightWidth) };
      if (extent.right <= inner.right + 1 && extent.left >= inner.left - 1) continue;
      // Wholly hidden (a docked group collapsed to nothing) is not cut: the reader sees none of it.
      if (Math.min(extent.right, inner.right) - Math.max(extent.left, inner.left) < 2) break;
      if (!endsInDots(style) && !scrolls(style) && style.webkitLineClamp === "none") findings.push("cut: " + name(el) + " " + text(el) + " is cut off by " + name(p) + " (" + Math.round(Math.max(extent.right - inner.right, inner.left - extent.left)) + " px hidden)");
      break;
    }
  }

  // ---------------------------------------------------------------- column
  // Icon-only buttons are grouped by their list (the nearest list or scrolling box) and the first two words of their
  // name ("More options", "Pause agent"). Icon centers within 24 px of each other are meant to be one
  // column; more than half a pixel apart, they are not.
  const laidOut = (el) => { const box = el.getBoundingClientRect(); return box.width > 0 && box.height > 0 && el.checkVisibility({ visibilityProperty: true, contentVisibilityAuto: true }); };
  const groups = new Map();
  for (const button of document.querySelectorAll("button[aria-label]")) {
    if (button.textContent.trim() !== "" || !button.querySelector("svg") || !laidOut(button)) continue;
    let list = button.parentElement;
    while (list !== document.body && !list.matches("ul, ol, [role=list], [role=tree], [role=grid]") && !scrolls(getComputedStyle(list))) list = list.parentElement;
    const stem = button.getAttribute("aria-label").split(/\s+/).slice(0, 2).join(" ");
    const key = [list, stem];
    let group = [...groups.keys()].find(([l, s]) => l === key[0] && s === key[1]);
    if (group === undefined) { group = key; groups.set(group, []); }
    const icon = button.querySelector("svg").getBoundingClientRect();
    groups.get(group).push(icon.left + icon.width / 2);
  }
  for (const [[list, stem], xs] of groups) {
    if (xs.length < 2) continue;
    const columns = [...new Set(xs.map((x) => Math.round(x * 2) / 2))].sort((p, q) => p - q);
    const spread = columns[columns.length - 1] - columns[0];
    if (spread > 0.5 && spread <= 24) findings.push("column: " + xs.length + " \"" + stem + "\" buttons in " + name(list) + " sit in " + columns.length + " columns " + spread.toFixed(1) + " px apart (x " + columns.join(", ") + ")");
  }

  // ---------------------------------------------------------------- edge
  // Each text's first character, where it starts its own box (not text after an icon or a word in
  // a sentence), grouped by its region: the nearest scroller, dialog, menu or popover. Centered text
  // with room to move is left out, since its edge follows its length.
  // A card drawn with a border on every side (not a control) is a region of its own: text in two
  // cards side by side is not compared.
  const boxed = (p) => {
    if (p.matches("button, input, select, textarea, [role=button], [data-slot]")) return false;
    const style = getComputedStyle(p);
    return ["Top", "Right", "Bottom", "Left"].every((side) => parseFloat(style["border" + side + "Width"]) > 0 && !/^(transparent|rgba\(.*,\s*0\))$/.test(style["border" + side + "Color"]));
  };
  const regionOf = (el) => { let p = el.parentElement; while (p !== document.body && !p.matches('[role=dialog], [data-radix-popper-content-wrapper], [role=menu], [role=listbox]') && !scrolls(getComputedStyle(p)) && !boxed(p)) p = p.parentElement; return p; };
  const centered = (el, region) => {
    for (let p = el; p !== null && p !== region; p = p.parentElement) {
      const style = getComputedStyle(p);
      if (style.textAlign !== "center" && !(style.display.includes("flex") && style.justifyContent.includes("center"))) continue;
      // The content's width: the union of its children's boxes (a Range over the whole element can
      // report the element's own box).
      let [from, to] = [Infinity, -Infinity];
      for (const child of p.childNodes) {
        let box = null;
        if (child.nodeType === 1) box = child.getBoundingClientRect();
        else if (child.nodeType === 3 && child.textContent.trim() !== "") { const range = document.createRange(); range.selectNodeContents(child); box = range.getBoundingClientRect(); }
        if (box !== null && box.width > 0) { from = Math.min(from, box.left); to = Math.max(to, box.right); }
      }
      if (to > from && p.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - (to - from) > 2) return true;
    }
    return false;
  };
  const scrollerOf = (el) => {
    for (let p = el.parentElement; p !== null; p = p.parentElement) if (/(auto|scroll)/.test(getComputedStyle(p).overflowY)) return p;
    return null;
  };
  const placed = (el, region) => { for (let p = el; p !== null && p !== region; p = p.parentElement) if (getComputedStyle(p).position === "absolute") return true; return false; };
  const textBoxes = boxes.map(([el, b]) => ({ el, ...b }));
  const starts = new Map();
  for (const el of leaves) {
    if (el.closest(".cm-editor")) continue;
    const node = [...el.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim() !== "");
    const range = document.createRange();
    const at = node.textContent.search(/\S/);
    range.setStart(node, at);
    range.setEnd(node, at + 1);
    const box = range.getBoundingClientRect();
    if (box.width === 0 || box.bottom < 0 || box.top > innerHeight) continue;
    const style = getComputedStyle(el);
    // A link or code inside a sentence that wrapped to the start of a line.
    if (style.display === "inline" && el.previousSibling?.nodeType === 3 && el.previousSibling.textContent.trim() !== "") continue;
    if (box.left - el.getBoundingClientRect().left > parseFloat(style.paddingLeft) + parseFloat(style.borderLeftWidth) + 0.5) continue;
    const region = regionOf(el);
    if (centered(el, region) || placed(el, region)) continue;
    // Other text ends just before it on the same line, at most an icon between them: it continues that line.
    if (textBoxes.some((t) => t.el !== el && !t.el.contains(el) && !el.contains(t.el) && t.right <= box.left + 0.5 && box.left - t.right < 48 && t.top < box.bottom && t.bottom > box.top)) continue;
    if (!starts.has(region)) starts.set(region, []);
    // An inline chip (code in a sentence) aligns by its painted box, not by the text inset in it.
    const chip = style.display === "inline" && style.backgroundColor !== "rgba(0, 0, 0, 0)" && style.backgroundColor !== "transparent";
    const x = chip ? [...el.getClientRects()].find((r) => r.top < box.bottom && r.bottom > box.top)?.left ?? box.left : box.left;
    starts.get(region).push({ x: Math.round(x * 2) / 2, right: visibleBox(el).right, top: box.top, bottom: box.bottom, el, layer: layer(el), scroller: scrollerOf(el) });
  }
  for (const [region, list] of starts) {
    const xs = [...new Set(list.map((s) => s.x))].sort((p, q) => p - q);
    // Every pair 1 to 3 px apart, not only neighbours: a text at 100.5 must not hide 100 against 102.
    for (let i = 0; i < xs.length; i += 1) for (let k = i + 1; k < xs.length && xs[k] - xs[i] <= 3; k += 1) {
      if (xs[k] - xs[i] < 1) continue;
      const left = list.filter((s) => s.x === xs[i]);
      const right = list.filter((s) => s.x === xs[k]);
      // One above the other in the same layer, close enough (160 px) that the eye compares them.
      // Two texts that end on one right edge are aligned right (shortcuts, counts): their left edges follow their length.
      const stacked = (a, b) => a.layer === b.layer && a.scroller === b.scroller && (a.bottom <= b.top || b.bottom <= a.top) && Math.abs(a.top - b.top) < 160 && Math.abs(a.right - b.right) > 0.5;
      const pair = left.flatMap((a) => right.map((b) => [a, b])).find(([a, b]) => stacked(a, b));
      if (pair !== undefined) findings.push("edge: in " + name(region) + ", " + name(pair[0].el) + " " + text(pair[0].el) + " starts at x " + xs[i] + " and " + name(pair[1].el) + " " + text(pair[1].el) + " at x " + xs[k]);
    }
  }

  // ---------------------------------------------------------------- page
  const page = document.scrollingElement;
  if (page !== null && page.scrollWidth > innerWidth + 1) findings.push("page: the page is " + (page.scrollWidth - innerWidth) + " px wider than the window");
  return findings;
})()`;
