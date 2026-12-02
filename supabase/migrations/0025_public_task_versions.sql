-- Change tracking for the public task feed (/api/public/v1/tasks).
--
-- The contract records when a task was created but not when it last changed,
-- so the feed keeps a hash of each task's public fields. When a refresh sees
-- a different hash, the task changed and its updatedAt becomes that time.
-- See lib/public-tasks.ts (stampUpdatedAt).
--
-- service_role only (RLS on, no policies). Without this table the feed still
-- works, but updatedAt falls back to the task's creation or last description edit.

create table if not exists public_task_versions (
  task_id    bigint primary key,
  hash       text not null,
  updated_at timestamptz not null
);

alter table public_task_versions enable row level security;
