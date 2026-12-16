import { NextResponse } from 'next/server';
import { isAdmin, unauthorized } from '@/lib/admin-auth';
import { attention, type Attention } from '@/lib/admin/whatsapp';
import { describeError } from '@/lib/cart-sequence/redact';
import { listCampaigns } from '@/lib/wa-marketing/campaigns';
import { listMessages } from '@/lib/wa-marketing/messages';
import { loadMarketingConfig } from '@/lib/whatsapp/config';

const NOTHING: Attention = { waiting: 0, stopped: false };

/** What the number on the admin menu says. From what is stored: it does not ask Meta. */
export async function GET() {
  if (!(await isAdmin())) return unauthorized();
  const config = loadMarketingConfig();
  if (!config) return NextResponse.json(NOTHING);

  try {
    const [messages, campaigns] = await Promise.all([listMessages(), listCampaigns()]);
    return NextResponse.json(attention({ messages, campaigns, dryRun: config.dryRun }));
  } catch (error) {
    console.error('Admin WhatsApp attention error:', describeError(error));
    return NextResponse.json({ error: 'Failed to load' }, { status: 500 });
  }
}
