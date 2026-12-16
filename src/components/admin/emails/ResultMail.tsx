import { fullSubject } from '@/lib/email-campaigns/content';
import type { EmailContent } from '@/lib/email-campaigns/types';
import { EmailThumb } from './EmailThumb';
import { Section } from '../whatsapp/Section';

// The email that went out: its subject line, and the start of what it says.
export function ResultMail({ content }: { content: EmailContent }) {
  return (
    <Section title="המייל">
      <div className="divide-y divide-rule overflow-hidden rounded-[14px] border-2 border-ink bg-white">
        <div className="flex flex-col gap-0.5 px-3.5 py-3">
          <span className="break-words text-[15px] font-bold leading-snug text-ink-strong">{fullSubject(content.subject, 'real')}</span>
          {content.preheader && <span className="break-words text-sm leading-snug text-quiet">{content.preheader}</span>}
        </div>
        <div className="flex items-start gap-3 px-3.5 py-3">
          <EmailThumb imageUrl={content.imageUrl} isDraft={false} />
          <p className="line-clamp-3 min-w-0 break-words text-sm leading-relaxed">{content.body}</p>
        </div>
      </div>
    </Section>
  );
}
