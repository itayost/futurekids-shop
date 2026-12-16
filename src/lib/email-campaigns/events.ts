import { sql } from '@/lib/db';
import { unsubscribeEmailFromClub } from '@/lib/club-unsubscribe';
import { addressDomain, bareAddress } from './address';

// Confirmed with the Resend docs (resend.com/docs/webhooks/emails/bounced and .../complained):
// { type, created_at, data: { email_id, to: string[], tags: Record<string,string>, ... } }.
// email.bounced adds data.bounce { type: 'Permanent' | 'Temporary', subType, message };
// email.complained has no `bounce`. Tags arrive as an object, not a list.
// Not in the docs: that the sender's `campaign` tag comes back unchanged (our own convention).
//
// The Resend team also sends for other domains, and a webhook cannot be limited
// to one domain, so an event counts only when data.from is on the shop's own
// sender domain (the domain of EMAIL_FROM, the sender of every shop email).
// With EMAIL_FROM unset or without a domain, every event is ignored.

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

  // `Name <>` or `Name <foo>` is no address: never stored, never used to mark a row.
  const addresses = (to as string[]).map(bareAddress).filter((address) => address.includes('@'));
  if (addresses.length === 0) return null;

  const tag = isRecord(tags) ? tags.campaign : undefined;
  const campaignId = typeof tag === 'string' && /^\d{1,15}$/.test(tag) ? Number(tag) : null;
  return {
    type: event.type,
    addresses,
    emailId: typeof emailId === 'string' && emailId !== '' ? emailId : null,
    campaignId,
    bounceType: isRecord(bounce) && typeof bounce.type === 'string' ? bounce.type : null,
  };
}

/** True only when the event's sender is on the shop's own sender domain. */
function sentByShop(event: unknown, env: NodeJS.ProcessEnv): boolean {
  const shop = addressDomain(env.EMAIL_FROM ?? '');
  if (!shop || !isRecord(event) || !isRecord(event.data)) return false;
  const { from } = event.data;
  return typeof from === 'string' && addressDomain(from) === shop;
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
export async function handleResendEvent(event: unknown, env: NodeJS.ProcessEnv = process.env): Promise<ResendEventResult> {
  if (!sentByShop(event, env)) return 'ignored';
  const p = parse(event);
  if (!p) return 'ignored';

  if (p.type === 'email.bounced') {
    if (p.bounceType?.toLowerCase() !== 'permanent') return 'ignored';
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
