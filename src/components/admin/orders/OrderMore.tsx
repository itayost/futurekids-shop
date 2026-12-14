'use client';

import { useState } from 'react';
import { ChevronDown, Pencil, Trash2 } from 'lucide-react';
import { customerName, type AdminOrder, type OrderStatus } from '@/lib/admin/orders';
import { STATUS_NAMES } from '@/lib/admin/orders-text';
import { CARD, DANGER, SECOND, SHEET } from '../styles';
import { NEXT_STEP } from './OrderNextStep';

const ROW = 'flex min-h-[60px] w-full items-center gap-3 px-3.5 py-3 text-start hover:bg-yellow-100 disabled:opacity-60';
const ALL = Object.keys(STATUS_NAMES) as OrderStatus[];

const orList = (names: string[]) => `${names.slice(0, -1).join(', ')} או ${names.at(-1)}`;
const shortName = (status: OrderStatus) => (status === 'PAID' ? 'שולמה' : STATUS_NAMES[status]);

function DeleteStep({ name, busy, onDelete, onKeep }: { name: string; busy: boolean; onDelete: () => void; onKeep: () => void }) {
  return (
    <section className={`${CARD} flex flex-col gap-3.5 p-[18px]`}>
      <h2 className="text-[22px] font-black leading-tight text-ink-strong">למחוק את ההזמנה של {name}?</h2>
      <p className="leading-normal">אי אפשר לשחזר הזמנה שנמחקה. אם היא רק בוטלה, עדיף לשנות את המצב שלה לבוטלה.</p>
      <button type="button" disabled={busy} onClick={onDelete} className={DANGER}>
        <Trash2 aria-hidden className="h-5 w-5" />
        למחוק לתמיד
      </button>
      <button type="button" autoFocus onClick={onKeep} className={SECOND}>
        לא למחוק
      </button>
    </section>
  );
}

interface Props {
  order: AdminOrder;
  busy: boolean;
  onChange: (status: OrderStatus) => void;
  onDelete: () => void;
}

// The rare steps, out of the way of the daily one.
export function OrderMore({ order, busy, onChange, onDelete }: Props) {
  const [open, setOpen] = useState<'states' | 'delete' | null>(null);
  const others = ALL.filter((status) => status !== order.status && status !== NEXT_STEP[order.status]);

  if (open === 'delete') {
    return <DeleteStep name={customerName(order)} busy={busy} onDelete={onDelete} onKeep={() => setOpen(null)} />;
  }

  const change = (status: OrderStatus) => {
    setOpen(null);
    onChange(status);
  };

  return (
    <div className={SHEET}>
      <button
        type="button"
        aria-expanded={open === 'states'}
        onClick={() => setOpen(open === 'states' ? null : 'states')}
        className={ROW}
      >
        <Pencil aria-hidden className="h-[22px] w-[22px] shrink-0" />
        <span className="flex-1">
          <span className="block font-bold text-ink-strong">לשנות למצב אחר</span>
          <span className="text-sm text-quiet">{orList(others.map(shortName))}</span>
        </span>
        <ChevronDown
          aria-hidden
          className={`h-5 w-5 shrink-0 text-quiet transition-transform motion-reduce:transition-none ${open === 'states' ? 'rotate-180' : ''}`}
        />
      </button>
      {open === 'states' && (
        <div className="flex flex-col gap-2 bg-field-fill p-3.5">
          {others.map((status) => (
            <button key={status} type="button" disabled={busy} onClick={() => change(status)} className={SECOND}>
              {STATUS_NAMES[status]}
            </button>
          ))}
        </div>
      )}
      <button type="button" onClick={() => setOpen('delete')} className={ROW}>
        <Trash2 aria-hidden className="h-[22px] w-[22px] shrink-0 text-brick" />
        <span className="flex-1">
          <span className="block font-bold text-brick">למחוק את ההזמנה</span>
          <span className="text-sm text-quiet">נשאל שוב לפני שמוחקים</span>
        </span>
      </button>
    </div>
  );
}
