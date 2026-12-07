// UI audit for the current page in the current theme. One expression: paste it into a
// browser console / javascript tool, or pass the file text to Playwright `page.evaluate`.
// Returns { url, theme, width, overflowX, contrast: [...], clipped: [...], unverified: [...] }.
// Scrolls while checking text over images, then restores the scroll position.
(() => {
  // rgb()/rgba() channels are 0–255; color(srgb …) (what color-mix() computes to) is 0–1.
  // Other colour spaces (oklch, lab…) return null and the element is skipped, not guessed.
  const parse = (c) => {
    const m = c.match(/[\d.]+/g);
    if (!m) return null;
    if (c.startsWith("rgb")) {
      const [r, g, b, a = 1] = m.map(Number);
      return { r, g, b, a };
    }
    if (c.startsWith("color(srgb")) {
      const [r, g, b, a = 1] = m.map(Number);
      return { r: r * 255, g: g * 255, b: b * 255, a };
    }
    return null;
  };
  // Composite the element's background stack (semi-transparent layers over the page).
  const background = (el) => {
    const layers = [];
    for (let node = el; node; node = node.parentElement) {
      const c = parse(getComputedStyle(node).backgroundColor);
      if (c && c.a > 0) {
        layers.push(c);
        if (c.a >= 1) break;
      }
    }
    let out = { r: 255, g: 255, b: 255 };
    if (!layers.length || layers[layers.length - 1].a < 1) {
      const root = parse(getComputedStyle(document.documentElement).backgroundColor);
      if (root && root.a > 0) out = root;
    }
    for (const l of layers.reverse()) {
      out = { r: l.r * l.a + out.r * (1 - l.a), g: l.g * l.a + out.g * (1 - l.a), b: l.b * l.a + out.b * (1 - l.a) };
    }
    return out;
  };
  const lum = ({ r, g, b }) => {
    const ch = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
  };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const visible = (el) => {
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return cs.display !== "none" && cs.visibility !== "hidden" && +cs.opacity > 0 && r.width > 0 && r.height > 0 && !el.closest("[aria-hidden=true]");
  };
  const name = (el) => `${el.tagName.toLowerCase()}${el.id ? "#" + el.id : ""}${typeof el.className === "string" && el.className.trim() ? "." + el.className.trim().split(/\s+/).slice(0, 3).join(".") : ""}`;
  const hasOwnText = (el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
  // Text drawn over a photo, a gradient or a canvas: the colour under it is not knowable from CSS,
  // so it goes to `unverified` (look at it) instead of being counted as a failure.
  // Uses the real paint stack under the text (siblings such as absolutely positioned artwork
  // included), top to bottom, until an opaque background is reached.
  const overMedia = (el) => {
    el.scrollIntoView({ block: "center", inline: "nearest" });
    const r = el.getBoundingClientRect();
    const stack = document.elementsFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    for (const node of stack) {
      if (node === el || el.contains(node)) continue;
      if (/^(IMG|CANVAS|VIDEO|PICTURE|IMAGE|IFRAME)$/i.test(node.tagName)) return true;
      const cs = getComputedStyle(node);
      if (cs.backgroundImage !== "none") return true;
      const c = parse(cs.backgroundColor);
      if (c && c.a >= 1) return false;
    }
    return false;
  };

  const contrast = [];
  const unverified = [];
  const scrollBack = [scrollX, scrollY];
  for (const el of document.querySelectorAll("body *")) {
    if (!hasOwnText(el) || !visible(el) || el.closest("svg, [data-ui-audit-skip]")) continue;
    const cs = getComputedStyle(el);
    const fg = parse(cs.color);
    if (!fg) continue;
    const bg = background(el);
    const fgBlended = { r: fg.r * fg.a + bg.r * (1 - fg.a), g: fg.g * fg.a + bg.g * (1 - fg.a), b: fg.b * fg.a + bg.b * (1 - fg.a) };
    const size = parseFloat(cs.fontSize);
    const large = size >= 24 || (size >= 18.66 && +cs.fontWeight >= 700);
    const need = large ? 3 : 4.5;
    const value = ratio(fgBlended, bg);
    if (value >= need) continue;
    const finding = { el: name(el), text: el.textContent.trim().slice(0, 40), ratio: +value.toFixed(2), need, fontSize: size };
    (overMedia(el) ? unverified : contrast).push(finding);
  }

  scrollTo(scrollBack[0], scrollBack[1]);

  // Text cut off by an ancestor with overflow hidden/clip (page-level overflow checks miss it).
  const clipped = [];
  for (const box of document.querySelectorAll("body *")) {
    const cs = getComputedStyle(box);
    if (!/(hidden|clip)/.test(cs.overflowX) || !visible(box)) continue;
    const b = box.getBoundingClientRect();
    for (const el of box.querySelectorAll("*")) {
      if (!hasOwnText(el) || !visible(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.right > b.right + 1 || r.left < b.left - 1) {
        clipped.push({ container: name(box), el: name(el), text: el.textContent.trim().slice(0, 40), overBy: Math.round(Math.max(r.right - b.right, b.left - r.left)) });
      }
    }
  }

  return {
    url: location.pathname + location.search,
    theme: document.documentElement.dataset.theme || "system",
    width: innerWidth,
    overflowX: document.documentElement.scrollWidth > innerWidth,
    contrast,
    clipped: clipped.slice(0, 40),
    unverified: unverified.slice(0, 40),
  };
})()
