'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { PackageCheck } from 'lucide-react';
import { customerName, type ShippingQueue } from '@/lib/admin/orders';
import { ordersCount } from '@/lib/admin/orders-text';
import { ERROR, PRIMARY, SHEET } from '../styles';
import { PreorderTag } from './OrderStatus';
import { useOrders } from './OrdersProvider';
import { ShipStep } from './ShipStep';
import { useAction } from '../useAction';

const TITLE = 'אחרי שהשליח אסף, לסמן שנשלחו';

const sentText = (count: number) => `${ordersCount(count)} ${count === 1 ? 'סומנה כנשלחה' : 'סומנו כנשלחו'}`;
const missedText = (count: number) => `${ordersCount(count)} כבר לא ${count === 1 ? 'חיכתה' : 'חיכו'} לשליחה, והרשימה עודכנה.`;

function resultText(sent: number, missed: number): string {
  if (missed === 0) return sentText(sent);
  return sent === 0 ? missedText(missed) : `${sentText(sent)}. ${missedText(missed)}`;
}

// Step 3. Only orders that are in a downloaded file can be marked here, so one
// that came in since stays in the list.
export function MarkStep({ queue }: { queue: ShippingQueue }) {
  const { changeStatus, setNotice, setView } = useOrders();
  const { busy, failed, run } = useAction();
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set());
  const router = useRouter();

  const inFiles = [...queue.inFiles.delivery, ...queue.inFiles['pickup-point']];
  const ticked = inFiles.filter((order) => !skipped.has(order.id)).map((order) => order.id);

  if (inFiles.length === 0) {
    return (
      <ShipStep number={3} title={TITLE} state="later">
        <p className="text-[15px] leading-normal text-quiet">אפשר לצאת ולחזור לכאן אחר כך.</p>
      </ShipStep>
    );
  }

  const toggle = (id: string) =>
    setSkipped((current) => new Set(current.has(id) ? [...current].filter((other) => other !== id) : [...current, id]));

  const markSent = () =>
    run(async () => {
      const sent = await changeStatus(ticked, 'SHIPPED', 'PAID');
      setNotice({ text: resultText(sent.length, ticked.length - sent.length), undoIds: sent });
      setView({ query: '', filter: queue.readyCount > ticked.length ? 'ready' : 'sent' });
      router.push('/admin');
    });

  return (
    <ShipStep number={3} title={TITLE} state="now">
      <ul aria-label="הזמנות שבקבצים" className={SHEET}>
        {inFiles.map((order) => (
          <li key={order.id}>
            <label className="flex min-h-14 cursor-pointer items-center gap-3 px-3.5 py-2 hover:bg-yellow-100">
              <input
                type="checkbox"
                checked={!skipped.has(order.id)}
                onChange={() => toggle(order.id)}
                className="h-6 w-6 shrink-0 accent-marker-pink-deep"
              />
              <span className="flex flex-1 flex-col items-start font-bold text-ink-strong">
                {customerName(order)}
                <PreorderTag order={order} />
              </span>
              <span className="text-sm text-quiet">{order.shipping_method === 'delivery' ? 'עד הבית' : 'נקודת חלוקה'}</span>
            </label>
          </li>
        ))}
      </ul>
      {failed && (
        <p role="alert" className={ERROR}>
          הסימון לא הצליח, ההזמנות עדיין מחכות לשליחה. כדאי לנסות שוב.
        </p>
      )}
      <button type="button" disabled={busy || ticked.length === 0} onClick={markSent} className={PRIMARY}>
        <PackageCheck aria-hidden className="h-5 w-5" />
        {ticked.length === 0 ? 'לא נבחרו הזמנות' : `לסמן ${ordersCount(ticked.length)} ${ticked.length === 1 ? 'כנשלחה' : 'כנשלחו'}`}
      </button>
      <p className="text-center text-sm text-quiet">הלקוחות לא מקבלים על זה הודעה.</p>
    </ShipStep>
  );
}
