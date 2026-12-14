'use client';

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ChevronRight, Send } from 'lucide-react';
import { CampaignCard } from '@/components/admin/whatsapp/CampaignCard';
import { CampaignStart } from '@/components/admin/whatsapp/CampaignStart';
import { ConnectionStrip } from '@/components/admin/whatsapp/ConnectionStrip';
import { WhatsappNav } from '@/components/admin/whatsapp/WhatsappNav';
import { useCampaignList } from '@/components/admin/whatsapp/useCampaignList';
import { parsePositiveId } from '@/lib/wa-marketing/campaign-api';

const CAMPAIGNS_PATH = '/admin/whatsapp/campaigns';
const STALE_TEXT = 'לא הצלחנו לעדכן את הרשימה, אז היא אולי לא מעודכנת. מנסים שוב.';
const ACTION_ERROR = 'שגיאה בעדכון הקמפיין. נסו שוב.';
const LINK = 'font-bold underline text-gray-700 hover:text-[#545454]';

function CampaignsContent() {
  const router = useRouter();
  const messageParam = useSearchParams().get('message');
  const { payload, error, stale, reload } = useCampaignList();
  const [busyIds, setBusyIds] = useState<ReadonlySet<number>>(new Set());
  const [actionError, setActionError] = useState<string | null>(null);
  const [startedNotice, setStartedNotice] = useState('');

  const setBusy = (id: number, busy: boolean) =>
    setBusyIds((current) => {
      const next = new Set(current);
      if (busy) next.add(id);
      else next.delete(id);
      return next;
    });

  const changeCampaign = async (id: number, action: 'pause' | 'resume') => {
    setBusy(id, true);
    setActionError(null);
    try {
      const res = await fetch(`/api/admin/whatsapp/campaigns/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: unknown } | null;
        setActionError(typeof body?.error === 'string' ? body.error : ACTION_ERROR);
      }
    } catch {
      setActionError(ACTION_ERROR);
    } finally {
      // The card stays disabled until the list shows the change.
      await reload();
      setBusy(id, false);
    }
  };

  const started = (dryRun: boolean) => {
    setStartedNotice(dryRun ? 'הניסיון התחיל.' : 'הקמפיין התחיל.');
    router.replace(CAMPAIGNS_PATH);
    void reload();
  };

  const messageId = messageParam === null ? null : parsePositiveId(messageParam);

  return (
    <>
      <WhatsappNav current={CAMPAIGNS_PATH} />
      <ConnectionStrip dryRun={payload?.dryRun} />
      {/* On the page before it has text, so that a screen reader announces the text. */}
      <div role="status" data-testid="page-notice" className="mb-4 font-bold">
        {messageParam === null ? startedNotice : ''}
      </div>

      {error ? (
        <p role="alert" className="text-center font-bold text-red-600">
          {error}
        </p>
      ) : !payload ? (
        <p className="text-center font-bold text-gray-500">טוען...</p>
      ) : (
        <div className="space-y-6">
          {messageParam !== null ? (
            <CampaignStart
              key={messageParam}
              messageParam={messageParam}
              dryRun={payload.dryRun}
              dailyCap={payload.dailyCap}
              hasOpenCampaign={payload.campaigns.some(
                (c) => c.messageId === messageId && c.status !== 'done' && c.dryRun === payload.dryRun,
              )}
              onStarted={started}
              onReload={() => void reload()}
            />
          ) : (
            <Link href="/admin/whatsapp/messages" className={`inline-block ${LINK}`}>
              לשליחה חדשה בוחרים הודעה מאושרת
            </Link>
          )}

          {stale && (
            <p role="alert" className="font-bold text-red-600">
              {STALE_TEXT}
            </p>
          )}

          {actionError && (
            <p role="alert" className="font-bold text-red-600">
              {actionError}
            </p>
          )}

          {payload.campaigns.length === 0 ? (
            <p className="text-center font-bold text-gray-500">עוד לא נשלחו קמפיינים.</p>
          ) : (
            <div className="space-y-3">
              {payload.campaigns.map((campaign) => (
                <CampaignCard
                  key={campaign.id}
                  campaign={campaign}
                  serverDryRun={payload.dryRun}
                  quiet={payload.quiet}
                  capReached={payload.capReached}
                  busy={busyIds.has(campaign.id)}
                  onAction={changeCampaign}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </>
  );
}

export default function WhatsappCampaignsPage() {
  return (
    <div className="bg-gray-100 min-h-screen py-10">
      <div className="container mx-auto px-6 max-w-4xl">
        <div className="flex justify-between items-center mb-8">
          <h1 className="text-3xl font-black flex items-center gap-3">
            <Send className="w-8 h-8" />
            קמפיינים
          </h1>
          <Link href="/admin" className="inline-flex items-center gap-1 font-bold text-gray-600 hover:text-[#545454]">
            <ChevronRight className="w-5 h-5" />
            חזרה להזמנות
          </Link>
        </div>
        <Suspense fallback={<p className="text-center font-bold text-gray-500">טוען...</p>}>
          <CampaignsContent />
        </Suspense>
      </div>
    </div>
  );
}
