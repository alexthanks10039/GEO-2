import type { ComponentConfig, PuckContext } from "@puckeditor/core";
import {
  ArrowRight,
  Boxes,
  Building2,
  Camera,
  CircleCheck,
  Clock,
  Compass,
  Crosshair,
  Database,
  FileText,
  Gauge,
  House,
  Layers,
  Mail,
  Map,
  MapPin,
  Mountain,
  Phone,
  Plane,
  Route,
  Ruler,
  Satellite,
  ScanLine,
  ShieldCheck,
  Star,
  Target,
  type LucideIcon,
} from "lucide-react";
import Image from "next/image";
import type { ComponentProps, CSSProperties, ReactNode } from "react";
import {
  AnimationFieldInput,
  ColorFieldInput,
  LinkFieldInput,
  MediaFieldInput,
  PositionFieldInput,
  ScreenFlagsFieldInput,
} from "@/components/studio/puck/fields-lazy";
import {
  FREE_ELEMENT_KIND,
  NO_ANIMATION,
  animationAttributes,
  colorCss,
  hiddenAttributes,
  lookStyle,
  positionStyle,
  textStyle,
  type ElementAnimation,
  type ElementLook,
  type FreeElementType,
  type FreePosition,
  type ScreenFlags,
  type TextStyle,
} from "@/components/studio/puck/free-layout";
import type { BlockLayout } from "@/components/studio/puck/layout";
import { SmartLink } from "@/components/studio/puck/smart-link";

/**
 * The element library of «Свободная секция» (debug list 6, stage 4): one place for every element — its props, fields,
 * defaults and render. A new element: add its kind to `FREE_ELEMENT_KIND` (free-layout.ts) and its entry here; the
 * palette, the section slot, the canvas tools and the checks pick it up.
 *
 * Every element shares: position per screen, lock, look (corners, border, shadow, opacity), appearing animation and
 * hiding per screen. Colours are the site palette (`token:ink`, they follow the theme) or HEX, with an optional own
 * colour for the dark theme. All new props are optional: elements saved before them look the same.
 */

type Common = {
  position?: FreePosition;
  locked?: boolean;
  look?: ElementLook;
  animation?: ElementAnimation;
  hidden?: ScreenFlags;
  /** Every block of the page may carry it (config.tsx); elements do not use it. */
  layout?: BlockLayout;
};
type Colours = { color: string; colorDark?: string };
type Words = Partial<TextStyle> & Colours & { text: string };

export const ICONS: Record<string, { label: string; icon: LucideIcon }> = {
  Ruler: { label: "Линейка", icon: Ruler },
  Crosshair: { label: "Прицел", icon: Crosshair },
  Target: { label: "Цель", icon: Target },
  ScanLine: { label: "Сканирование", icon: ScanLine },
  Boxes: { label: "3D-модель", icon: Boxes },
  Database: { label: "Данные", icon: Database },
  Layers: { label: "Слои", icon: Layers },
  MapPin: { label: "Точка на карте", icon: MapPin },
  Map: { label: "Карта", icon: Map },
  Route: { label: "Маршрут", icon: Route },
  Compass: { label: "Компас", icon: Compass },
  Mountain: { label: "Горы", icon: Mountain },
  Satellite: { label: "Спутник (GNSS)", icon: Satellite },
  Plane: { label: "Аэросъёмка", icon: Plane },
  Camera: { label: "Камера", icon: Camera },
  Building2: { label: "Здание", icon: Building2 },
  House: { label: "Дом", icon: House },
  Gauge: { label: "Скорость", icon: Gauge },
  Clock: { label: "Срок", icon: Clock },
  ShieldCheck: { label: "Гарантия", icon: ShieldCheck },
  CircleCheck: { label: "Готово", icon: CircleCheck },
  Star: { label: "Звезда", icon: Star },
  FileText: { label: "Документ", icon: FileText },
  Phone: { label: "Телефон", icon: Phone },
  Mail: { label: "Почта", icon: Mail },
  ArrowRight: { label: "Стрелка", icon: ArrowRight },
};

export type FreeElementProps = {
  ShapeElement: Common & { shape: "square" | "circle"; color: string; colorDark?: string };
  IconElement: Common & Colours & { icon: string; stroke?: number };
  ButtonElement: Common & { label: string; href: string; style: "dark" | "light" | "ghost" };
  TextElement: Common & Words;
  HeadingElement: Common & Words & { level?: "h1" | "h2" | "h3" };
  ImageElement: Common & { src: string; alt: string; fit?: "cover" | "contain" };
  VideoElement: Common & { src: string; title?: string; mode?: "background" | "player" };
  LineElement: Common & Colours;
};

// ---------- the frame every element is drawn in ----------

function Frame({
  type,
  props,
  dragRef,
  editing,
  className = "",
  style,
  attributes,
  children,
}: {
  type: FreeElementType;
  props: Common;
  dragRef: PuckContext["dragRef"];
  editing: boolean;
  className?: string;
  style?: Record<string, string>;
  attributes?: Record<string, string>;
  children?: ReactNode;
}) {
  const kind = FREE_ELEMENT_KIND[type];
  const motion = animationAttributes(props.animation, editing);
  return (
    <div
      ref={dragRef}
      className={`pk-el ${className}${motion.className}`}
      data-pk-el={kind}
      data-pk-square={kind === "shape" ? "" : undefined}
      data-pk-locked={props.locked ? "" : undefined}
      data-pk-editing={editing ? "" : undefined}
      {...hiddenAttributes(props.hidden)}
      {...motion.data}
      {...attributes}
      style={{ ...positionStyle(props.position, kind), ...lookStyle(props.look), ...motion.style, ...style } as CSSProperties}
    >
      {children}
      {editing && !props.locked ? <span className="pk-resize" data-pk-resize="" aria-hidden="true" /> : null}
    </div>
  );
}

const colourVars = ({ color, colorDark }: Colours, fallback: string): Record<string, string> => {
  const vars: Record<string, string> = { "--pk-color": colorCss(color, fallback) };
  if (colorDark) vars["--pk-color-dark"] = colorCss(colorDark, fallback);
  return vars;
};

// ---------- fields every element shares ----------

const colourFields = (label: string, contrast = false) => ({
  color: { type: "custom" as const, label, render: (field: ComponentProps<typeof ColorFieldInput>) => <ColorFieldInput {...field} contrast={contrast} /> },
  colorDark: {
    type: "custom" as const,
    label: `${label} в тёмной теме`,
    render: (field: ComponentProps<typeof ColorFieldInput>) => <ColorFieldInput {...field} theme="dark" optional contrast={contrast} />,
  },
});

const commonFields = {
  look: {
    type: "object" as const,
    label: "Вид",
    objectFields: {
      radius: { type: "number" as const, label: "Скругление углов, px", min: 0, max: 999 },
      borderWidth: { type: "number" as const, label: "Рамка, px (0 — нет)", min: 0, max: 40 },
      borderColor: { type: "custom" as const, label: "Цвет рамки", render: (field: ComponentProps<typeof ColorFieldInput>) => <ColorFieldInput {...field} /> },
      shadow: {
        type: "radio" as const,
        label: "Тень",
        options: [{ label: "Нет", value: "none" }, { label: "Мягкая", value: "soft" }, { label: "Сильная", value: "strong" }],
      },
      opacity: { type: "number" as const, label: "Непрозрачность, %", min: 0, max: 100 },
    },
  },
  animation: { type: "custom" as const, label: "Анимация появления", render: (field: ComponentProps<typeof AnimationFieldInput>) => <AnimationFieldInput {...field} /> },
  hidden: { type: "custom" as const, label: "Скрыть на экране", render: (field: ComponentProps<typeof ScreenFlagsFieldInput>) => <ScreenFlagsFieldInput {...field} /> },
  position: { type: "custom" as const, label: "Положение", render: (field: ComponentProps<typeof PositionFieldInput>) => <PositionFieldInput {...field} /> },
  locked: {
    type: "radio" as const,
    label: "Закрепить (не двигать мышью и стрелками)",
    options: [{ label: "Нет", value: false }, { label: "Да", value: true }],
  },
};

const commonDefaults = {
  look: { radius: 0, borderWidth: 0, borderColor: "token:ink", shadow: "none" as const, opacity: 100 },
  animation: NO_ANIMATION,
  hidden: {},
  locked: false,
};

const textFields = {
  size: { type: "number" as const, label: "Размер шрифта, px (на компьютере)", min: 8, max: 240 },
  weight: {
    type: "select" as const,
    label: "Начертание",
    options: [
      { label: "Обычное", value: "400" },
      { label: "Среднее", value: "500" },
      { label: "Полужирное", value: "600" },
      { label: "Жирное", value: "700" },
      { label: "Очень жирное", value: "800" },
    ],
  },
  lineHeight: { type: "number" as const, label: "Межстрочный интервал", min: 0.8, max: 3, step: 0.05 },
  align: {
    type: "radio" as const,
    label: "Выравнивание",
    options: [{ label: "Слева", value: "left" }, { label: "По центру", value: "center" }, { label: "Справа", value: "right" }],
  },
  font: { type: "radio" as const, label: "Шрифт", options: [{ label: "Основной сайта", value: "body" }, { label: "Моноширинный", value: "mono" }] },
  ...colourFields("Цвет текста", true),
};

const words = (props: Partial<TextStyle> & Colours) => ({
  ...textStyle({ size: props.size ?? 18, weight: props.weight ?? "400", lineHeight: props.lineHeight ?? 1.4, align: props.align ?? "left", font: props.font ?? "body" }),
  ...colourVars(props, "var(--ink)"),
});

// ---------- the elements ----------

type Configs = {
  ShapeElement: ComponentConfig<FreeElementProps["ShapeElement"]>;
  IconElement: ComponentConfig<FreeElementProps["IconElement"]>;
  ButtonElement: ComponentConfig<FreeElementProps["ButtonElement"]>;
  TextElement: ComponentConfig<FreeElementProps["TextElement"]>;
  HeadingElement: ComponentConfig<FreeElementProps["HeadingElement"]>;
  ImageElement: ComponentConfig<FreeElementProps["ImageElement"]>;
  VideoElement: ComponentConfig<FreeElementProps["VideoElement"]>;
  LineElement: ComponentConfig<FreeElementProps["LineElement"]>;
};

export const freeElements: Configs = {
  ShapeElement: {
    label: "Фигура",
    inline: true,
    // Moved by its own free drag on the canvas (free-drag.ts), not by Puck's list drag.
    permissions: { drag: false },
    fields: {
      shape: { type: "radio", label: "Форма", options: [{ label: "Квадрат", value: "square" }, { label: "Круг", value: "circle" }] },
      ...colourFields("Цвет"),
      ...commonFields,
    },
    defaultProps: { shape: "square", color: "#0a84ff", colorDark: "", position: { desktop: { x: 10, y: 40, w: 12, h: 120 } }, ...commonDefaults },
    render: ({ puck, shape, ...props }) => (
      <Frame type="ShapeElement" props={props} dragRef={puck.dragRef} editing={puck.isEditing} className={"pk-shape" + (shape === "circle" ? " pk-circle" : "")} style={colourVars(props, "#0a84ff")} />
    ),
  },

  IconElement: {
    label: "Иконка",
    inline: true,
    permissions: { drag: false },
    fields: {
      icon: { type: "select", label: "Иконка", options: Object.entries(ICONS).map(([value, { label }]) => ({ label, value })) },
      stroke: { type: "number", label: "Толщина линий", min: 1, max: 3, step: 0.25 },
      ...colourFields("Цвет"),
      ...commonFields,
    },
    defaultProps: { icon: "Ruler", stroke: 2, color: "token:ink", colorDark: "", position: { desktop: { x: 10, y: 40, w: 5, h: 72 } }, ...commonDefaults },
    render: ({ puck, icon, stroke, ...props }) => {
      const Icon = (ICONS[icon] ?? ICONS.Ruler).icon;
      return (
        <Frame type="IconElement" props={props} dragRef={puck.dragRef} editing={puck.isEditing} className="pk-icon" style={colourVars(props, "var(--ink)")}>
          <Icon aria-hidden="true" strokeWidth={Math.min(3, Math.max(1, stroke ?? 2))} absoluteStrokeWidth={false} />
        </Frame>
      );
    },
  },

  ButtonElement: {
    label: "Кнопка (свободная)",
    inline: true,
    permissions: { drag: false },
    fields: {
      label: { type: "text", label: "Текст", contentEditable: true },
      href: { type: "custom", label: "Ссылка", render: (field) => <LinkFieldInput {...field} /> },
      style: { type: "radio", label: "Стиль", options: [{ label: "Тёмная", value: "dark" }, { label: "Светлая", value: "light" }, { label: "Контур", value: "ghost" }] },
      ...commonFields,
    },
    defaultProps: { label: "Кнопка", href: "/calculator", style: "dark", position: { desktop: { x: 10, y: 40, w: 18, h: 52 } }, ...commonDefaults },
    render: ({ puck, label, href, style, ...props }) => (
      <Frame type="ButtonElement" props={props} dragRef={puck.dragRef} editing={puck.isEditing} className="pk-button">
        {puck.isEditing ? (
          // On the canvas the button must not navigate: a press selects and moves it.
          <span className={"button button-" + style}>{label}</span>
        ) : (
          <SmartLink className={"button button-" + style} href={href}>{label}</SmartLink>
        )}
      </Frame>
    ),
  },

  TextElement: {
    label: "Текст",
    inline: true,
    permissions: { drag: false },
    fields: { text: { type: "textarea", label: "Текст", contentEditable: true }, ...textFields, ...commonFields },
    defaultProps: {
      text: "Текст абзаца. Нажмите на него на холсте, чтобы изменить.",
      size: 18,
      weight: "400",
      lineHeight: 1.5,
      align: "left",
      font: "body",
      color: "token:ink",
      colorDark: "",
      position: { desktop: { x: 10, y: 40, w: 36, h: 84 } },
      ...commonDefaults,
    },
    render: ({ puck, text, ...props }) => (
      <Frame type="TextElement" props={props} dragRef={puck.dragRef} editing={puck.isEditing} className="pk-text" style={words(props)} attributes={{ "data-font": props.font ?? "body" }}>
        <p>{text}</p>
      </Frame>
    ),
  },

  HeadingElement: {
    label: "Заголовок (свободный)",
    inline: true,
    permissions: { drag: false },
    fields: {
      text: { type: "textarea", label: "Текст", contentEditable: true },
      level: {
        type: "radio",
        label: "Уровень (для поиска и чтения с экрана)",
        options: [{ label: "H1 — один на страницу", value: "h1" }, { label: "H2", value: "h2" }, { label: "H3", value: "h3" }],
      },
      ...textFields,
      ...commonFields,
    },
    defaultProps: {
      text: "Заголовок секции",
      level: "h2",
      size: 48,
      weight: "800",
      lineHeight: 1.05,
      align: "left",
      font: "body",
      color: "token:ink",
      colorDark: "",
      position: { desktop: { x: 10, y: 40, w: 50, h: 112 } },
      ...commonDefaults,
    },
    render: ({ puck, text, level, ...props }) => {
      const Tag = level === "h1" || level === "h3" ? level : "h2";
      return (
        <Frame type="HeadingElement" props={props} dragRef={puck.dragRef} editing={puck.isEditing} className="pk-text pk-heading" style={words(props)} attributes={{ "data-font": props.font ?? "body" }}>
          <Tag>{text}</Tag>
        </Frame>
      );
    },
  },

  ImageElement: {
    label: "Изображение (свободное)",
    inline: true,
    permissions: { drag: false },
    fields: {
      src: { type: "custom", label: "Файл", render: (field) => <MediaFieldInput {...field} /> },
      alt: { type: "text", label: "Описание для незрячих и поиска (alt)" },
      fit: { type: "radio", label: "Как вписать", options: [{ label: "Заполнить рамку", value: "cover" }, { label: "Целиком", value: "contain" }] },
      ...commonFields,
    },
    defaultProps: { src: "", alt: "", fit: "cover", position: { desktop: { x: 10, y: 40, w: 30, h: 300 } }, ...commonDefaults },
    render: ({ puck, src, alt, fit, ...props }) => {
      const url = /^https?:\/\//i.test(src) || src.startsWith("/") ? src : "";
      return (
        <Frame type="ImageElement" props={props} dragRef={puck.dragRef} editing={puck.isEditing} className="pk-media" style={{ "--pk-fit": fit === "contain" ? "contain" : "cover" }}>
          {url ? (
            // unoptimized: CMS/Blob hosts are not in a remotePatterns allowlist yet (ROADMAP PERF-2); the box sets the size.
            <Image src={url} alt={alt} fill unoptimized sizes="(max-width: 760px) 100vw, 50vw" draggable={false} />
          ) : (
            <span className="pk-media-empty">{puck.isEditing ? "Выберите изображение справа или перетащите файл сюда" : ""}</span>
          )}
        </Frame>
      );
    },
  },

  VideoElement: {
    label: "Видео",
    inline: true,
    permissions: { drag: false },
    fields: {
      src: { type: "custom", label: "Файл (mp4, webm)", render: (field) => <MediaFieldInput {...field} kind="video" /> },
      mode: {
        type: "radio",
        label: "Как показывать",
        options: [{ label: "Фоном: без звука, по кругу", value: "background" }, { label: "Плеер с кнопками", value: "player" }],
      },
      title: { type: "text", label: "О чём видео (для чтения с экрана)" },
      ...commonFields,
    },
    defaultProps: { src: "", mode: "background", title: "", position: { desktop: { x: 10, y: 40, w: 40, h: 320 } }, ...commonDefaults },
    render: ({ puck, src, mode, title, ...props }) => {
      const url = /^https?:\/\//i.test(src) || src.startsWith("/") ? src : "";
      const background = mode !== "player";
      return (
        <Frame type="VideoElement" props={props} dragRef={puck.dragRef} editing={puck.isEditing} className="pk-media">
          {url ? (
            <video
              src={url}
              muted={background}
              loop={background}
              autoPlay={background && !puck.isEditing}
              controls={!background}
              playsInline
              preload="metadata"
              data-pk-autoplay={background ? "" : undefined}
              aria-hidden={background ? true : undefined}
              aria-label={background ? undefined : title || "Видео"}
            />
          ) : (
            <span className="pk-media-empty">{puck.isEditing ? "Выберите видео справа" : ""}</span>
          )}
        </Frame>
      );
    },
  },

  LineElement: {
    label: "Линия",
    inline: true,
    permissions: { drag: false },
    fields: { ...colourFields("Цвет"), ...commonFields },
    defaultProps: { color: "token:line", colorDark: "", position: { desktop: { x: 10, y: 60, w: 40, h: 2 } }, ...commonDefaults },
    render: ({ puck, ...props }) => <Frame type="LineElement" props={props} dragRef={puck.dragRef} editing={puck.isEditing} className="pk-line" style={colourVars(props, "var(--line)")} />,
  },
};
