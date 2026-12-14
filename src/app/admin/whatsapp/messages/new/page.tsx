'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ChevronRight, MessageCircle } from 'lucide-react';
import { ConnectionStrip } from '@/components/admin/whatsapp/ConnectionStrip';
import { MessageEditor, type EditorStart } from '@/components/admin/whatsapp/MessageEditor';
import { WhatsappNav } from '@/components/admin/whatsapp/WhatsappNav';
import { toMetaBody } from '@/lib/wa-marketing/compose';
import type { MessagesPayload } from '@/lib/wa-marketing/types';

const LOGIN_HINT = 'יש להתחבר דרך עמוד האדמין';
const NO_LIST = 'לא הצלחנו לטעון את ההודעות הקיימות. אפשר לכתוב הודעה, אבל בלי תמונה.';
const NO_SOURCE = 'לא הצלחנו לטעון את ההודעה המקורית. רעננו את הדף ונסו שוב.';

const BLANK: EditorStart = {
  draft: { title: '', body: '', buttonLabel: '', buttonUrl: '' },
  replacesId: null,
  hadImage: false,
};

/** What the editor starts with: the copied message when ?from= names one on the list. */
function startFrom(payload: MessagesPayload | null, fromId: number | null): EditorStart {
  const source = payload?.messages.find((m) => m.id === fromId);
  if (!source) return BLANK;
  return {
    draft: {
      title: source.title,
      body: source.body,
      buttonLabel: source.button?.label ?? '',
      buttonUrl: source.button?.url ?? '',
    },
    replacesId: source.status === 'draft' ? source.id : null,
    hadImage: source.imageUrl !== null,
  };
}

function EditorLoader() {
  const fromParam = useSearchParams().get('from');
  const fromId = fromParam !== null && /^[1-9]\d*$/.test(fromParam) ? Number(fromParam) : null;
  const [payload, setPayload] = useState<MessagesPayload | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loadNote, setLoadNote] = useState<string | null>(null);

  useEffect(() => {
    const load = async () => {
      try {
        const res = await fetch('/api/admin/whatsapp/messages');
        if (res.ok) setPayload((await res.json()) as MessagesPayload);
        else setLoadNote(res.status === 401 ? LOGIN_HINT : fromParam !== null ? NO_SOURCE : NO_LIST);
      } catch {
        // The editor works without the list: the server checks the draft too.
        setLoadNote(fromParam !== null ? NO_SOURCE : NO_LIST);
      }
      setLoaded(true);
    };
    load();
  }, [fromParam]);

  if (!loaded) return <p className="text-center text-gray-500 font-bold">טוען...</p>;

  const existingBodies = (payload?.messages ?? []).filter((m) => m.status !== 'draft').map((m) => toMetaBody(m.body));
  return (
    <>
      {loadNote && (
        <p role="status" className="mb-4 rounded-xl border-4 border-[#545454] bg-amber-50 p-3 font-bold">
          {loadNote}
        </p>
      )}
      <MessageEditor start={startFrom(payload, fromId)} imagesEnabled={payload?.imagesEnabled ?? false} existingBodies={existingBodies} />
    </>
  );
}

export default function NewWhatsappMessagePage() {
  return (
    <div className="bg-gray-100 min-h-screen py-10">
      <div className="container mx-auto px-6 max-w-6xl">
        <div className="flex justify-between items-center mb-8">
          <h1 className="text-3xl font-black flex items-center gap-3">
            <MessageCircle className="w-8 h-8" />
            הודעה חדשה
          </h1>
          <Link href="/admin/whatsapp/messages" className="inline-flex items-center gap-1 font-bold text-gray-600 hover:text-[#545454]">
            <ChevronRight className="w-5 h-5" />
            חזרה להודעות
          </Link>
        </div>

        <WhatsappNav current="/admin/whatsapp/messages" />
        <ConnectionStrip />

        <Suspense fallback={<p className="text-center text-gray-500 font-bold">טוען...</p>}>
          <EditorLoader />
        </Suspense>
      </div>
    </div>
  );
}
