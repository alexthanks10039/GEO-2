/**
 * What Studio may upload to the public file storage (owner decision D4, 2026-12-01):
 * media, PDF and survey/geodata formats, checked by file extension because geodata usually
 * arrives as application/octet-stream. HTML, SVG and scripts are never accepted.
 */
export const ALLOWED_UPLOAD_EXTENSIONS = [
  "jpg", "jpeg", "png", "webp", "avif", "gif",
  "mp4", "webm", "mov",
  "pdf",
  "dwg", "dxf", "las", "laz", "e57", "tif", "tiff", "kml", "kmz", "zip",
] as const;

export const ALLOWED_UPLOAD_CONTENT_TYPES = [
  "image/jpeg", "image/png", "image/webp", "image/avif", "image/gif", "image/tiff",
  "video/mp4", "video/webm", "video/quicktime",
  "application/pdf", "application/zip", "application/x-zip-compressed",
  "application/vnd.google-earth.kml+xml", "application/vnd.google-earth.kmz",
  "application/octet-stream",
];

/** Human-readable reason the file name is refused, or "" when it is allowed. */
export function uploadProblem(pathname: string): string {
  const name = pathname.split("/").pop() ?? "";
  const dot = name.lastIndexOf(".");
  const extension = dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
  if (!extension) return "У файла нет расширения — загрузите фото, видео, PDF или геоданные.";
  if (!(ALLOWED_UPLOAD_EXTENSIONS as readonly string[]).includes(extension)) {
    return `Формат .${extension} не поддерживается. Можно: ${ALLOWED_UPLOAD_EXTENSIONS.join(", ")}.`;
  }
  return "";
}
