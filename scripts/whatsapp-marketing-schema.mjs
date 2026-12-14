// The stage 2 (WhatsApp marketing) tables, one statement per item. Every
// statement is idempotent. Shared by scripts/create-whatsapp-marketing-tables.mjs
// and the in-memory Postgres used by tests (src/test/pg.ts).
export const MARKETING_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS wa_subscribers (
  phone        text PRIMARY KEY,
  first_name   text NOT NULL DEFAULT '',
  email        text NOT NULL,
  source       text NOT NULL DEFAULT 'popup',
  consent_text text NOT NULL,
  consented_at timestamptz NOT NULL DEFAULT now(),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
)`,
  `CREATE INDEX IF NOT EXISTS wa_subscribers_email ON wa_subscribers (email)`,

  // Every email a number ever joined with: a refusal has to reach all of them,
  // and wa_subscribers.email holds only the latest.
  `CREATE TABLE IF NOT EXISTS wa_subscriber_emails (
  phone      text NOT NULL REFERENCES wa_subscribers (phone) ON DELETE CASCADE,
  email      text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (phone, email)
)`,
  `CREATE INDEX IF NOT EXISTS wa_subscriber_emails_email ON wa_subscriber_emails (email)`,

  // revision goes up with every save of a draft, and editor is the screen that
  // saved it last: a screen that shows an older text does not write over it.
  `CREATE TABLE IF NOT EXISTS wa_templates (
  id           bigserial PRIMARY KEY,
  name         text NOT NULL UNIQUE,
  title        text NOT NULL,
  body         text NOT NULL,
  uses_name    boolean NOT NULL,
  image_url    text,
  button_label text,
  button_url   text,
  status       text NOT NULL CHECK (status IN ('draft','pending','approved','rejected','unavailable')),
  status_note  text NOT NULL DEFAULT '',
  fixes_id     bigint REFERENCES wa_templates (id) ON DELETE SET NULL,
  revision     int NOT NULL DEFAULT 1,
  editor       text NOT NULL DEFAULT '',
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
)`,

  `CREATE TABLE IF NOT EXISTS campaigns (
  id          bigserial PRIMARY KEY,
  template_id bigint NOT NULL REFERENCES wa_templates (id),
  status      text NOT NULL CHECK (status IN ('sending','paused','done')),
  dry_run     boolean NOT NULL,
  note        text NOT NULL DEFAULT '',
  created_at  timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS campaigns_one_open
  ON campaigns (template_id, dry_run) WHERE status <> 'done'`,

  `CREATE TABLE IF NOT EXISTS campaign_recipients (
  campaign_id         bigint NOT NULL REFERENCES campaigns (id) ON DELETE CASCADE,
  phone               text NOT NULL,
  first_name          text NOT NULL DEFAULT '',
  status              text NOT NULL DEFAULT 'queued' CHECK (status IN
                        ('queued','sending','sent','dry_run','failed','unknown','skipped','cancelled')),
  attempts            int NOT NULL DEFAULT 0,
  whatsapp_message_id text,
  error_code          int,
  last_error          text NOT NULL DEFAULT '',
  claimed_at          timestamptz,
  sent_at             timestamptz,
  PRIMARY KEY (campaign_id, phone)
)`,
  `CREATE INDEX IF NOT EXISTS campaign_recipients_queued ON campaign_recipients (campaign_id) WHERE status = 'queued'`,
  `CREATE INDEX IF NOT EXISTS campaign_recipients_claimed ON campaign_recipients (claimed_at)`,
  `CREATE INDEX IF NOT EXISTS campaign_recipients_phone ON campaign_recipients (phone)`,
  `CREATE INDEX IF NOT EXISTS campaign_recipients_wamid
  ON campaign_recipients (whatsapp_message_id) WHERE whatsapp_message_id IS NOT NULL`,
];
