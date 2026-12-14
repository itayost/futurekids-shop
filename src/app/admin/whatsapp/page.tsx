'use client';

import Link from 'next/link';
import { Plus } from 'lucide-react';
import { SECOND } from '@/components/admin/styles';
import { useLoaded } from '@/components/admin/useLoaded';
import { FirstSteps } from '@/components/admin/whatsapp/FirstSteps';
import { MessageRow } from '@/components/admin/whatsapp/MessageRow';
import { NextCard } from '@/components/admin/whatsapp/NextCard';
import { NowList } from '@/components/admin/whatsapp/NowList';
import { Sheet } from '@/components/admin/whatsapp/Row';
import { Section } from '@/components/admin/whatsapp/Section';
import { WhatsappLoadState } from '@/components/admin/whatsapp/WhatsappLoadState';
import { useWhatsapp } from '@/components/admin/whatsapp/WhatsappProvider';
import { NEW_MESSAGE_PATH } from '@/lib/admin/path';
import { groupMessages, nextStep } from '@/lib/admin/whatsapp';
import { fetchConnection, fetchReminders } from '@/lib/admin/whatsapp-api';

export default function WhatsappPage() {
  const { state, server, isSetUp, now } = useWhatsapp();
  const { data: connection } = useLoaded(fetchConnection);
  const { data: reminders } = useLoaded(fetchReminders);

  const next = state && nextStep(state);
  const sent = state ? groupMessages(state).sent : [];

  return (
    <div className="mx-auto grid max-w-[1180px] items-start gap-[18px] px-4 pt-5 md:grid-cols-[minmax(0,1fr)_minmax(0,440px)] md:gap-8 md:px-6 md:pt-7">
      <div className="flex min-w-0 flex-col gap-[18px] md:gap-6">
        <WhatsappLoadState />
        {state && server && next?.kind === 'message' && (
          <NextCard message={next.message} stage={next.stage} state={state} server={server} />
        )}
        {server && next?.kind === 'first' && (
          <FirstSteps connection={connection} listSize={server.listSize} written={next.written} checking={next.checking} />
        )}
        {server?.dryRun && (
          <Section title="מה זה מצב תרגול?">
            <p className="leading-normal">
              אפשר לכתוב, לשלוח לאישור ולעבור על כל השלבים. הלקוחות לא מקבלים כלום. כשמוכנים לשליחה אמיתית, כותבים לאיתי.
            </p>
          </Section>
        )}
        {state && sent.length > 0 && (
          <div className={next?.kind === 'quiet' ? '' : 'hidden md:block'}>
            <Section title="כבר נשלחו">
              <Sheet>
                {sent.map((message) => (
                  <MessageRow key={message.id} message={message} state={state} now={now} />
                ))}
              </Sheet>
            </Section>
          </div>
        )}
      </div>
      {(state || !isSetUp) && (
        <div className="flex min-w-0 flex-col gap-[18px] md:gap-6">
          <NowList
            state={state}
            server={server}
            shown={next?.kind === 'message' ? next.message : null}
            connection={connection}
            reminders={reminders}
            now={now}
          />
          {next && next.kind !== 'first' && (
            <Link href={NEW_MESSAGE_PATH} className={`${SECOND} md:order-first`}>
              <Plus aria-hidden className="h-5 w-5" />
              הודעה חדשה
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
