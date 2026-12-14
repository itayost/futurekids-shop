'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { UserMinus } from 'lucide-react';
import { useClub } from '@/components/admin/club/ClubProvider';
import { ConfirmStep } from '@/components/admin/ConfirmStep';
import { Ltr } from '@/components/admin/Facts';
import { PageHeader } from '@/components/admin/PageHeader';
import { ERROR } from '@/components/admin/styles';
import { useAction } from '@/components/admin/useAction';
import { displayPhone } from '@/lib/admin/orders-text';
import { readAddress, type Address } from '@/lib/admin/people';
import { CLUB_PATH } from '@/lib/admin/path';

const WORDS = {
  email: {
    done: 'הכתובת נחסמה. לא יישלחו אליה הודעות שיווקיות.',
    what: 'לא יישלחו לכתובת הזאת הודעות שיווקיות. עדכונים על הזמנות ימשיכו להגיע.',
    check: 'כדאי לבדוק שהכתובת כתובה נכון. אי אפשר לבטל מכאן.',
  },
  phone: {
    done: 'המספר נחסם. לא יישלחו אליו הודעות שיווקיות.',
    what: 'לא יישלחו למספר הזה הודעות שיווקיות. עדכונים על הזמנות ימשיכו להגיע.',
    check: 'כדאי לבדוק שהמספר כתוב נכון. אי אפשר לבטל מכאן.',
  },
} as const;

function BlockStep({ address: { kind, value } }: { address: Address }) {
  const { remove } = useClub();
  const { busy, failed, run } = useAction();
  const router = useRouter();
  const words = WORDS[kind];

  const confirm = () =>
    run(async () => {
      await remove(value, words.done);
      router.push(CLUB_PATH);
    });

  return (
    <>
      {failed && (
        <p role="alert" className={ERROR}>
          החסימה לא הושלמה. כדאי לנסות שוב.
        </p>
      )}
      <ConfirmStep
        title={
          <>
            לחסום את <Ltr>{kind === 'email' ? value : displayPhone(value)}</Ltr>?
          </>
        }
        confirmLabel="לחסום"
        keepLabel="לא לחסום"
        icon={UserMinus}
        busy={busy}
        onConfirm={confirm}
        onKeep={() => router.push(CLUB_PATH)}
      >
        <p className="leading-normal">{words.what}</p>
        <p className="font-bold leading-normal text-ink-strong">{words.check}</p>
      </ConfirmStep>
    </>
  );
}

// Blocks the address that was searched for. It stays in memory: an address of
// a customer does not belong in a URL.
export default function BlockPage() {
  const { view } = useClub();
  // Kept from when the screen opened: blocking clears the search.
  const [address] = useState(() => readAddress(view.query));

  return (
    <>
      <PageHeader title="חסימה מראש" back={{ href: CLUB_PATH, label: 'לחיפוש' }} />
      <div className="mx-auto flex max-w-2xl flex-col gap-[18px] px-4 pt-5 md:px-0">
        {address ? (
          <BlockStep address={address} />
        ) : (
          <p className="leading-normal">מחפשים קודם את הכתובת או את הנייד ברשימת המועדון, ומשם אפשר לחסום.</p>
        )}
      </div>
    </>
  );
}
