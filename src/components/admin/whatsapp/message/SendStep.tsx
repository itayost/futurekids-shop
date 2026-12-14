'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { messagePath } from '@/lib/admin/path';
import { currentSend } from '@/lib/admin/whatsapp';
import { startSend } from '@/lib/admin/whatsapp-api';
import { LoadNotice } from '../../LoadNotice';
import { ERROR, LIVE, NOTE, SECOND } from '../../styles';
import { useAction } from '../../useAction';
import { useIsHere } from '../../useIsHere';
import type { MessageView } from '../MessageScreen';
import { useWhatsapp } from '../WhatsappProvider';
import { SendConfirm } from './SendConfirm';
import { useAudience } from './useAudience';

const TEXT = {
  recount: 'הרשימה השתנתה בינתיים, אז שום הודעה לא יצאה. כדאי לבדוק את המספר החדש ולאשר שוב.',
  unclear: 'לא ברור אם השליחה התחילה. אפשר לראות את זה במצב ההודעה, לפני ששולחים שוב.',
} as const;

// Nobody knows what became of the last try, so it is not asked again here.
type Problem = { kind: 'told' | 'unclear'; text: string } | null;

const ToMessage = ({ id }: { id: number }) => (
  <Link href={messagePath(id)} className={SECOND}>
    למצב ההודעה
  </Link>
);

export function SendStep({ message, state, server, now }: MessageView) {
  const { guarded, reload } = useWhatsapp();
  const { busy, run } = useAction();
  const audience = useAudience(message.id);
  const [problem, setProblem] = useState<Problem>(null);
  // Every try asks for the number again.
  const [tries, setTries] = useState(0);
  const isHere = useIsHere();
  const router = useRouter();

  const open = currentSend(message.id, state);
  if (open && open.status !== 'done' && !busy) {
    return (
      <>
        <p className={NOTE}>ההודעה הזאת כבר נשלחת.</p>
        <ToMessage id={message.id} />
      </>
    );
  }
  if (message.status !== 'approved') {
    return (
      <>
        <p className={NOTE}>אפשר לשלוח רק הודעה ש-Meta אישרה.</p>
        <ToMessage id={message.id} />
      </>
    );
  }

  const count = audience.data;
  const start = (confirmedCount: number) =>
    run(async () => {
      setProblem(null);
      const result = await guarded(startSend({ messageId: message.id, confirmedCount, dryRun: server.dryRun }));
      setTries((current) => current + 1);
      if (result.kind === 'recount') {
        setProblem({ kind: 'told', text: TEXT.recount });
        void audience.show(() => result.count);
        return;
      }
      // Loaded before she gets there: the message's page must already know.
      await reload();
      if (!isHere.current) return;
      if (result.kind === 'started') return router.replace(messagePath(message.id));
      setProblem(
        result.kind === 'refused' ? { kind: 'told', text: result.text } : { kind: 'unclear', text: TEXT.unclear }
      );
    });

  return (
    <>
      <div role="alert" className={LIVE}>{problem && <p className={ERROR}>{problem.text}</p>}</div>
      {problem?.kind === 'unclear' ? (
        <ToMessage id={message.id} />
      ) : (
        <>
          <LoadNotice
            what="מספר האנשים"
            isLoaded={count !== null}
            failed={audience.loadFailed}
            onRetry={() => void audience.reload()}
          />
          {count === 0 && <p className={NOTE}>כרגע אין למי לשלוח: כל מי שרשום כבר קיבל את ההודעה, או שהרשימה ריקה.</p>}
          {count !== null && count > 0 && (
            <SendConfirm
              key={`${count} ${server.dryRun} ${tries}`}
              message={message}
              state={state}
              server={server}
              now={now}
              count={count}
              busy={busy}
              onSend={() => void start(count)}
            />
          )}
        </>
      )}
    </>
  );
}
