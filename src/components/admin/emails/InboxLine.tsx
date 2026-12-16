import { fullSubject } from '@/lib/email-campaigns/content';
import type { EmailContent } from '@/lib/email-campaigns/types';
import { Section } from '../whatsapp/Section';
import { EmailPreview } from './EmailPreview';

// The email as the inbox lists it, and under it as it opens.
export function InboxLine({ content, time }: { content: EmailContent; time: string }) {
  return (
    <>
      <Section title="ככה זה נראה בתיבת הדואר">
        <div className="flex gap-2.5 rounded-[14px] border-2 border-ink bg-white px-3.5 py-3">
          <span
            aria-hidden
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 border-ink bg-marker-pink-deep font-black text-white"
          >
            K
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-px">
            <span className="flex justify-between gap-2 font-black text-ink-strong">
              <span>KidCode</span>
              {time && <span className="text-[13px] font-normal text-quiet">{time}</span>}
            </span>
            <span className="break-words text-sm font-bold leading-snug text-ink-strong">{fullSubject(content.subject, 'real')}</span>
            <span className="break-words text-sm leading-snug text-quiet">{content.preheader}</span>
          </div>
        </div>
      </Section>
      <EmailPreview content={content} />
    </>
  );
}
