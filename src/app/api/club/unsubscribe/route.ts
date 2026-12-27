import { NextRequest } from 'next/server';
import { unsubscribeEmailFromClub } from '@/lib/club-unsubscribe';
import { decodeUnsubscribeEmail, verifyUnsubscribe } from '@/lib/unsubscribe';
import { recordUnsubscribe } from '@/lib/email-campaigns/campaigns';
import { describeError } from '@/lib/cart-sequence/redact';
import { escapeHtml } from '@/lib/welcome-email';

// Unsubscribe target for the links in every marketing email. Opening the link
// only asks: mail security scanners open every link in an email, and would
// remove people who never clicked. The button on the page, or the mail app's own
// unsubscribe button, sends the POST that removes.
// Stateless HMAC link (see lib/unsubscribe.ts); works for club members and
// one-off cart-reminder recipients alike - non-members get a suppressed
// club_members row so future sends skip them.

const BUTTON =
  'display:inline-block;background:#ec4899;color:#fff;font-family:inherit;font-size:16px;font-weight:bold;text-decoration:none;border:3px solid #545454;border-radius:12px;padding:12px 28px;cursor:pointer;';
const BACK_TO_SHOP = `<a href="https://www.kidcode.org.il" style="${BUTTON}">חזרה לאתר</a>`;

// Without an action the form posts to the address of the page, the signed link itself.
const CONFIRM_FORM = `<form method="post" style="margin:0 0 20px;"><button type="submit" style="${BUTTON}">כן, להסיר אותי</button></form>
<a href="https://www.kidcode.org.il" style="color:#545454;font-size:15px;">להישאר ברשימה ולחזור לאתר</a>`;

function htmlPage(title: string, body: string, status: number, actions = BACK_TO_SHOP): Response {
  return new Response(
    `<!DOCTYPE html>
<html dir="rtl" lang="he">
<head><meta charset="utf-8"><meta name="robots" content="noindex"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title></head>
<body style="margin:0;background:#fefce8;font-family:Arial,Helvetica,sans-serif;direction:rtl;">
<div style="max-width:480px;margin:80px auto;background:#fff;border:4px solid #545454;border-radius:24px;padding:32px;text-align:center;">
<h1 style="margin:0 0 12px;color:#545454;font-size:24px;">${title}</h1>
<p style="margin:0 0 20px;color:#545454;font-size:15px;line-height:1.6;">${body}</p>
${actions}
</div>
</body>
</html>`,
    { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } }
  );
}

// The optional c is not signed, so it is untrusted: only ever a whole number,
// used for nothing but the per-campaign count.
async function countForCampaign(rawId: string | null, email: string): Promise<void> {
  if (!rawId || !/^\d+$/.test(rawId)) return;
  const campaignId = Number(rawId);
  if (!Number.isSafeInteger(campaignId)) return;
  try {
    await recordUnsubscribe(campaignId, email);
  } catch (error) {
    console.error('Unsubscribe campaign count failed:', describeError(error));
  }
}

/** The address the link was signed for, or null when the link is not ours. */
function signedEmail(searchParams: URLSearchParams): string | null {
  const email = decodeUnsubscribeEmail(searchParams.get('e') || '');
  return email && verifyUnsubscribe(email, searchParams.get('t') || '') ? email : null;
}

const badLink = () => htmlPage('קישור לא תקין', 'הקישור להסרה אינו תקין או שפג תוקפו.', 400);

/** Asks, and changes nothing. */
export async function GET(request: NextRequest): Promise<Response> {
  const email = signedEmail(new URL(request.url).searchParams);
  if (!email) return badLink();
  return htmlPage(
    'להסיר אותך מרשימת התפוצה?',
    `לא נשלח יותר דיוור אל <bdi dir="ltr" style="font-weight:bold;overflow-wrap:anywhere;">${escapeHtml(email)}</bdi>.`,
    200,
    CONFIRM_FORM
  );
}

/** Removes. Comes from the button on the page and from mail apps (RFC 8058, List-Unsubscribe-Post). */
export async function POST(request: NextRequest): Promise<Response> {
  try {
    const { searchParams } = new URL(request.url);
    const email = signedEmail(searchParams);
    if (!email) return badLink();

    await unsubscribeEmailFromClub(email);
    await countForCampaign(searchParams.get('c'), email);

    return htmlPage(
      'הוסרת מרשימת התפוצה',
      'לא נשלח אליך יותר דיוור מ-KidCode. אפשר להירשם מחדש בכל עת דרך האתר.',
      200
    );
  } catch (error) {
    console.error('Unsubscribe error:', describeError(error));
    return htmlPage('שגיאה', 'אירעה שגיאה, נסו שוב מאוחר יותר.', 500);
  }
}
