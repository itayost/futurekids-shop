import { sql } from '@/lib/db';
import { unsubscribeEmailFromClub } from '@/lib/club-unsubscribe';

// Payloads confirmed with the Resend docs (resend.com/docs/webhooks/emails/bounced):
// { type, created_at, data: { email_id, to: string[], tags: Record<string,string>,
// bounce: { type: 'Permanent' | 'Temporary', subType, message } } }. Tags arrive as an
// object, not a list. email.complained has the same data shape without `bounce`.

export type ResendEventResult = 'bounce' | 'complaint' | 'ignored';

interface Parsed {
  type: string;
  addresses: string[];
  emailId: string | null;
  campaignId: number | null;
  bounceType: string | null;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function parse(event: unknown): Parsed | null {
  if (!isRecord(event) || typeof event.type !== 'string' || !isRecord(event.data)) return null;
  const { to, email_id: emailId, tags, bounce } = event.data;
  if (!Array.isArray(to) || to.length === 0 || !to.every((a) => typeof a === 'string' && a.trim() !== '')) return null;

  const tag = isRecord(tags) ? tags.campaign : undefined;
  const campaignId = typeof tag === 'string' && /^\d{1,15}$/.test(tag) ? Number(tag) : null;
  return {
    type: event.type,
    addresses: (to as string[]).map((a) => a.trim().toLowerCase()),
    emailId: typeof emailId === 'string' && emailId !== '' ? emailId : null,
    campaignId,
    bounceType: isRecord(bounce) && typeof bounce.type === 'string' ? bounce.type : null,
  };
}

/** The two columns a webhook can set; fixed statements, no dynamic identifiers. */
type Mark = 'bounced' | 'complained';

const byResendId = (mark: Mark, resendId: string) =>
  mark === 'bounced'
    ? sql`UPDATE email_campaign_recipients SET bounced_at = COALESCE(bounced_at, NOW())
          WHERE resend_id = ${resendId} RETURNING 1 AS hit`
    : sql`UPDATE email_campaign_recipients SET complained_at = COALESCE(complained_at, NOW())
          WHERE resend_id = ${resendId} RETURNING 1 AS hit`;

const byCampaign = (mark: Mark, campaignId: number, address: string) =>
  mark === 'bounced'
    ? sql`UPDATE email_campaign_recipients SET bounced_at = COALESCE(bounced_at, NOW())
          WHERE campaign_id = ${campaignId} AND email = ${address}`
    : sql`UPDATE email_campaign_recipients SET complained_at = COALESCE(complained_at, NOW())
          WHERE campaign_id = ${campaignId} AND email = ${address}`;

/** Sets the time once, matched by the Resend id or else by the campaign tag and the address. */
async function markRecipient(mark: Mark, p: Parsed, address: string): Promise<void> {
  const hit = p.emailId ? await byResendId(mark, p.emailId) : [];
  if (hit.length > 0 || p.campaignId === null) return;
  await byCampaign(mark, p.campaignId, address);
}

/** Records a Resend event. Throws when storing fails, so the caller can ask Resend to retry. */
export async function handleResendEvent(event: unknown): Promise<ResendEventResult> {
  const p = parse(event);
  if (!p) return 'ignored';

  if (p.type === 'email.bounced') {
    if (p.bounceType !== 'Permanent') return 'ignored';
    for (const address of p.addresses) {
      await sql`
        INSERT INTO email_bounces (email, source) VALUES (${address}, 'resend-webhook')
        ON CONFLICT DO NOTHING`;
      await markRecipient('bounced', p, address);
    }
    return 'bounce';
  }

  if (p.type === 'email.complained') {
    for (const address of p.addresses) {
      await unsubscribeEmailFromClub(address);
      await markRecipient('complained', p, address);
    }
    return 'complaint';
  }

  return 'ignored';
}
