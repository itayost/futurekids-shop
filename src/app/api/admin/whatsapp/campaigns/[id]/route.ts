import { NextResponse } from 'next/server';
import { isAdmin, unauthorized } from '@/lib/admin-auth';
import { describeError } from '@/lib/cart-sequence/redact';
import { workChanged } from '@/lib/cron-work';
import { CAMPAIGN_ERROR, parsePositiveId } from '@/lib/wa-marketing/campaign-api';
import { finishCampaign, pauseCampaign, resumeCampaign } from '@/lib/wa-marketing/campaigns';
import { MANUAL_PAUSE_NOTE } from '@/lib/wa-marketing/message-notes';
import { loadMarketingConfig } from '@/lib/whatsapp/config';

const CHANGED_TEXT = 'מצב השליחה השתנה בינתיים.';

const ACTIONS = {
  pause: (id: number) => pauseCampaign(id, MANUAL_PAUSE_NOTE),
  resume: resumeCampaign,
  finish: finishCampaign,
};

async function readAction(request: Request): Promise<keyof typeof ACTIONS | null> {
  try {
    const body = (await request.json()) as { action?: unknown } | null;
    const action = body?.action;
    return action === 'pause' || action === 'resume' || action === 'finish' ? action : null;
  } catch {
    return null;
  }
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!(await isAdmin())) return unauthorized();
  if (!loadMarketingConfig()) return NextResponse.json({ error: CAMPAIGN_ERROR.notConfigured }, { status: 503 });

  const id = parsePositiveId((await context.params).id);
  const action = await readAction(request);
  if (id === null || action === null) return NextResponse.json({ error: CAMPAIGN_ERROR.badRequest }, { status: 400 });

  try {
    if (!(await ACTIONS[action](id))) return NextResponse.json({ error: CHANGED_TEXT }, { status: 409 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Admin WhatsApp campaign update error:', describeError(error));
    return NextResponse.json({ error: 'השינוי לא נשמר. אפשר לנסות שוב.' }, { status: 500 });
  } finally {
    workChanged('whatsapp-campaigns');
  }
}
