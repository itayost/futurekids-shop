// Sends the members-club welcome email (coupon inside, or the sale while one
// runs). Shared by the subscribe route and the cron's deferred-welcome delivery
// (phase 0) so the payload cannot drift between the two senders. The offer is
// picked at send time, so a welcome held over Shabbat matches the site the day
// it lands. Fail-soft like sendEmail: returns false on failure, never throws.

import { sendEmail } from '@/lib/email';
import { buildWelcomeEmailHtml, welcomeEmailSubject } from '@/lib/welcome-email';
import { buildUnsubscribeUrl } from '@/lib/unsubscribe';
import { clubPopupOffer } from '@/lib/club-popup';

export function sendWelcomeEmail(params: {
  email: string;
  firstName?: string;
}): Promise<boolean> {
  const unsubscribeUrl = buildUnsubscribeUrl(params.email);
  const offer = clubPopupOffer(Date.now());
  return sendEmail({
    toEmail: params.email,
    toName: params.firstName,
    subject: welcomeEmailSubject(offer),
    html: buildWelcomeEmailHtml({
      firstName: params.firstName,
      offer,
      unsubscribeUrl,
    }),
    unsubscribeUrl,
  });
}
