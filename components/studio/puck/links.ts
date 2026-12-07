// Shared by the Puck config (server + client) and the link field. No React here.

export const INTERNAL_ROUTES = [
  { href: "/", label: "Главная" },
  { href: "/calculator", label: "Калькулятор" },
  { href: "/services", label: "Услуги" },
  { href: "/cases", label: "Кейсы" },
  { href: "/knowledge", label: "Справочник" },
  { href: "/technologies", label: "Технологии" },
  { href: "/partners", label: "Партнёры" },
  { href: "/contacts", label: "Контакты" },
] as const;

const SAFE_LINK = /^(\/(?!\/)|#|https?:\/\/|mailto:|tel:)/i;
// Browsers read "/\host" as "//host" and drop tabs/newlines, so "/\t/host" also leaves the site (F18).
const UNSAFE_CHARS = /[\\\u0000-\u001f\u007f]/;

function isSafeLink(value: string): boolean {
  return SAFE_LINK.test(value) && !UNSAFE_CHARS.test(value);
}

/** Human-readable problem with a link, or "" when it is fine. */
export function linkProblem(href: string): string {
  const value = href.trim();
  if (!value) return "Укажите ссылку";
  if (!SAFE_LINK.test(value)) return "Ссылка должна начинаться с /, https://, mailto: или tel:";
  if (UNSAFE_CHARS.test(value)) return "Уберите из ссылки обратную косую черту и непечатаемые символы";
  return "";
}

/** Never render javascript:, data: or protocol-relative URLs coming from editable content. */
export function safeHref(href: string | undefined, fallback = "/"): string {
  const value = (href ?? "").trim();
  return value && isSafeLink(value) ? value : fallback;
}

export function isExternal(href: string): boolean {
  return /^https?:\/\//i.test(href);
}
