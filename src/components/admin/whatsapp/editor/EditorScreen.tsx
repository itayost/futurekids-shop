'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { editorStart } from '@/lib/admin/message-editor';
import { messageIdIn, messagePath } from '@/lib/admin/path';
import { stageOf, type SendingState } from '@/lib/admin/whatsapp';
import type { MarketingMessage } from '@/lib/wa-marketing/types';
import { PageHeader } from '../../PageHeader';
import { NOTE, SECOND } from '../../styles';
import { useUnsaved, type Unsaved } from '../../UnsavedProvider';
import { TO_MESSAGES } from '../MessageScreen';
import { WhatsappLoadState } from '../WhatsappLoadState';
import { useFreshNotice, useWhatsapp } from '../WhatsappProvider';
import { MessageEditor } from './MessageEditor';
import type { DraftStart } from './useDraft';
import { reopened, workFrom } from './work';

interface Opened {
  title: string;
  message: MarketingMessage | null;
  note: string;
  // null when the message must not be written over.
  start: DraftStart | null;
}

const titleOf = (isFix: boolean) => (isFix ? 'תיקון ההודעה' : 'הודעה חדשה');

function openWith(path: string, message: MarketingMessage | null, state: SendingState): Opened {
  const stage = message && stageOf(message, state);
  const isFix = message?.fixesId != null || stage === 'rejected' || stage === 'unavailable' || stage === 'ready';
  const start = editorStart(message, state);
  return {
    title: titleOf(isFix),
    message,
    note: start?.note ?? '',
    start: start && { path, work: workFrom(start), isUnsaved: false },
  };
}

const comeBackTo = ({ path, work }: Unsaved): Opened => ({
  title: titleOf(work.fixesId !== null),
  message: null,
  note: '',
  start: { path, work: reopened(work), isUnsaved: true },
});

// Writes a message: a new one, or whatever comes of the one in the address.
export function EditorScreen() {
  // Once a new message is kept the address becomes the draft's own, under the
  // same screen. So it is the address that tells which message this is, read
  // once when the screen opens.
  const pathname = usePathname();
  const [path] = useState(pathname);
  const id = messageIdIn(path);
  const { state } = useWhatsapp();
  const { unsaved } = useUnsaved();
  useFreshNotice();

  // The lists load again while she writes. What the editor opened with stays.
  const [opened, setOpened] = useState<Opened | null>(null);
  const message = id === null ? null : state?.messages.find((candidate) => candidate.id === id);
  // What she left here a moment ago comes before what the list knows.
  const left = opened ? undefined : unsaved.find((item) => item.path === path);
  if (left && !left.isSaving) setOpened(comeBackTo(left));
  else if (state && !opened && !left && message !== undefined) setOpened(openWith(path, message, state));
  const missing = state && !opened && !left ? 'לא מצאנו את ההודעה הזאת' : 'הודעה';

  return (
    <>
      <PageHeader title={opened?.title ?? missing} back={TO_MESSAGES} isWide />
      <div className="mx-auto flex max-w-[1180px] flex-col gap-[18px] px-4 pt-5 md:px-6">
        <WhatsappLoadState />
        {left && (
          <p role="status" className="leading-normal">
            רגע, שומרים את מה שכתבת...
          </p>
        )}
        {opened?.start && <MessageEditor start={opened.start} note={opened.note} />}
        {opened?.message && !opened.start && (
          <div className="flex flex-col items-start gap-3.5">
            <p className={NOTE}>
              לא ברור אם ההודעה הזאת הגיעה ל-Meta, אז אי אפשר לשנות אותה עכשיו. זה מתברר לבד תוך כמה דקות.
            </p>
            <Link href={messagePath(opened.message.id)} className={SECOND}>
              למצב ההודעה
            </Link>
          </div>
        )}
      </div>
    </>
  );
}
