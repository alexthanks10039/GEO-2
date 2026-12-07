"use client";

import { upload } from "@vercel/blob/client";
import { uploadProblem } from "@/lib/upload-policy";

/**
 * Upload from the editor's computer to the Studio file library (Vercel Blob, `/api/admin/files/upload`).
 * Shared by the CMS «Файлы» tab, the Puck image field and drag-and-drop of files (debug list item 9).
 * Same format rules as the server (owner decision D4), checked first so the editor gets a clear reason.
 */

export type UploadedFile = { url: string; name: string; contentType: string };

const IMAGE_EXTENSIONS = /\.(jpe?g|png|webp|avif|gif)$/i;
const VIDEO_EXTENSIONS = /\.(mp4|webm|mov)$/i;

export const isImageFile = (file: { name: string }) => IMAGE_EXTENSIONS.test(file.name);
export const isVideoFile = (file: { name: string }) => VIDEO_EXTENSIONS.test(file.name);

export function safeFileName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, "-");
}

/** First refusal reason among the files, or "". */
export function filesProblem(files: readonly File[]): string {
  return files.map((file) => uploadProblem(file.name)).find(Boolean) ?? "";
}

export async function uploadStudioFile(file: File, folder: string): Promise<UploadedFile> {
  const problem = uploadProblem(file.name);
  if (problem) throw new Error(problem);
  const path = `studio/${folder}/${Date.now()}-${safeFileName(file.name)}`;
  try {
    const blob = await upload(path, file, {
      access: "public",
      handleUploadUrl: "/api/admin/files/upload",
      multipart: file.size > 5_000_000,
      clientPayload: JSON.stringify({ folder: `studio/${folder}`, size: file.size }),
    });
    return { url: blob.url, name: file.name, contentType: blob.contentType || file.type };
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    // Without BLOB_READ_WRITE_TOKEN (local development) the token route fails: say what to do.
    if (/token|blob|503|not configured/i.test(message)) {
      throw new Error("Хранилище файлов не подключено (BLOB_READ_WRITE_TOKEN). Загрузка работает на Preview и в production.");
    }
    throw new Error(message ? `Файл не загружен: ${message}` : "Файл не загружен");
  }
}

/** Files carried by a drag event, or [] when the drag holds no files (e.g. a Puck block being moved). */
export function draggedFiles(event: { dataTransfer: DataTransfer | null }): File[] {
  return Array.from(event.dataTransfer?.files ?? []);
}

export function dragHasFiles(event: { dataTransfer: DataTransfer | null }): boolean {
  return Array.from(event.dataTransfer?.types ?? []).includes("Files");
}
