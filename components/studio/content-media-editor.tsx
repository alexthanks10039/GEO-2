"use client";

import { ArrowDown, ArrowUp, Trash2, Upload } from "lucide-react";
import { useState, type DragEvent } from "react";
import { dragHasFiles, draggedFiles, filesProblem, isImageFile, isVideoFile, uploadStudioFile } from "@/lib/studio-upload";

export type Media = { id?: string; type?: string; src?: string; alt?: string };

type Props = {
  media: unknown;
  disabled: boolean;
  onChange: (next: Media[]) => void;
  /** Appends uploaded files to the newest media list (uploads finish after the list may have changed). */
  onAppend: (items: Media[]) => void;
};

/** Case media in the CMS form: order, alt text and removal (F33). Changes are saved with the draft. */
export function ContentMediaEditor({ media, disabled, onChange, onAppend }: Props) {
  const list: Media[] = Array.isArray(media) ? (media as Media[]) : [];
  const [dropping, setDropping] = useState(false);
  const [status, setStatus] = useState<{ tone: "ok" | "error" | "busy"; text: string } | null>(null);

  // Drop-in (debug list 9): photos and videos from the computer go to «Файлы» and straight into this case.
  const addFiles = async (files: File[]) => {
    const media = files.filter((file) => isImageFile(file) || isVideoFile(file));
    if (!media.length) {
      setStatus({ tone: "error", text: filesProblem(files) || "В кейс можно добавить фото (jpg, png, webp, avif, gif) или видео (mp4, webm, mov)." });
      return;
    }
    setStatus({ tone: "busy", text: `Загрузка: ${media.length} файл(ов)…` });
    const added: Media[] = [];
    try {
      for (const file of media) {
        const uploaded = await uploadStudioFile(file, "case");
        added.push({ id: `asset-${Date.now()}-${added.length}`, type: isVideoFile(file) ? "video" : "image", src: uploaded.url, alt: "" });
      }
      setStatus({ tone: "ok", text: "Добавлено в черновик кейса. Заполните описание (alt) и сохраните." });
    } catch (error) {
      setStatus({ tone: "error", text: error instanceof Error ? error.message : "Файл не загружен" });
    } finally {
      if (added.length) onAppend(added);
    }
  };
  const onDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (disabled || !dragHasFiles(event)) return;
    event.preventDefault();
    setDropping(true);
  };
  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    if (disabled || !dragHasFiles(event)) return;
    event.preventDefault();
    setDropping(false);
    void addFiles(draggedFiles(event));
  };

  const move = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= list.length) return;
    const next = [...list];
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
  };
  const remove = (index: number) => {
    if (!window.confirm("Убрать этот файл из кейса? Сам файл останется в «Файлах».")) return;
    onChange(list.filter((_, position) => position !== index));
  };
  const setAlt = (index: number, alt: string) => onChange(list.map((item, position) => (position === index ? { ...item, alt } : item)));

  return (
    <div className={"content-media" + (dropping ? " is-dropping" : "")} onDragOver={onDragOver} onDragLeave={() => setDropping(false)} onDrop={onDrop}>
      <div className="content-media-head">
        <span>Медиа кейса</span>
        <strong>{list.length} материалов</strong>
      </div>
      <label className="content-media-drop">
        <Upload size={15} aria-hidden="true" />
        <span>Перетащите фото или видео сюда или <u>выберите на компьютере</u></span>
        <input type="file" multiple accept="image/*,video/mp4,video/webm,video/quicktime" disabled={disabled || status?.tone === "busy"} onChange={(event) => { void addFiles(Array.from(event.target.files ?? [])); event.currentTarget.value = ""; }} />
      </label>
      {status && <p className={"content-media-status " + status.tone} role={status.tone === "error" ? "alert" : "status"}>{status.text}</p>}
      {list.length === 0 && <p className="content-media-empty">Пока пусто. Файлы из вкладки «Файлы» тоже можно добавить кнопкой «В кейс».</p>}
      <div className="content-media-grid">
        {list.map((item, index) => {
          const label = `${item.type === "video" ? "Видео" : "Фото"} ${index + 1}`;
          return (
            <div className="content-media-card" key={String(item.id ?? index)}>
              {item.type === "video" ? <video src={item.src} muted preload="metadata" /> : <img src={item.src} alt={item.alt ?? ""} />}
              <small>{label}</small>
              <label className="content-media-alt">
                <span>Описание для незрячих (alt)</span>
                <input value={item.alt ?? ""} onChange={(event) => setAlt(index, event.target.value)} disabled={disabled} />
              </label>
              <div className="content-media-actions">
                <button type="button" onClick={() => move(index, -1)} disabled={disabled || index === 0} aria-label={`${label}: переместить раньше`}><ArrowUp size={13} aria-hidden="true" /></button>
                <button type="button" onClick={() => move(index, 1)} disabled={disabled || index === list.length - 1} aria-label={`${label}: переместить позже`}><ArrowDown size={13} aria-hidden="true" /></button>
                <button type="button" className="danger" onClick={() => remove(index)} disabled={disabled} aria-label={`${label}: убрать из кейса`}><Trash2 size={13} aria-hidden="true" /></button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
