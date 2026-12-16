'use client';

import Link from 'next/link';
import { Plus } from 'lucide-react';
import { PRIMARY } from '@/components/admin/styles';
import { Toast } from '@/components/admin/Toast';
import { MessageRow } from '@/components/admin/whatsapp/MessageRow';
import { Sheet } from '@/components/admin/whatsapp/Row';
import { Section } from '@/components/admin/whatsapp/Section';
import { WhatsappLoadState } from '@/components/admin/whatsapp/WhatsappLoadState';
import { useWhatsapp } from '@/components/admin/whatsapp/WhatsappProvider';
import { NEW_MESSAGE_PATH } from '@/lib/admin/path';
import { groupMessages, type Group } from '@/lib/admin/whatsapp';

const GROUPS: { group: Group; title: string }[] = [
  { group: 'sending', title: 'נשלחת עכשיו' },
  { group: 'waiting', title: 'מחכות לך' },
  { group: 'checking', title: 'בבדיקה של Meta' },
  { group: 'drafts', title: 'טיוטות' },
  { group: 'sent', title: 'כבר נשלחו' },
  { group: 'replaced', title: 'הוחלפו בהודעה מתוקנת' },
];

export default function MessagesPage() {
  const { state, now, notice, setNotice } = useWhatsapp();
  const groups = state && groupMessages(state);

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-[18px] px-4 pt-5 md:px-0 md:pt-7">
      <Toast text={notice} onClose={() => setNotice(null)} />
      {state && (
        <Link href={NEW_MESSAGE_PATH} className={PRIMARY}>
          <Plus aria-hidden className="h-5 w-5" />
          הודעה חדשה
        </Link>
      )}
      <WhatsappLoadState />
      {state?.messages.length === 0 && (
        <p className="leading-normal">עוד אין הודעות. כותבים הודעה, Meta מאשרת אותה, ואז שולחים לכל מי שנרשם לוואטסאפ.</p>
      )}
      {state &&
        groups &&
        GROUPS.filter(({ group }) => groups[group].length > 0).map(({ group, title }) => (
          <Section key={group} title={title}>
            <Sheet>
              {groups[group].map((message) => (
                <MessageRow key={message.id} message={message} state={state} now={now} />
              ))}
            </Sheet>
          </Section>
        ))}
    </div>
  );
}
