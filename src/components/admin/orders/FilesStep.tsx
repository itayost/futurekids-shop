'use client';

import { useState } from 'react';
import { Download } from 'lucide-react';
import type { ShippingQueue, ShippingType } from '@/lib/admin/orders';
import { formatWhen, ordersCount } from '@/lib/admin/orders-text';
import { ERROR, PRIMARY, TEXT } from '../styles';
import { useOrders } from './OrdersProvider';
import { ShipStep } from './ShipStep';
import { useAction } from './useAction';

const FILES: { type: ShippingType; label: string }[] = [
  { type: 'delivery', label: 'עד הבית' },
  { type: 'pickup-point', label: 'נקודות חלוקה' },
];

// Step 1. New orders get a new file; the files already downloaded can be
// downloaded again as they were.
export function FilesStep({ queue, includePreorders }: { queue: ShippingQueue; includePreorders: boolean }) {
  const { now, downloadFile } = useOrders();
  const { busy, failed, run } = useAction();
  const [empty, setEmpty] = useState(false);

  const fresh = FILES.filter(({ type }) => queue.fresh[type].length > 0);
  const saved = FILES.filter(({ type }) => queue.inFiles[type].length > 0);
  const savedCount = saved.reduce((sum, { type }) => sum + queue.inFiles[type].length, 0);

  const download = (type: ShippingType, again: boolean) =>
    run(async () => setEmpty(!(await downloadFile({ type, again, preorders: includePreorders }))));

  const isDone = fresh.length === 0 && saved.length > 0;
  const oneFile = saved.length === 1;
  const doneTitle = `${oneFile ? 'הקובץ ירד' : 'הקבצים ירדו'} ${formatWhen(queue.filesAt, now, 'always')}`;

  return (
    <ShipStep
      number={1}
      title={isDone ? doneTitle : "להוריד את הקבצים לצ'יטה"}
      state={isDone ? 'done' : fresh.length > 0 ? 'now' : 'later'}
    >
      {failed && (
        <p role="alert" className={ERROR}>
          הקובץ לא ירד. כדאי לנסות שוב.
        </p>
      )}
      {empty && !failed && (
        <p role="alert" className={ERROR}>
          אין כרגע הזמנות לקובץ הזה. הרשימה עודכנה.
        </p>
      )}
      {fresh.map(({ type, label }) => (
        <button key={type} type="button" disabled={busy} onClick={() => download(type, false)} className={PRIMARY}>
          <Download aria-hidden className="h-5 w-5" />
          {label}, {ordersCount(queue.fresh[type].length)}
        </button>
      ))}
      {saved.length > 0 && (
        <p className="text-[15px] leading-normal">
          {isDone
            ? `יש ${oneFile ? 'בו' : 'בהם'} ${ordersCount(savedCount)}. הזמנה חדשה שתיכנס עכשיו תחכה לקובץ הבא.`
            : `${oneFile ? 'בקובץ שכבר ירד' : 'בקבצים שכבר ירדו'} יש ${ordersCount(savedCount)}.`}
        </p>
      )}
      {saved.map(({ type, label }) => (
        <button key={type} type="button" disabled={busy} onClick={() => download(type, true)} className={`${TEXT} self-start`}>
          <Download aria-hidden className="h-5 w-5" />
          להוריד שוב{oneFile ? '' : `: ${label}`}
        </button>
      ))}
    </ShipStep>
  );
}
