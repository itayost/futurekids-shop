// @vitest-environment jsdom
import { screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', async () => (await import('@/components/admin/testing-nav')).navigation);

import { aCampaign, anEmail, fakeEmails, someResults } from '@/components/admin/emails/testing';
import { nav } from '@/components/admin/testing-nav';
import { LIVE } from '@/components/admin/styles';
import { buttonNamed, openAt, pass, press, withScreenClock } from './testing-steps';

withScreenClock();

const PATH = '/admin/emails/4';
const SENT_AT = { startedAt: '2026-12-06T08:05:00.000Z', finishedAt: '2026-12-06T08:16:00.000Z' };
const done = (over = {}) => aCampaign(4, { status: 'done', audience: 'all', revision: 3, ...SENT_AT, ...over }, { name: 'ספרים למתנה', subject: 'ספרים שפותחים ביחד, למתנה', preheader: 'שלושה ספרים, שלושה גילים', body: 'היי «שם פרטי»' });
const open = (campaign = done(), results = someResults({ sent: 807, bounced: 4, clicked: 96, unsubscribed: 3 }), start: Parameters<typeof fakeEmails>[0] = {}) => {
  const emails = fakeEmails({ campaigns: [campaign], emails: [anEmail(4, { status: campaign.status })], ...start });
  emails.results[4] = results;
  return openAt(emails, PATH).then((server) => ({ emails, server }));
};
// The row of a count: its name, its note and its number.
const fact = (name: string) => screen.getByText(name, { selector: 'dt' }).parentElement?.parentElement?.textContent;
const loads = (server: Awaited<ReturnType<typeof openAt>>) => server.calls.filter(({ method, path }) => method === 'GET' && path === '/api/admin/emails/4').length;

describe('the result of a sent email', () => {
  it('counts who got it, clicked, did not get it and left', async () => {
    await open();
    expect(fact('הגיע')).toBe('הגיעמתוך 807 ששלחנו803');
    expect(fact('לחצו על הכפתור')).toBe('לחצו על הכפתור12 מכל 100 שקיבלו96');
    expect(fact('לא הגיע')).toMatch(/4$/);
    expect(fact('הסירו את עצמם')).toMatch(/3$/);
  });

  it('says when it went out and to whom', async () => {
    await open();
    expect(screen.getByText('נשלח ב-6.12, מ-10:05 עד 10:16, לכל חברי המועדון')).toBeTruthy();
  });

  it('names the audience of a send to those who did not buy', async () => {
    await open(done({ audience: 'non_buyers' }));
    expect(screen.getByText(/למי שעוד לא קנה$/)).toBeTruthy();
  });

  it('adds the failed to those who did not get it and the complaints to those who left', async () => {
    await open(done(), someResults({ sent: 807, bounced: 4, failed: 2, unsubscribed: 3, complained: 1, removed: 4 }));
    expect(fact('לא הגיע')).toMatch(/6$/);
    expect(fact('הסירו את עצמם')).toMatch(/4$/);
  });

  it('counts once a person who both unsubscribed and complained', async () => {
    await open(done(), someResults({ unsubscribed: 3, complained: 1, removed: 3 }));
    expect(fact('הסירו את עצמם')).toMatch(/[^\d]3$/);
  });

  it('says one thing about a result that is not known, and that it is not sent again', async () => {
    await open(done(), someResults({ unknown: 5 }));
    expect(fact('לא ברור אם הגיע')).toBe('לא ברור אם הגיעלא יישלח שוב אוטומטית5');
  });

  it('shows no such row when everything is known', async () => {
    await open();
    expect(screen.queryByText('לא ברור אם הגיע')).toBeNull();
  });

  it('leaves out the clicks per hundred when nobody got it', async () => {
    await open(done(), someResults({ sent: 3, bounced: 3, clicked: 0 }));
    expect(fact('הגיע')).toMatch(/0$/);
    expect(screen.queryByText(/מכל 100 שקיבלו/)).toBeNull();
  });

  it('rounds the clicks per hundred', async () => {
    await open(done(), someResults({ sent: 200, bounced: 0, clicked: 7 }));
    expect(screen.getByText('4 מכל 100 שקיבלו')).toBeTruthy();
  });

  it('shows the email: subject, preheader and the start of the words', async () => {
    await open();
    const email = within(screen.getByRole('region', { name: 'המייל' }));
    expect(email.getByText('פרסומת: ספרים שפותחים ביחד, למתנה')).toBeTruthy();
    expect(email.getByText('שלושה ספרים, שלושה גילים')).toBeTruthy();
    expect(email.getByText(/^היי «שם פרטי»/)).toBeTruthy();
  });

  it('says how many were left out when it was stopped on the way', async () => {
    await open(done(), someResults({ cancelled: 40 }));
    expect(screen.getByText('השליחה נעצרה באמצע, ו-40 לא קיבלו.')).toBeTruthy();
  });

  it('tells a practice by what would have gone, not by zeros', async () => {
    await open(done({ dryRun: true }), someResults({ sent: 0, dryRun: 807, bounced: 0, clicked: 0, unsubscribed: 0 }));
    expect(screen.getByText('תרגול: 807 היו מקבלים את המייל. שום מייל לא יצא.')).toBeTruthy();
    expect(screen.queryByText('לחצו על הכפתור')).toBeNull();
  });

  it('copies to a new draft with a fresh editor and goes to it', async () => {
    const { server } = await open();
    press('להעתיק למייל חדש');
    await pass();
    const [copy] = server.changes().filter(({ path }) => path.endsWith('/copy'));
    expect(String(copy.body.editor)).toMatch(/^[0-9a-f-]{36}$/);
    expect(nav.path()).toBe('/admin/emails/5');
  });

  it('says when the copy did not work, and stays', async () => {
    const { emails } = await open();
    emails.next['POST /4/copy'] = { status: 409, body: { error: 'אי אפשר להעתיק עכשיו.' } };
    press('להעתיק למייל חדש');
    await pass();
    expect(screen.getByRole('alert').textContent).toBe('אי אפשר להעתיק עכשיו.');
    expect(nav.path()).toBe(PATH);
  });

  it('does not reload a finished email', async () => {
    const { server } = await open();
    const before = loads(server);
    await pass(60_000);
    expect(loads(server)).toBe(before);
  });
});

describe('an email on its way', () => {
  const sending = (over = {}) => done({ status: 'sending', finishedAt: null, ...over });
  const partway = someResults({ total: 841, sent: 512, bounced: 0, clicked: 10, unsubscribed: 0 });

  it('shows the progress and the way to stop it, which asks first', async () => {
    const { server } = await open(sending(), partway);
    const bar = screen.getByRole('progressbar');
    expect(bar.getAttribute('aria-valuenow')).toBe('512');
    expect(bar.getAttribute('aria-valuemax')).toBe('841');
    expect(screen.getByText('יצא ל-512 מתוך 841')).toBeTruthy();
    press('לעצור את השליחה');
    expect(screen.getByRole('heading', { name: 'לעצור את השליחה?' })).toBeTruthy();
    expect(server.changes().filter(({ path }) => path.endsWith('/stop'))).toHaveLength(0);
  });

  it('keeps sending when she says not yet', async () => {
    const { server } = await open(sending(), partway);
    press('לעצור את השליחה');
    press('עוד לא');
    expect(screen.queryByRole('heading', { name: 'לעצור את השליחה?' })).toBeNull();
    expect(buttonNamed('לעצור את השליחה')).toBeTruthy();
    expect(server.changes().filter(({ path }) => path.endsWith('/stop'))).toHaveLength(0);
  });

  it('stops after the question and shows the email as ended', async () => {
    const { server } = await open(sending(), partway);
    press('לעצור את השליחה');
    press('לעצור');
    await pass();
    expect(server.changes().filter(({ path }) => path.endsWith('/stop'))).toHaveLength(1);
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(buttonNamed('לעצור את השליחה')).toBeNull();
    expect(screen.getByText(/^נשלח ב-/)).toBeTruthy();
  });

  it('shows what the server said when it will not stop', async () => {
    const { emails } = await open(sending(), partway);
    emails.next['POST /4/stop'] = { status: 409, body: { error: 'אין שליחה פתוחה לעצור.' } };
    press('לעצור את השליחה');
    press('לעצור');
    await pass();
    expect(screen.getByText('אין שליחה פתוחה לעצור.').closest('[role="alert"]')).toBeTruthy();
  });

  it('loads again every ten seconds, and stops when it is over', async () => {
    const { emails, server } = await open(sending(), partway);
    const first = loads(server);
    emails.results[4] = { ...partway, sent: 600 };
    await pass(10_000);
    expect(loads(server)).toBe(first + 1);
    expect(screen.getByText('יצא ל-600 מתוך 841')).toBeTruthy();
    emails.campaigns = emails.campaigns.map((campaign) => ({ ...campaign, status: 'done' as const }));
    await pass(10_000);
    const ended = loads(server);
    await pass(60_000);
    expect(loads(server)).toBe(ended);
  });

  it('stops loading when the screen is closed', async () => {
    const { server } = await open(sending(), partway);
    nav.go('/admin/emails');
    await pass();
    const left = loads(server);
    await pass(60_000);
    expect(loads(server)).toBe(left);
  });

  it('says how long it will take as the list does', async () => {
    await open(sending(), partway);
    expect(screen.getByText('נגמר בעוד כ-4 דקות')).toBeTruthy();
  });

  it('says nothing about time left for a real send while the sender runs dry, since it will not go on', async () => {
    await open(sending(), partway, { dryRun: true });
    expect(screen.getByText('השליחה התחילה במצב אחר ולא תמשיך. אפשר לעצור אותה כאן.')).toBeTruthy();
    expect(screen.queryByText(/נגמר בעוד/)).toBeNull();
  });

  it('says nothing about time left while quiet hours hold', async () => {
    await open(sending(), partway, { quiet: true });
    expect(screen.getByText('יצא ל-512 מתוך 841')).toBeTruthy();
    expect(screen.queryByText(/נגמר בעוד/)).toBeNull();
  });

  it('keeps the box of a refusal to stop in the page before it comes, so a screen reader hears it', async () => {
    await open(sending(), partway);
    const box = buttonNamed('לעצור את השליחה')!.parentElement!.querySelector('[role="alert"]');
    expect(box?.className).toBe(LIVE);
  });

  it('shows the paused note and goes on when asked', async () => {
    const { server } = await open(sending({ status: 'paused', note: 'חרגנו ממכסת השליחה היומית' }), partway);
    expect(screen.getByText('חרגנו ממכסת השליחה היומית')).toBeTruthy();
    expect(buttonNamed('לעצור את השליחה')).toBeTruthy();
    press('להמשיך');
    await pass();
    expect(server.changes().filter(({ path }) => path.endsWith('/resume'))).toHaveLength(1);
    expect(buttonNamed('להמשיך')).toBeNull();
  });

  it('warns that an email started in the other mode will not go on, and can be stopped', async () => {
    await open(sending({ dryRun: true }), someResults({ total: 10, sent: 0, dryRun: 3 }), { dryRun: false });
    expect(screen.getByText('השליחה התחילה במצב אחר ולא תמשיך. אפשר לעצור אותה כאן.')).toBeTruthy();
    expect(buttonNamed('לעצור את השליחה')).toBeTruthy();
  });

  it('does not warn when the modes are the same', async () => {
    await open(sending(), partway);
    expect(screen.queryByText(/התחילה במצב אחר/)).toBeNull();
  });
});
