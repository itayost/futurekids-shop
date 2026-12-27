'use client';

import { ERROR, SECOND } from '../styles';
import { useOrders } from './OrdersProvider';
import type { OlderState as State } from './useOlderLoad';

// While the older orders are on their way, or when they did not come.
export function OlderState({ state }: { state: State }) {
  const { loadOlder } = useOrders();
  if (state === 'loading') {
    return (
      <p role="status" className="text-[15px]">
        טוען גם את ההזמנות הישנות...
      </p>
    );
  }
  if (state !== 'failed') return null;
  return (
    <div role="alert" className={`${ERROR} flex flex-wrap items-center justify-between gap-3`}>
      <p>ההזמנות הישנות לא נטענו, ולכן הן חסרות כאן.</p>
      <button type="button" onClick={loadOlder} className={SECOND}>
        לנסות שוב
      </button>
    </div>
  );
}
