'use client';

import Link from 'next/link';
import { ChevronLeft, Plus, Users } from 'lucide-react';
import { audienceLine, groupEmails } from '@/lib/admin/emails-text';
import { CLUB_PATH, NEW_EMAIL_PATH } from '@/lib/admin/path';
import { SENDER_NOT_READY } from '@/lib/email-campaigns/shop';
import { LoadNotice } from '../LoadNotice';
import { NOTE, PRIMARY } from '../styles';
import { Sheet } from '../whatsapp/Row';
import { Section } from '../whatsapp/Section';
import { EmailRow } from './EmailRow';
import { useEmails } from './EmailsProvider';

const AUDIENCE = 'hover:bg-yellow-100 flex min-h-[60px] items-center gap-3 rounded-[14px] border-2 border-ink bg-white px-3.5 py-3';

export function EmailsScreen() {
  const { payload, now, loadFailed, reload } = useEmails();
  const groups = payload && groupEmails(payload.emails);

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-[18px] px-4 pt-5 md:px-0 md:pt-7">
      <LoadNotice what="המיילים" isLoaded={payload !== null} failed={loadFailed} onRetry={() => void reload()} />
      {payload && groups && (
        <>
          <Link href={NEW_EMAIL_PATH} className={PRIMARY}>
            <Plus aria-hidden className="h-5 w-5" />
            מייל חדש
          </Link>
          {!payload.senderReady && <p className={NOTE}>{SENDER_NOT_READY}</p>}
          <Link href={CLUB_PATH} className={AUDIENCE}>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-2 border-ink bg-pink-wash">
              <Users aria-hidden className="h-5 w-5 text-marker-pink-deep" />
            </span>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="font-bold leading-snug text-ink-strong">{audienceLine(payload.audiences.all)}</span>
              <span className="text-sm leading-normal text-quiet">מי שהסיר את עצמו, במייל או בוואטסאפ, לא יקבל</span>
            </span>
            <ChevronLeft aria-hidden className="h-5 w-5 shrink-0 text-quiet" />
          </Link>
          {[
            { title: 'נשלח עכשיו', rows: groups.open },
            { title: 'טיוטות', rows: groups.drafts },
            { title: 'כבר נשלחו', rows: groups.sent },
          ]
            .filter(({ rows }) => rows.length > 0)
            .map(({ title, rows }) => (
              <Section key={title} title={title}>
                <Sheet>
                  {rows.map((row) => (
                    <EmailRow key={row.id} row={row} now={now} dryRun={payload.dryRun} quiet={payload.quiet} batchSize={payload.batchSize} />
                  ))}
                </Sheet>
              </Section>
            ))}
          {payload.emails.length === 0 && (
            <p className="leading-normal">עוד אין מיילים. כותבים מייל, בודקים אותו אצלך, ואז שולחים לחברי המועדון.</p>
          )}
        </>
      )}
    </div>
  );
}
