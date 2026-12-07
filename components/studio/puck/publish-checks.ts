import { sectionIssues } from "@/components/studio/puck/free-layout";
import { linkProblem } from "@/components/studio/puck/links";

export type PublishIssue = { level: "error" | "warning"; block: string; message: string };

const LINK_KEYS = new Set(["href", "primaryHref", "secondaryHref", "linkHref"]);

function walk(value: unknown, visit: (key: string, value: unknown, path: string) => void, path = "") {
  if (Array.isArray(value)) {
    value.forEach((item, index) => walk(item, visit, `${path}[${index + 1}]`));
    return;
  }
  if (!value || typeof value !== "object") return;
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    visit(key, child, path);
    if (child && typeof child === "object") walk(child, visit, path ? `${path}.${key}` : key);
  }
}

/**
 * Pre-publish validation of a Puck page. Errors block publishing (broken/unsafe links,
 * empty SEO title, empty page, an image or video element without a file); warnings are shown but do not block
 * (alt text, long SEO text, and the layout of «Свободная секция» at 1440 / 768 / 375 px — debug list 6, stage 7).
 */
type PageLike = { root?: { props?: object }; content?: ReadonlyArray<{ type: string; props: object }> };

/** Pages that must keep the feedback form (debug list 5: a published Puck home without the form block hid it). */
const PAGES_WITH_FORM = new Set(["home", "contacts"]);

/** Every block of the page, nested ones (in a section's slot) included. */
function blocksOf(content: PageLike["content"]): Array<{ type: string; props: object }> {
  const out: Array<{ type: string; props: object }> = [];
  for (const item of content ?? []) {
    out.push(item);
    const slot = (item.props as { content?: PageLike["content"] }).content;
    if (Array.isArray(slot)) out.push(...blocksOf(slot));
  }
  return out;
}

export function checkPuckPage(data: PageLike, page = "home"): PublishIssue[] {
  const issues: PublishIssue[] = [];
  if (PAGES_WITH_FORM.has(page) && data.content?.length) {
    const forms = blocksOf(data.content).filter((item) => item.type === "ContactFormBlock");
    if (!forms.length) {
      issues.push({ level: "warning", block: "Страница", message: "На странице нет формы обратной связи — посетители не смогут оставить заявку. Добавьте блок «Форма обратной связи»" });
    } else if (forms.every((item) => ["mobile", "desktop"].includes((item.props as { layout?: { hide?: string } }).layout?.hide ?? ""))) {
      issues.push({ level: "warning", block: "Форма обратной связи", message: "Форма скрыта на телефоне или на компьютере («Оформление блока» → «Показывать»)" });
    }
  }
  const root = (data.root?.props ?? {}) as { pageTitle?: string; pageDescription?: string };
  if (!root.pageTitle?.trim()) issues.push({ level: "error", block: "Страница", message: "Не заполнен SEO-заголовок страницы" });
  const description = root.pageDescription?.trim() ?? "";
  if (!description) issues.push({ level: "warning", block: "Страница", message: "Не заполнено SEO-описание" });
  else if (description.length > 160) issues.push({ level: "warning", block: "Страница", message: `SEO-описание ${description.length} символов — поисковики обрежут после ~160` });
  if (!data.content?.length) issues.push({ level: "error", block: "Страница", message: "На странице нет ни одного блока" });

  for (const item of data.content ?? []) {
    const label = item.type;
    walk(item.props, (key, value, path) => {
      if (LINK_KEYS.has(key) && typeof value === "string") {
        const problem = linkProblem(value);
        if (problem) issues.push({ level: "error", block: label, message: `${path ? path + " → " : ""}${key}: ${problem}` });
      }
    });
    if (item.type === "ImageBlock") {
      const props = item.props as { src?: string; alt?: string };
      if (!props.src?.trim()) issues.push({ level: "error", block: label, message: "Изображение не выбрано" });
      if (!props.alt?.trim()) issues.push({ level: "warning", block: label, message: "Нет alt-текста — важно для доступности и SEO" });
    }
    if (item.type === "FreeSectionBlock") {
      const section = item.props as Parameters<typeof sectionIssues>[0];
      for (const issue of sectionIssues(section)) issues.push({ level: "warning", block: "Свободная секция", message: issue.message });
      for (const child of section.content ?? []) {
        const props = child.props as { src?: string; alt?: string };
        if ((child.type === "ImageElement" || child.type === "VideoElement") && !props.src?.trim()) {
          issues.push({ level: "error", block: "Свободная секция", message: child.type === "ImageElement" ? "Изображение без файла" : "Видео без файла" });
        }
        if (child.type === "ImageElement" && props.src?.trim() && !props.alt?.trim()) {
          issues.push({ level: "warning", block: "Свободная секция", message: "У изображения нет описания (alt) — важно для доступности и SEO" });
        }
      }
    }
    if (item.type === "ServiceGridBlock" || item.type === "CaseGridBlock") {
      const slugs = ((item.props as { picks?: Array<{ slug?: string }> }).picks ?? []).map((pick) => pick.slug ?? "");
      if (slugs.some((slug) => !slug)) issues.push({ level: "warning", block: label, message: "В списке «Какие … показать» есть пустая строка — она не попадёт на сайт" });
      if (new Set(slugs.filter(Boolean)).size < slugs.filter(Boolean).length) {
        issues.push({ level: "warning", block: label, message: "Одна и та же запись выбрана несколько раз — на сайте она показана один раз" });
      }
    }
  }
  return issues;
}
