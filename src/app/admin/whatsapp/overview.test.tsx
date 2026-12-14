// @vitest-environment jsdom
import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', async () => (await import('@/components/admin/testing-nav')).navigation);

import { nav } from '@/components/admin/testing-nav';
import { aMessage, aSend, fakeWhatsapp } from '@/components/admin/whatsapp/testing';
import { MANUAL_PAUSE_NOTE, PAYMENT_NOTE } from '@/lib/wa-marketing/message-notes';
import type { SequenceRow } from '@/lib/cart-sequence/admin-types';
import { openWhatsapp, section } from './testing';

const menuLink = () => within(screen.getAllByRole('navigation', { name: 'ניהול' })[0]).getByRole('link', { name: /וואטסאפ/ });
const rowsOf = (group: string) => section(group).getAllByRole('listitem').map((row) => row.textContent);

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-14T10:00:00.000Z'), toFake: ['Date'] });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('the WhatsApp overview', () => {
  const ready = aMessage(1);
  const rejected = aMessage(2, { title: 'ערכת ההצפנה', status: 'rejected', statusNote: 'PROMOTIONAL' });
  const pending = aMessage(3, { title: 'בינה מלאכותית לילדים', status: 'pending' });

  it('puts the message that can go out first, with the step it is at', async () => {
    openWhatsapp(fakeWhatsapp({ messages: [rejected, ready, pending] }));
    expect(await screen.findByRole('heading', { name: 'ההודעה "ספר החידות" מוכנה' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'להמשיך לבדיקה' }).getAttribute('href')).toBe('/admin/whatsapp/messages/1');
    expect(screen.getByText('בדיקה אצלי').closest('li')?.getAttribute('aria-current')).toBe('step');
    expect(screen.getByRole('link', { name: 'הודעה חדשה' }).getAttribute('href')).toBe('/admin/whatsapp/messages/new');
  });

  it('says what else is going on', async () => {
    openWhatsapp(fakeWhatsapp({ messages: [rejected, ready, pending] }));
    await screen.findByText('128 אנשים רשומים לוואטסאפ');
    const now = section('מה קורה עכשיו');
    expect(now.getByRole('link', { name: /128 אנשים/ }).getAttribute('href')).toBe('/admin/members?show=whatsapp');
    expect(now.getByRole('link', { name: /ערכת ההצפנה/ }).textContent).toContain('התוכן שיווקי מדי.');
    expect(now.getByRole('link', { name: /בינה מלאכותית/ }).textContent).toContain('נשלחה לאישור היום, 10:20');
    await waitFor(() => expect(now.getByText('עובדות לבד. 6 נשלחו ב-30 הימים האחרונים')).toBeTruthy());
    // The site's own limit is the lower one.
    expect(now.getByText('אפשר לשלוח עד 200 הודעות ביממה')).toBeTruthy();
    expect(now.queryByText(/ספר החידות/)).toBeNull();
  });

  it('puts a send that stopped before everything else, and says why', async () => {
    const stopped = aSend(9, 3, { status: 'paused', note: PAYMENT_NOTE, counts: { sent: 84, waiting: 44 } });
    openWhatsapp(fakeWhatsapp({ messages: [ready, aMessage(3, { title: 'ספרים למתנה' })], campaigns: [stopped] }));
    const heading = await screen.findByRole('heading', { name: '44 אנשים עוד לא קיבלו את "ספרים למתנה"' });
    const card = heading.closest('section')!;
    expect(card.textContent).toContain('השליחה נעצרה באמצע');
    expect(card.textContent).toContain('Meta לא קיבלה את התשלום');
    expect(card.textContent).toContain('84 אנשים כבר קיבלו, והם לא יקבלו שוב');
    expect(within(card).getByRole('link', { name: 'לראות מה עושים' }).getAttribute('href')).toBe('/admin/whatsapp/messages/3');
    await waitFor(() => expect(menuLink().textContent).toContain('השליחה נעצרה'));
  });

  it('does not blame Meta for a send the owner stopped', async () => {
    const stopped = aSend(9, 1, { status: 'paused', note: MANUAL_PAUSE_NOTE, counts: { sent: 0, waiting: 1 } });
    openWhatsapp(fakeWhatsapp({ messages: [ready], campaigns: [stopped] }));
    const heading = await screen.findByRole('heading', { name: 'אדם אחד עוד לא קיבל את "ספר החידות"' });
    expect(heading.closest('section')!.textContent).toContain('עצרת את השליחה');
    expect(heading.closest('section')!.textContent).not.toContain('Meta');
  });

  it('follows a send while it runs', async () => {
    const whatsapp = fakeWhatsapp({ messages: [ready], campaigns: [aSend(9, 1, { counts: { sent: 84, waiting: 44 } })] });
    vi.useFakeTimers({ now: new Date('2026-12-14T10:00:00.000Z') });
    openWhatsapp(whatsapp);
    await act(() => vi.advanceTimersByTimeAsync(100));
    expect(screen.getByRole('heading', { name: '84 מתוך 128 כבר קיבלו את "ספר החידות"' })).toBeTruthy();
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('84');

    whatsapp.campaigns = [aSend(9, 1, { counts: { sent: 114, waiting: 14 } })];
    await act(() => vi.advanceTimersByTimeAsync(15_000));
    expect(screen.getByRole('heading', { name: '114 מתוך 128 כבר קיבלו את "ספר החידות"' })).toBeTruthy();
  });

  it('never makes practice look like the real thing', async () => {
    const campaigns = [aSend(9, 1, { dryRun: true, counts: { trial: 84, waiting: 44 } })];
    openWhatsapp(fakeWhatsapp({ messages: [ready], campaigns, server: { dryRun: true } }));
    expect(await screen.findByRole('heading', { name: 'תרגול של "ספר החידות": 84 מתוך 128' })).toBeTruthy();
    expect(screen.queryByText(/כבר קיבלו/)).toBeNull();
  });

  it('walks through the first message', async () => {
    openWhatsapp(fakeWhatsapp());
    const heading = await screen.findByRole('heading', { name: 'שולחים הודעה ראשונה' });
    const steps = within(heading.closest('section')!).getAllByRole('listitem');
    await waitFor(() => expect(steps.map((step) => step.querySelector('.sr-only')?.textContent)).toEqual(['הושלם', 'הושלם', 'עכשיו', 'בהמשך', 'בהמשך']));
    expect(screen.getByRole('link', { name: 'לכתוב הודעה' }).getAttribute('href')).toBe('/admin/whatsapp/messages/new');
    expect(screen.queryByRole('link', { name: 'הודעה חדשה' })).toBeNull();
  });

  it('goes back to the first message where it was left', async () => {
    openWhatsapp(fakeWhatsapp({ messages: [aMessage(4, { status: 'draft' })] }));
    expect((await screen.findByRole('link', { name: 'להמשיך לכתוב' })).getAttribute('href')).toBe('/admin/whatsapp/messages/4/edit');
  });

  it('has nothing to press while Meta looks at the first message', async () => {
    openWhatsapp(fakeWhatsapp({ messages: [pending] }));
    const heading = await screen.findByRole('heading', { name: 'שולחים הודעה ראשונה' });
    const card = within(heading.closest('section')!);
    expect(card.queryByRole('link')).toBeNull();
    expect(card.getByText('Meta מאשרת אותה').closest('li')?.textContent).toContain('עכשיו');
  });

  it('says it is practice, on every screen, and what that means', async () => {
    openWhatsapp(fakeWhatsapp({ server: { dryRun: true } }));
    expect(await screen.findByText('מצב תרגול: שום הודעה לא יוצאת ללקוחות')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'מה זה מצב תרגול?' })).toBeTruthy();
    act(() => nav.go('/admin/whatsapp/messages'));
    expect(screen.getByText('מצב תרגול: שום הודעה לא יוצאת ללקוחות')).toBeTruthy();
  });

  it('says nothing about practice when messages are real', async () => {
    openWhatsapp(fakeWhatsapp());
    await screen.findByRole('heading', { name: 'שולחים הודעה ראשונה' });
    expect(screen.queryByText(/תרגול/)).toBeNull();
  });

  it('says that the number is not connected', async () => {
    openWhatsapp(fakeWhatsapp({ messages: [ready], connection: { state: 'error', dryRun: false, reason: 'token refused' } }));
    const row = (await screen.findByText('המספר לא מחובר לוואטסאפ כרגע')).closest('li')!;
    expect(row.textContent).toContain('token refused');
  });

  it('says that WhatsApp is not set up, and offers nothing to write', async () => {
    const whatsapp = fakeWhatsapp();
    whatsapp.isSetUp = false;
    openWhatsapp(whatsapp);
    expect(await screen.findByText(/הוואטסאפ עוד לא מחובר לאתר/)).toBeTruthy();
    expect(screen.queryByRole('link', { name: /הודעה/ })).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('offers another try when nothing loads', async () => {
    const whatsapp = fakeWhatsapp({ messages: [ready] });
    whatsapp.next['GET /campaigns'] = { status: 500, body: {} };
    openWhatsapp(whatsapp);
    const alert = await screen.findByRole('alert');
    act(() => within(alert).getByRole('button', { name: 'לנסות שוב' }).click());
    expect(await screen.findByRole('heading', { name: 'ההודעה "ספר החידות" מוכנה' })).toBeTruthy();
  });

  it('says so when Meta could not be asked', async () => {
    const whatsapp = fakeWhatsapp({ messages: [pending] });
    whatsapp.refreshed = false;
    openWhatsapp(whatsapp);
    expect(await screen.findByText(/לא הצלחנו לבדוק מול Meta/)).toBeTruthy();
  });
});

describe('the number on the menu', () => {
  it('counts the messages that wait', async () => {
    const messages = [aMessage(1), aMessage(2, { status: 'rejected' }), aMessage(3, { status: 'pending' })];
    openWhatsapp(fakeWhatsapp({ messages }));
    await waitFor(() => expect(menuLink().textContent).toContain('2 הודעות שמחכות לך'));
  });

  it('is not there when nothing waits', async () => {
    openWhatsapp(fakeWhatsapp());
    await screen.findByRole('heading', { name: 'שולחים הודעה ראשונה' });
    expect(menuLink().textContent).toBe('וואטסאפ');
  });
});

describe('the messages list', () => {
  it('sorts the messages by whose turn it is', async () => {
    const messages = [
      aMessage(1),
      aMessage(2, { title: 'ערכת ההצפנה', status: 'rejected' }),
      aMessage(3, { title: 'בינה מלאכותית לילדים', status: 'pending' }),
      aMessage(4, { title: '', status: 'draft', updatedAt: '2026-12-13T19:05:00.000Z' }),
      aMessage(5, { title: 'ספרים למתנה' }),
    ];
    const sent = aSend(9, 5, { status: 'done', finishedAt: '2026-12-06T10:00:00.000Z', counts: { sent: 97 } });
    openWhatsapp(fakeWhatsapp({ messages, campaigns: [sent] }), '/admin/whatsapp/messages');
    await screen.findByText('ספר החידות');

    expect(rowsOf('מחכות לך')).toEqual(['ספר החידותאושרה. אפשר לבדוק ולשלוח', 'ערכת ההצפנהMeta דחתה. צריך לתקן']);
    expect(rowsOf('בבדיקה של Meta')).toEqual(['בינה מלאכותית לילדיםנשלחה לאישור היום, 10:20']);
    expect(rowsOf('טיוטות')).toEqual(['הודעה בלי שםנשמרה אתמול, 21:05, עוד לא נשלחה לאישור']);
    expect(rowsOf('כבר נשלחו')).toEqual(['ספרים למתנה6.12, הגיעה ל-97 אנשים']);
    expect(screen.queryByRole('region', { name: 'נשלחת עכשיו' })).toBeNull();

    const href = (name: RegExp) => screen.getByRole('link', { name }).getAttribute('href');
    expect(href(/ספר החידות/)).toBe('/admin/whatsapp/messages/1');
    // A draft opens where it is written.
    expect(href(/הודעה בלי שם/)).toBe('/admin/whatsapp/messages/4/edit');
  });

  it('invites to write when there is nothing', async () => {
    openWhatsapp(fakeWhatsapp(), '/admin/whatsapp/messages');
    expect(await screen.findByText(/עוד אין הודעות/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'הודעה חדשה' })).toBeTruthy();
  });

  it('moves between the three parts', async () => {
    openWhatsapp(fakeWhatsapp(), '/admin/whatsapp/messages');
    const tabs = within(await screen.findByRole('navigation', { name: 'וואטסאפ' }));
    expect(tabs.getAllByRole('link').map((link) => [link.textContent, link.getAttribute('aria-current')])).toEqual([
      ['מבט כללי', null],
      ['הודעות', 'page'],
      ['תזכורות', null],
    ]);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('וואטסאפ');
  });
});

describe('the reminders', () => {
  const row = (id: number, over: Partial<SequenceRow>): SequenceRow => ({
    id,
    createdAt: '2026-12-14T09:38:00.000Z',
    firstName: 'נועם',
    phone: '+972500000034',
    email: '',
    status: 'active',
    steps: [],
    convertedAt: null,
    nextDueAt: '2026-12-14T10:08:00.000Z',
    ...over,
  });
  const openReminders = (reminders: Parameters<typeof fakeWhatsapp>[0]) =>
    openWhatsapp(fakeWhatsapp(reminders), '/admin/whatsapp/reminders');

  it('says what goes out, to whom, and what came of it', async () => {
    const sequences = [row(1, {}), row(2, { firstName: '', status: 'cancelled', createdAt: '2026-12-12T09:00:00.000Z' })];
    openReminders({ reminders: { sequences } });
    expect(await screen.findByRole('heading', { name: 'תזכורת אחת, 15 דקות אחרי' })).toBeTruthy();
    expect(screen.getByText('עובדות לבד')).toBeTruthy();
    expect(screen.getByText('6 תזכורות נשלחו, ו-2 הזמנות הושלמו אחריהן.')).toBeTruthy();
    const rows = section('ב-30 הימים האחרונים').getAllByRole('listitem').map((item) => item.textContent);
    expect(rows[0]).toContain('נועם');
    expect(rows[0]).toContain('050-000-0034');
    expect(rows[0]).toContain('תישלח היום, 12:08');
    expect(rows[1]).toContain('ללא שם');
    expect(rows[1]).toContain('בוטלה');
    expect(rows[1]).toContain('12.12');
  });

  it('shows more of them when asked', async () => {
    openReminders({ reminders: { sequences: Array.from({ length: 25 }, (_, index) => row(index + 1, {})) } });
    await screen.findByRole('heading', { name: 'תזכורת אחת, 15 דקות אחרי' });
    const count = () => section('ב-30 הימים האחרונים').getAllByRole('listitem').length;
    expect(count()).toBe(10);
    act(() => screen.getByRole('button', { name: 'להציג עוד' }).click());
    expect(count()).toBe(20);
    act(() => screen.getByRole('button', { name: 'להציג עוד' }).click());
    expect(count()).toBe(25);
    expect(screen.queryByRole('button', { name: 'להציג עוד' })).toBeNull();
  });

  it.each([
    ['practice', 'מצב תרגול'],
    ['off', 'לא פועלות'],
  ] as const)('%s', async (mode, text) => {
    openReminders({ reminders: { mode, stats: { started: 0, sent: 0, recovered: 0 } } });
    expect(await screen.findByText(text)).toBeTruthy();
    expect(screen.queryByText('עובדות לבד')).toBeNull();
    expect(screen.getByText('עוד לא נשלחו תזכורות.')).toBeTruthy();
  });

  it('work also when messages are not set up', async () => {
    const whatsapp = fakeWhatsapp();
    whatsapp.isSetUp = false;
    openWhatsapp(whatsapp, '/admin/whatsapp/reminders');
    expect(await screen.findByRole('heading', { name: 'תזכורת אחת, 15 דקות אחרי' })).toBeTruthy();
  });
});
