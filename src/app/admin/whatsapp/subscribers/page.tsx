'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ChevronRight, MessageCircle } from 'lucide-react';
import { ConnectionStrip } from '@/components/admin/whatsapp/ConnectionStrip';
import { WhatsappNav } from '@/components/admin/whatsapp/WhatsappNav';
import type { SubscriberRow } from '@/lib/wa-marketing/types';

const CARD = 'bg-white border-4 border-[#545454] rounded-xl p-4 hard-shadow';
const LOAD_ERROR = 'שגיאה בטעינת רשימת התפוצה';

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' });
}

export default function WhatsappSubscribersPage() {
  const [subscribers, setSubscribers] = useState<SubscriberRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const load = async () => {
      try {
        const res = await fetch('/api/admin/whatsapp/subscribers');
        if (res.ok) {
          const body = (await res.json()) as { subscribers: SubscriberRow[] };
          setSubscribers(body.subscribers);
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

  const active = subscribers?.filter((s) => !s.optedOut).length ?? 0;

  return (
    <div className="bg-gray-100 min-h-screen py-10">
      <div className="container mx-auto px-6 max-w-4xl">
        <div className="flex justify-between items-center mb-8">
          <h1 className="text-3xl font-black flex items-center gap-3">
            <MessageCircle className="w-8 h-8" />
            רשימת תפוצה
          </h1>
          <Link href="/admin" className="inline-flex items-center gap-1 font-bold text-gray-600 hover:text-[#545454]">
            <ChevronRight className="w-5 h-5" />
            חזרה להזמנות
          </Link>
        </div>

        <WhatsappNav current="/admin/whatsapp/subscribers" />
        <ConnectionStrip />

        {error ? (
          <p className="text-center text-red-600 font-bold">{error}</p>
        ) : !subscribers ? (
          <p className="text-center text-gray-500 font-bold">טוען...</p>
        ) : subscribers.length === 0 ? (
          <p className="text-center text-gray-500 font-bold">עוד אין נרשמים לוואטסאפ</p>
        ) : (
          <>
            <p className="text-sm font-bold text-gray-600 mb-3">נרשמים פעילים: {active}</p>
            <div className="space-y-3">
              {subscribers.map((s) => (
                <div key={s.phone} className={`${CARD} flex flex-wrap items-center gap-3 ${s.optedOut ? 'opacity-60' : ''}`}>
                  <span className="font-black">{s.firstName || 'ללא שם'}</span>
                  <span dir="ltr" className="text-gray-600 font-bold">{s.phone}</span>
                  <span dir="ltr" className="text-gray-500 text-sm">{s.email}</span>
                  {s.optedOut && (
                    <span className="text-sm font-bold rounded-full px-3 py-0.5 border-2 border-[#545454] bg-amber-50">
                      הוסר מהרשימה
                    </span>
                  )}
                  <span className="text-sm text-gray-500 ms-auto">{formatDateTime(s.consentedAt)}</span>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
