/**
 * Colours typed into Studio's style fields (the native workspace and the local inspector «Стили»), applied as they
 * are typed. A colour typed letter by letter passes through other colours: «#0» → «#00» → «#000» is black, «#22c»
 * blue on the way to «#22c55e»; and a transparent background read back as «rgba(0, 0, 0, 0)» turned solid black at
 * the touch of its last digit — the element «filled with black» on quick edits (debug list 24).
 *
 * While typing, a colour applies only when it cannot be the start of a longer one: a full #rrggbb / #rrggbbaa, a name
 * or a function the browser accepts. A short #rgb / #rgba applies when the field is left. Pure: unit-tested.
 */

export const COLOR_PROPERTIES = new Set(["color", "background"]);

const HEX_FULL = /^#(?:[0-9a-f]{6}|[0-9a-f]{8})$/i;
const HEX_SHORT = /^#(?:[0-9a-f]{3}|[0-9a-f]{4})$/i;

type Supports = (property: string, value: string) => boolean;

/** Apply this value now, while the field is still being typed in? */
export function applyWhileTyping(property: string, value: string, supports: Supports): boolean {
  if (!COLOR_PROPERTIES.has(property)) return true;
  const text = value.trim();
  if (!text) return true; // clearing the field takes the element back to its own style
  if (text.startsWith("#")) return HEX_FULL.test(text);
  return supports(property === "background" ? "background" : "color", text);
}

/** Apply it when the field is left? Short hex colours too, and anything else the browser accepts. */
export function applyOnLeave(property: string, value: string, supports: Supports): boolean {
  if (!COLOR_PROPERTIES.has(property)) return false;
  const text = value.trim();
  if (!text) return false;
  return HEX_SHORT.test(text) || HEX_FULL.test(text) || supports(property === "background" ? "background" : "color", text);
}

/** A computed transparent colour reads «transparent», not a black with alpha 0 one digit away from solid black. */
export function shownColor(value: string | undefined): string | undefined {
  return value && /^rgba\(\s*0\s*,\s*0\s*,\s*0\s*,\s*0\s*\)$/.test(value) ? "transparent" : value;
}
