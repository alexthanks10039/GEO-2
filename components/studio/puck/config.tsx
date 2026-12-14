import type { Config, Data, Fields, Slot } from "@puckeditor/core";
import Image from "next/image";
import Link from "next/link";
import type { ComponentProps } from "react";
import { ArrowRight, Boxes, Crosshair, Database, Ruler, ScanLine } from "lucide-react";
import { Hero } from "@/components/hero";
import { HERO_META_DEFAULT, type HeroMetaItem, type HeroVisual } from "@/components/hero-settings";
import type { TerrainViewMode } from "@/components/geo-scan-scene";
import { GeospatialIndex } from "@/components/geospatial-index";
import { defaultGeoRecords, type GeoRecord } from "@/lib/geo-records";
import { ServiceCard } from "@/components/service-card";
import { cases as seedCases, services as seedServices, technologies as seedTechnologies, type Case, type Service } from "@/lib/data";
import { ColorFieldInput, LinkFieldInput, MediaFieldInput, MobileModeFieldInput } from "@/components/studio/puck/fields-lazy";
import { freeElements, type FreeElementProps } from "@/components/studio/puck/free-elements";
import { FREE_ELEMENT_TYPES, colorCss, sectionStyle, type MobileMode } from "@/components/studio/puck/free-layout";
import { FreeSectionEffects } from "@/components/studio/puck/free-section-effects";
import { ContactForm } from "@/components/contact-form";
import { safeHref } from "@/components/studio/puck/links";
import { SmartLink } from "@/components/studio/puck/smart-link";
import { CardTools } from "@/components/studio/puck/card-tools";
import { DEFAULT_LAYOUT, LayoutBox, layoutField, type BlockLayout } from "@/components/studio/puck/layout";

/**
 * Puck configuration for the CMS-managed homepage.
 *
 * Compatibility: component type names and their existing props are part of the stored
 * JSON in `cms_content.published_data` — never rename or remove them; add new props with
 * defaults instead.
 *
 * Data: catalog blocks read published CMS content from Puck `metadata`
 * ({ services, cases }) passed by app/page.tsx and the editor; seed data is only a fallback.
 * Inline editing: text fields marked `contentEditable` are edited directly on the canvas, so
 * their values must be rendered as children only (never in attributes, keys or string math).
 */

export type PuckSiteMetadata = {
  services?: Service[];
  cases?: Case[];
};

type LinkProps = { label: string; href: string };

type BlockProps = FreeElementProps & {
  HeroBlock: {
    eyebrow: string;
    title: string;
    accentTitle: string;
    lead: string;
    primaryLabel: string;
    primaryHref: string;
    secondaryLabel: string;
    secondaryHref: string;
    // Added 2026-12-06; pages saved before have none of them and look as before (the Hero's own defaults).
    metaItems?: HeroMetaItem[];
    visual?: HeroVisual;
    sceneMode?: TerrainViewMode;
    sceneLabel?: string;
    sceneCoordinates?: string;
  };
  SectionBlock: {
    eyebrow: string;
    title: string;
    theme: "light" | "dark" | "accent";
    content?: Slot;
  };
  HeadingBlock: {
    eyebrow: string;
    title: string;
    align: "left" | "center";
  };
  TextBlock: {
    text: string;
  };
  ButtonBlock: {
    label: string;
    href: string;
    style: "dark" | "light" | "ghost";
  };
  ScenarioGridBlock: {
    eyebrow: string;
    title: string;
    link: LinkProps;
    items: Array<{ title: string; text: string; href: string }>;
  };
  PipelineBlock: {
    title: string;
    items: Array<{ title: string; text: string }>;
  };
  ServiceGridBlock: {
    title: string;
    limit: number;
    // Added 2026-12-02; older saved pages lack them, so render treats them as optional.
    eyebrow?: string;
    linkLabel?: string;
    linkHref?: string;
    picks?: Array<{ slug: string }>;
  };
  TechGridBlock: {
    eyebrow: string;
    title: string;
    items: Array<{ name: string; short: string }>;
  };
  CaseGridBlock: {
    title: string;
    limit: number;
    eyebrow?: string;
    linkLabel?: string;
    linkHref?: string;
    picks?: Array<{ slug: string }>;
  };
  GeoIndexBlock: {
    title: string;
    description: string;
    eyebrow?: string;
    records?: GeoRecord[];
    primaryLabel?: string;
    primaryHref?: string;
    secondaryLabel?: string;
    secondaryHref?: string;
  };
  ImageBlock: {
    src: string;
    alt: string;
    caption: string;
    ratio: "16/9" | "4/3" | "1/1" | "auto";
  };
  ContactFormBlock: {
    eyebrow: string;
    title: string;
    lead: string;
  };
  CtaBlock: {
    eyebrow: string;
    title: string;
    label: string;
    href: string;
  };
  SpacerBlock: {
    height: number;
  };
  /** The top of an inner page (debug list 10): the page's only H1, a lead and info cards with an optional button. */
  PageIntroBlock: {
    eyebrow: string;
    title: string;
    lead: string;
    cards: Array<{ eyebrow: string; title: string; text: string; buttonLabel: string; buttonHref: string }>;
  };
  // Free layout (debug list 6): a section whose elements move freely and keep a position per screen.
  FreeSectionBlock: {
    height: number;
    heightTablet: number;
    heightMobile: number;
    /** A palette colour (`token:paper`) or HEX; `backgroundDark` — its own colour in the dark theme (empty — the same). */
    background: string;
    backgroundDark?: string;
    /** Phone layout: «auto» — flow in the reading order (default), «manual» — the elements' own phone boxes. */
    mobileMode?: MobileMode;
    content?: Slot;
  };
};

/** Every block also takes the optional adaptive `layout` (debug list 17, components/studio/puck/layout.tsx). */
export type PuckSiteComponents = { [Name in keyof BlockProps]: BlockProps[Name] & { layout?: BlockLayout } };

export type PuckSiteRootProps = {
  pageTitle: string;
  pageDescription: string;
};

export const DEFAULT_PAGE_TITLE = "Малая геодезия";
export const DEFAULT_PAGE_DESCRIPTION = "Геодезия, 3D и пространственные данные для строительства и проектирования.";

const linkField = (label: string) => ({
  type: "custom" as const,
  label,
  render: (props: ComponentProps<typeof LinkFieldInput>) => <LinkFieldInput {...props} />,
});

function catalog(metadata: PuckSiteMetadata | undefined) {
  return {
    services: metadata?.services?.length ? metadata.services : seedServices,
    cases: metadata?.cases?.length ? metadata.cases : seedCases,
  };
}

/** Editor-picked items in the editor's order; without picks — the first `limit` items of the catalog. */
function pick<T extends { slug: string }>(list: T[], picks: Array<{ slug: string }> | undefined, limit: number): T[] {
  // Each record once, in the first position it was picked: a repeated pick never shows a duplicate card.
  const slugs = Array.from(new Set((picks ?? []).map((item) => item.slug).filter(Boolean)));
  const chosen = slugs.map((slug) => list.find((entry) => entry.slug === slug)).filter((entry): entry is T => Boolean(entry));
  return chosen.length ? chosen : list.slice(0, Math.max(1, limit));
}

const count = (value: number) => String(value).padStart(2, "0");

/** «Какие показать»: CMS items to choose and order; the options come from Puck metadata (resolveFields). */
function picksField(label: string, options: Array<{ slug: string; title: string }>) {
  return {
    type: "array" as const,
    label,
    arrayFields: {
      slug: {
        type: "select" as const,
        label: "Запись",
        options: [{ label: "— выберите —", value: "" }, ...options.map((item) => ({ label: item.title, value: item.slug }))],
      },
    },
    // A new row starts empty: pre-filling the first record made «+» add the same record again and again.
    defaultItemProps: { slug: "" },
    getItemSummary: (item: { slug: string }, index?: number) => {
      const title = options.find((option) => option.slug === item.slug)?.title;
      return title ? `${(index ?? 0) + 1}. ${title}` : "Выберите запись";
    },
    max: 24,
  };
}

/** «Сколько показать» only matters without hand-picked records: hidden while any record is picked. */
function limitField(picks: Array<{ slug: string }> | undefined, max: number) {
  return {
    type: "number" as const,
    label: "Сколько показать, если не выбраны вручную",
    min: 1,
    max,
    visible: !(picks ?? []).some((item) => item.slug),
  };
}

const config: Config<PuckSiteComponents, PuckSiteRootProps> = {
  root: {
    fields: {
      pageTitle: { type: "text", label: "SEO: заголовок страницы (title)" },
      pageDescription: { type: "textarea", label: "SEO: описание (до 160 символов)" },
    },
    defaultProps: {
      pageTitle: DEFAULT_PAGE_TITLE,
      pageDescription: DEFAULT_PAGE_DESCRIPTION,
    },
    render: ({ children }) => <div className="puck-page">{children}</div>,
  },
  categories: {
    hero: { title: "Первый экран", components: ["HeroBlock"] },
    content: {
      title: "Секции главной",
      components: ["ScenarioGridBlock", "PipelineBlock", "ServiceGridBlock", "GeoIndexBlock", "TechGridBlock", "CaseGridBlock", "ContactFormBlock", "CtaBlock"],
    },
    layout: { title: "Структура и текст", components: ["PageIntroBlock", "SectionBlock", "HeadingBlock", "TextBlock", "ImageBlock", "SpacerBlock"] },
    actions: { title: "Действия", components: ["ButtonBlock"] },
    free: { title: "Свободная раскладка", components: ["FreeSectionBlock"] },
    elements: { title: "Элементы свободной секции", components: FREE_ELEMENT_TYPES },
  },
  components: {
    HeroBlock: {
      label: "Hero — первый экран",
      fields: {
        eyebrow: { type: "text", label: "Надзаголовок", contentEditable: true },
        title: { type: "text", label: "Заголовок", contentEditable: true },
        accentTitle: { type: "text", label: "Акцентная строка", contentEditable: true },
        lead: { type: "textarea", label: "Описание", contentEditable: true },
        primaryLabel: { type: "text", label: "Основная кнопка: текст", contentEditable: true },
        primaryHref: linkField("Основная кнопка: ссылка"),
        secondaryLabel: { type: "text", label: "Вторичная кнопка: текст (пусто — скрыть)", contentEditable: true },
        secondaryHref: linkField("Вторичная кнопка: ссылка"),
        metaItems: {
          type: "array",
          label: "Ключевые характеристики (под кнопками, до 4; пусто — скрыть)",
          arrayFields: { title: { type: "text", label: "Заголовок" }, text: { type: "text", label: "Пояснение" } },
          defaultItemProps: { title: "Новая характеристика", text: "Коротко о ней" },
          getItemSummary: (item) => item.title || "Характеристика",
          max: 4,
        },
        visual: {
          type: "radio",
          label: "Справа",
          options: [
            { label: "3D-рельеф", value: "terrain" },
            { label: "Ничего — текст на всю ширину", value: "none" },
          ],
        },
        sceneMode: {
          type: "select",
          label: "3D-рельеф: режим при открытии",
          options: [
            { label: "Рельеф и облако точек (HYBRID)", value: "hybrid" },
            { label: "Рельеф (SURFACE)", value: "surface" },
            { label: "Облако точек (POINTS)", value: "cloud" },
          ],
        },
        sceneLabel: { type: "text", label: "3D-рельеф: подпись региона (вверху)" },
        sceneCoordinates: { type: "text", label: "3D-рельеф: координаты (внизу слева)" },
      },
      defaultProps: {
        eyebrow: "GEOSPATIAL / ENGINEERING / 2026",
        title: "Точная геодезия",
        accentTitle: "для реальных задач.",
        lead: "Съёмка, 3D, LiDAR, GNSS и готовые данные для строительства, проектирования и контроля.",
        primaryLabel: "Рассчитать стоимость",
        primaryHref: "/calculator",
        secondaryLabel: "Все услуги",
        secondaryHref: "/services",
        metaItems: HERO_META_DEFAULT.map((item) => ({ ...item })),
        visual: "terrain",
        sceneMode: "hybrid",
        sceneLabel: "TIAN SHAN / ALMATY REGION",
        sceneCoordinates: "43.10° N / 77.00° E",
      },
      // The 3D settings mean nothing without the 3D terrain.
      resolveFields: (data, { fields }) => {
        const terrain = data.props.visual !== "none";
        return {
          ...fields,
          sceneMode: { ...fields.sceneMode, visible: terrain },
          sceneLabel: { ...fields.sceneLabel, visible: terrain },
          sceneCoordinates: { ...fields.sceneCoordinates, visible: terrain },
        } as Fields<PuckSiteComponents["HeroBlock"]>;
      },
      // Pass only the data props: `puck` holds functions, which a server render cannot hand to the client Hero.
      render: ({ eyebrow, title, accentTitle, lead, primaryLabel, primaryHref, secondaryLabel, secondaryHref, metaItems, visual, sceneMode, sceneLabel, sceneCoordinates }) => (
        <Hero
          eyebrow={eyebrow} title={title} accentTitle={accentTitle} lead={lead}
          primaryLabel={primaryLabel} primaryHref={safeHref(primaryHref, "/calculator")}
          secondaryLabel={secondaryLabel} secondaryHref={safeHref(secondaryHref, "/services")}
          metaItems={metaItems} visual={visual} sceneMode={sceneMode} sceneLabel={sceneLabel} sceneCoordinates={sceneCoordinates}
        />
      ),
    },

    SectionBlock: {
      label: "Секция-контейнер",
      fields: {
        eyebrow: { type: "text", label: "Надзаголовок", contentEditable: true },
        title: { type: "text", label: "Заголовок", contentEditable: true },
        theme: {
          type: "radio",
          label: "Оформление",
          options: [
            { label: "Светлая", value: "light" },
            { label: "Тёмная", value: "dark" },
            { label: "Акцент", value: "accent" },
          ],
        },
        content: { type: "slot", label: "Содержимое", disallow: ["HeroBlock", "SectionBlock"] },
      },
      defaultProps: { eyebrow: "РАЗДЕЛ", title: "Новый раздел", theme: "light" },
      render: ({ eyebrow, title, theme, content: Content }) => (
        <section className={"section" + (theme === "dark" ? " section-dark" : theme === "accent" ? " section-accent" : "")}>
          <div className="section-heading">
            <div>
              <p className="eyebrow">{eyebrow}</p>
              <h2>{title}</h2>
            </div>
          </div>
          {Content ? <Content className="puck-section-slot" /> : null}
        </section>
      ),
    },

    HeadingBlock: {
      label: "Заголовок",
      fields: {
        eyebrow: { type: "text", label: "Надзаголовок", contentEditable: true },
        title: { type: "text", label: "Заголовок", contentEditable: true },
        align: { type: "radio", label: "Выравнивание", options: [{ label: "Слева", value: "left" }, { label: "По центру", value: "center" }] },
      },
      defaultProps: { eyebrow: "БЛОК", title: "Редактируемый заголовок", align: "left" },
      render: ({ eyebrow, title, align }) => (
        <div className="puck-heading-block" style={{ textAlign: align }}>
          <p className="eyebrow">{eyebrow}</p>
          <h2>{title}</h2>
        </div>
      ),
    },

    TextBlock: {
      label: "Текст",
      fields: { text: { type: "textarea", label: "Текст", contentEditable: true } },
      defaultProps: { text: "Добавьте описание блока." },
      render: ({ text }) => <p className="puck-text-block">{text}</p>,
    },

    ButtonBlock: {
      label: "Кнопка",
      fields: {
        label: { type: "text", label: "Текст", contentEditable: true },
        href: linkField("Ссылка"),
        style: { type: "radio", label: "Стиль", options: [{ label: "Тёмная", value: "dark" }, { label: "Светлая", value: "light" }, { label: "Контур", value: "ghost" }] },
      },
      defaultProps: { label: "Открыть", href: "/calculator", style: "dark" },
      render: ({ label, href, style }) => (
        <SmartLink className={"button button-" + style} href={href}>{label} <ArrowRight size={17} /></SmartLink>
      ),
    },

    ScenarioGridBlock: {
      label: "Сценарии «Под задачу»",
      fields: {
        eyebrow: { type: "text", label: "Надзаголовок", contentEditable: true },
        title: { type: "text", label: "Заголовок", contentEditable: true },
        link: { type: "object", label: "Ссылка в заголовке", objectFields: { label: { type: "text", label: "Текст" }, href: linkField("Ссылка") } },
        items: {
          type: "array",
          label: "Сценарии",
          arrayFields: { title: { type: "text", label: "Название" }, text: { type: "textarea", label: "Описание" }, href: linkField("Ссылка") },
          defaultItemProps: { title: "Новый сценарий", text: "Опишите задачу клиента", href: "/calculator" },
          getItemSummary: (item) => item.title || "Сценарий",
          max: 8,
        },
      },
      defaultProps: {
        eyebrow: "Под задачу",
        title: "Не знаете, какая геодезия нужна?",
        link: { label: "Открыть калькулятор", href: "/calculator" },
        items: [
          { title: "Построить дом", text: "Топография + высоты + данные для проекта", href: "/calculator" },
          { title: "Подготовить участок", text: "Рельеф, существующие объекты и данные для проекта", href: "/calculator" },
          { title: "Получить 3D", text: "Фотограмметрия, point cloud или лазерное сканирование", href: "/calculator" },
          { title: "Посчитать объём", text: "Карьер, котлован, насыпь или стройплощадка", href: "/calculator" },
        ],
      },
      render: ({ eyebrow, title, link, items, puck }) => (
        <section className="section">
          <div className="section-heading">
            <div><p className="eyebrow">{eyebrow}</p><h2>{title}</h2></div>
            {link?.label ? <SmartLink className="text-link" href={link.href}>{link.label} <ArrowRight size={16} /></SmartLink> : null}
          </div>
          <div className="scenario-grid" data-pk-cards={puck.isEditing ? "items" : undefined}>
            {items.map((item, index) => {
              const inside = (
                <>
                  <span className="scenario-index">{String(index + 1).padStart(2, "0")}</span>
                  <div><h3>{item.title}</h3><p>{item.text}</p></div>
                  <ArrowRight size={19} />
                </>
              );
              // On the canvas a card is not a link (it holds the reorder buttons).
              return puck.isEditing ? (
                <div className="scenario-card" data-pk-card={index} key={index}>{inside}<CardTools index={index} count={items.length} /></div>
              ) : (
                <SmartLink className="scenario-card" href={item.href} key={index}>{inside}</SmartLink>
              );
            })}
          </div>
        </section>
      ),
    },

    PipelineBlock: {
      label: "Pipeline — этапы работы",
      fields: {
        title: { type: "text", label: "Заголовок", contentEditable: true },
        items: {
          type: "array",
          label: "Этапы",
          arrayFields: { title: { type: "text", label: "Название" }, text: { type: "textarea", label: "Описание" } },
          defaultItemProps: { title: "Этап", text: "Описание этапа" },
          getItemSummary: (item) => item.title || "Этап",
          min: 1,
          max: 12,
        },
      },
      defaultProps: {
        title: "От поля до готовых данных",
        items: [
          { title: "Задача", text: "Фиксируем объект и нужный результат." },
          { title: "Съёмка", text: "GNSS, RTK, тахеометр, БПЛА или LiDAR." },
          { title: "Обработка", text: "Собираем цифровую модель и проверяем качество." },
          { title: "Результат", text: "DWG, PDF, GeoTIFF, LAS/LAZ, E57, 3D." },
        ],
      },
      render: ({ title, items, puck }) => {
        const icons = [Crosshair, ScanLine, Boxes, Database];
        return (
          <section className="section section-dark">
            <div className="section-heading">
              <div><p className="eyebrow">PIPELINE / 01—{String(items.length).padStart(2, "0")}</p><h2>{title}</h2></div>
            </div>
            <div className="pipeline" data-pk-cards={puck.isEditing ? "items" : undefined}>
              {items.map((item, index) => {
                const Icon = icons[index % icons.length];
                return (
                  <div className="pipeline-item" key={index} data-pk-card={puck.isEditing ? index : undefined}>
                    <span>{String(index + 1).padStart(2, "0")}</span>
                    <Icon size={27} />
                    <h3>{item.title}</h3>
                    <p>{item.text}</p>
                    {puck.isEditing ? <CardTools index={index} count={items.length} /> : null}
                  </div>
                );
              })}
            </div>
          </section>
        );
      },
    },

    ServiceGridBlock: {
      label: "Услуги — из CMS",
      fields: {
        eyebrow: { type: "text", label: "Надзаголовок (число добавится само)", contentEditable: true },
        title: { type: "text", label: "Заголовок", contentEditable: true },
        linkLabel: { type: "text", label: "Ссылка справа: текст (пусто — скрыть)", contentEditable: true },
        linkHref: linkField("Ссылка справа: адрес"),
        limit: { type: "number", label: "Сколько показать, если не выбраны вручную", min: 1, max: 24 },
        picks: picksField("Какие услуги и в каком порядке", []),
      },
      resolveFields: (data, { fields, metadata }) =>
        ({
          ...fields,
          limit: limitField(data.props.picks, 24),
          picks: picksField("Какие услуги и в каком порядке", catalog(metadata as PuckSiteMetadata).services.map((item) => ({ slug: item.slug, title: item.name }))),
        }) as Fields<PuckSiteComponents["ServiceGridBlock"]>,
      defaultProps: { eyebrow: "Услуги", title: "Геодезические работы под конкретный результат", linkLabel: "Все услуги", linkHref: "/services", limit: 6, picks: [] },
      render: ({ eyebrow, title, linkLabel, linkHref, limit, picks, puck }) => {
        const shown = pick(catalog(puck.metadata as PuckSiteMetadata).services, picks, limit);
        const link = linkLabel ?? "Все услуги";
        return (
          <section className="section">
            <div className="section-heading">
              <div><p className="eyebrow">{eyebrow ?? "Услуги"} / {count(shown.length)}</p><h2>{title}</h2></div>
              {link ? <SmartLink className="text-link" href={safeHref(linkHref, "/services")}>{link} <ArrowRight size={16} /></SmartLink> : null}
            </div>
            <div className="service-grid">
              {shown.map((service) => <ServiceCard service={service} key={service.slug} />)}
            </div>
          </section>
        );
      },
    },

    TechGridBlock: {
      label: "Технологии",
      fields: {
        eyebrow: { type: "text", label: "Надзаголовок", contentEditable: true },
        title: { type: "text", label: "Заголовок", contentEditable: true },
        items: {
          type: "array",
          label: "Технологии",
          arrayFields: { name: { type: "text", label: "Название" }, short: { type: "textarea", label: "Описание" } },
          defaultItemProps: { name: "Технология", short: "Коротко о методе" },
          getItemSummary: (item) => item.name || "Технология",
          max: 8,
        },
      },
      defaultProps: {
        eyebrow: "Технологии / Toolkit",
        title: "Данные начинаются с правильного метода",
        items: seedTechnologies.map((item) => ({ ...item })),
      },
      render: ({ eyebrow, title, items, puck }) => (
        <section className="section">
          <div className="section-heading"><div><p className="eyebrow">{eyebrow}</p><h2>{title}</h2></div></div>
          <div className="tech-grid" data-pk-cards={puck.isEditing ? "items" : undefined}>
            {items.map((item, index) => (
              <div className="tech-card" key={index} data-pk-card={puck.isEditing ? index : undefined}>
                <Ruler size={19} /><div><h3>{item.name}</h3><p>{item.short}</p></div>
                {puck.isEditing ? <CardTools index={index} count={items.length} /> : null}
              </div>
            ))}
          </div>
        </section>
      ),
    },

    CaseGridBlock: {
      label: "Кейсы — из CMS",
      fields: {
        eyebrow: { type: "text", label: "Надзаголовок (число добавится само)", contentEditable: true },
        title: { type: "text", label: "Заголовок", contentEditable: true },
        linkLabel: { type: "text", label: "Ссылка справа: текст (пусто — скрыть)", contentEditable: true },
        linkHref: linkField("Ссылка справа: адрес"),
        limit: { type: "number", label: "Сколько показать, если не выбраны вручную", min: 1, max: 12 },
        picks: picksField("Какие кейсы и в каком порядке", []),
      },
      resolveFields: (data, { fields, metadata }) =>
        ({ ...fields, limit: limitField(data.props.picks, 12), picks: picksField("Какие кейсы и в каком порядке", catalog(metadata as PuckSiteMetadata).cases) }) as Fields<PuckSiteComponents["CaseGridBlock"]>,
      defaultProps: { eyebrow: "Кейсы", title: "Задача → метод → данные → результат", linkLabel: "Все кейсы", linkHref: "/cases", limit: 3, picks: [] },
      render: ({ eyebrow, title, linkLabel, linkHref, limit, picks, puck }) => {
        const shown = pick(catalog(puck.metadata as PuckSiteMetadata).cases, picks, limit);
        const link = linkLabel ?? "Все кейсы";
        return (
          <section className="section">
            <div className="section-heading">
              <div><p className="eyebrow">{eyebrow ?? "Кейсы"} / {count(shown.length)}</p><h2>{title}</h2></div>
              {link ? <SmartLink className="text-link" href={safeHref(linkHref, "/cases")}>{link} <ArrowRight size={16} /></SmartLink> : null}
            </div>
            <div className="case-grid">
              {shown.map((item) => (
                <Link className="case-card" href={"/cases/" + item.slug} key={item.slug}>
                  <div className={"case-art case-" + item.slug}><span>{item.category}</span><strong>{item.title}</strong></div>
                  <div className="case-meta"><span>{item.location}</span><span>{item.area}</span><span>{item.technology}</span></div>
                </Link>
              ))}
            </div>
          </section>
        );
      },
    },

    GeoIndexBlock: {
      label: "Geospatial Index (интерактив)",
      fields: {
        eyebrow: { type: "text", label: "Надзаголовок", contentEditable: true },
        title: { type: "text", label: "Заголовок", contentEditable: true },
        description: { type: "textarea", label: "Описание", contentEditable: true },
        records: {
          type: "array",
          label: "Наборы данных (список и точка на модели)",
          arrayFields: {
            id: { type: "text", label: "Код (A-17)" },
            name: { type: "text", label: "Название" },
            type: { type: "text", label: "Метод (TOPO, UAV, LIDAR, GNSS…)" },
            points: { type: "text", label: "Точек (1.24M)" },
            coverage: { type: "text", label: "Покрытие (96%)" },
            coordinates: { type: "text", label: "Координаты" },
            elevation: { type: "text", label: "Высота (+842.12 m)" },
            note: { type: "textarea", label: "Что в наборе" },
          },
          defaultItemProps: { id: "N-01", name: "Новый участок", type: "TOPO", points: "500K", coverage: "95%", coordinates: "43.2382° N / 76.9456° E", elevation: "+800.00 m", note: "Опишите данные" },
          getItemSummary: (item) => (item.id ? item.id + " · " : "") + (item.name || "Набор данных"),
          min: 1,
          max: 8,
        },
        primaryLabel: { type: "text", label: "Кнопка: текст", contentEditable: true },
        primaryHref: linkField("Кнопка: ссылка"),
        secondaryLabel: { type: "text", label: "Вторая ссылка: текст (пусто — скрыть)", contentEditable: true },
        secondaryHref: linkField("Вторая ссылка: адрес"),
      },
      defaultProps: {
        eyebrow: "GEOSPATIAL DATA / INDEX",
        title: "Участок читается как массив пространственных данных.",
        description: "Переключайте слои рельефа, просматривайте наборы данных и выбирайте объект.",
        records: defaultGeoRecords.map((item) => ({ ...item })),
        primaryLabel: "Рассчитать по объекту",
        primaryHref: "/calculator",
        secondaryLabel: "Как читаются геоданные",
        secondaryHref: "/knowledge",
      },
      render: ({ eyebrow, title, description, records, primaryLabel, primaryHref, secondaryLabel, secondaryHref, puck }) => (
        <div className="section puck-geo-index-wrap">
          <GeospatialIndex
            eyebrow={eyebrow}
            title={title}
            lead={description}
            records={records}
            primaryLabel={primaryLabel}
            primaryHref={primaryHref}
            secondaryLabel={secondaryLabel}
            secondaryHref={secondaryHref}
            editing={puck.isEditing}
          />
        </div>
      ),
    },

    ImageBlock: {
      label: "Изображение",
      fields: {
        src: { type: "custom", label: "Файл", render: (props) => <MediaFieldInput {...props} /> },
        alt: { type: "text", label: "Alt-текст (для доступности и SEO)" },
        caption: { type: "text", label: "Подпись", contentEditable: true },
        ratio: { type: "select", label: "Пропорции", options: [{ label: "16:9", value: "16/9" }, { label: "4:3", value: "4/3" }, { label: "1:1", value: "1/1" }, { label: "Как у файла", value: "auto" }] },
      },
      defaultProps: { src: "", alt: "", caption: "", ratio: "16/9" },
      render: ({ src, alt, caption, ratio }) => {
        const url = /^https?:\/\//i.test(src) || src.startsWith("/") ? src : "";
        return (
          <figure className="section puck-image-block">
            {url ? (
              // unoptimized: arbitrary CMS/Blob hosts are not in a remotePatterns allowlist yet (ROADMAP PERF-2)
              <Image src={url} alt={alt} width={1600} height={900} unoptimized style={{ width: "100%", height: "auto", aspectRatio: ratio === "auto" ? undefined : ratio, objectFit: "cover" }} />
            ) : (
              <div className="puck-image-empty">Выберите изображение в панели справа</div>
            )}
            {caption ? <figcaption>{caption}</figcaption> : null}
          </figure>
        );
      },
    },

    ContactFormBlock: {
      label: "Форма обратной связи",
      fields: {
        eyebrow: { type: "text", label: "Надзаголовок", contentEditable: true },
        title: { type: "text", label: "Заголовок", contentEditable: true },
        lead: { type: "textarea", label: "Описание", contentEditable: true },
      },
      defaultProps: {
        eyebrow: "Обратная связь",
        title: "Опишите задачу — перезвоним",
        lead: "Оставьте имя и телефон. Специалист уточнит объект и предложит метод съёмки и сроки.",
      },
      // Fields: имя, телефон, задача, согласие на обработку ПД → POST /api/contact → Telegram.
      render: ({ eyebrow, title, lead }) => <ContactForm eyebrow={eyebrow} title={title} lead={lead} />,
    },

    CtaBlock: {
      label: "CTA — призыв к действию",
      fields: {
        eyebrow: { type: "text", label: "Надзаголовок", contentEditable: true },
        title: { type: "text", label: "Заголовок", contentEditable: true },
        label: { type: "text", label: "Текст кнопки", contentEditable: true },
        href: linkField("Ссылка кнопки"),
      },
      defaultProps: { eyebrow: "Следующий шаг", title: "Опишите задачу. Остальное соберём в расчёт.", label: "Рассчитать", href: "/calculator" },
      render: ({ eyebrow, title, label, href }) => (
        <section className="section section-accent puck-cta">
          <div><p className="eyebrow">{eyebrow}</p><h2>{title}</h2></div>
          <SmartLink className="button button-dark" href={href}>{label} <ArrowRight size={18} /></SmartLink>
        </section>
      ),
    },

    FreeSectionBlock: {
      label: "Свободная секция",
      fields: {
        height: { type: "number", label: "Высота на компьютере, px (при ширине 1440)", min: 80, max: 4000 },
        heightTablet: { type: "number", label: "Высота на планшете, px (0 — авто: как компьютер, пропорционально)", min: 0, max: 4000 },
        mobileMode: { type: "custom", label: "Телефон", render: (props) => <MobileModeFieldInput {...props} /> },
        heightMobile: { type: "number", label: "Высота на телефоне, px (только при ручной раскладке)", min: 0, max: 6000 },
        background: { type: "custom", label: "Фон секции", render: (props) => <ColorFieldInput {...props} /> },
        backgroundDark: { type: "custom", label: "Фон секции в тёмной теме", render: (props) => <ColorFieldInput {...props} theme="dark" optional /> },
        content: { type: "slot", label: "Элементы", allow: FREE_ELEMENT_TYPES },
      },
      defaultProps: { height: 480, heightTablet: 0, heightMobile: 0, background: "token:paper", backgroundDark: "", mobileMode: "auto" },
      render: ({ height, heightTablet, heightMobile, background, backgroundDark, mobileMode, content: Content, puck }) => (
        <section
          className="pk-free"
          data-mobile={mobileMode === "manual" ? "manual" : "auto"}
          style={
            {
              ...sectionStyle(height, heightTablet, heightMobile),
              "--pk-bg": colorCss(background, "transparent"),
              ...(backgroundDark ? { "--pk-bg-dark": colorCss(backgroundDark, "transparent") } : {}),
            } as React.CSSProperties
          }
        >
          {Content ? <Content className="pk-free-slot" minEmptyHeight={120} /> : null}
          {puck.isEditing ? null : <FreeSectionEffects />}
        </section>
      ),
    },

    ...freeElements,

    PageIntroBlock: {
      label: "Шапка страницы (H1 и карточки)",
      fields: {
        eyebrow: { type: "text", label: "Надзаголовок", contentEditable: true },
        title: { type: "text", label: "Заголовок страницы (H1 — один на страницу)", contentEditable: true },
        lead: { type: "textarea", label: "Вводный текст", contentEditable: true },
        cards: {
          type: "array",
          label: "Карточки под заголовком",
          arrayFields: {
            eyebrow: { type: "text", label: "Надзаголовок" },
            title: { type: "text", label: "Заголовок (можно пусто)" },
            text: { type: "textarea", label: "Текст" },
            buttonLabel: { type: "text", label: "Кнопка: текст (пусто — без кнопки)" },
            buttonHref: linkField("Кнопка: ссылка"),
          },
          defaultItemProps: { eyebrow: "Раздел", title: "", text: "Коротко о главном", buttonLabel: "", buttonHref: "/calculator" },
          getItemSummary: (item) => item.title || item.eyebrow || "Карточка",
          max: 4,
        },
      },
      defaultProps: { eyebrow: "Раздел", title: "Новая страница", lead: "Коротко о том, что здесь найдёт посетитель.", cards: [] },
      render: ({ eyebrow, title, lead, cards, puck }) => (
        <section className="section page-content">
          <div className="page-title">
            {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
            <h1>{title}</h1>
            {lead ? <p>{lead}</p> : null}
          </div>
          {cards.length ? (
            <div className="detail-grid" data-pk-cards={puck.isEditing ? "cards" : undefined}>
              {cards.map((card, index) => (
                <div className="info-card" key={index} data-pk-card={puck.isEditing ? index : undefined}>
                  {card.eyebrow ? <p className="eyebrow">{card.eyebrow}</p> : null}
                  {card.title ? <h2>{card.title}</h2> : null}
                  {card.text ? <p>{card.text}</p> : null}
                  {card.buttonLabel ? (
                    puck.isEditing ? <span className="button button-dark">{card.buttonLabel}</span> : <SmartLink className="button button-dark" href={card.buttonHref}>{card.buttonLabel}</SmartLink>
                  ) : null}
                  {puck.isEditing ? <CardTools index={index} count={cards.length} /> : null}
                </div>
              ))}
            </div>
          ) : null}
        </section>
      ),
    },

    SpacerBlock: {
      label: "Отступ",
      fields: { height: { type: "number", label: "Высота, px", min: 0, max: 480 } },
      defaultProps: { height: 48 },
      render: ({ height }) => <div aria-hidden="true" style={{ height: Math.max(0, Math.min(480, height)) }} />,
    },
  },
};

/**
 * Adds the adaptive `layout` field to one block and wraps its render. All-"auto" layouts render no wrapper,
 * so pages saved before this field existed look exactly the same.
 */
function addLayout<Name extends keyof PuckSiteComponents>(name: Name) {
  const component = config.components[name];
  const render = component.render;
  component.fields = { ...component.fields, layout: layoutField } as typeof component.fields;
  component.defaultProps = { ...component.defaultProps, layout: DEFAULT_LAYOUT } as typeof component.defaultProps;
  component.render = ((props: Parameters<typeof render>[0]) => (
    <LayoutBox layout={props.layout} editing={props.puck.isEditing}>{render(props)}</LayoutBox>
  )) as typeof render;
}

const FREE_ELEMENTS = new Set<string>(FREE_ELEMENT_TYPES);
(Object.keys(config.components) as Array<keyof PuckSiteComponents>).filter((name) => !FREE_ELEMENTS.has(name)).forEach(addLayout);

/** Mirrors the code-rendered homepage, so the first publish from Puck loses no section. */
export const initialPuckData: Data<PuckSiteComponents, PuckSiteRootProps> = {
  content: [
    { type: "HeroBlock", props: { id: "hero-home", ...config.components.HeroBlock.defaultProps! } },
    { type: "ScenarioGridBlock", props: { id: "scenarios-home", ...config.components.ScenarioGridBlock.defaultProps! } },
    { type: "PipelineBlock", props: { id: "pipeline-home", ...config.components.PipelineBlock.defaultProps! } },
    { type: "ServiceGridBlock", props: { id: "services-home", ...config.components.ServiceGridBlock.defaultProps! } },
    { type: "GeoIndexBlock", props: { id: "geo-index-home", ...config.components.GeoIndexBlock.defaultProps! } },
    { type: "TechGridBlock", props: { id: "tech-home", ...config.components.TechGridBlock.defaultProps! } },
    { type: "CaseGridBlock", props: { id: "cases-home", ...config.components.CaseGridBlock.defaultProps! } },
    { type: "ContactFormBlock", props: { id: "contact-home", ...config.components.ContactFormBlock.defaultProps! } },
    { type: "CtaBlock", props: { id: "cta-home", ...config.components.CtaBlock.defaultProps! } },
  ] as Data<PuckSiteComponents, PuckSiteRootProps>["content"],
  root: { props: { pageTitle: DEFAULT_PAGE_TITLE, pageDescription: DEFAULT_PAGE_DESCRIPTION } },
};

export default config;
