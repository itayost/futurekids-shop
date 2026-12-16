// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', async () => (await import('@/components/admin/testing-nav')).navigation);

import { nav } from '@/components/admin/testing-nav';
import { aMessage, aSend, fakeWhatsapp } from '@/components/admin/whatsapp/testing';
import { openWhatsapp, press } from './testing';

const MESSAGE = '/admin/whatsapp/messages/1';
const flush = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));
const number = () => screen.getByLabelText<HTMLInputElement>(/^כדי לאשר, כותבים כאן/);
const typeNumber = (text: string) => fireEvent.change(number(), { target: { value: text } });

async function open(start: Parameters<typeof fakeWhatsapp>[0] = {}) {
  const whatsapp = fakeWhatsapp({ messages: [aMessage(1)], ...start });
  const server = openWhatsapp(whatsapp, `${MESSAGE}/send`);
  await flush();
  await flush();
  return { whatsapp, server, starts: () => server.changes().filter(({ path }) => path.endsWith('/campaigns')) };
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

describe('the last question before everyone gets it', () => {
  it('says to whom, when and for how long, and that it cannot be taken back', async () => {
    await open();
    expect(screen.getByRole('heading', { name: 'לשלוח ל-128 אנשים?' })).toBeTruthy();
    const text = document.body.textContent;
    expect(text).toContain('כל מי שרשום לוואטסאפ');
    expect(text).toContain('מתחילים עכשיו');
    expect(text).toContain('בערך 5 דקות');
    expect(text).toContain('עד 200 הודעות ביממה, אז כולם יקבלו היום');
    expect(text).toContain('שליחה אמיתית. הודעה שיצאה אי אפשר להחזיר.');
    expect(number().value).toBe('');
  });

  it('sends only after the right number was typed, and only once', async () => {
    const { starts, whatsapp } = await open();
    press('לשלוח ל-128 אנשים');
    await flush();
    typeNumber('12');
    press('לשלוח ל-128 אנשים');
    await flush();
    expect(starts()).toHaveLength(0);
    expect(screen.getByText('כדי לאשר צריך לכתוב 128.')).toBeTruthy();
    expect(number().getAttribute('aria-invalid')).toBe('true');

    typeNumber(' 128 ');
    press('לשלוח ל-128 אנשים');
    press(/לשלוח ל-128 אנשים|מתחיל/);
    await flush();
    expect(starts().map(({ body }) => body)).toEqual([{ messageId: 1, confirmedCount: 128, dryRun: false }]);
    expect(whatsapp.campaigns).toHaveLength(1);
    expect(nav.path()).toBe(MESSAGE);
    expect(screen.getByRole('heading', { name: '0 מתוך 128 כבר קיבלו' })).toBeTruthy();
  });

  it('says when the send will wait, and over how many days it spreads', async () => {
    await open({ server: { quiet: true, listSize: 450 } });
    const text = document.body.textContent;
    expect(text).toContain('כשייגמרו שעות השקט');
    expect(text).not.toContain('מתחילים עכשיו');
    expect(text).toContain('בערך 3 ימים');
  });

  it('does not promise it for today when the night would cut it short', async () => {
    // 20:58 in Israel, and it takes about 5 minutes.
    vi.setSystemTime(new Date('2026-12-14T18:58:00.000Z'));
    await open();
    expect(document.body.textContent).toContain('עד 200 הודעות ביממה');
    expect(document.body.textContent).not.toContain('כולם יקבלו היום');
  });

  it('does not move her from the screen she went to when the answer is late', async () => {
    const { whatsapp } = await open();
    const real = globalThis.fetch;
    vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
      if (init?.method === 'POST') await new Promise((done) => setTimeout(done, 3000));
      return real(path, init);
    });
    typeNumber('128');
    press('לשלוח ל-128 אנשים');
    await flush();
    act(() => nav.go('/admin/whatsapp/reminders'));
    await flush(5000);
    expect(whatsapp.campaigns).toHaveLength(1);
    expect(nav.path()).toBe('/admin/whatsapp/reminders');
  });

  it('asks again when the list changed meanwhile', async () => {
    const { whatsapp, starts } = await open();
    whatsapp.audience = 130;
    typeNumber('128');
    press('לשלוח ל-128 אנשים');
    await flush();
    expect(screen.getByRole('alert').textContent).toContain('הרשימה השתנתה');
    expect(screen.getByRole('heading', { name: 'לשלוח ל-130 אנשים?' })).toBeTruthy();
    expect(number().value).toBe('');
    expect(whatsapp.campaigns).toHaveLength(0);
    typeNumber('130');
    press('לשלוח ל-130 אנשים');
    await flush();
    expect(starts()).toHaveLength(2);
    expect(nav.path()).toBe(MESSAGE);
  });

  it('says why not, and wants the number again', async () => {
    const { whatsapp } = await open();
    whatsapp.next['POST /campaigns'] = { status: 409, body: { error: 'ההודעה לא מאושרת כרגע ב-Meta, אז אי אפשר לשלוח אותה.' } };
    typeNumber('128');
    press('לשלוח ל-128 אנשים');
    await flush();
    expect(screen.getByRole('alert').textContent).toContain('לא מאושרת כרגע');
    expect(number().value).toBe('');
  });

  it.each([['the line drops', 'network'], ['something else answers', { status: 504, body: 'gateway' }]] as const)(
    'never offers to send again when %s',
    async (_, planned) => {
      const { whatsapp } = await open();
      whatsapp.next['POST /campaigns'] = planned;
      typeNumber('128');
      press('לשלוח ל-128 אנשים');
      await flush();
      expect(screen.getByRole('alert').textContent).toContain('לא ברור אם השליחה התחילה');
      expect(screen.queryByRole('button', { name: /לשלוח ל-/ })).toBeNull();
      expect(screen.getByRole('link', { name: 'למצב ההודעה' }).getAttribute('href')).toBe(MESSAGE);
    }
  );

  it('says it is practice, and tells the server so', async () => {
    const { starts } = await open({ server: { dryRun: true } });
    expect(screen.getByRole('heading', { name: 'לתרגל שליחה ל-128 אנשים?' })).toBeTruthy();
    expect(screen.getByText('זה תרגול. אף אחד לא יקבל כלום.')).toBeTruthy();
    expect(screen.queryByText(/שליחה אמיתית\./)).toBeNull();
    expect(document.body.textContent).not.toContain('כולם יקבלו היום');
    typeNumber('128');
    press('להתחיל את התרגול');
    await flush();
    expect(starts()[0].body.dryRun).toBe(true);
  });

  it('forgets the number when the site starts to send for real', async () => {
    const { whatsapp, starts } = await open({ server: { dryRun: true } });
    typeNumber('128');
    whatsapp.server.dryRun = false;
    vi.setSystemTime(new Date('2026-12-14T10:05:00.000Z'));
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    await flush();
    expect(screen.getByText('שליחה אמיתית. הודעה שיצאה אי אפשר להחזיר.')).toBeTruthy();
    expect(number().value).toBe('');
    press('לשלוח ל-128 אנשים');
    await flush();
    expect(starts()).toHaveLength(0);
  });

  it('is not asked while the message is going out', async () => {
    await open({ campaigns: [aSend(9, 1, { counts: { sent: 1, waiting: 127 } })] });
    expect(screen.queryByRole('button', { name: /לשלוח ל-/ })).toBeNull();
    expect(screen.getByText('ההודעה הזאת כבר נשלחת.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'למצב ההודעה' }).getAttribute('href')).toBe(MESSAGE);
  });

  it.each([['rejected'], ['pending'], ['unavailable']] as const)('is not asked for a message that is %s', async (status) => {
    await open({ messages: [aMessage(1, { status })] });
    expect(screen.queryByRole('button', { name: /לשלוח ל-/ })).toBeNull();
    expect(screen.getByText('אפשר לשלוח רק הודעה ש-Meta אישרה.')).toBeTruthy();
  });

  it('has no one to send to', async () => {
    await open({ server: { listSize: 0 } });
    expect(screen.queryByRole('button', { name: /לשלוח ל-/ })).toBeNull();
    expect(screen.getByText(/אין למי לשלוח/)).toBeTruthy();
  });

  it('sends again only to those who did not get it', async () => {
    const sent = aSend(9, 1, { status: 'done', counts: { sent: 121, failed: 3 } });
    await open({ campaigns: [sent], server: { listSize: 3 } });
    expect(screen.getByRole('heading', { name: 'לשלוח ל-3 אנשים?' })).toBeTruthy();
    expect(document.body.textContent).toContain('רק מי שעוד לא קיבל את ההודעה');
    expect(document.body.textContent).toContain('121 האנשים שכבר קיבלו לא יקבלו שוב');
  });

  it('offers another try when the count does not load', async () => {
    const whatsapp = fakeWhatsapp({ messages: [aMessage(1)] });
    whatsapp.next['GET /campaigns/audience'] = { status: 500, body: {} };
    openWhatsapp(whatsapp, `${MESSAGE}/send`);
    await flush();
    await flush();
    press('לנסות שוב');
    await flush();
    expect(screen.getByRole('heading', { name: 'לשלוח ל-128 אנשים?' })).toBeTruthy();
  });
});
