'use client';

import Link from 'next/link';
import { Copy } from 'lucide-react';
import { editMessagePath, messagePath } from '@/lib/admin/path';
import { currentSend, fixOf, stageOf, type Stage } from '@/lib/admin/whatsapp';
import { NOTE, TEXT } from '../../styles';
import { MessagePreview, previewOf } from '../MessagePreview';
import type { MessageView } from '../MessageScreen';
import { RemoveMessage } from '../RemoveMessage';
import { Section } from '../Section';
import { CheckingStep, DraftStep, RefusedStep, UnclearStep } from './MetaSteps';
import { SendingStep } from './SendingStep';
import { SentStep } from './SentStep';
import { StoppedStep } from './StoppedStep';
import { TestStep } from './TestStep';

function NowStep({ stage, ...view }: MessageView & { stage: Stage }) {
  const { message, state, server } = view;
  const send = currentSend(message.id, state);
  switch (stage) {
    case 'draft':
      return <DraftStep message={message} />;
    case 'unclear':
      return <UnclearStep />;
    case 'checking':
      return <CheckingStep />;
    case 'rejected':
    case 'unavailable':
      return <RefusedStep message={message} kind={stage} messages={state.messages} />;
    case 'ready':
      return <TestStep message={message} />;
    case 'sending':
      return <SendingStep send={send!} server={server} />;
    case 'stopped':
      // A send that was ended starts over as another one.
      return <StoppedStep key={send!.id} send={send!} />;
    case 'sent':
      return <SentStep {...view} send={send!} />;
  }
}

const REMOVABLE: Stage[] = ['draft', 'checking', 'rejected', 'unavailable', 'ready'];

// Everything about one message: what to do with it now, and what it says.
export function MessageSteps(view: MessageView) {
  const { message, state } = view;
  const stage = stageOf(message, state);
  const fix = fixOf(message, state.messages);
  const isReplaced = stage === 'ready' && fix?.status === 'approved';

  return (
    <>
      {isReplaced && (
        <p className={NOTE}>
          יש הודעה מתוקנת שמחליפה את זאת.{' '}
          <Link href={messagePath(fix.id)} className="font-bold underline underline-offset-4">
            להודעה המתוקנת
          </Link>
        </p>
      )}
      <NowStep {...view} stage={stage} />
      <Section title={stage === 'rejected' ? 'מה נשלח' : 'ההודעה'}>
        <MessagePreview {...previewOf(message)} />
      </Section>
      <div className="flex flex-col gap-2">
        {(stage === 'checking' || stage === 'sent') && (
          <Link href={editMessagePath(message.id)} className={`${TEXT} self-center`}>
            <Copy aria-hidden className="h-[18px] w-[18px]" />
            לשכפל להודעה חדשה
          </Link>
        )}
        {REMOVABLE.includes(stage) && <RemoveMessage id={message.id} what={stage === 'draft' ? 'הטיוטה' : 'ההודעה'} />}
      </div>
    </>
  );
}
