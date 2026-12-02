import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { requireCaller } from "@/lib/verify-caller";
import { getTaskCreator } from "@/lib/task-onchain";
import { isTaskImageUrl, MAX_TASK_IMAGE_BYTES, MAX_TASK_IMAGES, TASK_IMAGES_BUCKET, taskImagesUrlPrefix } from "@/lib/task-images";

// Task attachments. Files go to the public Supabase Storage bucket
// "task-images" (supabase/migrations/0024) and their URLs to
// task_content.images, which the task page shows under "Attachments".
//
//   POST   multipart { taskId, file }   add one image (creator only)
//   DELETE json { taskId, url }         remove one image (creator only)
//
// One image per request keeps each body under Vercel's 4.5 MB limit. Callers
// upload one at a time: images is read, appended and written back, so two
// uploads racing for the same task could drop one.

// The file's own bytes decide its type; the browser's Content-Type is ignored.
// SVG is deliberately absent (it can carry script).
function sniffImageType(b: Uint8Array): { type: string; ext: string } | null {
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { type: "image/png", ext: "png" };
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { type: "image/jpeg", ext: "jpg" };
  if (b.length >= 6 && String.fromCharCode(...b.slice(0, 4)) === "GIF8") return { type: "image/gif", ext: "gif" };
  if (b.length >= 12 && String.fromCharCode(...b.slice(0, 4)) === "RIFF" && String.fromCharCode(...b.slice(8, 12)) === "WEBP") return { type: "image/webp", ext: "webp" };
  return null;
}

async function authorize(req: NextRequest, taskId: number): Promise<NextResponse | null> {
  const creator = await getTaskCreator(taskId);
  if (!creator) return NextResponse.json({ error: "Couldn't find this task on-chain yet. Try again in a moment." }, { status: 409 });
  return requireCaller(req, creator);
}

async function currentImages(taskId: number): Promise<{ exists: boolean; images: string[] }> {
  const { data } = await supabaseAdmin!.from("task_content").select("images").eq("task_id", taskId).maybeSingle();
  return { exists: Boolean(data), images: ((data?.images as string[] | null) ?? []) };
}

export async function POST(req: NextRequest) {
  if (!supabaseAdmin) return NextResponse.json({ error: "Supabase not configured" }, { status: 503 });

  const form = await req.formData().catch(() => null);
  const taskId = Number(form?.get("taskId"));
  const file = form?.get("file");
  if (!Number.isInteger(taskId) || taskId < 1 || !(file instanceof File)) {
    return NextResponse.json({ error: "taskId and file are required" }, { status: 400 });
  }
  if (file.size > MAX_TASK_IMAGE_BYTES) return NextResponse.json({ error: "Images must be 4 MB or smaller." }, { status: 413 });

  const denied = await authorize(req, taskId);
  if (denied) return denied;

  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = sniffImageType(bytes);
  if (!kind) return NextResponse.json({ error: "Only PNG, JPG, GIF and WebP images can be attached." }, { status: 415 });

  const { exists, images } = await currentImages(taskId);
  if (images.length >= MAX_TASK_IMAGES) return NextResponse.json({ error: `A task can have at most ${MAX_TASK_IMAGES} images.` }, { status: 409 });

  const path = `${taskId}/${randomUUID()}.${kind.ext}`;
  const { error: uploadError } = await supabaseAdmin.storage.from(TASK_IMAGES_BUCKET).upload(path, bytes, { contentType: kind.type, upsert: false });
  if (uploadError) return NextResponse.json({ error: `Upload failed: ${uploadError.message}` }, { status: 500 });

  const url = `${taskImagesUrlPrefix()}${path}`;
  const next = [...images, url];
  const { error } = exists
    ? await supabaseAdmin.from("task_content").update({ images: next, updated_at: new Date().toISOString() }).eq("task_id", taskId)
    // No description saved yet: start the row; the description can be added from the task page.
    : await supabaseAdmin.from("task_content").insert({ task_id: taskId, description: "", images: next });
  if (error) {
    await supabaseAdmin.storage.from(TASK_IMAGES_BUCKET).remove([path]);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ url, images: next }, { status: 201 });
}

export async function DELETE(req: NextRequest) {
  if (!supabaseAdmin) return NextResponse.json({ error: "Supabase not configured" }, { status: 503 });

  const body = await req.json().catch(() => null);
  const taskId = Number(body?.taskId);
  const url = body?.url;
  if (!Number.isInteger(taskId) || taskId < 1 || typeof url !== "string") {
    return NextResponse.json({ error: "taskId and url are required" }, { status: 400 });
  }

  const denied = await authorize(req, taskId);
  if (denied) return denied;

  const { images } = await currentImages(taskId);
  if (!images.includes(url)) return NextResponse.json({ images });
  const next = images.filter((u) => u !== url);
  const { error } = await supabaseAdmin.from("task_content").update({ images: next, updated_at: new Date().toISOString() }).eq("task_id", taskId);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // Only delete files this task owns in our bucket.
  if (isTaskImageUrl(url)) {
    const path = url.slice(taskImagesUrlPrefix().length);
    if (path.startsWith(`${taskId}/`)) await supabaseAdmin.storage.from(TASK_IMAGES_BUCKET).remove([path]);
  }
  return NextResponse.json({ images: next });
}
