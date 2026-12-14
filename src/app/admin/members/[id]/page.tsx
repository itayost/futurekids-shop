'use client';

import Link from 'next/link';
import { UserMinus } from 'lucide-react';
import { PersonFacts } from '@/components/admin/club/PersonFacts';
import { PersonOrders } from '@/components/admin/club/PersonOrders';
import { PersonScreen } from '@/components/admin/club/PersonScreen';
import { OrderContact } from '@/components/admin/orders/OrderContact';
import { SHEET } from '@/components/admin/styles';
import { removePath } from '@/lib/admin/path';

export default function PersonPage() {
  return (
    <PersonScreen>
      {(person, now) => (
        <>
          <OrderContact order={{ phone: person.phone ?? '', email: person.email ?? '' }} />
          <PersonFacts person={person} now={now} />
          {person.email && <PersonOrders email={person.email} />}
          {person.id && !person.removed && (
            <div className={SHEET}>
              <Link href={removePath(person.id)} className="flex min-h-[60px] items-center gap-3 px-3.5 py-3 hover:bg-yellow-100">
                <UserMinus aria-hidden className="h-[22px] w-[22px] shrink-0 text-brick" />
                <span className="flex-1">
                  <span className="block font-bold text-brick">להסיר מכל הדיוור</span>
                  <span className="text-sm text-quiet">נשאל שוב לפני שמסירים</span>
                </span>
              </Link>
            </div>
          )}
        </>
      )}
    </PersonScreen>
  );
}
