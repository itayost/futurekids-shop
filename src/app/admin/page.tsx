'use client';

import { FilterBar } from '@/components/admin/FilterBar';
import { LoadState } from '@/components/admin/orders/LoadState';
import { NoticeBar } from '@/components/admin/orders/NoticeBar';
import { OrderResults } from '@/components/admin/orders/OrderResults';
import { OlderState } from '@/components/admin/orders/OlderState';
import { useOlderOrders, useOrders } from '@/components/admin/orders/OrdersProvider';
import { ReadyCard } from '@/components/admin/orders/ReadyCard';
import { SearchField } from '@/components/admin/SearchField';
import { TEXT } from '@/components/admin/styles';
import { ordersInFilter, searchOrders, type AdminOrder, type OrderFilter } from '@/lib/admin/orders';
import { ordersCount } from '@/lib/admin/orders-text';

const FILTERS: { value: OrderFilter; label: string }[] = [
  { value: 'ready', label: 'לשליחה' },
  { value: 'unpaid', label: 'בלי תשלום' },
  { value: 'sent', label: 'נשלחו' },
  { value: 'all', label: 'הכול' },
];

const EMPTY: Record<OrderFilter, string> = {
  ready: 'הזמנה חדשה ששולמה תופיע כאן.',
  unpaid: 'אין הזמנות בלי תשלום.',
  sent: 'עוד לא סומנו הזמנות כנשלחו.',
  all: 'אין עדיין הזמנות.',
};

// Looks in every order, so the older ones load when a search starts.
function Found({ orders, onClear }: { orders: AdminOrder[]; onClear: () => void }) {
  const older = useOlderOrders(true);
  const isPartial = older !== 'ready';
  return (
    <div className="flex flex-col gap-3">
      {(orders.length > 0 || !isPartial) && (
        <p role="status" className="font-bold text-ink-strong">
          {orders.length === 0 ? 'לא מצאנו הזמנה כזאת' : `${orders.length === 1 ? 'נמצאה' : 'נמצאו'} ${ordersCount(orders.length)}`}
        </p>
      )}
      <OlderState state={older} />
      {orders.length === 0 && !isPartial && <p className="text-[15px]">אפשר לחפש גם לפי מייל, נייד או חלק מהשם.</p>}
      {orders.length > 0 && <OrderResults orders={orders} showStatus />}
      <button type="button" onClick={onClear} className={`${TEXT} self-center md:self-start`}>
        לנקות את החיפוש
      </button>
    </div>
  );
}

export default function OrdersPage() {
  const { orders, counts, queue, view, setView, notice } = useOrders();

  const content = () => {
    if (!orders || !counts || !queue) return null;
    const filter = view.filter ?? (counts.ready > 0 ? 'ready' : 'all');
    const listed = ordersInFilter(orders, filter);
    const isSearching = view.query.trim() !== '';

    return (
      <>
        <ReadyCard queue={queue} justSent={Boolean(notice?.undoIds?.length)} />
        <div className="flex flex-col gap-[18px] md:flex-row md:items-end">
          <div className="md:w-[440px]">
            <SearchField
              label="חיפוש בכל ההזמנות: שם, מייל או נייד"
              value={view.query}
              onChange={(query) => setView({ ...view, query })}
            />
          </div>
          {!isSearching && (
            <FilterBar
              label="איזה הזמנות להציג"
              options={FILTERS}
              counts={counts}
              value={filter}
              onChange={(next) => setView({ ...view, filter: next })}
            />
          )}
        </div>
        {isSearching && <Found orders={searchOrders(orders, view.query)} onClear={() => setView({ ...view, query: '' })} />}
        {!isSearching && counts[filter] === 0 && <p className="text-[15px]">{EMPTY[filter]}</p>}
        {!isSearching && counts[filter] > 0 && <OrderResults key={filter} orders={listed} total={counts[filter]} showStatus={filter !== 'ready'} />}
      </>
    );
  };

  return (
    <div className="mx-auto flex max-w-[1180px] flex-col gap-[18px] px-4 pt-5 md:gap-6 md:px-6 md:pt-7">
      <NoticeBar />
      <LoadState />
      {content()}
    </div>
  );
}
