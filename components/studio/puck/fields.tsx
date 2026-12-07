"use client";

import { createUsePuck } from "@puckeditor/core";
import Image from "next/image";
import { useEffect, useId, useState } from "react";
import { INTERNAL_ROUTES, linkProblem } from "@/components/studio/puck/links";
import {
  ANIMATION_LABEL,
  NO_ANIMATION,
  PALETTE,
  animationFrom,
  colorHex,
  contrastRatio,
  neededContrast,
  themeColor,
  type AnimationType,
  type ElementAnimation,
  type ScreenFlags,
  type Theme,
} from "@/components/studio/puck/free-layout";
import { dragHasFiles, isImageFile, uploadStudioFile } from "@/lib/studio-upload";

type FieldRenderProps<Value> = {
  field: { label?: string };
  name: string;
  id: string;
  value: Value | undefined;
  onChange: (value: Value) => void;
  readOnly?: boolean;
};

/** Link input with suggestions for every internal route and inline validation. */
export function LinkFieldInput({ field, id, value, onChange, readOnly }: FieldRenderProps<string>) {
  const listId = useId();
  const problem = linkProblem(value ?? "");
  return (
    <div className="puck-field-link">
      <label htmlFor={id}>{field.label ?? "Ссылка"}</label>
      <input
        id={id}
        list={listId}
        value={value ?? ""}
        placeholder="/calculator или https://…"
        onChange={(event) => onChange(event.target.value)}
        readOnly={readOnly}
        aria-invalid={problem ? true : undefined}
        spellCheck={false}
      />
      <datalist id={listId}>
        {INTERNAL_ROUTES.map((route) => <option key={route.href} value={route.href}>{route.label}</option>)}
      </datalist>
      {problem && <small role="alert">{problem}</small>}
    </div>
  );
}

type StudioFile = { id: string; url: string; filename: string; contentType: string };

const VIDEO_EXTENSIONS = /\.(mp4|webm|mov)$/i;

/** Image (or video) source: upload or drop a file from the computer, pick from the Studio file library, or paste a URL. */
export function MediaFieldInput({ field, id, value, onChange, readOnly, kind = "image" }: FieldRenderProps<string> & { kind?: "image" | "video" }) {
  const isVideo = kind === "video";
  const [files, setFiles] = useState<StudioFile[] | null>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [dropping, setDropping] = useState(false);

  const uploadImage = async (file: File | undefined) => {
    if (!file || readOnly) return;
    if (isVideo ? !VIDEO_EXTENSIONS.test(file.name) : !isImageFile(file)) {
      setError(isVideo ? "Сюда — только видео: mp4, webm или mov." : "Сюда — только изображение: jpg, png, webp, avif или gif.");
      return;
    }
    setError("");
    setUploading(true);
    try {
      const uploaded = await uploadStudioFile(file, "pages");
      onChange(uploaded.url);
      setFiles(null); // the library list is stale now
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Файл не загружен");
    } finally {
      setUploading(false);
    }
  };

  useEffect(() => {
    if (!open || files) return;
    let cancelled = false;
    fetch("/api/admin/files", { cache: "no-store" })
      .then((response) => response.json() as Promise<{ ok?: boolean; items?: StudioFile[]; message?: string }>)
      .then((payload) => {
        if (cancelled) return;
        if (!payload.ok) throw new Error(payload.message || "Библиотека недоступна");
        setFiles((payload.items ?? []).filter((file) => file.contentType.startsWith(isVideo ? "video/" : "image/")));
      })
      .catch((reason: unknown) => !cancelled && setError(reason instanceof Error ? reason.message : "Библиотека недоступна"));
    return () => {
      cancelled = true;
    };
  }, [open, files, isVideo]);

  return (
    <div
      className={"puck-field-media" + (dropping ? " is-dropping" : "")}
      onDragOver={(event) => { if (!readOnly && dragHasFiles(event)) { event.preventDefault(); setDropping(true); } }}
      onDragLeave={() => setDropping(false)}
      onDrop={(event) => { if (readOnly || !dragHasFiles(event)) return; event.preventDefault(); setDropping(false); void uploadImage(event.dataTransfer.files[0]); }}
    >
      <label htmlFor={id}>{field.label ?? (isVideo ? "Видео" : "Изображение")}</label>
      {value && /^https?:\/\//i.test(value) && !isVideo ? <Image src={value} alt="" width={320} height={180} unoptimized className="puck-field-media-preview" /> : null}
      {value && /^https?:\/\//i.test(value) && isVideo ? <video src={value} className="puck-field-media-preview" muted playsInline preload="metadata" /> : null}
      <input id={id} value={value ?? ""} placeholder="https://… или выберите из библиотеки" onChange={(event) => onChange(event.target.value)} readOnly={readOnly} spellCheck={false} />
      <label className="puck-field-media-upload">
        {uploading ? "Загрузка…" : "Загрузить с компьютера или перетащить сюда"}
        <input type="file" accept={isVideo ? "video/mp4,video/webm,video/quicktime" : "image/jpeg,image/png,image/webp,image/avif,image/gif"} disabled={readOnly || uploading} onChange={(event) => { void uploadImage(event.target.files?.[0]); event.currentTarget.value = ""; }} />
      </label>
      {error && !open ? <small role="alert">{error}</small> : null}
      <button type="button" onClick={() => setOpen((current) => !current)} disabled={readOnly}>
        {open ? "Скрыть библиотеку" : "Выбрать из библиотеки"}
      </button>
      {open && (
        <div className="puck-field-media-grid">
          {error && <small role="alert">{error}</small>}
          {!error && files === null && <small>Загрузка…</small>}
          {files?.length === 0 && <small>В библиотеке нет {isVideo ? "видео" : "изображений"}. Загрузите их в Studio → Контент → Файлы.</small>}
          {files?.map((file) => (
            <button type="button" key={file.id} onClick={() => { onChange(file.url); setOpen(false); }} title={file.filename} aria-label={`Выбрать ${file.filename}`}>
              {isVideo ? <span>{file.filename}</span> : <Image src={file.url} alt="" width={96} height={72} unoptimized />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

type ColorFieldOptions = {
  /** Which theme this colour is for: the swatches show that theme's colours. */
  theme?: Theme;
  /** The dark colour may stay empty: then the light one is used. */
  optional?: boolean;
  /** Show the contrast of the selected text element against its section in this theme. */
  contrast?: boolean;
};

/**
 * Colour: the site palette (a palette colour follows the theme by itself) or any HEX with a native picker. For text —
 * the contrast against its section in this field's theme.
 */
export function ColorFieldInput({ field, id, value, onChange, readOnly, theme = "light", optional, contrast }: FieldRenderProps<string> & ColorFieldOptions) {
  const hex = colorHex(value, theme);
  const token = value?.startsWith("token:") ? PALETTE[value.slice(6)] : undefined;
  // Contrast: the text colour of this theme over the section background of this theme ("ratio/needed").
  const ratio = usePuckField((puck) => {
    if (!contrast || !puck.selectedItem) return "";
    const props = puck.selectedItem.props as { id?: string; color?: string; colorDark?: string; size?: number; weight?: string };
    const section = props.id ? (puck.getParentById(String(props.id))?.props as { background?: string; backgroundDark?: string } | undefined) : undefined;
    const text = colorHex(themeColor(props.color, props.colorDark, theme), theme);
    const background = colorHex(themeColor(section?.background, section?.backgroundDark, theme), theme);
    if (!text || !background) return "";
    return `${contrastRatio(text, background)}/${neededContrast(Number(props.size) || 18, Number(props.weight) || 400)}`;
  });
  const [measured, needed] = ratio ? ratio.split("/").map(Number) : [0, 0];
  return (
    <div className="puck-field-color">
      <label htmlFor={id}>{field.label ?? "Цвет"}</label>
      <div className="puck-field-swatches" role="group" aria-label={`${field.label ?? "Цвет"}: цвета сайта`}>
        {optional ? (
          <button type="button" className={"puck-swatch-same" + (!value ? " is-current" : "")} aria-pressed={!value} onClick={() => onChange("")} disabled={readOnly}>
            Как в светлой
          </button>
        ) : null}
        {Object.entries(PALETTE).map(([name, entry]) => (
          <button
            type="button"
            key={name}
            title={entry.label}
            aria-label={entry.label}
            aria-pressed={value === `token:${name}`}
            className={"puck-swatch" + (value === `token:${name}` ? " is-current" : "")}
            style={{ background: entry[theme] }}
            onClick={() => onChange(`token:${name}`)}
            disabled={readOnly}
          />
        ))}
      </div>
      <div>
        <input type="color" aria-label={`${field.label ?? "Цвет"}: любой цвет`} value={hex ?? "#1d1d1f"} onChange={(event) => onChange(event.target.value)} disabled={readOnly} />
        <input
          id={id}
          value={token ? token.label : value ?? ""}
          placeholder={optional ? "как в светлой теме" : "#1d1d1f"}
          onChange={(event) => onChange(event.target.value)}
          readOnly={readOnly || Boolean(token)}
          spellCheck={false}
        />
      </div>
      {token ? <small>Цвет сайта «{token.label}»: в тёмной теме меняется сам.</small> : null}
      {ratio ? (
        <small className={measured >= needed ? "puck-contrast is-ok" : "puck-contrast is-bad"} role={measured >= needed ? undefined : "alert"}>
          Контраст с фоном секции: {measured}:1 {measured >= needed ? "— читается" : `— мало, нужно ${needed}:1`}
        </small>
      ) : null}
    </div>
  );
}

/** Appearing of an element on the site, with a preview on the canvas. */
export function AnimationFieldInput({ field, value, onChange, readOnly }: FieldRenderProps<ElementAnimation>) {
  const animation = { ...NO_ANIMATION, ...value };
  const selectedId = usePuckField((puck) => (puck.selectedItem ? String(puck.selectedItem.props.id) : ""));
  const set = (patch: Partial<ElementAnimation>) => onChange({ ...animation, ...patch });
  const preview = () => {
    const frame = document.querySelector<HTMLIFrameElement>(".puck-studio-editor iframe");
    const element = Array.from(frame?.contentDocument?.querySelectorAll<HTMLElement>("[data-puck-component]") ?? []).find((node) => node.getAttribute("data-puck-component") === selectedId);
    const from = animationFrom(animation.type);
    element?.animate([{ opacity: 0, transform: from.transform ?? "none", filter: from.filter ?? "none" }, { opacity: 1, transform: "none", filter: "none" }], {
      duration: animation.duration,
      delay: animation.delay,
      easing: "cubic-bezier(.2,.8,.2,1)",
      fill: "backwards",
    });
  };
  return (
    <div className="puck-field-position">
      <span className="puck-field-position-label">{field.label ?? "Анимация"}</span>
      <label className="puck-field-row">
        <span>Как появляется</span>
        <select value={animation.type} onChange={(event) => set({ type: event.target.value as AnimationType })} disabled={readOnly}>
          {Object.entries(ANIMATION_LABEL).map(([type, label]) => <option key={type} value={type}>{label}</option>)}
        </select>
      </label>
      {animation.type !== "none" ? (
        <>
          <label className="puck-field-row">
            <span>Когда</span>
            <select value={animation.trigger} onChange={(event) => set({ trigger: event.target.value === "load" ? "load" : "view" })} disabled={readOnly}>
              <option value="view">Когда элемент появляется на экране</option>
              <option value="load">Сразу при открытии страницы</option>
            </select>
          </label>
          <label className="puck-field-row">
            <span>Задержка, мс</span>
            <input type="number" min={0} max={10000} step={50} value={animation.delay} onChange={(event) => set({ delay: Number(event.target.value) || 0 })} readOnly={readOnly} />
          </label>
          <label className="puck-field-row">
            <span>Длительность, мс</span>
            <input type="number" min={100} max={10000} step={50} value={animation.duration} onChange={(event) => set({ duration: Number(event.target.value) || 700 })} readOnly={readOnly} />
          </label>
          <label className="puck-field-check">
            <input type="checkbox" checked={!animation.once} onChange={(event) => set({ once: !event.target.checked })} disabled={readOnly} />
            Повторять каждый раз, когда элемент снова на экране
          </label>
          <div>
            <button type="button" onClick={preview} disabled={!selectedId}>Показать на холсте</button>
          </div>
          <p>Посетители с настройкой «уменьшить движение» видят элемент сразу, без анимации.</p>
        </>
      ) : null}
    </div>
  );
}

/** Hide an element on some screens; on the canvas it stays, half transparent. */
export function ScreenFlagsFieldInput({ field, value, onChange, readOnly }: FieldRenderProps<ScreenFlags>) {
  const flags = value ?? {};
  const screens: Array<[keyof ScreenFlags, string]> = [["desktop", "Компьютер"], ["tablet", "Планшет"], ["mobile", "Телефон"]];
  return (
    <fieldset className="puck-field-position">
      <legend className="puck-field-position-label">{field.label ?? "Скрыть на экране"}</legend>
      {screens.map(([screen, label]) => (
        <label className="puck-field-check" key={screen}>
          <input type="checkbox" checked={Boolean(flags[screen])} onChange={(event) => onChange({ ...flags, [screen]: event.target.checked })} disabled={readOnly} />
          {label}
        </label>
      ))}
    </fieldset>
  );
}

type BoxValue = { x: number; y: number; w: number; h: number };
type PositionValue = { desktop: BoxValue; tablet?: BoxValue; mobile?: BoxValue };

const usePuckField = createUsePuck();

const describe = (box: BoxValue | undefined) => (box ? `x ${box.x}% · y ${box.y}px · ${box.w}% × ${box.h}px` : "");

/**
 * Free-layout position: what applies on each screen (own box or auto) and «Вернуть авто». Moving is done on the
 * canvas (free-drag.ts) for the screen chosen above it.
 */
export function PositionFieldInput({ field, value, onChange, readOnly }: FieldRenderProps<PositionValue>) {
  // The phone follows the section: read its mode (the field belongs to the selected element).
  const mobileManual = usePuckField((puck) => {
    const id = puck.selectedItem?.props.id;
    const parent = id ? puck.getParentById(String(id)) : undefined;
    return (parent?.props as { mobileMode?: string } | undefined)?.mobileMode === "manual";
  });
  return (
    <div className="puck-field-position">
      <span className="puck-field-position-label">{field.label ?? "Положение"}</span>
      <p>Двигайте элемент мышью на холсте (стрелки — на шаг сетки, Shift — точнее), размер — за уголок. Положение сохраняется для экрана, выбранного над холстом.</p>
      <ul>
        <li><b>Компьютер</b><span>{describe(value?.desktop) || "—"}</span><small>основа для остальных экранов</small></li>
        <li>
          <b>Планшет</b>
          <span>{value?.tablet ? describe(value.tablet) : "как компьютер, пропорционально"}</span>
          <small>{value?.tablet ? "вручную" : "авто"}</small>
        </li>
        <li>
          <b>Телефон</b>
          <span>{mobileManual ? describe(value?.mobile) || "как планшет, пропорционально" : "поток: по порядку чтения, по ширине экрана"}</span>
          <small>{mobileManual ? "вручную (вся секция)" : "авто"}</small>
        </li>
      </ul>
      <div>
        <button type="button" disabled={readOnly || !value?.tablet} onClick={() => value && onChange({ desktop: value.desktop, mobile: value.mobile })}>
          Планшет: вернуть авто
        </button>
      </div>
      {mobileManual ? <p>Телефон в ручном режиме для всей секции. Вернуть авто — в настройках секции, поле «Телефон».</p> : null}
    </div>
  );
}

/** Section phone mode: auto flow by default; manual after moving an element on the phone; «Вернуть авто». */
export function MobileModeFieldInput({ field, value, onChange, readOnly }: FieldRenderProps<"auto" | "manual">) {
  const manual = value === "manual";
  return (
    <div className="puck-field-position">
      <span className="puck-field-position-label">{field.label ?? "Телефон"}</span>
      <p>
        {manual
          ? "Вручную: элементы стоят там, куда вы их поставили на экране «Телефон»."
          : "Авто: элементы идут по порядку чтения компьютерной раскладки, узкие — по 2–3 в ряд, высота — по содержимому. Подвиньте элемент на экране «Телефон», чтобы расставить вручную."}
      </p>
      <div>
        <button type="button" disabled={readOnly || !manual} onClick={() => onChange("auto")}>Вернуть авто</button>
      </div>
    </div>
  );
}
