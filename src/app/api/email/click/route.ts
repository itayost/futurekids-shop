import { NextRequest } from 'next/server';
import { buttonTarget, recordClick } from '@/lib/email-campaigns/campaigns';
import { readClick, withUtm } from '@/lib/email-campaigns/links';
import { describeError } from '@/lib/cart-sequence/redact';
import { appBaseUrl } from '@/lib/unsubscribe';

// The button of a campaign email goes through here. The link is signed (see
// lib/email-campaigns/links.ts) and only identifies the campaign and the
// person; where it leads always comes from the stored campaign, never from
// the request.

const NO_STORE = { 'Cache-Control': 'no-store' };

function redirect(location: string): Response {
  return new Response(null, { status: 302, headers: { ...NO_STORE, Location: location } });
}

/** The address to send the person to, or the home page when anything is off. */
async function destination(request: NextRequest): Promise<{ to: string; click: { campaignId: number; email: string } | null }> {
  const home = { to: `${appBaseUrl()}/`, click: null };
  const click = readClick(new URL(request.url).searchParams);
  if (!click) return home;
  try {
    const target = await buttonTarget(click.campaignId);
    if (!target) return home;
    return { to: withUtm(target, click.campaignId), click };
  } catch (error) {
    console.error('Email click target failed:', describeError(error));
    return home;
  }
}

export async function GET(request: NextRequest): Promise<Response> {
  const { to, click } = await destination(request);
  if (click) {
    try {
      await recordClick(click.campaignId, click.email);
    } catch (error) {
      console.error('Email click record failed:', describeError(error));
    }
  }
  return redirect(to);
}

// Mail scanners and previews often probe with HEAD: same answer, nothing counted.
export async function HEAD(request: NextRequest): Promise<Response> {
  const { to } = await destination(request);
  return redirect(to);
}
