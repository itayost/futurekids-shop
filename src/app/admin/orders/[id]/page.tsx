'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { LoadState } from '@/components/admin/orders/LoadState';
import { OrderContact } from '@/components/admin/orders/OrderContact';
import { OrderFacts } from '@/components/admin/orders/OrderFacts';
import { OrderItems } from '@/components/admin/orders/OrderItems';
import { OrderMore } from '@/components/admin/orders/OrderMore';
import { OrderNextStep } from '@/components/admin/orders/OrderNextStep';
import { OlderState } from '@/components/admin/orders/OlderState';
import { useOlderOrders, useOrders } from '@/components/admin/orders/OrdersProvider';
import { useAction } from '@/components/admin/useAction';
import { PageHeader } from '@/components/admin/PageHeader';
import { ERROR } from '@/components/admin/styles';
import { customerName, type AdminOrder, type OrderStatus } from '@/lib/admin/orders';

const BACK = { href: '/admin', label: 'להזמנות' };

function Order({ order, onDeleted }: { order: AdminOrder; onDeleted: () => void }) {
  const { now, changeStatus, removeOrder, setNotice } = useOrders();
  const { busy, failed, run } = useAction();
  // The order left its status in another tab before this one changed it.
  const [moved, setMoved] = useState(false);
  const router = useRouter();

  const change = (status: OrderStatus) =>
    run(async () => {
      const changed = await changeStatus([order.id], status, order.status);
      setMoved(changed.length === 0);
    });

  const remove = () =>
    run(async () => {
      await removeOrder(order.id);
      onDeleted();
      setNotice({ text: `ההזמנה של ${customerName(order)} נמחקה` });
      router.push(BACK.href);
    });

  return (
    <>
      {failed && (
        <p role="alert" className={ERROR}>
          השינוי לא נשמר, ההזמנה נשארה כמו שהיא. כדאי לנסות שוב.
        </p>
      )}
      {moved && !failed && (
        <p role="alert" className={ERROR}>
          ההזמנה השתנתה בינתיים במקום אחר, ולכן השינוי לא נשמר. זה המצב המעודכן שלה.
        </p>
      )}
      <OrderNextStep order={order} now={now} busy={busy} onChange={change} />
      <OrderContact order={order} />
      <OrderFacts order={order} now={now} />
      <OrderItems order={order} />
      <OrderMore order={order} busy={busy} onChange={change} onDelete={remove} />
    </>
  );
}

export default function OrderPage() {
  const { id } = useParams<{ id: string }>();
  const { orders, setNotice } = useOrders();
  // Holds the title while the list opens.
  const [isDeleted, setIsDeleted] = useState(false);
  const order = orders?.find((candidate) => candidate.id === id);
  const older = useOlderOrders(!order && !isDeleted);
  const isMissing = orders !== null && !order && (isDeleted || older === 'ready');

  // What the list announced belongs to the list.
  useEffect(() => setNotice(null), [setNotice]);

  const missing = isDeleted ? 'ההזמנה נמחקה' : 'ההזמנה לא נמצאה';
  const title = order ? customerName(order) : isMissing ? missing : 'הזמנה';
  return (
    <>
      <PageHeader title={title} back={BACK} />
      <div className="mx-auto flex max-w-2xl flex-col gap-[18px] px-4 pt-5 md:px-0">
        <LoadState />
        {orders && !order && !isDeleted && <OlderState state={older} />}
        {order && <Order order={order} onDeleted={() => setIsDeleted(true)} />}
        {isMissing && !isDeleted && <p className="leading-normal">יכול להיות שהיא נמחקה. אפשר לחפש אותה ברשימת ההזמנות לפי שם, מייל או נייד.</p>}
      </div>
    </>
  );
}
