// Shared limits for task attachments (create page, task page, /api/task-images).

export const TASK_IMAGES_BUCKET = "task-images";
export const MAX_TASK_IMAGES = 5;
// Vercel rejects request bodies over 4.5 MB before our code runs, so the cap
// sits just under that (one image per request).
export const MAX_TASK_IMAGE_BYTES = 4 * 1024 * 1024;
export const TASK_IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"] as const;

/** Why a picked file can't be attached, or null if it can. */
export function taskImageProblem(file: { name: string; type: string; size: number }): string | null {
  if (!(TASK_IMAGE_TYPES as readonly string[]).includes(file.type)) return `${file.name} isn't a PNG, JPG, GIF or WebP image.`;
  if (file.size > MAX_TASK_IMAGE_BYTES) return `${file.name} is over 4 MB. Use a smaller image.`;
  return null;
}

/** Public URL prefix of the attachments bucket; only URLs under it are saved or shown. */
export function taskImagesUrlPrefix(): string {
  const base = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/+$/, "");
  return `${base}/storage/v1/object/public/${TASK_IMAGES_BUCKET}/`;
}

export function isTaskImageUrl(url: unknown): url is string {
  return typeof url === "string" && Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL) && url.startsWith(taskImagesUrlPrefix());
}
