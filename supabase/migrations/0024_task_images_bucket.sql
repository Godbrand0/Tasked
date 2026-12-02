-- Storage for task attachments (the "Attachments" images on a task).
--
-- Public bucket: anyone can view an image by its URL, which is what the task
-- page needs. Nobody can write to it from the browser (no storage policies
-- for anon/authenticated); uploads and deletes go through /api/task-images,
-- which checks the caller is the task's on-chain creator and writes with the
-- service_role key.
--
-- The bucket also enforces the limits itself: 4 MB per file and raster
-- images only (no SVG, which can carry script).

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('task-images', 'task-images', true, 4194304, array['image/png', 'image/jpeg', 'image/gif', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
