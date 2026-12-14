import { NextResponse } from 'next/server';
import { isAdmin, unauthorized } from '@/lib/admin-auth';
import { describeError } from '@/lib/cart-sequence/redact';
import { CAMPAIGN_ERROR, parsePositiveId } from '@/lib/wa-marketing/campaign-api';
import { countAudience } from '@/lib/wa-marketing/campaigns';
import { loadMarketingConfig } from '@/lib/whatsapp/config';

export async function GET(request: Request) {
  if (!(await isAdmin())) return unauthorized();
  if (!loadMarketingConfig()) return NextResponse.json({ error: CAMPAIGN_ERROR.notConfigured }, { status: 503 });

  const messageId = parsePositiveId(new URL(request.url).searchParams.get('messageId'));
  if (messageId === null) return NextResponse.json({ error: CAMPAIGN_ERROR.badRequest }, { status: 400 });

  try {
    return NextResponse.json({ count: await countAudience(messageId) });
  } catch (error) {
    console.error('Admin WhatsApp audience count error:', describeError(error));
    return NextResponse.json({ error: 'שגיאה בספירת הרשימה' }, { status: 500 });
  }
}
