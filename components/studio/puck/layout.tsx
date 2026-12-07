import type { ReactNode } from "react";

/**
 * Adaptive block settings (debug list item 17, owner decision: no free coordinates).
 *
 * Every Puck block gets an optional `layout` prop: background, width, and — separately for computer and phone —
 * top/bottom spacing, alignment and heading size, plus «hide on phone/computer». Everything defaults to "auto",
 * and an all-"auto" layout renders the block exactly as before (no wrapper), so saved pages do not change.
 * Styles: `.puck-layout` in puck.css; the phone breakpoint is the site's 760px.
 */

export type Space = "auto" | "0" | "s" | "m" | "l" | "xl";
export type Align = "auto" | "left" | "center";
export type HeadingSize = "auto" | "s" | "l";

export type ScreenLayout = {
  paddingTop: Space;
  paddingBottom: Space;
  align: Align;
  heading: HeadingSize;
};

export type BlockLayout = {
  background: "auto" | "paper" | "muted" | "dark" | "soft";
  width: "auto" | "narrow" | "full";
  hide: "none" | "mobile" | "desktop";
  desktop: ScreenLayout;
  mobile: ScreenLayout;
};

const AUTO_SCREEN: ScreenLayout = { paddingTop: "auto", paddingBottom: "auto", align: "auto", heading: "auto" };

export const DEFAULT_LAYOUT: BlockLayout = {
  background: "auto",
  width: "auto",
  hide: "none",
  desktop: { ...AUTO_SCREEN },
  mobile: { ...AUTO_SCREEN },
};

const spaceOptions = [
  { label: "Как в дизайне", value: "auto" },
  { label: "Нет", value: "0" },
  { label: "S — 16 px", value: "s" },
  { label: "M — 40 px", value: "m" },
  { label: "L — 72 px", value: "l" },
  { label: "XL — 120 px", value: "xl" },
] satisfies Array<{ label: string; value: Space }>;

function screenFields(label: string) {
  return {
    type: "object" as const,
    label,
    objectFields: {
      paddingTop: { type: "select" as const, label: "Отступ сверху", options: spaceOptions },
      paddingBottom: { type: "select" as const, label: "Отступ снизу", options: spaceOptions },
      align: {
        type: "radio" as const,
        label: "Выравнивание",
        options: [{ label: "Авто", value: "auto" }, { label: "Слева", value: "left" }, { label: "По центру", value: "center" }] satisfies Array<{ label: string; value: Align }>,
      },
      heading: {
        type: "radio" as const,
        label: "Размер заголовка",
        options: [{ label: "Авто", value: "auto" }, { label: "Меньше", value: "s" }, { label: "Крупнее", value: "l" }] satisfies Array<{ label: string; value: HeadingSize }>,
      },
    },
  };
}

export const layoutField = {
  type: "object" as const,
  label: "Оформление блока",
  objectFields: {
    background: {
      type: "select" as const,
      label: "Фон",
      options: [
        { label: "Как в дизайне", value: "auto" },
        { label: "Светлый", value: "paper" },
        { label: "Серый", value: "muted" },
        { label: "Тёмный", value: "dark" },
        { label: "Мягкий акцент", value: "soft" },
      ] satisfies Array<{ label: string; value: BlockLayout["background"] }>,
    },
    width: {
      type: "radio" as const,
      label: "Ширина содержимого",
      options: [{ label: "Авто", value: "auto" }, { label: "Узкая", value: "narrow" }, { label: "Во всю ширину", value: "full" }] satisfies Array<{ label: string; value: BlockLayout["width"] }>,
    },
    hide: {
      type: "radio" as const,
      label: "Показывать",
      options: [{ label: "Везде", value: "none" }, { label: "Скрыть на телефоне", value: "mobile" }, { label: "Скрыть на компьютере", value: "desktop" }] satisfies Array<{ label: string; value: BlockLayout["hide"] }>,
    },
    desktop: screenFields("Компьютер и планшет"),
    mobile: screenFields("Телефон (до 760 px)"),
  },
};

/** Data attributes for `.puck-layout`; empty when the layout is missing or all "auto". */
export function layoutAttributes(layout: Partial<BlockLayout> | undefined): Record<string, string> {
  if (!layout) return {};
  const attributes: Record<string, string> = {};
  const set = (name: string, value: string | undefined, neutral: string) => {
    if (value && value !== neutral) attributes["data-" + name] = value;
  };
  set("bg", layout.background, "auto");
  set("w", layout.width, "auto");
  set("hide", layout.hide, "none");
  for (const [screen, suffix] of [["desktop", "d"], ["mobile", "m"]] as const) {
    const values = layout[screen];
    set("pt-" + suffix, values?.paddingTop, "auto");
    set("pb-" + suffix, values?.paddingBottom, "auto");
    set("align-" + suffix, values?.align, "auto");
    set("h-" + suffix, values?.heading, "auto");
  }
  return attributes;
}

export function LayoutBox({ layout, editing, children }: { layout: Partial<BlockLayout> | undefined; editing?: boolean; children: ReactNode }) {
  const attributes = layoutAttributes(layout);
  if (!Object.keys(attributes).length) return <>{children}</>;
  // On the editor canvas a hidden block is shown faded instead of disappearing (puck.css).
  if (editing && attributes["data-hide"]) attributes["data-editing"] = "";
  return <div className="puck-layout" {...attributes}>{children}</div>;
}
