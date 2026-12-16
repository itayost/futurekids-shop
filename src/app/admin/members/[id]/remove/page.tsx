'use client';

import { useRouter } from 'next/navigation';
import { UserMinus } from 'lucide-react';
import { useClub } from '@/components/admin/club/ClubProvider';
import { PersonFacts } from '@/components/admin/club/PersonFacts';
import { PersonScreen } from '@/components/admin/club/PersonScreen';
import { ConfirmStep } from '@/components/admin/ConfirmStep';
import { ERROR } from '@/components/admin/styles';
import { useAction } from '@/components/admin/useAction';
import type { Person } from '@/lib/admin/people';
import { whoText } from '@/lib/admin/people-text';
import { CLUB_PATH, personPath } from '@/lib/admin/path';

function RemoveStep({ person }: { person: Person }) {
  const { remove } = useClub();
  const { busy, failed, run } = useAction();
  const router = useRouter();
  const { name, phone, email, id } = person;
  const who = whoText(person);

  const confirm = () =>
    run(async () => {
      await remove(email ?? phone ?? '', `לא יישלח יותר דיוור אל ${who}`);
      router.push(CLUB_PATH);
    });

  return (
    <>
      {failed && (
        <p role="alert" className={ERROR}>
          ההסרה לא הושלמה. כדאי לנסות שוב.
        </p>
      )}
      <ConfirmStep
        title={`להסיר את ${who} מכל הדיוור?`}
        confirmLabel={name ? `להסיר את ${name}` : 'להסיר'}
        keepLabel="לא להסיר"
        icon={UserMinus}
        busy={busy}
        onConfirm={confirm}
        onKeep={() => router.push(personPath(id ?? ''))}
      >
        <p className="leading-normal">
          לא יישלחו {[phone && 'למספר הזה', email && 'למייל הזה'].filter(Boolean).join(' ו')} יותר הודעות שיווקיות. עדכונים על הזמנות ימשיכו להגיע.
        </p>
        <p className="font-bold leading-normal text-ink-strong">
          אי אפשר לבטל מכאן.{name && ` הבחירה לחזור היא רק של ${name}.`}
        </p>
      </ConfirmStep>
    </>
  );
}

export default function RemovePage() {
  return (
    <PersonScreen back={({ id }) => ({ href: personPath(id ?? ''), label: 'לפרטים' })}>
      {(person, now) => (
        <>
          {!person.removed && <RemoveStep person={person} />}
          <PersonFacts person={person} now={now} />
        </>
      )}
    </PersonScreen>
  );
}
