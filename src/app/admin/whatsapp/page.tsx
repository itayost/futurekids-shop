'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ChevronRight, MessageCircle } from 'lucide-react';
import { ConnectionStrip } from '@/components/admin/whatsapp/ConnectionStrip';
import { WhatsappNav } from '@/components/admin/whatsapp/WhatsappNav';
import type { SequenceStatus } from '@/lib/cart-sequence/store';
import type { AdminWhatsappPayload } from '@/lib/cart-sequence/admin-types';

const SEQUENCE_LABELS: Record<SequenceStatus, string> = {
  active: 'פעיל',
  converted: 'קנה',
  opted_out: 'הוסר',
  cancelled: 'בוטל',
  expired: 'פג תוקף',
  done: 'הסתיים',
  failed: 'נכשל',
};

const STEP_LABELS: Record<string, string> = {
  sent: 'נשלח',
  dry_run: 'ניסיון',
  pending: 'ממתין',
  failed: 'נכשל',
};

const REASON_LABELS: Record<string, string> = {
  reply: 'השיב "הסר"',
  button: 'כפתור הסרה',
  'email-unsubscribe': 'הסרה מהמייל',
  'whatsapp-settings': 'חסימת דיוור בוואטסאפ',
};

const CARD = 'bg-white border-4 border-[#545454] rounded-xl p-4 hard-shadow';
const LOAD_ERROR = 'שגיאה בטעינת נתוני הוואטסאפ';

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' });
}

export default function WhatsappAdminPage() {
  const [data, setData] = useState<AdminWhatsappPayload | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const load = async () => {
      try {
        const res = await fetch('/api/admin/whatsapp');
        if (res.ok) {
          setData((await res.json()) as AdminWhatsappPayload);
        } else if (res.status === 401) {
          setError('יש להתחבר דרך עמוד האדמין');
        } else {
          setError(LOAD_ERROR);
        }
      } catch {
        setError(LOAD_ERROR);
      }
    };
    load();
  }, []);

  const stats = [
    { label: 'סדרות שהתחילו', value: data?.stats.started ?? 0 },
    { label: 'הודעות שנשלחו', value: data?.stats.sent ?? 0 },
    { label: 'קנו אחרי תזכורת', value: data?.stats.recovered ?? 0 },
  ];

  return (
    <div className="bg-gray-100 min-h-screen py-10">
      <div className="container mx-auto px-6 max-w-4xl">
        <div className="flex justify-between items-center mb-8">
          <h1 className="text-3xl font-black flex items-center gap-3">
            <MessageCircle className="w-8 h-8" />
            תזכורות וואטסאפ
          </h1>
          <Link href="/admin" className="inline-flex items-center gap-1 font-bold text-gray-600 hover:text-[#545454]">
            <ChevronRight className="w-5 h-5" />
            חזרה להזמנות
          </Link>
        </div>

        <WhatsappNav current="/admin/whatsapp" />
        <ConnectionStrip />

        {error ? (
          <p className="text-center text-red-600 font-bold">{error}</p>
        ) : !data ? (
          <p className="text-center text-gray-500 font-bold">טוען...</p>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-3 mb-2">
              {stats.map((stat) => (
                <div key={stat.label} className={`${CARD} text-center`}>
                  <p className="text-3xl font-black">{stat.value}</p>
                  <p className="text-sm font-bold text-gray-600">{stat.label}</p>
                </div>
              ))}
            </div>
            <p className="text-sm text-gray-500 mb-8">30 הימים האחרונים</p>

            <h2 className="text-xl font-black mb-3">תזכורות וואטסאפ</h2>
            {data.sequences.length === 0 ? (
              <p className="text-center text-gray-500 font-bold mb-8">אין תזכורות ב-30 הימים האחרונים</p>
            ) : (
              <div className="space-y-3 mb-8">
                {data.sequences.map((seq) => (
                  <div key={seq.id} className={CARD}>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-black">{seq.firstName || 'ללא שם'}</span>
                      <span dir="ltr" className="text-gray-600 font-bold">{seq.phone}</span>
                      <span dir="ltr" className="text-gray-500 text-sm">{seq.email}</span>
                      <span className="text-sm font-bold rounded-full px-3 py-0.5 border-2 border-[#545454] bg-amber-50">
                        {SEQUENCE_LABELS[seq.status] ?? seq.status}
                      </span>
                    </div>
                    <p className="text-sm text-gray-500 mt-1">{formatDateTime(seq.createdAt)}</p>
                    <div className="flex flex-wrap gap-2 mt-2">
                      {seq.steps.map((s) => (
                        <span key={s.step} className="text-xs font-bold rounded-full px-3 py-0.5 border-2 border-[#545454] bg-gray-50">
                          שלב {s.step}: {STEP_LABELS[s.status] ?? s.status}
                          {s.sentAt && ` (${formatDateTime(s.sentAt)})`}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <h2 className="text-xl font-black mb-3">רשימת הסרה</h2>
            {data.optOuts.length === 0 ? (
              <p className="text-center text-gray-500 font-bold">אין הסרות עדיין</p>
            ) : (
              <div className="space-y-3">
                {data.optOuts.map((o) => (
                  <div key={`${o.phone}-${o.optedOutAt}`} className={`${CARD} flex flex-wrap items-center justify-between gap-3`}>
                    <span dir="ltr" className="font-black">{o.phone}</span>
                    <span className="font-bold text-gray-600">{REASON_LABELS[o.reason] ?? o.reason}</span>
                    <span className="text-sm text-gray-500">{formatDateTime(o.optedOutAt)}</span>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
