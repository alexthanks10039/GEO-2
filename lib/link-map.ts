import { CAD_MODELS } from "@/lib/cad-model/catalog";
import { CODE_PAGES } from "@/lib/site-pages";

/**
 * The link map of the project (Studio → «Карта ссылок», /studio/links): every address of the site, of Studio and the
 * service ones, in one list. No React and no database: the page passes the published records in; unit tests too.
 */

export type LinkEntry = {
  href: string;
  title: string;
  note?: string;
  /** Where to edit it, when there is such a place. */
  edit?: string;
};

export type LinkSection = { id: string; title: string; note?: string; links: LinkEntry[] };

export type LinkMapContent = {
  services: Array<{ slug: string; title: string }>;
  cases: Array<{ slug: string; title: string }>;
  knowledge: Array<{ slug: string; title: string }>;
  /** Published Puck pages (slug without «/»). */
  pages: Array<{ slug: string; title: string }>;
};

const puckEditor = (slug: string) => (slug === "home" ? "/studio?engine=puck" : `/studio?engine=puck&page=${encodeURIComponent(slug)}`);

export function buildLinkMap(content: LinkMapContent): LinkSection[] {
  const codeSlugs = new Set(CODE_PAGES.map((page) => page.slug));
  const catalog = (prefix: string, items: Array<{ slug: string; title: string }>) =>
    items.map((item) => ({ href: `${prefix}/${item.slug}`, title: item.title, edit: "/studio/content" }));
  const newPages = content.pages.filter((page) => !codeSlugs.has(page.slug));

  return [
    {
      id: "site",
      title: "Сайт",
      note: "Страницы сайта. «Puck» — страница уже собирается в визуальном редакторе.",
      links: CODE_PAGES.map((page) => ({
        href: page.path,
        title: page.title,
        ...(page.ready ? { note: "Puck", edit: puckEditor(page.slug) } : { edit: "/studio/content" }),
      })),
    },
    { id: "services", title: "Услуги", links: catalog("/services", content.services) },
    { id: "cases", title: "Кейсы", links: catalog("/cases", content.cases) },
    { id: "knowledge", title: "Справочник", links: catalog("/knowledge", content.knowledge) },
    {
      id: "puck-pages",
      title: "Новые страницы Puck",
      note: newPages.length ? undefined : "Пока нет опубликованных новых страниц.",
      links: newPages.map((page) => ({ href: `/${page.slug}`, title: page.title, edit: puckEditor(page.slug) })),
    },
    {
      id: "studio",
      title: "Studio",
      note: "Закрыта от поисковиков; в production — по паролю.",
      links: [
        { href: "/studio", title: "Studio: макет и разработка" },
        { href: "/studio?engine=puck", title: "Puck: визуальный редактор главной" },
        { href: "/studio/content", title: "CMS: записи, файлы, история" },
        { href: "/studio/telegram", title: "Заявки и Telegram" },
        { href: "/studio/preview?mode=draft", title: "Предпросмотр черновика" },
        { href: "/studio/preview?mode=published", title: "Предпросмотр опубликованного" },
        { href: "/studio/cad-preview", title: "3D-сцена: предпросмотр анимации" },
        { href: "/studio/links", title: "Карта ссылок", note: "эта страница" },
        { href: "/studio/login", title: "Вход" },
      ],
    },
    {
      id: "service",
      title: "Служебное",
      links: [
        { href: "/robots.txt", title: "robots.txt", note: "вне production закрывает весь сайт" },
        { href: "/sitemap.xml", title: "Карта сайта для поисковиков" },
        { href: "/og.png", title: "Картинка превью в соцсетях" },
        { href: "/api/health", title: "Состояние сервера" },
        { href: "/time-cube", title: "Time Cube", note: "скрытая страница, не в меню и не в поиске" },
        { href: "/404", title: "Страница 404", note: "открывается на любом несуществующем адресе" },
      ],
    },
    {
      id: "files",
      title: "3D-модели",
      note: "CAD-модели закрыты: отдаются только вошедшим в Studio. Исходники — .cache/cad-model/sources/, готовые — content/cad/.",
      links: [
        { href: "/models/almaty-city.bin.gz", title: "Город Алматы", note: "публичная, public/models/" },
        ...CAD_MODELS.map((model) => ({ href: `/api/admin/cad-model/${model.name}`, title: model.title, note: `content/cad/${model.name}.bin.gz` })),
      ],
    },
  ];
}
