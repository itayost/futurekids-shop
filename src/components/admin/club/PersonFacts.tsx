import { displayPhone, formatMoney, formatWhen } from '@/lib/admin/orders-text';
import type { Person } from '@/lib/admin/people';
import { getsText, removedText } from '@/lib/admin/people-text';
import { Facts, Ltr } from '../Facts';

export function PersonFacts({ person, now }: { person: Person; now: Date }) {
  const { phone, email, removed, joinedAt, cart } = person;
  return (
    <Facts
      facts={[
        { name: 'נייד', value: phone && <Ltr>{displayPhone(phone)}</Ltr> },
        { name: 'מייל', value: email && <Ltr>{email}</Ltr> },
        { name: 'דיוור', value: removed ? 'לא מקבלים' : getsText(person), more: removed ? removedText(removed, now) : undefined },
        { name: 'הצטרפות', value: formatWhen(joinedAt, now, 'always') },
        { name: 'סל פתוח', value: cart && formatMoney(cart.total), more: cart?.at ? `עודכן ${formatWhen(cart.at, now)}` : undefined },
      ]}
    />
  );
}
