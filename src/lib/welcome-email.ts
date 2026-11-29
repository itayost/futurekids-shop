// Builds the members-club welcome email. Pure function so it can be unit
// tested; the HTML is table-based with inline styles only, which is what email
// clients reliably render. Brand: cream background, charcoal ink, pink CTA.

import type { ClubOffer } from './club-popup';
import { SALE } from './sale';

export const WELCOME_EMAIL_SUBJECT = 'ברוכים הבאים למועדון KidCode - קוד הנחה בפנים';

// During a sale the email carries no code (checkout rejects coupons then), so
// the subject cannot promise one.
export function welcomeEmailSubject(offer: ClubOffer): string {
  return offer.kind === 'sale'
    ? `ברוכים הבאים למועדון KidCode - ${SALE.percent}% הנחה במבצע ${SALE.name}`
    : WELCOME_EMAIL_SUBJECT;
}

const SITE_URL = 'https://www.kidcode.org.il';
const INK = '#545454';
const CREAM = '#fefce8';
const PINK = '#ec4899';

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// The offer paragraph and, for a coupon, the code box. During a sale the price
// already carries the discount, so there is nothing to type in.
function offerHtml(offer: ClubOffer): string {
  if (offer.kind === 'sale') {
    return `<p style="margin:0 0 20px;font-size:15px;line-height:1.6;">
תודה שהצטרפת למועדון החברים של KidCode - ספרי מדע וטכנולוגיה לילדים.
עכשיו במבצע ${SALE.name} יש <strong>${SALE.percent}% הנחה על כל האתר</strong>, ${SALE.dates}.
ההנחה כבר כלולה במחירים, בלי קוד.
</p>`;
  }
  return `<p style="margin:0 0 20px;font-size:15px;line-height:1.6;">
תודה שהצטרפת למועדון החברים של KidCode - ספרי מדע וטכנולוגיה לילדים.
מגיעה לך <strong>10% הנחה על ההזמנה הראשונה</strong> עם הקוד הבא:
</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
<tr>
<td align="center" style="padding:0 0 20px;">
<div style="display:inline-block;border:3px dashed ${INK};border-radius:16px;background-color:${CREAM};padding:14px 32px;">
<span style="font-family:Courier,monospace;font-size:28px;font-weight:bold;letter-spacing:4px;color:${INK};direction:ltr;unicode-bidi:embed;">${escapeHtml(offer.code)}</span>
</div>
</td>
</tr>
</table>`;
}

function footnoteHtml(offer: ClubOffer): string {
  return offer.kind === 'sale'
    ? 'בתור חברי מועדון, תשמעו מאיתנו ראשונים על מבצעים וספרים חדשים.'
    : 'איך משתמשים? מזינים את הקוד בשדה הקופון בעמוד התשלום וההנחה תחושב אוטומטית.';
}

export function buildWelcomeEmailHtml(params: {
  firstName?: string;
  offer: ClubOffer;
  unsubscribeUrl: string;
}): string {
  const greeting = params.firstName ? `היי ${escapeHtml(params.firstName)}!` : 'היי!';
  const subject = welcomeEmailSubject(params.offer);

  return `<!DOCTYPE html>
<html dir="rtl" lang="he">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${subject}</title>
</head>
<body style="margin:0;padding:0;background-color:${CREAM};direction:rtl;text-align:right;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:${CREAM};padding:24px 0;">
<tr>
<td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background-color:#ffffff;border:4px solid ${INK};border-radius:24px;overflow:hidden;">
<tr>
<td style="border-bottom:4px solid ${INK};">
<img src="${SITE_URL}/emails/welcome.jpg" alt="ברוכים הבאים למועדון KidCode - כיף שבאת!" width="512" height="250" border="0" style="display:block;width:100%;max-width:512px;height:auto;">
</td>
</tr>
<tr>
<td style="padding:28px 24px;font-family:Arial,Helvetica,sans-serif;color:${INK};">
<p style="margin:0 0 12px;font-size:18px;font-weight:bold;">${greeting}</p>
${offerHtml(params.offer)}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
<tr>
<td align="center" style="padding:0 0 24px;">
<a href="${SITE_URL}" style="display:inline-block;background-color:${PINK};color:#ffffff;font-family:Arial,Helvetica,sans-serif;font-size:17px;font-weight:bold;text-decoration:none;border:3px solid ${INK};border-radius:12px;padding:14px 36px;">לקנייה באתר</a>
</td>
</tr>
</table>
<p style="margin:0;font-size:13px;line-height:1.6;color:#6b7280;">
${footnoteHtml(params.offer)}
</p>
</td>
</tr>
<tr>
<td style="background-color:#f9fafb;border-top:2px solid ${INK};padding:16px 24px;text-align:center;">
<p style="margin:0 0 6px;font-family:Arial,Helvetica,sans-serif;font-size:12px;color:#6b7280;line-height:1.6;">
KidCode - ספרי מדע וטכנולוגיה לילדים<br>
<a href="${SITE_URL}" style="color:${PINK};">${SITE_URL.replace('https://', '')}</a>
</p>
<p style="margin:0;font-family:Arial,Helvetica,sans-serif;font-size:11px;color:#9ca3af;">
<a href="${params.unsubscribeUrl}" style="color:#9ca3af;">להסרה מרשימת התפוצה</a>
</p>
</td>
</tr>
</table>
</td>
</tr>
</table>
</body>
</html>`;
}
