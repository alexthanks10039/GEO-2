import type { Data } from "@puckeditor/core";
import config, { DEFAULT_PAGE_DESCRIPTION, initialPuckData, type PuckSiteComponents, type PuckSiteRootProps } from "@/components/studio/puck/config";
import { codePage } from "@/lib/site-pages";

/**
 * What a page holds in Puck before its first save (debug list 10). A code page starts as a copy of its code version,
 * so the first publish loses nothing; a new page starts with its header.
 */

export type PageData = Data<PuckSiteComponents, PuckSiteRootProps>;

/** /contacts as it is built in code (app/contacts/page.tsx). */
export const contactsPuckData: PageData = {
  root: { props: { pageTitle: "Контакты — Малая геодезия", pageDescription: "Геодезия в Алматы и по Казахстану: оценка объекта, расчёт стоимости и обратный звонок." } },
  content: [
    {
      type: "PageIntroBlock",
      props: {
        id: "contacts-intro",
        eyebrow: "Contact",
        title: "Контакты",
        lead: "Для первой оценки достаточно описать объект и задачу. Подробности уточним после заявки.",
        cards: [
          { eyebrow: "География", title: "Алматы и проекты по Казахстану", text: "Регион работы и выезд определяются на этапе расчёта.", buttonLabel: "", buttonHref: "/calculator" },
          { eyebrow: "Расчёт", title: "", text: "Знаете параметры объекта? Калькулятор сразу покажет ориентир по стоимости и сроку.", buttonLabel: "Открыть калькулятор", buttonHref: "/calculator" },
        ],
      },
    },
    {
      type: "ContactFormBlock",
      props: {
        id: "contacts-form",
        eyebrow: "Обратный звонок",
        title: "Не знаете параметры? Перезвоним",
        lead: "Оставьте имя и телефон. Если вы уже отправили заявку из калькулятора, укажите её номер в описании задачи.",
      },
    },
  ] as PageData["content"],
};

/** A new page: its header with the title the editor gave it. */
export function newPagePuckData(title: string): PageData {
  const heading = title.trim() || "Новая страница";
  return {
    root: { props: { pageTitle: `${heading} — Малая геодезия`, pageDescription: DEFAULT_PAGE_DESCRIPTION } },
    content: [{ type: "PageIntroBlock", props: { id: "intro", ...config.components.PageIntroBlock.defaultProps!, title: heading } }] as PageData["content"],
  };
}

/** The starting data of a page in the editor. */
export function startingPuckData(slug: string, title = ""): PageData {
  if (slug === "home") return initialPuckData;
  if (slug === "contacts") return contactsPuckData;
  return newPagePuckData(title || codePage(slug)?.title || "");
}
