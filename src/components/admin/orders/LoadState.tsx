'use client';

import { ERROR, SECOND } from '../styles';
import { useOrders } from './OrdersProvider';

// Until the orders arrive: their outline, or what went wrong and another try.
export function LoadState() {
  const { orders, loadFailed, reload } = useOrders();

  if (loadFailed) {
    return (
      <div role="alert" className={`${ERROR} flex flex-wrap items-center justify-between gap-3`}>
        <p>{orders ? 'ההזמנות לא התעדכנו. מה שמוצג כאן הוא מהטעינה הקודמת.' : 'ההזמנות לא נטענו. כדאי לבדוק את האינטרנט.'}</p>
        <button type="button" onClick={reload} className={SECOND}>
          לנסות שוב
        </button>
      </div>
    );
  }
  if (orders) return null;

  return (
    <div role="status" className="flex flex-col gap-4">
      <span className="sr-only">טוען הזמנות...</span>
      {['h-36', 'h-14', 'h-52'].map((height) => (
        <div key={height} aria-hidden className={`${height} animate-pulse rounded-2xl bg-rule/60 motion-reduce:animate-none`} />
      ))}
    </div>
  );
}
