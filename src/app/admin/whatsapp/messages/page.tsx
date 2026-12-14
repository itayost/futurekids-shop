'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ChevronRight, MessageCircle, Plus } from 'lucide-react';
import { ConnectionStrip } from '@/components/admin/whatsapp/ConnectionStrip';
import { TestSend } from '@/components/admin/whatsapp/TestSend';
import { WhatsappNav } from '@/components/admin/whatsapp/WhatsappNav';
import { statusNoteText } from '@/components/admin/whatsapp/statusNote';
import { toPreviewBody } from '@/lib/wa-marketing/compose';
import type { MarketingMessage, MessageStatus, MessagesPayload } from '@/lib/wa-marketing/types';

const CARD = 'bg-white border-4 border-[#545454] rounded-xl p-4 hard-shadow';
const PILL = 'text-sm font-bold rounded-full px-3 py-0.5 border-2 border-[#545454]';
const LOAD_ERROR = 'שגיאה בטעינת ההודעות';

const STATUS_PILL: Record<MessageStatus, { text: string; tone: string }> = {
  draft: { text: 'לא נשלחה לאישור', tone: 'bg-gray-100' },
  pending: { text: 'בבדיקה של Meta', tone: 'bg-amber-100' },
  approved: { text: 'מאושרת', tone: 'bg-green-100' },
  rejected: { text: 'נדחתה', tone: 'bg-red-100' },
  unavailable: { text: 'לא זמינה', tone: 'bg-gray-200' },
};

function MessageCard({ message }: { message: MarketingMessage }) {
  const pill = STATUS_PILL[message.status];
  const note = statusNoteText(message.status, message.statusNote);
  return (
    <div className={`${CARD} space-y-2`}>
      <div className="flex flex-wrap items-center gap-3">
        <span className="font-black">{message.title}</span>
        <span className={`${PILL} ${pill.tone}`}>{pill.text}</span>
        <div className="flex items-center gap-4 ms-auto">
          {message.status === 'approved' && (
            <Link
              href={`/admin/whatsapp/campaigns?message=${message.id}`}
              className="text-sm font-bold text-[#545454] hover:text-black underline"
            >
              שליחה לרשימה
            </Link>
          )}
          <Link
            href={`/admin/whatsapp/messages/new?from=${message.id}`}
            className="text-sm font-bold text-gray-600 hover:text-[#545454] underline"
          >
            שכפול לעריכה
          </Link>
        </div>
      </div>
      <p dir="auto" className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-gray-700 line-clamp-4">
        {toPreviewBody(message.body)}
      </p>
      {note !== '' && <p className="text-sm text-gray-500">{note}</p>}
      {message.status === 'approved' && <TestSend messageId={message.id} />}
    </div>
  );
}

export default function WhatsappMessagesPage() {
  const [payload, setPayload] = useState<MessagesPayload | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const load = async () => {
      try {
        const res = await fetch('/api/admin/whatsapp/messages');
        if (res.ok) {
          setPayload((await res.json()) as MessagesPayload);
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

  return (
    <div className="bg-gray-100 min-h-screen py-10">
      <div className="container mx-auto px-6 max-w-4xl">
        <div className="flex justify-between items-center mb-8">
          <h1 className="text-3xl font-black flex items-center gap-3">
            <MessageCircle className="w-8 h-8" />
            הודעות
          </h1>
          <Link href="/admin" className="inline-flex items-center gap-1 font-bold text-gray-600 hover:text-[#545454]">
            <ChevronRight className="w-5 h-5" />
            חזרה להזמנות
          </Link>
        </div>

        <WhatsappNav current="/admin/whatsapp/messages" />
        <ConnectionStrip />

        <div className="mb-4">
          <Link
            href="/admin/whatsapp/messages/new"
            className="inline-flex items-center gap-2 font-bold rounded-full px-4 py-1.5 border-2 border-[#545454] bg-[#545454] text-white hover:bg-gray-700"
          >
            <Plus className="w-4 h-4" />
            הודעה חדשה
          </Link>
        </div>

        {error ? (
          <p className="text-center text-red-600 font-bold">{error}</p>
        ) : !payload ? (
          <p className="text-center text-gray-500 font-bold">טוען...</p>
        ) : (
          <>
            {!payload.refreshed && (
              <p role="status" className="mb-4 rounded-xl border-4 border-[#545454] bg-amber-50 p-3 font-bold">
                לא הצלחנו לרענן מול Meta. אלה הסטטוסים האחרונים ששמורים אצלנו.
              </p>
            )}
            {payload.messages.length === 0 ? (
              <p className="text-center text-gray-500 font-bold">עוד אין הודעות. כותבים אחת ושולחים לאישור של Meta.</p>
            ) : (
              <div className="space-y-3">
                {payload.messages.map((message) => (
                  <MessageCard key={message.id} message={message} />
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
