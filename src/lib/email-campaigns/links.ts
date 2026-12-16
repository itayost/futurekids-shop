import crypto from 'crypto';
import { appBaseUrl } from '@/lib/app-url';
import { buildUnsubscribeUrl, decodeUnsubscribeEmail } from '@/lib/unsubscribe';

// Click links are stateless and signed like the unsubscribe links: the address
// travels base64url-encoded and an HMAC over the campaign id and address proves
// the link was issued by us.

function secret(): string {
  return process.env.UNSUBSCRIBE_SECRET || '';
}

function signClick(campaignId: number, email: string): string {
  return crypto
    .createHmac('sha256', secret())
    .update(`click:${campaignId}:${email.toLowerCase()}`)
    .digest('hex');
}

export function clickUrl(campaignId: number, email: string): string {
  const encoded = Buffer.from(email.toLowerCase(), 'utf8').toString('base64url');
  return `${appBaseUrl()}/api/email/click?c=${campaignId}&e=${encoded}&t=${signClick(campaignId, email)}`;
}

export function readClick(
  params: URLSearchParams,
): { campaignId: number; email: string } | null {
  if (!secret()) return null;
  const rawId = params.get('c') ?? '';
  const encoded = params.get('e') ?? '';
  const signature = params.get('t') ?? '';
  if (!/^\d+$/.test(rawId) || !encoded || !signature) return null;
  const campaignId = Number(rawId);
  if (!Number.isSafeInteger(campaignId)) return null;
  const email = decodeUnsubscribeEmail(encoded);
  if (!email) return null;
  const a = Buffer.from(signClick(campaignId, email), 'utf8');
  const b = Buffer.from(signature, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  return { campaignId, email: email.toLowerCase() };
}

export function campaignUnsubscribeUrl(email: string, campaignId: number): string {
  return `${buildUnsubscribeUrl(email)}&c=${campaignId}`;
}

export function withUtm(url: string, campaignId: number): string {
  const parsed = new URL(url);
  parsed.searchParams.set('utm_source', 'email');
  parsed.searchParams.set('utm_medium', 'club');
  parsed.searchParams.set('utm_campaign', String(campaignId));
  return parsed.toString();
}
