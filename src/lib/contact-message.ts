// The contact form's message: what counts as a valid one, and the email the
// shop gets for it. Pure, so that the form and the route share the limits.

import { escapeHtml } from './welcome-email';

export const CONTACT_EMAIL = 'hello@kidcode.org.il';
export const CONTACT_LIMITS = { name: 100, email: 254, subject: 150, message: 5000 } as const;
export const CONTACT_FAILED_TEXT = `ההודעה לא נשלחה. נסו שוב, או כתבו לי ל-${CONTACT_EMAIL}`;

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type ContactMessage = Record<keyof typeof CONTACT_LIMITS, string>;

// Empty for anything missing, too long or not text.
function readText(value: unknown, limit: number): string {
  const text = typeof value === 'string' ? value.trim() : '';
  return text.length <= limit ? text : '';
}

export function parseContactMessage(body: Record<string, unknown>): ContactMessage | null {
  const name = readText(body.name, CONTACT_LIMITS.name);
  const email = readText(body.email, CONTACT_LIMITS.email);
  const subject = readText(body.subject, CONTACT_LIMITS.subject);
  const message = readText(body.message, CONTACT_LIMITS.message);
  if (!name || !email || !subject || !message || !EMAIL_REGEX.test(email)) return null;
  return { name, email, subject: subject.replace(/\s+/g, ' '), message };
}

// Holds nothing that changes between two sends of the same message (no time, no
// id), because sendEmail delivers only an identical email once.
export function buildContactEmail(contact: ContactMessage): { subject: string; html: string } {
  const row = (label: string, value: string) =>
    `<p style="margin:0 0 12px;"><strong>${label}:</strong> ${escapeHtml(value)}</p>`;
  const message = escapeHtml(contact.message).replace(/\r?\n/g, '<br>');
  return {
    subject: `פנייה חדשה מהאתר: ${contact.subject}`,
    html: `<!DOCTYPE html>
<html lang="he" dir="rtl">
<body dir="rtl" style="margin:0;padding:24px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;text-align:right;">
${row('שם', contact.name)}
${row('אימייל', contact.email)}
${row('נושא', contact.subject)}
<p style="margin:0 0 4px;"><strong>הודעה:</strong></p>
<p style="margin:0;">${message}</p>
</body>
</html>`,
  };
}
