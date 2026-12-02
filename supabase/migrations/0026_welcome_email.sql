-- When the one-time welcome email went out (app/api/welcome-email/route.ts).
-- Null = not sent yet. The route claims it with
--   update ... set welcome_email_sent_at = now() where welcome_email_sent_at is null
-- so retries and double clicks send it once.
--
-- Existing users are marked as already welcomed, so nobody who signed up
-- before this shipped gets a surprise "welcome" months later.

alter table profiles add column if not exists welcome_email_sent_at timestamptz;

update profiles set welcome_email_sent_at = coalesce(created_at, now()) where welcome_email_sent_at is null;
