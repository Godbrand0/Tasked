-- One row per wallet an admin sent the "finish signing up" reminder to, from
-- the admin Sign-ups tab (/api/admin/signups). The primary key makes it a
-- one-time email: a second insert for the same wallet conflicts and nothing is sent.
-- service_role only (RLS on, no policies).

create table if not exists signup_reminders (
  address  text primary key check (address = lower(address)),
  sent_by  text not null,
  sent_at  timestamptz not null default now()
);

alter table signup_reminders enable row level security;
