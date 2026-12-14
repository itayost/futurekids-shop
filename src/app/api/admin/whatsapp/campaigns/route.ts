import { NextResponse } from 'next/server';
import { isAdmin, unauthorized } from '@/lib/admin-auth';
import { describeError } from '@/lib/cart-sequence/redact';
import { isWhatsAppQuietHours } from '@/lib/quiet-hours';
import { CAMPAIGN_ERROR, isPositiveSafeInteger } from '@/lib/wa-marketing/campaign-api';
import {
  countAudience,
  createCampaign,
  hasOpenCampaign,
  listCampaigns,
  usedInLastDay,
} from '@/lib/wa-marketing/campaigns';
import { listMessages, syncMessages } from '@/lib/wa-marketing/messages';
import type { CampaignsPayload } from '@/lib/wa-marketing/types';
import { loadMarketingConfig } from '@/lib/whatsapp/config';
import { templateApiFor } from '@/lib/whatsapp/template-api';

export const maxDuration = 60;

const TEXT = {
  listFailed: 'שגיאה בטעינת הקמפיינים',
  startFailed: 'שגיאה בהתחלת הקמפיין. נסו שוב.',
  unclear: 'לא ברור אם הקמפיין התחיל. כדאי לבדוק ברשימת הקמפיינים לפני ששולחים שוב.',
  modeChanged: 'מצב השליחה באתר השתנה. רעננו את הדף, בדקו ונסו שוב.',
  metaUnreachable: 'לא הצלחנו לבדוק מול Meta שההודעה עדיין מאושרת. נסו שוב בעוד כמה דקות.',
  notApproved: 'ההודעה לא מאושרת כרגע ב-Meta, אז אי אפשר לשלוח אותה.',
  alreadyOpen: 'כבר יש קמפיין פתוח עם ההודעה הזאת.',
} as const;

function error(text: string, status: number) {
  return NextResponse.json({ error: text }, { status });
}

export async function GET() {
  if (!(await isAdmin())) return unauthorized();
  const config = loadMarketingConfig();
  if (!config) return error(CAMPAIGN_ERROR.notConfigured, 503);

  try {
    const [campaigns, used] = await Promise.all([listCampaigns(), usedInLastDay(config.dryRun)]);
    const payload: CampaignsPayload = {
      campaigns,
      dryRun: config.dryRun,
      dailyCap: config.dailyCap,
      capReached: used >= config.dailyCap,
      quiet: isWhatsAppQuietHours(new Date()),
    };
    return NextResponse.json(payload);
  } catch (e) {
    console.error('Admin WhatsApp campaigns list error:', describeError(e));
    return error(TEXT.listFailed, 500);
  }
}

interface StartBody {
  messageId: number;
  confirmedCount: number;
  /** The mode the page showed when the person clicked. The server's own mode decides; this only guards against a change. */
  shownDryRun: boolean;
}

async function readBody(request: Request): Promise<StartBody | null> {
  try {
    const body = (await request.json()) as { messageId?: unknown; confirmedCount?: unknown; dryRun?: unknown } | null;
    if (!body || !isPositiveSafeInteger(body.messageId) || !isPositiveSafeInteger(body.confirmedCount)) return null;
    if (typeof body.dryRun !== 'boolean') return null;
    return { messageId: body.messageId, confirmedCount: body.confirmedCount, shownDryRun: body.dryRun };
  } catch {
    return null;
  }
}

/**
 * Why createCampaign gave nothing, in the order the person should hear it: a
 * message that is not approved, a campaign already open in this mode, a list
 * that changed, and last a refusal that nothing explains.
 */
async function refusal(messageId: number, confirmedCount: number, dryRun: boolean) {
  const message = (await listMessages()).find((m) => m.id === messageId);
  if (!message || message.status !== 'approved') return error(TEXT.notApproved, 409);
  if (await hasOpenCampaign(messageId, dryRun)) return error(TEXT.alreadyOpen, 409);
  const count = await countAudience(messageId);
  if (count !== confirmedCount) return NextResponse.json({ count }, { status: 409 });
  return error(TEXT.startFailed, 409);
}

export async function POST(request: Request) {
  if (!(await isAdmin())) return unauthorized();

  const body = await readBody(request);
  if (!body) return error(CAMPAIGN_ERROR.badRequest, 400);
  const config = loadMarketingConfig();
  if (!config) return error(CAMPAIGN_ERROR.notConfigured, 503);
  if (body.shownDryRun !== config.dryRun) return error(TEXT.modeChanged, 409);

  // The decision to send rests on Meta's answer now, not on the last page load.
  try {
    await syncMessages(templateApiFor(config));
  } catch (e) {
    console.error('Admin WhatsApp campaign status refresh error:', describeError(e));
    if (!config.dryRun) return error(TEXT.metaUnreachable, 502);
  }

  try {
    const { messageId, confirmedCount } = body;
    const id = await createCampaign({ messageId, confirmedCount, dryRun: config.dryRun });
    if (id !== null) return NextResponse.json({ id }, { status: 201 });
    return await refusal(messageId, confirmedCount, config.dryRun);
  } catch (e) {
    // The campaign may have been created before this failed.
    console.error('Admin WhatsApp campaign start error:', describeError(e));
    return error(TEXT.unclear, 500);
  }
}
