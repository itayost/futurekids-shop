'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { fetchEmail } from '@/lib/admin/emails-api';
import { emailName } from '@/lib/admin/emails-text';
import { emailIdIn, EMAILS_PATH } from '@/lib/admin/path';
import type { EmailCampaign } from '@/lib/email-campaigns/types';
import { LoadNotice } from '../LoadNotice';
import { PageHeader } from '../PageHeader';
import { useUnsaved, type UnsavedEmail } from '../UnsavedProvider';
import { blankWork, reopened, workOf } from './email-work';
import { EmailEditor } from './EmailEditor';
import { EmailResultStub } from './EmailResultStub';
import { useEmails } from './EmailsProvider';
import type { EmailDraftStart } from './useEmailDraft';

const TO_EMAILS = { href: EMAILS_PATH, label: 'למיילים' };
const NEW_TITLE = 'מייל חדש';

// What the screen shows: an email to write, or one that was written over.
type Opened = { title: string; start: EmailDraftStart } | { title: string; email: EmailCampaign };

const openNew = (path: string): Opened => ({ title: NEW_TITLE, start: { path, work: blankWork(), isUnsaved: false } });

function openWith(path: string, email: EmailCampaign): Opened {
  if (email.status !== 'draft') return { title: emailName(email.content), email };
  return { title: emailName(email.content), start: { path, work: workOf(email), isUnsaved: false } };
}

const comeBackTo = ({ path, work }: UnsavedEmail): Opened => ({
  title: work.id === null ? NEW_TITLE : emailName(work.text),
  start: { path, work: reopened(work), isUnsaved: true },
});

// The writing screen: a new email, or the draft in the address. Whatever else
// the address is about shows what it is, until its result screen is here.
export function EmailEditorScreen() {
  // Once a new email is kept the address becomes the draft's own, under the
  // same screen. So it is the address that tells which email this is, read once
  // when the screen opens.
  const pathname = usePathname();
  const [path] = useState(pathname);
  const id = emailIdIn(path);
  const { guarded } = useEmails();
  const { unsavedEmails } = useUnsaved();

  // What the screen opened with stays, whatever loads again while she writes.
  const [opened, setOpened] = useState<Opened | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // What she left here a moment ago comes before what the server knows.
  const left = opened ? undefined : unsavedEmails.find((item) => item.path === path);
  if (left && !left.isSaving) setOpened(comeBackTo(left));
  else if (id === null && !opened && !left) setOpened(openNew(path));

  const hasLeft = left !== undefined;
  useEffect(() => {
    if (id === null || hasLeft) return;
    let isCurrent = true;
    guarded(fetchEmail(id)).then(
      ({ email }) => isCurrent && setOpened((current) => current ?? openWith(path, email)),
      (error) => {
        if (!isCurrent) return;
        console.error('The email did not load:', error);
        setLoadFailed(true);
      }
    );
    return () => {
      isCurrent = false;
    };
  }, [guarded, hasLeft, id, path, attempt]);

  const retry = () => {
    setLoadFailed(false);
    setAttempt((n) => n + 1);
  };

  return (
    <>
      <PageHeader title={opened?.title ?? 'מייל'} back={TO_EMAILS} isWide />
      <div className="mx-auto flex max-w-[1180px] flex-col gap-[18px] px-4 pt-5 md:px-6">
        <LoadNotice what="פרטי המייל" isLoaded={opened !== null} failed={loadFailed && !opened} onRetry={retry} />
        {left && (
          <p role="status" className="leading-normal">
            רגע, שומרים את מה שכתבת...
          </p>
        )}
        {opened && 'start' in opened && <EmailEditor start={opened.start} />}
        {opened && 'email' in opened && <EmailResultStub email={opened.email} />}
      </div>
    </>
  );
}
