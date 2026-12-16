import Link from 'next/link';
import { emailName } from '@/lib/admin/emails-text';
import { EMAILS_PATH } from '@/lib/admin/path';
import type { CampaignStatus, EmailCampaign } from '@/lib/email-campaigns/types';
import { SECOND } from '../styles';

const STATUS_TEXT: Record<CampaignStatus, string> = {
  draft: 'טיוטה',
  sending: 'נשלח עכשיו',
  paused: 'השליחה נעצרה',
  done: 'נשלח',
};

// What an email that is not a draft shows until its result screen is here: it
// is not written over, and there is a way back. The result screen replaces this.
export function EmailResultStub({ email }: { email: EmailCampaign }) {
  return (
    <div className="flex flex-col items-start gap-3.5">
      <p className="break-words text-lg font-black leading-tight text-ink-strong">{emailName(email.content)}</p>
      <p className="leading-normal">{STATUS_TEXT[email.status]}</p>
      <Link href={EMAILS_PATH} className={SECOND}>
        למיילים
      </Link>
    </div>
  );
}
