'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { emailName } from '@/lib/admin/emails-text';
import { emailPath } from '@/lib/admin/path';
import type { EmailCampaign } from '@/lib/email-campaigns/types';
import { LoadNotice } from '../LoadNotice';
import { PageHeader } from '../PageHeader';
import { NOTE, SECOND } from '../styles';
import { useEmailRecord } from './useEmailRecord';

export interface EmailStepView {
  email: EmailCampaign;
  reload: () => Promise<void>;
}

interface Props {
  back: (email: EmailCampaign | null) => { href: string; label: string };
  // What a screen for a draft says about an email that already went out.
  sentText: string;
  children: (view: EmailStepView) => React.ReactNode;
}

// The frame of the check and send screens: finds the email by the id in the
// address, and shows an email that already went out as what it is.
export function EmailStepScreen({ back, sentText, children }: Props) {
  const id = Number(useParams<{ id: string }>().id);
  const { record, loadFailed, reload } = useEmailRecord(id);
  const email = record?.email ?? null;

  return (
    <>
      <PageHeader title={email ? emailName(email.content) : 'מייל'} back={back(email)} />
      <div className="mx-auto flex max-w-2xl flex-col gap-[18px] px-4 pt-5 md:px-0">
        <LoadNotice what="פרטי המייל" isLoaded={email !== null} failed={loadFailed && !email} onRetry={() => void reload()} />
        {email && email.status !== 'draft' && (
          <>
            <p className={NOTE}>{sentText}</p>
            <Link href={emailPath(email.id)} className={SECOND}>
              למצב המייל
            </Link>
          </>
        )}
        {email && email.status === 'draft' && children({ email, reload })}
      </div>
    </>
  );
}
