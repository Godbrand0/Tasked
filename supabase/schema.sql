-- ============================================================================
-- Taskify — Supabase (Postgres) schema
-- ============================================================================
--
-- Taskify.sol is the source of truth for anything that moves money or gates
-- a permission (registration, escrow, votes, payouts). This database never
-- overrides on-chain state. It exists for three reasons only:
--
--   1. OFF-CHAIN CONTENT the contract intentionally doesn't store because
--      it's too expensive or the wrong shape for chain storage — task
--      descriptions, tags, images, comments, bios, linked-account handles.
--
--   2. AN INDEXED CACHE/MIRROR of on-chain state, kept in sync by a backend
--      event indexer (listens to Taskify.sol events, e.g. via viem +
--      a queue/cron). Lets the UI list/search/paginate/filter tasks and
--      users without hammering the RPC endpoint on every page load.
--      Tables in this category are marked "[on-chain cache]" below —
--      never write to them from client code; only the indexer's
--      service-role connection should.
--
--   3. PURELY OFF-CHAIN app concerns that have no on-chain equivalent at
--      all — notification preferences, a notification feed, OAuth profile
--      metadata.
--
-- Wallet address is the identity key throughout (not Supabase's built-in
-- email/OAuth auth). Auth is assumed to be Sign-In-With-Ethereum: the
-- backend verifies a signature and mints a Supabase JWT with the wallet
-- address as a custom claim, e.g. `auth.jwt() ->> 'address'`. RLS policies
-- below reference that claim — adjust the claim name to match whatever
-- SIWE integration is actually wired up.
--
-- Conventions:
--   - Addresses are stored lowercased (`address = lower(address)` check) —
--     always lowercase before querying or inserting.
--   - Token amounts and vote weights are raw base units (18 decimals for
--     MUSD/MEZO), stored as `text`, not `numeric` — PostgREST serializes
--     `numeric` as a bare JSON number, and 18-decimal amounts routinely
--     exceed Number.MAX_SAFE_INTEGER, so any standard JSON.parse (including
--     inside supabase-js) silently corrupts them. `text` round-trips exactly;
--     parse with BigInt(value) and format with the same helpers the
--     frontend already uses (formatUnits).
--   - All on-chain timestamps are `timestamptz`, converted from the
--     contract's unix-seconds `block.timestamp`.
-- ============================================================================

create extension if not exists "pgcrypto"; -- gen_random_uuid()

-- ── Enums ───────────────────────────────────────────────────────────────────

create type user_role as enum ('creator', 'contributor');
create type task_status as enum (
  'GRANT_PENDING', 'OPEN', 'ASSIGNED', 'IN_PROGRESS', 'SUBMITTED',
  'FUNDS_RELEASED', 'CANCELLED', 'EXPIRED', 'GRANT_REJECTED'
);
create type funding_type as enum ('self', 'grant');
create type task_kind as enum ('development', 'community');
create type notification_type as enum (
  'task_assigned', 'work_submitted', 'funds_released', 'grant_vote_opened', 'wave_reward_ready',
  'task_applied', 'community_task_joined', 'task_comment', 'comment_reply', 'submission_feedback',
  'new_dev_task', 'new_community_task',
  'task_flagged', 'task_reported', 'creator_reported', 'task_approved', 'task_removed'
);

-- ============================================================================
-- 1. OFF-CHAIN CONTENT
-- ============================================================================

-- Canonical email for one-identity-per-wallet checks (see migrations/0018 and
-- lib/email-normalize.ts, which must match): lowercase; for gmail.com /
-- googlemail.com also drop dots and any +tag in the local part.
create or replace function normalize_email(raw text) returns text
language sql immutable strict as $$
  select case
    when split_part(lower(btrim(raw)), '@', 2) in ('gmail.com', 'googlemail.com')
      then replace(split_part(split_part(lower(btrim(raw)), '@', 1), '+', 1), '.', '') || '@gmail.com'
    else lower(btrim(raw))
  end
$$;

-- Off-chain extension of the on-chain User (users_onchain, below). One row
-- per wallet, created the first time that address touches the app (doesn't
-- require on-chain registration — e.g. a visitor who links GitHub/X before
-- registering).
create table profiles (
  address              text primary key check (address = lower(address)),
  display_name         text, -- optional off-chain override — Taskify.sol has no setUsername, the on-chain username is permanent
  bio                  text,
  github_handle        text,
  github_display_name  text,
  github_avatar_url    text,
  x_handle             text,
  x_display_name       text,
  x_avatar_url         text,
  google_email         text, -- the required identity as of the Google-first registration flow
  google_name          text,
  google_avatar_url    text,
  google_email_normalized text generated always as (normalize_email(google_email)) stored, -- unique; see migrations/0018
  custom_avatar_url    text, -- user-uploaded profile picture (data URI), takes priority over provider avatars
  email                text, -- optional, opt-in; only used to mirror in-app notifications
  notification_prefs   jsonb not null default jsonb_build_object(
    'task_assigned', true,
    'work_submitted', true,
    'funds_released', true,
    'grant_vote_opened', true,
    'wave_reward_ready', true,
    'task_comment', true,
    'comment_reply', true
  ),
  email_verified       boolean not null default false,
  email_verification_sent_at timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

create unique index profiles_google_email_normalized_key
  on profiles (google_email_normalized)
  where google_email_normalized is not null;

-- Rich task content the contract doesn't store (Task.sol only persists
-- `title`). One row per on-chain task id — created off-chain at the same
-- moment createTask/createCommunityTask is submitted (client writes this
-- row right before/after the transaction; task_id is only final once the
-- TaskCreated event confirms, so consider writing with a client-generated
-- draft id and reconciling on confirmation, or writing after confirmation
-- and accepting a brief "task exists on-chain but has no description yet"
-- window).
create table task_content (
  task_id              bigint primary key, -- matches Taskify.sol's on-chain taskId
  description          text not null,
  tags                 text[] not null default '{}',
  github_repo_url      text,
  grant_justification  text,
  images               text[] not null default '{}', -- Supabase Storage URLs
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

-- Development-task applications. applyForTask() on-chain only records
-- (task_id, applicant, timestamp) — the motivation text a contributor
-- writes has nowhere on-chain to live.
create table task_applications (
  id               uuid primary key default gen_random_uuid(),
  task_id          bigint not null,
  applicant_address text not null references profiles(address),
  motivation       text not null,
  applied_at       timestamptz not null default now(), -- indexer overwrites with on-chain event timestamp once confirmed
  created_at       timestamptz not null default now(),
  unique (task_id, applicant_address)
);

-- Development-task work submissions. submitTask() on-chain only flips
-- Status to Submitted — the PR/issue links the assignee is actually
-- submitting for review have nowhere on-chain to live. One row per task
-- (a task has at most one assignee at a time).
create table task_submissions (
  task_id          bigint primary key,
  assignee_address text not null references profiles(address),
  pr_url           text not null,
  issue_url        text,
  payout_tx_hash   text, -- approveAndRelease() tx hash, set once the creator approves — lets anyone verify the payout directly
  submitted_at     timestamptz not null default now()
);

-- Discussion thread on a task (any task, any registered visitor), with
-- one-level reply support. Entirely off-chain and social — never gates
-- anything the contract cares about.
create table task_comments (
  id            uuid primary key default gen_random_uuid(),
  task_id       bigint not null,
  author_address text not null references profiles(address),
  body          text not null,
  reply_to      uuid references task_comments(id) on delete cascade,
  created_at    timestamptz not null default now()
);
create index task_comments_task_id_idx on task_comments(task_id);
create index task_comments_reply_to_idx on task_comments(reply_to);

-- Threaded feedback on one participant's community-task submission. The task
-- owner asks for changes; that participant can reply. Off-chain only —
-- joinCommunityTask() is one-shot on-chain and selectWinners() never reads
-- submission content, so this is the real review surface.
create table submission_feedback (
  id                  uuid primary key default gen_random_uuid(),
  task_id             bigint not null,
  participant_address text not null references profiles(address), -- whose submission the thread is about
  author_address      text not null references profiles(address), -- who wrote this message (owner or that participant)
  body                text not null,
  created_at          timestamptz not null default now()
);
create index submission_feedback_thread_idx on submission_feedback(task_id, participant_address, created_at);

-- ============================================================================
-- 2. ON-CHAIN CACHE — populated only by the event indexer (service-role
--    writes only). Never accept client writes to these tables; the contract
--    is the only valid source for their data.
-- ============================================================================

-- [on-chain cache] mirrors Taskify.sol's `users` mapping.
create table users_onchain (
  address                 text primary key check (address = lower(address)),
  username                text not null,
  role                    user_role not null,
  experience_level        smallint not null default 0,
  tasks_completed         bigint not null default 0,
  total_earned            text not null default '0', -- raw base units, as text — see header note
  github_verified         boolean not null default false,
  x_verified              boolean not null default false,
  registered_at           timestamptz not null,
  last_experience_update  timestamptz not null,
  last_synced_block       bigint not null,
  last_synced_at          timestamptz not null default now()
);
create index users_onchain_role_idx on users_onchain(role);

-- [on-chain cache] mirrors Taskify.sol's `tasks` mapping (the fields the
-- contract actually stores — pairs with task_content for the rest).
create table tasks (
  id                bigint primary key, -- on-chain taskId
  creator_address   text not null references users_onchain(address),
  title             text not null,
  amount            text not null,   -- raw base units, as text — see header note
  token_address     text not null,
  experience_min    smallint not null default 0,
  experience_max    smallint not null default 0,
  status            task_status not null,
  funding_type      funding_type not null,
  kind              task_kind not null,
  max_winners       smallint,           -- community only
  assignee_address  text references users_onchain(address), -- development only
  winners           text[],             -- community only, set on WinnersSelected
  deadline          timestamptz not null,
  created_at        timestamptz not null,
  tx_hash_created   text not null,
  last_synced_block bigint not null,
  last_synced_at    timestamptz not null default now()
);
create index tasks_status_idx on tasks(status);
create index tasks_kind_idx on tasks(kind);
create index tasks_creator_idx on tasks(creator_address);
create index tasks_assignee_idx on tasks(assignee_address);

-- [on-chain cache] mirrors taskApplicantAppliedAt for Development tasks —
-- lets the UI show "applied" state without an RPC call per row. The
-- motivation text itself lives in task_applications (off-chain-only).
create table task_applicants_onchain (
  task_id          bigint not null,
  applicant_address text not null references users_onchain(address),
  applied_at       timestamptz not null,
  primary key (task_id, applicant_address)
);

-- [on-chain cache] mirrors taskApplicantAppliedAt + taskSubmissions for
-- Community tasks (join() call + proof URL). The contract is still the
-- authority on proof_url content — this is a read cache for fast listing.
create table community_submissions (
  task_id             bigint not null,
  participant_address text not null references users_onchain(address),
  proof_url           text not null,
  joined_at           timestamptz not null,
  is_winner           boolean not null default false, -- set on WinnersSelected
  payout_tx_hash      text, -- selectWinners() tx hash, set alongside is_winner — same hash for every winner in the batch
  primary key (task_id, participant_address)
);
create index community_submissions_task_idx on community_submissions(task_id);

-- [on-chain cache] mirrors Taskify.sol's `patrons` mapping.
create table patrons_onchain (
  address          text primary key references users_onchain(address),
  total_deposited  text not null default '0',
  tier             smallint not null default 99,
  last_synced_at   timestamptz not null default now()
);

-- [on-chain cache] mirrors `grantVotes` + aggregated GrantVoted events.
create table grant_votes_onchain (
  task_id       bigint primary key references tasks(id),
  votes_for     text not null default '0',
  votes_against text not null default '0',
  deadline      timestamptz not null,
  executed      boolean not null default false,
  approved      boolean -- null until GrantExecuted fires
);

-- [on-chain cache] individual votes, for a transparent per-task voter list.
create table grant_voters_onchain (
  task_id      bigint not null references grant_votes_onchain(task_id),
  voter_address text not null references users_onchain(address),
  support      boolean not null,
  weight       text not null,
  voted_at     timestamptz not null,
  primary key (task_id, voter_address)
);

-- [on-chain cache] mirrors waveSnapshots.
create table wave_snapshots_onchain (
  wave_id      bigint primary key,
  pool_amount  text not null,
  total_tasks  integer not null,
  started_at   timestamptz not null,
  finished_at  timestamptz not null
);

-- [on-chain cache] mirrors waveClaims / WaveRewardClaimed events.
create table wave_claims_onchain (
  wave_id         bigint not null references wave_snapshots_onchain(wave_id),
  creator_address text not null references users_onchain(address),
  reward_amount   text not null,
  claimed_at      timestamptz not null,
  tx_hash         text not null,
  primary key (wave_id, creator_address)
);

-- Indexer bookkeeping — where the event-listener resumes from after a
-- restart. One row per chain (testnet/mainnet) if ever indexing both.
create table indexer_state (
  chain_id          bigint primary key,
  last_synced_block bigint not null,
  updated_at        timestamptz not null default now()
);

-- ============================================================================
-- 3. PURELY OFF-CHAIN APP CONCERNS
-- ============================================================================

-- Notification feed, generated by the indexer when a relevant on-chain
-- event fires for a given address (cross-referenced against
-- profiles.notification_prefs before insert).
create table notifications (
  id                uuid primary key default gen_random_uuid(),
  recipient_address text not null references profiles(address),
  type              notification_type not null,
  task_id           bigint,
  read              boolean not null default false,
  created_at        timestamptz not null default now()
);
create index notifications_recipient_idx on notifications(recipient_address, read);

-- One row per task already broadcast to new-task subscribers (insert = race guard).
create table task_broadcasts (
  task_id    bigint primary key,
  created_at timestamptz not null default now()
);

-- One-time gas sponsorship for first-time contributors — Mezo gas is BTC, so
-- a brand-new wallet can't call registerUser without first acquiring some.
-- /api/gas-drip sends a small fixed BTC amount to an eligible new wallet and
-- records it here; one drip per Google identity, one per address (the unique
-- constraints are the race guard). See GAS_DRIP.md.
create table gas_drips (
  id          uuid primary key default gen_random_uuid(),
  google_sub  text not null unique,
  address     text not null unique check (address = lower(address)),
  tx_hash     text,            -- null while a pre-send reservation; set once the transfer confirms
  amount      text not null,   -- wei, as text — see header note
  ip_hash     text,
  created_at  timestamptz not null default now()
);
create index gas_drips_created_at_idx on gas_drips(created_at);

-- ============================================================================
-- Row Level Security
-- ============================================================================
-- Assumes a SIWE-issued JWT with the wallet address in a custom claim,
-- referenced here as auth.jwt() ->> 'address'. Swap for whatever the actual
-- auth bridge produces.

alter table profiles enable row level security;
alter table task_content enable row level security;
alter table task_applications enable row level security;
alter table task_submissions enable row level security;
alter table task_comments enable row level security;
alter table submission_feedback enable row level security;
alter table gas_drips enable row level security;
-- gas_drips: no client policies — service-role API route only.
alter table notifications enable row level security;

-- On-chain cache tables: world-readable, writes restricted to the
-- indexer's service-role key (service_role bypasses RLS by default in
-- Supabase, so no explicit write policy is needed/should be added here —
-- that's what keeps client code from ever mutating chain-derived data).
alter table users_onchain enable row level security;
alter table tasks enable row level security;
alter table task_applicants_onchain enable row level security;
alter table community_submissions enable row level security;
alter table patrons_onchain enable row level security;
alter table grant_votes_onchain enable row level security;
alter table grant_voters_onchain enable row level security;
alter table wave_snapshots_onchain enable row level security;
alter table wave_claims_onchain enable row level security;

create policy "public read" on users_onchain for select using (true);
create policy "public read" on tasks for select using (true);
create policy "public read" on task_applicants_onchain for select using (true);
create policy "public read" on community_submissions for select using (true);
create policy "public read" on patrons_onchain for select using (true);
create policy "public read" on grant_votes_onchain for select using (true);
create policy "public read" on grant_voters_onchain for select using (true);
create policy "public read" on wave_snapshots_onchain for select using (true);
create policy "public read" on wave_claims_onchain for select using (true);

create policy "public read" on profiles for select using (true);
-- Private columns (email, google_email, google_email_normalized,
-- notification_prefs) are not readable with the anon key — see
-- migrations/0019_hide_private_profile_columns.sql.
revoke select on profiles from anon, authenticated;
grant select (address, display_name, bio, github_handle, github_display_name, github_avatar_url,
  x_handle, x_display_name, x_avatar_url, google_name, google_avatar_url, custom_avatar_url,
  created_at, updated_at) on profiles to anon, authenticated;
create policy "own profile write" on profiles
  for insert with check (address = auth.jwt() ->> 'address');
create policy "own profile update" on profiles
  for update using (address = auth.jwt() ->> 'address');

create policy "public read" on task_content for select using (true);
create policy "creator writes own task content" on task_content
  for insert with check (
    task_id in (select id from tasks where creator_address = auth.jwt() ->> 'address')
  );
create policy "creator updates own task content" on task_content
  for update using (
    task_id in (select id from tasks where creator_address = auth.jwt() ->> 'address')
  );

create policy "public read" on task_applications for select using (true);
create policy "own application write" on task_applications
  for insert with check (applicant_address = auth.jwt() ->> 'address');

create policy "public read" on task_submissions for select using (true);
create policy "own submission write" on task_submissions
  for insert with check (assignee_address = auth.jwt() ->> 'address');
create policy "own submission update" on task_submissions
  for update using (assignee_address = auth.jwt() ->> 'address');

create policy "public read" on task_comments for select using (true);
create policy "own comment write" on task_comments
  for insert with check (author_address = auth.jwt() ->> 'address');

create policy "public read" on submission_feedback for select using (true);
-- writes go through the service-role API route (app/api/submissions/feedback),
-- which checks the author is the task creator or the participant themselves

create policy "own notifications only" on notifications
  for select using (recipient_address = auth.jwt() ->> 'address');
create policy "mark own notifications read" on notifications
  for update using (recipient_address = auth.jwt() ->> 'address');

-- ============================================================================
-- TASK MODERATION (see migrations/0020 and frontend/lib/moderation.ts)
-- ============================================================================
-- Tasks are on-chain and only their creator can cancel them, so this only
-- controls what Taskify shows. Service_role only: RLS on, no policies.

-- Words and phrases that send a new or edited task to admin review instead of
-- going live. Matched case-insensitively as whole words (lib/moderation.ts).
create table moderation_keywords (
  term       text primary key check (term = lower(btrim(term)) and term <> ''),
  created_at timestamptz not null default now()
);

insert into moderation_keywords (term) values
  -- gambling
  ('casino'), ('gambling'), ('betting'), ('sportsbook'), ('slots'), ('poker'),
  -- scams and wallet theft
  ('seed phrase'), ('recovery phrase'), ('private key'), ('mnemonic'),
  ('guaranteed returns'), ('guaranteed profit'), ('double your'), ('100x'),
  ('presale'), ('pre-sale'), ('airdrop claim'), ('claim airdrop'),
  ('drainer'), ('send funds'), ('connect your wallet'), ('giveaway'),
  -- adult content
  ('porn'), ('nsfw'), ('onlyfans'), ('escort'), ('nude'), ('nudes'), ('xxx'), ('sex'),
  -- drugs and weapons
  ('cocaine'), ('heroin'), ('meth'), ('mdma'), ('fentanyl'), ('cannabis'),
  ('firearm'), ('firearms'), ('gun'), ('guns'), ('ammo'), ('weapon'), ('weapons'),
  -- fake engagement
  ('buy followers'), ('fake followers'), ('bot followers'), ('fake reviews'),
  ('buy accounts'), ('sell accounts'),
  -- hacking
  ('hack account'), ('hack into'), ('phishing'), ('ddos'), ('carding'), ('stolen'),
  -- advertising (Taskify is for work, not ad placements)
  ('advertise'), ('advertisement'), ('paid ad'), ('sponsored post'), ('paid post')
on conflict do nothing;

alter table moderation_keywords enable row level security;

-- One row per task that has been through moderation. No row = live.
--   pending_review  matched a keyword (or the creator is blocked); hidden until an admin decides
--   approved        an admin cleared it; approved_terms are the matches they saw, so
--                   re-saving the same text doesn't send it back to review
--   hidden          an admin removed it from Taskify
create table task_moderation (
  task_id        bigint primary key,
  status         text not null check (status in ('pending_review', 'approved', 'hidden')),
  flagged_terms  text[] not null default '{}',
  approved_terms text[] not null default '{}',
  note           text,
  reviewed_by    text,
  reviewed_at    timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index task_moderation_status_idx on task_moderation(status);

alter table task_moderation enable row level security;

-- User reports. kind = 'task' (the task itself breaks the rules) or
-- 'creator' (the creator didn't pay as promised; only people who applied to
-- or joined the task on-chain can file one). One report per person per task
-- per kind.
create table moderation_reports (
  id               uuid primary key default gen_random_uuid(),
  kind             text not null check (kind in ('task', 'creator')),
  task_id          bigint not null,
  target_address   text not null check (target_address = lower(target_address)), -- the task's creator
  reporter_address text not null check (reporter_address = lower(reporter_address)),
  reason           text not null,
  details          text check (char_length(details) <= 1000),
  status           text not null default 'open' check (status in ('open', 'resolved', 'dismissed')),
  resolved_by      text,
  resolved_at      timestamptz,
  created_at       timestamptz not null default now(),
  unique (kind, task_id, reporter_address)
);
create index moderation_reports_status_idx on moderation_reports(status, created_at desc);

alter table moderation_reports enable row level security;

-- Admin decisions about a creator. warned shows a badge on their profile;
-- blocked also sends every new task they post to review.
create table creator_standing (
  address    text primary key check (address = lower(address)),
  status     text not null check (status in ('warned', 'blocked')),
  note       text,
  updated_by text,
  updated_at timestamptz not null default now()
);

alter table creator_standing enable row level security;
