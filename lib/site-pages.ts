/**
 * Pages edited in Puck (debug list 10, plan docs/tasks/2026-12-puck-all-pages-plan.md, owner decision 2026-12-05).
 *
 * A Puck page is a `cms_content` row of type `page`; its slug is its address without «/» (`home` is «/»).
 * Pages built in code move to Puck one by one: until a code page is `ready`, Puck may not hold a row for its
 * address — publishing an empty draft would replace the page. New pages live right under the site root
 * (app/p/[slug] behind a fallback rewrite in next.config.ts).
 * No React and no database here: shared by the CMS layer, the API, the editor, Edit Mode and unit tests.
 */

export type CodePage = { slug: string; path: string; title: string; ready: boolean };

/** Pages of the site built in code, in the order they move to Puck. */
export const CODE_PAGES: readonly CodePage[] = [
  { slug: "home", path: "/", title: "Главная", ready: true },
  { slug: "contacts", path: "/contacts", title: "Контакты", ready: true },
  { slug: "technologies", path: "/technologies", title: "Технологии", ready: false },
  { slug: "partners", path: "/partners", title: "Партнёры", ready: false },
  { slug: "services", path: "/services", title: "Услуги", ready: false },
  { slug: "cases", path: "/cases", title: "Кейсы", ready: false },
  { slug: "knowledge", path: "/knowledge", title: "Справочник", ready: false },
  { slug: "calculator", path: "/calculator", title: "Калькулятор", ready: false },
];

/** Top-level names that belong to the site itself: routes, files in `public/`, error pages. */
const RESERVED = new Set([
  ...CODE_PAGES.map((page) => page.slug),
  "studio",
  "api",
  "_next",
  "models",
  "modules",
  "time-cube",
  "p",
  "404",
  "500",
  "not-found",
  "favicon-ico",
  "robots-txt",
  "sitemap-xml",
]);

const ADDRESS = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const pagePath = (slug: string) => (slug === "home" ? "/" : "/" + slug);

export const codePage = (slug: string) => CODE_PAGES.find((page) => page.slug === slug);

/** Why this address cannot take a new page ("" — it can): latin letters, digits and «-», free of the site's names. */
export function newPageProblem(slug: string): string {
  if (!slug) return "Укажите адрес страницы";
  if (slug.length < 2 || slug.length > 60) return "Адрес — от 2 до 60 символов";
  if (!ADDRESS.test(slug)) return "Адрес — латинские буквы, цифры и «-», без пробелов и «/»";
  if (RESERVED.has(slug)) return "Этот адрес уже занят страницей сайта";
  return "";
}

/** Why Puck may not hold a page with this slug ("" — it may): a ready code page or a free new address. */
export function puckPageProblem(slug: string): string {
  const page = codePage(slug);
  if (page) return page.ready ? "" : `Страница «${page.title}» пока собирается кодом: её перевод в Puck — следующий этап`;
  return newPageProblem(slug);
}

/** The single-segment address of a possible new page, or null («/aerofotosemka» → «aerofotosemka»). */
export function newPageSlugOf(pathname: string): string | null {
  const clean = pathname.split(/[?#]/)[0].replace(/\/+$/, "");
  const segments = clean.split("/").filter(Boolean);
  if (segments.length !== 1) return null;
  return newPageProblem(segments[0]) ? null : segments[0];
}

/** What the editor calls a page. */
export const pageTitle = (slug: string, fallback?: string) => codePage(slug)?.title ?? fallback ?? pagePath(slug);

const LATIN: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh", з: "z", и: "i", й: "y", к: "k", л: "l", м: "m", н: "n",
  о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "h", ц: "ts", ч: "ch", ш: "sh", щ: "sch", ъ: "", ы: "y",
  ь: "", э: "e", ю: "yu", я: "ya", ә: "a", ғ: "g", қ: "k", ң: "n", ө: "o", ұ: "u", ү: "u", һ: "h", і: "i",
};

/** An address suggested from a page title: «Аэрофотосъёмка» → «aerofotosemka». */
export function addressFromTitle(title: string): string {
  return Array.from(title.toLowerCase())
    .map((letter) => LATIN[letter] ?? letter)
    .join("")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/, "");
}
