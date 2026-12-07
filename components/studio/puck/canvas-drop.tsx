"use client";

import { useGetPuck } from "@puckeditor/core";
import { useEffect, useRef, useState } from "react";
import { dragHasFiles, filesProblem, isImageFile, isVideoFile, uploadStudioFile } from "@/lib/studio-upload";

/**
 * Drop-in of files from the computer onto the Puck canvas (debug list item 9).
 *
 * - an image dropped on an «Изображение» block replaces its picture;
 * - an image dropped anywhere else adds a new «Изображение» block after the block under the pointer
 *   (or at the end of the page);
 * - any other allowed file is uploaded and added as a «Кнопка» linking to it: «Смотреть видео: …» for video,
 *   «Скачать: …» for PDF and geodata. One upload at a time; an error stays until closed or the next drop.
 * Files go to the Studio file library first (Vercel Blob), with the same format rules as the CMS (D4).
 */

type DropStatus = { tone: "busy" | "ok" | "error"; text: string } | null;

const ROOT_ZONE = "root:default-zone";

function blockIdAt(target: EventTarget | null): string | null {
  // Cross-realm: nodes of the canvas iframe are not `instanceof Element` of this window.
  const element = target && typeof (target as Element).closest === "function" ? (target as Element) : null;
  return element?.closest("[data-puck-component]")?.getAttribute("data-puck-component") ?? null;
}

export function useCanvasFileDrop(frameDocument: Document | undefined): { status: DropStatus; over: boolean; dismiss: () => void } {
  const getPuck = useGetPuck();
  const [status, setStatus] = useState<DropStatus>(null);
  const [over, setOver] = useState(false);
  // One upload at a time: a second drop while files are uploading would insert blocks in a confusing order.
  const busyRef = useRef(false);

  useEffect(() => {
    if (!frameDocument) return;

    const insertAfter = (targetId: string | null, componentType: "ImageBlock" | "ButtonBlock", props: Record<string, string>) => {
      const puck = getPuck();
      const selector = targetId ? puck.getSelectorForId(targetId) : undefined;
      const zone = selector?.zone ?? ROOT_ZONE;
      const index = selector ? selector.index + 1 : puck.appState.data.content.length;
      const id = `${componentType}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
      puck.dispatch({ type: "insert", componentType, destinationIndex: index, destinationZone: zone, id });
      const inserted = getPuck().getItemById(id);
      if (!inserted) return;
      puck.dispatch({ type: "replace", destinationIndex: index, destinationZone: zone, data: { ...inserted, props: { ...inserted.props, ...props } } });
      puck.dispatch({ type: "setUi", ui: { itemSelector: { index, zone } } });
    };

    const place = async (files: File[], targetId: string | null) => {
      const problem = filesProblem(files);
      if (problem) {
        setStatus({ tone: "error", text: problem });
        return;
      }
      if (busyRef.current) {
        setStatus({ tone: "busy", text: "Подождите: предыдущие файлы ещё загружаются." });
        return;
      }
      busyRef.current = true;
      setStatus({ tone: "busy", text: files.length > 1 ? `Загрузка ${files.length} файлов…` : `Загрузка «${files[0].name}»…` });
      let anchor = targetId;
      try {
        for (const file of files) {
          const uploaded = await uploadStudioFile(file, "pages");
          const puck = getPuck();
          const target = anchor ? puck.getItemById(anchor) : undefined;
          const selector = anchor ? puck.getSelectorForId(anchor) : undefined;
          if (isImageFile(file) && target?.type === "ImageBlock" && selector) {
            puck.dispatch({ type: "replace", destinationIndex: selector.index, destinationZone: selector.zone, data: { ...target, props: { ...target.props, src: uploaded.url } } });
            continue;
          }
          if (isImageFile(file)) insertAfter(anchor, "ImageBlock", { src: uploaded.url, alt: "" });
          else insertAfter(anchor, "ButtonBlock", { label: `${isVideoFile(file) ? "Смотреть видео" : "Скачать"}: ${file.name}`, href: uploaded.url, style: "ghost" });
          anchor = getPuck().selectedItem?.props.id ? String(getPuck().selectedItem?.props.id) : anchor;
        }
        setStatus({ tone: "ok", text: "Готово. Для картинки заполните alt-текст в панели справа." });
      } catch (error) {
        setStatus({ tone: "error", text: error instanceof Error ? error.message : "Файл не загружен" });
      } finally {
        busyRef.current = false;
      }
    };

    const onDragOver = (event: DragEvent) => {
      if (!dragHasFiles(event)) return; // a Puck block being moved, not a file
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
      setOver(true);
    };
    const onDragLeave = (event: DragEvent) => {
      if (!event.relatedTarget) setOver(false);
    };
    const onDrop = (event: DragEvent) => {
      if (!dragHasFiles(event)) return;
      event.preventDefault(); // never let the browser open the file instead of the editor
      setOver(false);
      void place(Array.from(event.dataTransfer?.files ?? []), blockIdAt(event.target));
    };

    frameDocument.addEventListener("dragover", onDragOver);
    frameDocument.addEventListener("dragleave", onDragLeave);
    frameDocument.addEventListener("drop", onDrop);
    return () => {
      frameDocument.removeEventListener("dragover", onDragOver);
      frameDocument.removeEventListener("dragleave", onDragLeave);
      frameDocument.removeEventListener("drop", onDrop);
    };
  }, [frameDocument, getPuck]);

  // A finished message fades after a few seconds; errors stay until the next drop.
  useEffect(() => {
    if (status?.tone !== "ok") return;
    const timer = window.setTimeout(() => setStatus(null), 4000);
    return () => window.clearTimeout(timer);
  }, [status]);

  return { status, over, dismiss: () => setStatus(null) };
}
