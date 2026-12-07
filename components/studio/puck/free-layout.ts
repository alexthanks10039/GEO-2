/**
 * Free layout inside a «Свободная секция» (debug list item 6; owner decisions 2026-12-02: elements move freely
 * inside the block on a structural grid, the position is kept per screen, the site adapts automatically).
 *
 * Units. A position is stored per screen as a design box: x and width in % of the section width, y and height in
 * px of that screen's reference width (desktop 1440, tablet 1024, phone 390 — the editor viewports). On the site
 * y/height are rendered in `cqw` (% of the section width), so each screen behaves like an artboard that scales
 * with the window: nothing overlaps or leaves the section at any width. The section height follows the width the
 * same way (`aspect-ratio`).
 *
 * Automatic adaptivity.
 * - Tablet without its own box: the desktop artboard, scaled (proportional shrink).
 * - Phone in «auto» (the section's default): a flow — elements in the desktop reading order (top to bottom, left to
 *   right), narrow ones 2–3 per row, wide ones full width, the section height follows the content.
 * - Manual over auto: moving an element on the tablet stores its own tablet box (others stay auto). Moving an
 *   element on the phone freezes the current flow into phone boxes for the whole section («manual»); «Вернуть авто»
 *   switches the section back to the flow (the phone boxes are kept for a later switch back).
 *
 * No React here: shared by the Puck config (server + client), the canvas drag code and unit tests.
 */

export type Box = { x: number; y: number; w: number; h: number };
export type Screen = "desktop" | "tablet" | "mobile";
export type FreePosition = { desktop: Box; tablet?: Box; mobile?: Box };
/**
 * How an element lays out: «shape» keeps 1:1 proportions (its height follows the width); «button» has its own height
 * (at least a finger on the phone); «text» grows with its text in the phone flow; «media» keeps its proportions;
 * «line» is a thin rule.
 */
export type ElementKind = "shape" | "button" | "text" | "media" | "line";

/** Every element type of «Свободная секция» and its kind: the canvas code, the checks and the palette read this list. */
export const FREE_ELEMENT_KIND = {
  ShapeElement: "shape",
  IconElement: "shape",
  ButtonElement: "button",
  TextElement: "text",
  HeadingElement: "text",
  ImageElement: "media",
  VideoElement: "media",
  LineElement: "line",
} as const satisfies Record<string, ElementKind>;
export type FreeElementType = keyof typeof FREE_ELEMENT_KIND;
export const FREE_ELEMENT_TYPES = Object.keys(FREE_ELEMENT_KIND) as FreeElementType[];
export const isFreeElement = (type: string): type is FreeElementType => type in FREE_ELEMENT_KIND;
export type MobileMode = "auto" | "manual";

export const REFERENCE_WIDTH: Record<Screen, number> = { desktop: 1440, tablet: 1024, mobile: 390 };
export const SCREEN_LABEL: Record<Screen, string> = { desktop: "компьютер", tablet: "планшет", mobile: "телефон" };
/** Grid of the section: x snaps to 1/48 of the width, y to 8 design px. */
export const GRID_COLUMNS = 48;
export const GRID_ROW = 8;

const DEFAULT_BOX: Box = { x: 10, y: 40, w: 20, h: 80 };

export function screenForWidth(width: number): Screen {
  if (width <= 760) return "mobile";
  if (width <= 1024) return "tablet";
  return "desktop";
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const round = (value: number, digits = 3) => Number(value.toFixed(digits));

/** Keeps a box inside the section: x/w in 0–100 %, y ≥ 0, sizes not below a usable minimum. */
export function normalizeBox(box: Box): Box {
  const w = clamp(Math.round(box.w * 10) / 10, 2, 100);
  return {
    w,
    x: clamp(Math.round(box.x * 10) / 10, 0, 100 - w),
    y: Math.max(0, Math.round(box.y)),
    h: clamp(Math.round(box.h), 16, 4000),
  };
}

/** The box that applies on a screen when the element has no box of its own there (manual boxes only). */
export function boxFor(position: FreePosition | undefined, screen: Screen): Box {
  if (!position?.desktop) return DEFAULT_BOX;
  if (screen === "mobile") return position.mobile ?? scaleBox(position.tablet ?? position.desktop, position.tablet ? "tablet" : "desktop", "mobile");
  if (screen === "tablet") return position.tablet ?? scaleBox(position.desktop, "desktop", "tablet");
  return position.desktop;
}

/** The same artboard box seen at another screen's reference width (x/w are % and stay; y/h scale). */
export function scaleBox(box: Box, from: Screen, to: Screen): Box {
  const ratio = REFERENCE_WIDTH[to] / REFERENCE_WIDTH[from];
  return { x: box.x, w: box.w, y: box.y * ratio, h: box.h * ratio };
}

/** Writes a new box for one screen, leaving the other screens as they are. */
export function withBox(position: FreePosition | undefined, screen: Screen, box: Box): FreePosition {
  const base: FreePosition = position?.desktop ? position : { desktop: normalizeBox(box) };
  return { ...base, [screen]: normalizeBox(box) };
}

/** Removes the own box of a screen («Вернуть авто» for the tablet). The desktop box always stays. */
export function withoutScreen(position: FreePosition, screen: Exclude<Screen, "desktop">): FreePosition {
  const next: FreePosition = { ...position };
  delete next[screen];
  return next;
}

/** Desktop height of an element in design px (a shape's height follows its width). */
export function desktopHeight(box: Box, kind: ElementKind): number {
  return kind === "shape" ? (box.w / 100) * REFERENCE_WIDTH.desktop : box.h;
}

/** Phone flow: place in the reading order. Rows are bands of 48 px by the element's vertical centre, then x. */
export function phoneOrder(box: Box, kind: ElementKind): number {
  const centre = box.y + desktopHeight(box, kind) / 2;
  return Math.round(centre / 48) * 1000 + Math.round(box.x * 5);
}

/** Phone flow: width class from the desktop width. Shapes up to 20 % — three per row; up to 40 % — two; else full. */
export function phoneBasis(box: Box, kind: ElementKind): "third" | "half" | "full" {
  if (kind === "shape" && box.w <= 20) return "third";
  if (kind === "line" || kind === "text") return box.w <= 30 && kind === "text" ? "half" : "full";
  if (box.w <= 40) return "half";
  return "full";
}

const BASIS_CSS = { third: "calc((100% - 24px) / 3)", half: "calc((100% - 12px) / 2)", full: "100%" } as const;

const cqw = (designPx: number, screen: Screen) => round((designPx / REFERENCE_WIDTH[screen]) * 100) + "cqw";

/** CSS variables read by `.pk-el` in puck.css. */
export function positionStyle(position: FreePosition | undefined, kind: ElementKind): Record<string, string> {
  const style: Record<string, string> = {};
  const write = (suffix: string, screen: Screen, box: Box | undefined) => {
    if (!box) return;
    const safe = normalizeBox(box);
    style[`--x-${suffix}`] = safe.x + "%";
    style[`--y-${suffix}`] = cqw(safe.y, screen);
    style[`--w-${suffix}`] = safe.w + "%";
    style[`--h-${suffix}`] = cqw(safe.h, screen);
  };
  const desktop = position?.desktop ?? DEFAULT_BOX;
  write("d", "desktop", desktop);
  write("t", "tablet", position?.tablet);
  write("m", "mobile", position?.mobile);
  // Phone flow («auto»): reading order, width class, own height for non-shapes (touch target at least 44 px).
  style["--pm-order"] = String(phoneOrder(desktop, kind));
  style["--pm-basis"] = BASIS_CSS[phoneBasis(desktop, kind)];
  if (kind === "button") style["--pm-h"] = Math.max(44, Math.round(desktop.h)) + "px";
  if (kind === "line") style["--pm-h"] = Math.max(1, Math.round(desktop.h)) + "px";
  if (kind === "media") style["--pm-ar"] = `${round((desktop.w / 100) * REFERENCE_WIDTH.desktop, 1)} / ${Math.max(1, Math.round(desktop.h))}`;
  return style;
}

/** Section proportions per screen; tablet 0 = the desktop proportion, phone height only matters in «manual». */
export function sectionStyle(height: number, heightTablet: number, heightMobile: number): Record<string, string> {
  const style: Record<string, string> = { "--ar-d": `${REFERENCE_WIDTH.desktop} / ${clamp(height || 480, 80, 4000)}` };
  if (heightTablet > 0) style["--ar-t"] = `${REFERENCE_WIDTH.tablet} / ${clamp(heightTablet, 80, 4000)}`;
  if (heightMobile > 0) style["--ar-m"] = `${REFERENCE_WIDTH.mobile} / ${clamp(heightMobile, 80, 6000)}`;
  return style;
}

/** A measured rectangle (relative to the section, in CSS px of the current width) as a design box of `screen`. */
export function boxFromRect(rect: { left: number; top: number; width: number; height: number }, sectionWidth: number, screen: Screen): Box {
  const scale = REFERENCE_WIDTH[screen] / sectionWidth;
  return normalizeBox({
    x: (rect.left / sectionWidth) * 100,
    y: rect.top * scale,
    w: (rect.width / sectionWidth) * 100,
    h: rect.height * scale,
  });
}

export type SnapResult = { value: number; guide: number | null };

/**
 * Snaps a moving edge range [value, value + size] to the nearest candidate line (start, centre or end of the
 * range), within `threshold`. Without a candidate — to the grid step (if any). Returns the guide line to draw.
 */
export function snap(value: number, size: number, candidates: number[], threshold: number, gridStep = 0): SnapResult {
  let best: { delta: number; guide: number } | null = null;
  for (const line of candidates) {
    for (const offset of [0, size / 2, size]) {
      const delta = line - (value + offset);
      if (Math.abs(delta) <= threshold && (!best || Math.abs(delta) < Math.abs(best.delta))) best = { delta, guide: line };
    }
  }
  if (best) return { value: value + best.delta, guide: best.guide };
  if (gridStep > 0) return { value: Math.round(value / gridStep) * gridStep, guide: null };
  return { value, guide: null };
}

// ---------- colours: the site palette or HEX, each theme on its own ----------

export type Theme = "light" | "dark";

/** The site palette (components/theme.css). A colour «token:<name>» follows the theme by itself. */
export const PALETTE: Record<string, { label: string; light: string; dark: string }> = {
  ink: { label: "Текст", light: "#10130f", dark: "#f1f5ed" },
  muted: { label: "Приглушённый текст", light: "#5b6359", dark: "#9aa59a" },
  paper: { label: "Бумага", light: "#f9faf4", dark: "#121812" },
  bg: { label: "Фон страницы", light: "#eceee7", dark: "#0b0f0c" },
  line: { label: "Линии", light: "#d0d4c8", dark: "#2c352d" },
  acid: { label: "Акцент", light: "#d9ff52", dark: "#d9ff52" },
  blue: { label: "Голубой", light: "#b8c5ff", dark: "#b8c5ff" },
  dark: { label: "Тёмный", light: "#0c100d", dark: "#070a08" },
};

const HEX = /^#[0-9a-f]{6}$/i;
const tokenOf = (value: string | undefined) => (value?.startsWith("token:") && PALETTE[value.slice(6)] ? value.slice(6) : "");

/** A stored colour (`token:ink` or `#rrggbb`) as CSS; anything else — the fallback. */
export function colorCss(value: string | undefined, fallback: string): string {
  if (value && HEX.test(value)) return value;
  const token = tokenOf(value);
  return token ? `var(--${token})` : fallback;
}

/** The colour as HEX in a theme, or null when it is not a colour. */
export function colorHex(value: string | undefined, theme: Theme): string | null {
  if (value && HEX.test(value)) return value.toLowerCase();
  const token = tokenOf(value);
  return token ? PALETTE[token][theme] : null;
}

/** The colour of a theme: the dark one falls back to the light one. */
export const themeColor = (light: string | undefined, dark: string | undefined, theme: Theme) =>
  theme === "dark" && (colorHex(dark, "dark") !== null) ? dark : light;

/** WCAG contrast ratio of two HEX colours (1–21). */
export function contrastRatio(a: string, b: string): number {
  const luminance = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((at) => {
      const channel = parseInt(hex.slice(at, at + 2), 16) / 255;
      return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return round((high + 0.05) / (low + 0.05), 2);
}

/** Readable text needs 4.5:1; large text (24 px and more, or 19 px bold) — 3:1. */
export const neededContrast = (size: number, weight: number) => (size >= 24 || (size >= 19 && weight >= 700) ? 3 : 4.5);

// ---------- look, text and screens ----------

export type ElementLook = { radius?: number; borderWidth?: number; borderColor?: string; shadow?: "none" | "soft" | "strong"; opacity?: number };
export type TextStyle = { size: number; weight: string; lineHeight: number; align: "left" | "center" | "right"; font: "body" | "mono" };
export type ScreenFlags = { desktop?: boolean; tablet?: boolean; mobile?: boolean };

const SHADOW = { none: "", soft: "0 10px 30px rgba(15,18,14,.14)", strong: "0 24px 60px rgba(15,18,14,.28)" } as const;

/** CSS variables of the element's look (read by `.pk-el` in puck.css). */
export function lookStyle(look: ElementLook | undefined): Record<string, string> {
  const style: Record<string, string> = {};
  if (!look) return style;
  if (look.radius) style["--pk-radius"] = clamp(Math.round(look.radius), 0, 999) + "px";
  if (look.borderWidth) {
    style["--pk-border"] = `${clamp(Math.round(look.borderWidth), 0, 40)}px solid ${colorCss(look.borderColor, "var(--ink)")}`;
  }
  if (look.shadow && look.shadow !== "none" && SHADOW[look.shadow]) style["--pk-shadow"] = SHADOW[look.shadow];
  if (look.opacity !== undefined && look.opacity < 100) style["--pk-opacity"] = String(clamp(Math.round(look.opacity), 0, 100) / 100);
  return style;
}

/** Text on a phone: big headings shrink more than body text, nothing below 14 px. */
export const phoneFontSize = (size: number) => (size <= 14 ? 14 : Math.round(14 + (size - 14) * 0.55));

/** Text size scales with the artboard (cqw); the phone flow has its own size in px, the manual phone — in cqw. */
export function textStyle(text: TextStyle): Record<string, string> {
  const size = clamp(Math.round(text.size || 18), 8, 240);
  return {
    "--fs-d": cqw(size, "desktop"),
    "--fs-m": phoneFontSize(size) + "px",
    "--fs-mm": cqw(phoneFontSize(size), "mobile"),
    "--pk-lh": String(clamp(text.lineHeight || 1.4, 0.8, 3)),
    "--pk-weight": /^[1-9]00$/.test(text.weight) ? text.weight : "400",
    "--pk-align": text.align === "center" || text.align === "right" ? text.align : "left",
  };
}

/** Data attributes that hide an element on some screens (puck.css). */
export function hiddenAttributes(hidden: ScreenFlags | undefined): Record<string, string> {
  const attributes: Record<string, string> = {};
  if (hidden?.desktop) attributes["data-pk-hide-d"] = "";
  if (hidden?.tablet) attributes["data-pk-hide-t"] = "";
  if (hidden?.mobile) attributes["data-pk-hide-m"] = "";
  return attributes;
}

// ---------- appearing ----------

export type AnimationType = "none" | "fade" | "slide-up" | "slide-down" | "slide-left" | "slide-right" | "zoom" | "blur";
export type ElementAnimation = { type: AnimationType; trigger: "view" | "load"; delay: number; duration: number; once: boolean };
export const NO_ANIMATION: ElementAnimation = { type: "none", trigger: "view", delay: 0, duration: 700, once: true };
export const ANIMATION_LABEL: Record<AnimationType, string> = {
  none: "Нет",
  fade: "Проявление",
  "slide-up": "Снизу вверх",
  "slide-down": "Сверху вниз",
  "slide-left": "Справа налево",
  "slide-right": "Слева направо",
  zoom: "Приближение",
  blur: "Из размытия",
};

/** Where an element starts its appearing from (also the editor's preview). */
export function animationFrom(type: AnimationType): { transform?: string; filter?: string } {
  switch (type) {
    case "slide-up": return { transform: "translateY(40px)" };
    case "slide-down": return { transform: "translateY(-40px)" };
    case "slide-left": return { transform: "translateX(40px)" };
    case "slide-right": return { transform: "translateX(-40px)" };
    case "zoom": return { transform: "scale(.86)" };
    case "blur": return { filter: "blur(12px)" };
    default: return {};
  }
}

/** Class, variables and data attributes of an appearing element on the site; nothing in the editor or without one. */
export function animationAttributes(animation: ElementAnimation | undefined, editing: boolean): { className: string; style: Record<string, string>; data: Record<string, string> } {
  if (editing || !animation || animation.type === "none" || !(animation.type in ANIMATION_LABEL)) return { className: "", style: {}, data: {} };
  return {
    className: " pk-anim",
    style: { "--pk-delay": clamp(Math.round(animation.delay), 0, 10000) + "ms", "--pk-dur": clamp(Math.round(animation.duration), 100, 10000) + "ms" },
    data: { "data-pk-anim": animation.type, "data-pk-trigger": animation.trigger === "load" ? "load" : "view", "data-pk-once": animation.once === false ? "false" : "true" },
  };
}

// ---------- several elements at once ----------

export type AlignMode = "left" | "hcenter" | "right" | "top" | "vcenter" | "bottom" | "hspace" | "vspace";

/** The height an element really takes on a screen (a shape's height follows its width). */
export function visualHeight(box: Box, kind: ElementKind, screen: Screen): number {
  return kind === "shape" ? (box.w / 100) * REFERENCE_WIDTH[screen] : box.h;
}

/**
 * Aligns boxes of one screen to the edge or middle of the group, or spaces them evenly (three and more), keeping
 * the order. Returns the boxes in the same order.
 */
export function alignBoxes(items: Array<{ box: Box; kind: ElementKind }>, mode: AlignMode, screen: Screen): Box[] {
  const boxes = items.map(({ box }) => ({ ...box }));
  if (items.length < 2) return boxes;
  const height = (index: number) => visualHeight(boxes[index], items[index].kind, screen);
  const left = Math.min(...boxes.map((box) => box.x));
  const right = Math.max(...boxes.map((box) => box.x + box.w));
  const top = Math.min(...boxes.map((box) => box.y));
  const bottom = Math.max(...boxes.map((box, index) => box.y + height(index)));
  const spread = (axis: "x" | "y") => {
    const order = boxes.map((_, index) => index).sort((a, b) => boxes[a][axis] - boxes[b][axis]);
    const size = (index: number) => (axis === "x" ? boxes[index].w : height(index));
    const total = order.reduce((sum, index) => sum + size(index), 0);
    const gap = ((axis === "x" ? right - left : bottom - top) - total) / (order.length - 1);
    let at = axis === "x" ? left : top;
    for (const index of order) {
      boxes[index][axis] = at;
      at += size(index) + gap;
    }
  };
  boxes.forEach((box, index) => {
    if (mode === "left") box.x = left;
    if (mode === "right") box.x = right - box.w;
    if (mode === "hcenter") box.x = (left + right) / 2 - box.w / 2;
    if (mode === "top") box.y = top;
    if (mode === "bottom") box.y = bottom - height(index);
    if (mode === "vcenter") box.y = (top + bottom) / 2 - height(index) / 2;
  });
  if (mode === "hspace" && items.length > 2) spread("x");
  if (mode === "vspace" && items.length > 2) spread("y");
  return boxes.map(normalizeBox);
}

// ---------- before publishing ----------

export type LayoutIssue = { message: string };
type ChildLike = { type: string; props: Record<string, unknown> };
type SectionLike = { height?: number; heightTablet?: number; heightMobile?: number; mobileMode?: string; background?: string; backgroundDark?: string; content?: ChildLike[] };

const SCREEN_WIDTHS: Array<[Screen, number]> = [["desktop", 1440], ["tablet", 768], ["mobile", 375]];

/**
 * What may look broken in a «Свободная секция» at 1440 / 768 / 375 px: elements out of the section, text over text,
 * text that may not fit its box, poor contrast in either theme, small buttons on the phone. Warnings only.
 */
export function sectionIssues(section: SectionLike): LayoutIssue[] {
  const issues: LayoutIssue[] = [];
  const children = (section.content ?? []).filter((child) => isFreeElement(child.type));
  const name = (child: ChildLike) => {
    const label = { TextElement: "Текст", HeadingElement: "Заголовок", ButtonElement: "Кнопка", ShapeElement: "Фигура", IconElement: "Иконка", ImageElement: "Изображение", VideoElement: "Видео", LineElement: "Линия" }[child.type] ?? child.type;
    const text = typeof child.props.text === "string" ? child.props.text : typeof child.props.label === "string" ? child.props.label : "";
    return text ? `${label} «${text.trim().slice(0, 24)}${text.trim().length > 24 ? "…" : ""}»` : label;
  };
  const manualPhone = section.mobileMode === "manual";
  for (const [screen, width] of SCREEN_WIDTHS) {
    if (screen === "mobile" && !manualPhone) continue; // the phone flow grows with its content
    const reference = REFERENCE_WIDTH[screen];
    const height =
      screen === "desktop" ? section.height || 480
      : screen === "tablet" ? (section.heightTablet || ((section.height || 480) * reference) / REFERENCE_WIDTH.desktop)
      : section.heightMobile || (((section.heightTablet || section.height || 480) * reference) / (section.heightTablet ? REFERENCE_WIDTH.tablet : REFERENCE_WIDTH.desktop));
    const placed = children.map((child) => {
      const kind = FREE_ELEMENT_KIND[child.type as FreeElementType];
      const box = boxFor(child.props.position as FreePosition | undefined, screen);
      return { child, kind, box, bottom: box.y + visualHeight(box, kind, screen) };
    });
    for (const { child, bottom } of placed) {
      if (bottom > height + 1) issues.push({ message: `${name(child)} выходит за нижний край секции на ${width} px` });
    }
    const texts = placed.filter(({ kind }) => kind === "text" || kind === "button");
    for (let a = 0; a < texts.length; a += 1) {
      for (let b = a + 1; b < texts.length; b += 1) {
        const [p, q] = [texts[a], texts[b]];
        const overlapX = Math.min(p.box.x + p.box.w, q.box.x + q.box.w) - Math.max(p.box.x, q.box.x);
        const overlapY = Math.min(p.bottom, q.bottom) - Math.max(p.box.y, q.box.y);
        if (overlapX > 0.5 && overlapY > 2) issues.push({ message: `${name(p.child)} наезжает на ${name(q.child)} на ${width} px` });
      }
    }
    for (const { child, kind, box } of placed) {
      if (kind !== "text" || typeof child.props.text !== "string") continue;
      // A rough measure: an average letter is about half the font size wide.
      const size = Number(child.props.size) || 18;
      const scale = screen === "mobile" ? phoneFontSize(size) / size : 1;
      const lineHeight = Number(child.props.lineHeight) || 1.4;
      const boxWidth = (box.w / 100) * reference;
      const lines = child.props.text.split("\n").reduce((sum, line) => sum + Math.max(1, Math.ceil((line.length * size * scale * 0.52) / Math.max(1, boxWidth))), 0);
      if (lines * size * scale * lineHeight > box.h * 1.08) issues.push({ message: `${name(child)} может не поместиться в рамку на ${width} px — увеличьте её высоту или уменьшите текст` });
    }
    if (screen === "mobile") {
      for (const { child, kind, box } of placed) {
        if (kind === "button" && (box.h * 375) / reference < 40) issues.push({ message: `${name(child)} на телефоне ниже 44 px — в неё трудно попасть пальцем` });
      }
    }
  }
  for (const theme of ["light", "dark"] as const) {
    const background = colorHex(themeColor(section.background, section.backgroundDark, theme), theme);
    if (!background) continue;
    for (const child of children) {
      if (FREE_ELEMENT_KIND[child.type as FreeElementType] !== "text") continue;
      const color = colorHex(themeColor(child.props.color as string | undefined, child.props.colorDark as string | undefined, theme), theme);
      if (!color) continue;
      const ratio = contrastRatio(color, background);
      const needed = neededContrast(Number(child.props.size) || 18, Number(child.props.weight) || 400);
      if (ratio < needed) issues.push({ message: `${name(child)}: контраст ${ratio}:1 в ${theme === "dark" ? "тёмной" : "светлой"} теме, нужно не меньше ${needed}:1` });
    }
  }
  return issues;
}
