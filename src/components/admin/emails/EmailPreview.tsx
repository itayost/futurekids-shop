import { useMemo } from 'react';
import { renderCampaignEmail } from '@/lib/email-campaigns/render';
import type { EmailContent } from '@/lib/email-campaigns/types';
import { Section } from '../whatsapp/Section';

// A member who gave a first name, as the mockup shows her.
const PREVIEW_NAME = 'דנה';
// The links lead nowhere from a preview.
const NO_LINK = '#';

// The real email, as the members will get it, in a frame that runs nothing.
export function EmailPreview({ content }: { content: EmailContent }) {
  const { subject, html } = useMemo(
    () => renderCampaignEmail({ content, firstName: PREVIEW_NAME, links: { click: NO_LINK, unsubscribe: NO_LINK }, kind: 'real' }),
    [content]
  );
  return (
    <Section title="איך זה ייראה">
      <p className="leading-normal">כך חבר מועדון בשם {PREVIEW_NAME} יראה את המייל.</p>
      <p className="break-words rounded-xl border-2 border-ink bg-white px-3.5 py-2.5 font-bold leading-normal text-ink-strong">
        <span className="sr-only">שורת הנושא: </span>
        {subject}
      </p>
      {/* Empty sandbox: nothing in the email may run, open a page, or reach this one. */}
      <iframe
        title="תצוגה של המייל"
        sandbox=""
        srcDoc={html}
        className="h-[620px] w-full rounded-xl border-2 border-ink bg-white"
      />
    </Section>
  );
}
