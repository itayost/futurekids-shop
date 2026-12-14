import { NextResponse } from 'next/server';
import { isAdmin, unauthorized } from '@/lib/admin-auth';
import { describeError } from '@/lib/cart-sequence/redact';
import { CAMPAIGN_ERROR, parsePositiveId } from '@/lib/wa-marketing/campaign-api';
import { pauseCampaign, resumeCampaign } from '@/lib/wa-marketing/campaigns';
import { loadMarketingConfig } from '@/lib/whatsapp/config';

const MANUAL_PAUSE_NOTE = 'נעצר ידנית.';
const CHANGED_TEXT = 'מצב הקמפיין השתנה בינתיים. הרשימה עודכנה.';

async function readAction(request: Request): Promise<'pause' | 'resume' | null> {
  try {
    const body = (await request.json()) as { action?: unknown } | null;
    return body?.action === 'pause' || body?.action === 'resume' ? body.action : null;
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
    const changed = action === 'pause' ? await pauseCampaign(id, MANUAL_PAUSE_NOTE) : await resumeCampaign(id);
    if (!changed) return NextResponse.json({ error: CHANGED_TEXT }, { status: 409 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Admin WhatsApp campaign update error:', describeError(error));
    return NextResponse.json({ error: 'שגיאה בעדכון הקמפיין. נסו שוב.' }, { status: 500 });
  }
}
