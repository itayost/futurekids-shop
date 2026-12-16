'use client';

import { Pause } from 'lucide-react';
import { waitingFor } from '@/lib/admin/whatsapp';
import { peopleLeftText, sendingTitle, waitingText } from '@/lib/admin/whatsapp-text';
import type { CampaignRow } from '@/lib/wa-marketing/types';
import { ERROR, LIVE, SECOND } from '../../styles';
import type { MessageView } from '../MessageScreen';
import { Progress } from '../Progress';
import { Steps } from '../Steps';
import { StepCard } from './StepCard';
import { useSendChange } from './useSendChange';

export function SendingStep({ send, server }: { send: CampaignRow; server: MessageView['server'] }) {
  const { busy, failed, change } = useSendChange(send);
  const reason = waitingFor(send, server);

  return (
    <>
      <Steps at={4} />
      <StepCard tone="sending" status={send.dryRun ? 'תרגול, אף אחד לא מקבל' : 'בשליחה'} title={sendingTitle(send)}>
        <Progress send={send} />
        <p className="leading-normal">
          {reason ? waitingText(reason) : peopleLeftText(send, server)} אפשר לסגור את העמוד, השליחה ממשיכה לבד.
        </p>
        <div role="alert" className={LIVE}>{failed && <p className={ERROR}>השליחה לא נעצרה. אפשר לנסות שוב.</p>}</div>
        <button type="button" disabled={busy} onClick={() => void change('pause')} className={SECOND}>
          <Pause aria-hidden className="h-5 w-5" />
          לעצור את השליחה
        </button>
      </StepCard>
      {!send.dryRun && (
        <p className="text-center text-sm leading-normal text-quiet">מי שמוסר את עצמו באמצע לא יקבל את ההודעה.</p>
      )}
    </>
  );
}
