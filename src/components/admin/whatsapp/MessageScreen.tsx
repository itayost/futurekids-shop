'use client';

import { useParams } from 'next/navigation';
import { MESSAGES_PATH } from '@/lib/admin/path';
import type { SendingState } from '@/lib/admin/whatsapp';
import { messageName } from '@/lib/admin/whatsapp-text';
import type { CampaignsPayload, MarketingMessage } from '@/lib/wa-marketing/types';
import { PageHeader } from '../PageHeader';
import { WhatsappLoadState } from './WhatsappLoadState';
import { useFreshNotice, useWhatsapp } from './WhatsappProvider';

export const TO_MESSAGES = { href: MESSAGES_PATH, label: 'להודעות' };

export interface MessageView {
  message: MarketingMessage;
  state: SendingState;
  server: Omit<CampaignsPayload, 'campaigns'>;
  now: Date;
}

interface Props {
  back?: (message: MarketingMessage) => { href: string; label: string };
  children: (view: MessageView) => React.ReactNode;
}

// The frame of a screen about one message: finds it by the id in the address.
export function MessageScreen({ back, children }: Props) {
  const { id } = useParams<{ id: string }>();
  const { state, server, now } = useWhatsapp();
  useFreshNotice();
  const message = state?.messages.find((candidate) => String(candidate.id) === id);
  const missing = state && !message ? 'לא מצאנו את ההודעה הזאת' : 'הודעה';

  return (
    <>
      <PageHeader title={message ? messageName(message) : missing} back={(message && back?.(message)) ?? TO_MESSAGES} />
      <div className="mx-auto flex max-w-2xl flex-col gap-[18px] px-4 pt-5 md:px-0">
        <WhatsappLoadState />
        {state && server && message && children({ message, state, server, now })}
      </div>
    </>
  );
}
