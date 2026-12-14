'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { editorStart, type EditorStart } from '@/lib/admin/message-editor';
import { messageIdIn, messagePath } from '@/lib/admin/path';
import { stageOf, type SendingState } from '@/lib/admin/whatsapp';
import type { MarketingMessage } from '@/lib/wa-marketing/types';
import { PageHeader } from '../../PageHeader';
import { NOTE, SECOND } from '../../styles';
import { TO_MESSAGES } from '../MessageScreen';
import { WhatsappLoadState } from '../WhatsappLoadState';
import { useFreshNotice, useWhatsapp } from '../WhatsappProvider';
import { MessageEditor } from './MessageEditor';

interface Opened {
  title: string;
  message: MarketingMessage | null;
  // null when the message must not be written over.
  start: EditorStart | null;
}

function openWith(message: MarketingMessage | null, state: SendingState): Opened {
  const stage = message && stageOf(message, state);
  const isFix = message?.fixesId != null || stage === 'rejected' || stage === 'unavailable' || stage === 'ready';
  return { title: isFix ? 'תיקון ההודעה' : 'הודעה חדשה', message, start: editorStart(message, state) };
}

// Writes a message: a new one, or whatever comes of the one in the address.
export function EditorScreen() {
  // Once a new message is kept the address becomes the draft's own, under the
  // same screen. So it is the address that tells which message this is, read
  // once when the screen opens.
  const pathname = usePathname();
  const [id] = useState(() => messageIdIn(pathname));
  const { state } = useWhatsapp();
  useFreshNotice();

  // The lists load again while she writes. What the editor opened with stays.
  const [opened, setOpened] = useState<Opened | null>(null);
  const message = id === null ? null : state?.messages.find((candidate) => candidate.id === id);
  if (state && !opened && message !== undefined) setOpened(openWith(message, state));
  const missing = state && !opened ? 'לא מצאנו את ההודעה הזאת' : 'הודעה';

  return (
    <>
      <PageHeader title={opened?.title ?? missing} back={TO_MESSAGES} isWide />
      <div className="mx-auto flex max-w-[1180px] flex-col gap-[18px] px-4 pt-5 md:px-6">
        <WhatsappLoadState />
        {opened?.start && <MessageEditor start={opened.start} />}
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
