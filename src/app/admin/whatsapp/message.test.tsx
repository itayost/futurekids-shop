// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', async () => (await import('@/components/admin/testing-nav')).navigation);

import { nav } from '@/components/admin/testing-nav';
import { aMessage, aSend, fakeWhatsapp } from '@/components/admin/whatsapp/testing';
import { UNKNOWN_OUTCOME_NOTE } from '@/lib/wa-marketing/message-notes';
import { openWhatsapp, press, section } from './testing';

const PAGE = '/admin/whatsapp/messages/1';
const flush = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));
const href = (name: string | RegExp) => screen.getByRole('link', { name }).getAttribute('href');
const step = () => within(screen.getByRole('list', { name: 'השלבים של ההודעה' })).getAllByRole('listitem').find((item) => item.getAttribute('aria-current') === 'step')?.textContent;

async function open(start: Parameters<typeof fakeWhatsapp>[0], path = PAGE) {
  const whatsapp = fakeWhatsapp(start);
  const server = openWhatsapp(whatsapp, path);
  await flush();
  await flush();
  return { whatsapp, server, tests: () => server.changes().filter((call) => call.path.endsWith('/test')) };
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-14T10:00:00.000Z') });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('a message Meta has', () => {
  it('waits for an answer, and can be copied', async () => {
    await open({ messages: [aMessage(1, { status: 'pending' })] });
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('ספר החידות');
    expect(step()).toBe('אישור Meta');
    expect(screen.getByRole('heading', { name: 'עכשיו מחכים לאישור' })).toBeTruthy();
    expect(href('לשכפל להודעה חדשה')).toBe(`${PAGE}/edit`);
    expect(section('ההודעה').getByText(/היי דנה, יש ספר חדש/)).toBeTruthy();
  });

  it('was refused: says why, what helps, and where to fix it', async () => {
    await open({ messages: [aMessage(1, { status: 'rejected', statusNote: 'PROMOTIONAL' })] });
    expect(step()).toBe('אישור Meta');
    expect(screen.getByText('Meta דחתה את ההודעה')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'התוכן שיווקי מדי.' })).toBeTruthy();
    expect(screen.getByText(/פחות סימני קריאה/)).toBeTruthy();
    expect(href('לתקן ולשלוח שוב')).toBe(`${PAGE}/edit`);
  });

  it('was refused, and its fix is already on the way', async () => {
    await open({ messages: [aMessage(2, { status: 'pending', fixesId: 1 }), aMessage(1, { status: 'rejected' })] });
    expect(href('להודעה המתוקנת')).toBe('/admin/whatsapp/messages/2');
    expect(screen.queryByRole('link', { name: 'לתקן ולשלוח שוב' })).toBeNull();
  });

  it('is good, and a corrected one already took its place', async () => {
    await open({ messages: [aMessage(2, { fixesId: 1 }), aMessage(1)] });
    expect(href('להודעה המתוקנת')).toBe('/admin/whatsapp/messages/2');
  });

  it('was refused, and she started to fix it', async () => {
    await open({ messages: [aMessage(2, { status: 'draft', fixesId: 1 }), aMessage(1, { status: 'rejected' })] });
    expect(href('להמשיך לתקן')).toBe('/admin/whatsapp/messages/2/edit');
  });

  it('was taken out of use', async () => {
    await open({ messages: [aMessage(1, { status: 'unavailable', statusNote: 'PAUSED' })] });
    expect(screen.getByText('Meta הפסיקה לאפשר את ההודעה')).toBeTruthy();
    expect(screen.getByText(/סימנו אותה כלא רצויה/)).toBeTruthy();
  });

  it('may or may not have arrived', async () => {
    const { whatsapp } = await open({ messages: [aMessage(1, { status: 'draft', statusNote: UNKNOWN_OUTCOME_NOTE })] });
    expect(screen.getByRole('heading', { name: 'לא ברור אם ההודעה הגיעה ל-Meta' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: /לתקן|לשלוח/ })).toBeNull();
    whatsapp.messages = [aMessage(1, { status: 'pending' })];
    press('לבדוק שוב');
    await flush();
    expect(screen.getByRole('heading', { name: 'עכשיו מחכים לאישור' })).toBeTruthy();
  });

  it('is only a draft', async () => {
    await open({ messages: [aMessage(1, { status: 'draft' })] });
    expect(href('להמשיך לכתוב')).toBe(`${PAGE}/edit`);
  });

  it('is not there', async () => {
    await open({});
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('לא מצאנו את ההודעה הזאת');
  });

  it('can be deleted before it went out', async () => {
    const { whatsapp } = await open({ messages: [aMessage(1, { status: 'rejected' })] });
    press('למחוק את ההודעה');
    press('למחוק');
    await flush();
    expect(whatsapp.messages).toEqual([]);
    expect(nav.path()).toBe('/admin/whatsapp/messages');
    expect(screen.getByText('ההודעה נמחקה')).toBeTruthy();
  });

  it('is not deleted when it went out meanwhile', async () => {
    const { whatsapp } = await open({ messages: [aMessage(1)] });
    whatsapp.next['DELETE /messages/1'] = { status: 409, body: { error: 'sent' } };
    press('למחוק את ההודעה');
    press('למחוק');
    await flush();
    const why = screen.getByText('אי אפשר למחוק את ההודעה עכשיו. אולי היא כבר נשלחה, או שנמחקה במסך אחר.');
    expect(why.getAttribute('role')).toBe('alert');
    expect(nav.path()).toBe(PAGE);
  });
});

describe('trying it on one phone', () => {
  const ready = { messages: [aMessage(1)] };
  const tryOn = async (phone: string) => {
    fireEvent.change(screen.getByLabelText('המספר שלי'), { target: { value: phone } });
    press('לשלוח אליי');
    await flush();
  };

  it('sends once, to the number that was typed, and asks how it looks', async () => {
    const { tests } = await open(ready);
    expect(step()).toBe('בדיקה אצלי');
    fireEvent.change(screen.getByLabelText('המספר שלי'), { target: { value: '050-000-0012' } });
    press('לשלוח אליי');
    press(/לשלוח אליי|שולח/);
    await flush();
    expect(tests().map(({ body }) => body)).toEqual([{ phone: '050-000-0012' }]);
    expect(screen.getByRole('status', { name: 'הבדיקה' }).textContent).toContain('נשלחה אל 050-000-0012');
    expect(screen.getByRole('heading', { name: 'הגיעה ונראית טוב?' })).toBeTruthy();
    expect(href('כן, להמשיך לשליחה')).toBe(`${PAGE}/send`);
    expect(href(/^לתקן את ההודעה/)).toBe(`${PAGE}/edit`);

    press('לשלוח אליי שוב');
    expect(screen.getByLabelText<HTMLInputElement>('המספר שלי').value).toBe('050-000-0012');
  });

  it('asks for a number before it sends', async () => {
    const { tests } = await open(ready);
    press('לשלוח אליי');
    await flush();
    expect(tests()).toHaveLength(0);
    expect(screen.getByText('צריך לכתוב מספר נייד.')).toBeTruthy();
  });

  it('says why not, next to the number', async () => {
    const { whatsapp } = await open(ready);
    whatsapp.next['POST /messages/1/test'] = { status: 409, body: { error: 'המספר הזה לא ברשימה.' } };
    await tryOn('050-000-0012');
    expect(screen.getByRole('alert').textContent).toBe('המספר הזה לא ברשימה.');
    expect(screen.getByLabelText('המספר שלי')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'כן, להמשיך לשליחה' })).toBeNull();
  });

  it.each([['the line drops', 'network'], ['something else answers', { status: 504, body: 'gateway' }]] as const)(
    'does not say to send again when %s',
    async (_, planned) => {
      const { whatsapp } = await open(ready);
      whatsapp.next['POST /messages/1/test'] = planned;
      await tryOn('050-000-0012');
      expect(screen.getByRole('alert').textContent).toBe('לא ברור אם ההודעה נשלחה. כדאי לבדוק בטלפון לפני ששולחים שוב.');
    }
  );

  it('says that practice sent nothing', async () => {
    await open({ ...ready, server: { dryRun: true } });
    await tryOn('050-000-0012');
    expect(screen.getByText('תרגול: לא נשלח כלום')).toBeTruthy();
    expect(screen.queryByText(/נשלחה אל/)).toBeNull();
    expect(href('להמשיך לשליחה')).toBe(`${PAGE}/send`);
  });

  it('can be skipped, and says how to get on the list', async () => {
    await open(ready);
    expect(href('לדלג על הבדיקה')).toBe(`${PAGE}/send`);
    expect(href(/המספר שלי עוד לא במועדון/)).toBe('/#club');
  });
});

describe('a message that is going out', () => {
  const running = aSend(9, 1, { counts: { sent: 84, waiting: 44 } });
  const changesOf = (server: Awaited<ReturnType<typeof open>>['server']) =>
    server.changes().filter(({ method }) => method === 'PATCH').map(({ path, body }) => [path, body.action]);

  it('says how far it got, and follows it', async () => {
    const { whatsapp } = await open({ messages: [aMessage(1)], campaigns: [running] });
    expect(step()).toBe('שליחה');
    expect(screen.getByRole('heading', { name: '84 מתוך 128 כבר קיבלו' })).toBeTruthy();
    expect(screen.getByText(/נשארו 44 אנשים, עוד בערך שתי דקות/)).toBeTruthy();
    whatsapp.campaigns = [aSend(9, 1, { status: 'done', counts: { sent: 128 } })];
    await flush(15_000);
    expect(screen.getByRole('heading', { name: 'ההודעה הגיעה ל-128 אנשים' })).toBeTruthy();
  });

  it('says why it waits', async () => {
    await open({ messages: [aMessage(1)], campaigns: [running], server: { quiet: true } });
    expect(screen.getByText(/עכשיו שעות שקט/)).toBeTruthy();
    expect(screen.queryByText(/עוד בערך/)).toBeNull();
  });

  it('stops, and goes on', async () => {
    const { server } = await open({ messages: [aMessage(1)], campaigns: [running] });
    press('לעצור את השליחה');
    await flush();
    expect(screen.getByText('עצרת את השליחה')).toBeTruthy();
    expect(screen.getByRole('heading', { name: '44 אנשים עוד מחכים' })).toBeTruthy();
    press('להמשיך לשלוח');
    await flush();
    expect(screen.getByRole('heading', { name: '84 מתוך 128 כבר קיבלו' })).toBeTruthy();
    expect(changesOf(server)).toEqual([['/api/admin/whatsapp/campaigns/9', 'pause'], ['/api/admin/whatsapp/campaigns/9', 'resume']]);
  });

  it('says when it could not be stopped', async () => {
    const { whatsapp } = await open({ messages: [aMessage(1)], campaigns: [running] });
    whatsapp.next['PATCH /campaigns/9'] = { status: 500, body: {} };
    press('לעצור את השליחה');
    await flush();
    expect(screen.getByRole('alert').textContent).toContain('השליחה לא נעצרה');
  });

  it('was stopped by a payment that did not pass: says what to do', async () => {
    const note = 'Meta לא קיבלה את התשלום: צריך אמצעי תשלום תקין בחשבון הוואטסאפ.';
    await open({ messages: [aMessage(1)], campaigns: [{ ...running, status: 'paused', note }] });
    expect(screen.getByRole('heading', { name: 'Meta לא קיבלה את התשלום' })).toBeTruthy();
    expect(href(/לפתוח את התשלומים ב-Meta/)).toBe('https://business.facebook.com/billing_hub/');
    press('התשלום תוקן, להמשיך לשלוח');
    await flush();
    expect(screen.getByRole('heading', { name: '84 מתוך 128 כבר קיבלו' })).toBeTruthy();
  });

  it('was stopped by Meta for another reason: says it as Meta did', async () => {
    const note = 'Meta עצרה את השליחה (קוד 131031).';
    const { server } = await open({ messages: [aMessage(1)], campaigns: [{ ...running, status: 'paused', note }] });
    expect(screen.getByText(note)).toBeTruthy();
    expect(screen.getByRole('heading', { name: '44 אנשים עוד מחכים' })).toBeTruthy();
    press('לנסות להמשיך');
    await flush();
    expect(changesOf(server)).toEqual([['/api/admin/whatsapp/campaigns/9', 'resume']]);
  });

  it('shows how it is now when it changed meanwhile', async () => {
    const { whatsapp } = await open({ messages: [aMessage(1)], campaigns: [running] });
    whatsapp.next['PATCH /campaigns/9'] = { status: 409, body: { error: 'changed' } };
    whatsapp.campaigns = [aSend(9, 1, { status: 'done', counts: { sent: 128 } })];
    press('לעצור את השליחה');
    await flush();
    expect(screen.getByRole('heading', { name: 'ההודעה הגיעה ל-128 אנשים' })).toBeTruthy();
    expect(screen.queryByText(/לא נעצרה/)).toBeNull();
  });

  it('ends without the people who are left, after a question', async () => {
    const { server } = await open({ messages: [aMessage(1)], campaigns: [{ ...running, status: 'paused', note: 'נעצר ידנית.' }] });
    press(/לסיים בלי לשלוח ל-44 שנשארו/);
    expect(changesOf(server)).toEqual([]);
    press('לסיים את השליחה');
    await flush();
    expect(changesOf(server)).toEqual([['/api/admin/whatsapp/campaigns/9', 'finish']]);
    expect(screen.getByRole('heading', { name: 'ההודעה הגיעה ל-84 אנשים' })).toBeTruthy();
    const others = section('מה עם 44 האחרים').getAllByRole('listitem').map((item) => item.textContent);
    expect(others).toEqual(['44לא נשלח אליהם כלוםהשליחה הסתיימה לפני שהגיע תורם']);
  });
});

describe('a message that went out', () => {
  const done = aSend(9, 1, {
    status: 'done',
    finishedAt: '2026-12-14T09:06:00.000Z',
    counts: { sent: 121, failed: 3, unknown: 2, skipped: 2 },
  });

  it('says whom it reached, and what became of the others', async () => {
    const whatsapp = await open({ messages: [aMessage(1)], campaigns: [done], server: { listSize: 3 } });
    expect(whatsapp).toBeTruthy();
    expect(screen.getByText('הסתיימה היום, 11:06')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'ההודעה הגיעה ל-121 אנשים' })).toBeTruthy();
    expect(screen.getByText('מתוך 128 שהיו ברשימה כשהתחלנו.')).toBeTruthy();
    const rows = section('מה עם 7 האחרים').getAllByRole('listitem').map((item) => item.textContent);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toContain('3לא הגיעה');
    expect(rows[1]).toContain('2לא ברור אם הגיעה');
    expect(rows[2]).toContain('2הסירו את עצמם בזמן השליחה');
    expect(href('לשלוח ל-3 שעוד לא קיבלו')).toBe(`${PAGE}/send`);
  });

  it('offers no second send when everyone has it, or Meta took it away', async () => {
    await open({ messages: [aMessage(1)], campaigns: [done], server: { listSize: 0 } });
    expect(screen.queryByRole('link', { name: /שעוד לא קיבלו/ })).toBeNull();
    cleanup();
    await open({ messages: [aMessage(1, { status: 'unavailable' })], campaigns: [done], server: { listSize: 3 } });
    expect(screen.queryByRole('link', { name: /שעוד לא קיבלו/ })).toBeNull();
  });

  it('says that the numbers may still change', async () => {
    await open({ messages: [aMessage(1)], campaigns: [{ ...done, settling: true }] });
    expect(screen.getByText(/המספרים יכולים להשתנות/)).toBeTruthy();
  });

  it('went out twice: counts everyone it reached, and the last send apart', async () => {
    const again = aSend(10, 1, { status: 'done', createdAt: '2026-12-14T09:30:00.000Z', finishedAt: '2026-12-14T09:31:00.000Z', counts: { sent: 2, failed: 1 } });
    await open({ messages: [aMessage(1)], campaigns: [again, done], server: { listSize: 0 } });
    expect(screen.getByRole('heading', { name: 'ההודעה הגיעה ל-123 אנשים' })).toBeTruthy();
    expect(screen.getByText('בשליחה האחרונה קיבלו 2 מתוך 3.')).toBeTruthy();
    expect(section('מה עם האדם הנוסף').getByText('לא הגיעה')).toBeTruthy();
  });

  it('never shows practice as a send', async () => {
    const practised = aSend(9, 1, { status: 'done', dryRun: true, counts: { trial: 128 } });
    await open({ messages: [aMessage(1)], campaigns: [practised], server: { dryRun: true } });
    expect(screen.getByRole('heading', { name: 'התרגול הסתיים' })).toBeTruthy();
    expect(screen.queryByText(/הגיעה/)).toBeNull();
    expect(href('לתרגל שוב')).toBe(`${PAGE}/send`);
  });

  it('cannot be deleted', async () => {
    await open({ messages: [aMessage(1)], campaigns: [done] });
    expect(screen.queryByRole('button', { name: /למחוק/ })).toBeNull();
  });
});
