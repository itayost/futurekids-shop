// The email campaign tables, one statement per item. Every statement is
// idempotent. Shared by scripts/create-email-campaign-tables.mjs and the
// in-memory Postgres used by tests (src/test/pg.ts).
export const EMAIL_CAMPAIGN_SCHEMA = [
  // draft_key is the screen that first saved the draft. revision goes up with
  // every save, editor is the screen that saved last, and tested_revision is
  // the revision a test send went out with. bounce_guard_from is set by a
  // resume: the bounce guard then counts only the sends after it.
  `CREATE TABLE IF NOT EXISTS email_campaigns (
  id              bigserial PRIMARY KEY,
  draft_key       text UNIQUE,
  name            text NOT NULL DEFAULT '',
  subject         text NOT NULL DEFAULT '',
  preheader       text NOT NULL DEFAULT '',
  headline        text NOT NULL DEFAULT '',
  body            text NOT NULL DEFAULT '',
  button_label    text NOT NULL DEFAULT '',
  button_url      text NOT NULL DEFAULT '',
  image_url       text,
  status          text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','sending','paused','done')),
  audience        text CHECK (audience IN ('all','non_buyers')),
  dry_run         boolean NOT NULL DEFAULT false,
  note            text NOT NULL DEFAULT '',
  revision        int NOT NULL DEFAULT 1,
  editor          text NOT NULL DEFAULT '',
  tested_revision int,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  started_at      timestamptz,
  finished_at     timestamptz,
  bounce_guard_from timestamptz
)`,
  // For tables made before the column existed.
  `ALTER TABLE email_campaigns ADD COLUMN IF NOT EXISTS bounce_guard_from timestamptz`,
  // At most one campaign is sending or paused at a time.
  `CREATE UNIQUE INDEX IF NOT EXISTS email_campaigns_one_open
  ON email_campaigns ((true)) WHERE status IN ('sending','paused')`,

  `CREATE TABLE IF NOT EXISTS email_campaign_recipients (
  campaign_id    bigint NOT NULL REFERENCES email_campaigns (id) ON DELETE CASCADE,
  email          text NOT NULL,
  first_name     text NOT NULL DEFAULT '',
  status         text NOT NULL DEFAULT 'queued' CHECK (status IN
                   ('queued','sending','sent','dry_run','failed','unknown','skipped','cancelled')),
  attempts       int NOT NULL DEFAULT 0,
  claimed_at     timestamptz,
  sent_at        timestamptz,
  resend_id      text,
  last_error     text NOT NULL DEFAULT '',
  clicked_at     timestamptz,
  bounced_at     timestamptz,
  complained_at  timestamptz,
  unsubscribed_at timestamptz,
  PRIMARY KEY (campaign_id, email)
)`,
  `CREATE INDEX IF NOT EXISTS email_campaign_recipients_queued
  ON email_campaign_recipients (campaign_id) WHERE status = 'queued'`,
  `CREATE INDEX IF NOT EXISTS email_campaign_recipients_claimed ON email_campaign_recipients (claimed_at)`,
  `CREATE INDEX IF NOT EXISTS email_campaign_recipients_resend_id
  ON email_campaign_recipients (resend_id) WHERE resend_id IS NOT NULL`,
  `CREATE INDEX IF NOT EXISTS email_campaign_recipients_email ON email_campaign_recipients (email)`,

  `CREATE TABLE IF NOT EXISTS email_bounces (
  email      text PRIMARY KEY,
  bounced_at timestamptz NOT NULL DEFAULT now(),
  source     text NOT NULL
)`,
];
