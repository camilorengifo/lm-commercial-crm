-- Emails the broker already sent from their own mailbox.
-- The CRM records the message. It does not send it, complete a task,
-- or change a follow-up. A response is optional and stays on the same row.
-- client_reply is something the customer said.
-- broker_result is the broker's own outcome, such as an unanswered call.

ALTER TABLE public.activities
  ADD COLUMN IF NOT EXISTS confirmed_outreach_type TEXT,
  ADD COLUMN IF NOT EXISTS email_response_kind TEXT,
  ADD COLUMN IF NOT EXISTS email_response_text TEXT,
  ADD COLUMN IF NOT EXISTS email_response_at TIMESTAMPTZ;

ALTER TABLE public.activities
  DROP CONSTRAINT IF EXISTS activities_email_response_kind_chk;

ALTER TABLE public.activities
  ADD CONSTRAINT activities_email_response_kind_chk
  CHECK (
    email_response_kind IS NULL
    OR email_response_kind IN ('client_reply', 'broker_result')
  );

ALTER TABLE public.activities
  DROP CONSTRAINT IF EXISTS activities_email_response_complete_chk;

ALTER TABLE public.activities
  ADD CONSTRAINT activities_email_response_complete_chk
  CHECK (
    (
      email_response_kind IS NULL
      AND email_response_text IS NULL
      AND email_response_at IS NULL
    )
    OR (
      email_response_kind IS NOT NULL
      AND email_response_text IS NOT NULL
      AND char_length(btrim(email_response_text)) > 0
      AND email_response_at IS NOT NULL
    )
  );

COMMENT ON COLUMN public.activities.confirmed_outreach_type IS
  'Outreach type of an email the broker confirmed they already sent. Null on drafts, notes, and other activities.';

COMMENT ON COLUMN public.activities.email_response_kind IS
  'client_reply is the customer. broker_result is the broker''s own outcome and is not a customer reply.';

NOTIFY pgrst, 'reload schema';
