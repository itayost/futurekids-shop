// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', async () => (await import('@/components/admin/testing-nav')).navigation);

import { anEmail, fakeEmails } from '@/components/admin/emails/testing';
import { SENDER_NOT_READY } from '@/lib/email-campaigns/shop';
import { openEmails, section } from './testing';

const menu = () => within(screen.getAllByRole('navigation', { name: 'ניהול' })[0]);
const rowsOf = (group: string) => section(group).getAllByRole('listitem').map((row) => row.textContent);

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-16T10:00:00.000Z'), toFake: ['Date'] });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('the menu', () => {
  it('has five items and the emails one leads to the emails', async () => {
    openEmails(fakeEmails());
    await screen.findByText('841 חברי מועדון יקבלו מייל');
    const links = menu().getAllByRole('link');
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/admin',
      '/admin/members',
      '/admin/coupons',
      '/admin/whatsapp',
      '/admin/emails',
    ]);
    expect(menu().getByRole('link', { name: 'מיילים' }).getAttribute('aria-current')).toBe('page');
  });

  it('marks the emails with a ! when a send stopped', async () => {
    openEmails(fakeEmails({ emails: [anEmail(1, { status: 'paused', note: 'השליחה נעצרה' })] }));
    await waitFor(() => expect(menu().getByText('שליחת המייל נעצרה')).toBeTruthy());
  });

  it('shows no mark when nothing stopped', async () => {
    openEmails(fakeEmails());
    await screen.findByText('841 חברי מועדון יקבלו מייל');
    expect(menu().queryByText('שליחת המייל נעצרה')).toBeNull();
  });
});

describe('the list', () => {
  it('leads to a new email and says how many would get one', async () => {
    openEmails(fakeEmails());
    expect(await screen.findByRole('link', { name: 'מייל חדש' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'מייל חדש' }).getAttribute('href')).toBe('/admin/emails/new');
    expect(screen.getByText('841 חברי מועדון יקבלו מייל')).toBeTruthy();
  });

  it('groups the emails and says what became of each', async () => {
    openEmails(
      fakeEmails({
        emails: [
          anEmail(1, { name: 'חנוכה: חידה לכל ערב', status: 'sending', total: 841, handled: 512, sent: 512, clicked: 0, finishedAt: null }),
          anEmail(2, { name: 'מבצע לסוף השנה', status: 'draft', updatedAt: '2026-12-15T08:00:00.000Z', startedAt: null, finishedAt: null, total: 0, handled: 0, sent: 0, clicked: 0 }),
          anEmail(3),
          anEmail(4, { name: 'מה חדש בספרייה', finishedAt: '2026-11-22T09:00:00.000Z', sent: 612, clicked: 71 }),
        ],
      })
    );
    await screen.findByText('841 חברי מועדון יקבלו מייל');
    expect(rowsOf('נשלח עכשיו')).toEqual(['חנוכה: חידה לכל ערב' + 'יצא ל-512 מתוך 841. נגמר בעוד כ-4 דקות']);
    expect(rowsOf('טיוטות')).toEqual(['מבצע לסוף השנה' + 'נשמר אתמול. עוד לא נשלח לאף אחד']);
    expect(rowsOf('כבר נשלחו')).toEqual([
      'ספרים למתנה' + '6.12. הגיע ל-803, ו-96 לחצו על הכפתור',
      'מה חדש בספרייה' + '22.11. הגיע ל-612, ו-71 לחצו על הכפתור',
    ]);
    const bar = section('נשלח עכשיו').getByRole('progressbar');
    expect(bar.getAttribute('aria-valuenow')).toBe('512');
    expect(bar.getAttribute('aria-valuemax')).toBe('841');
  });

  it('counts as reached only those sent who did not bounce, as the result screen does', async () => {
    openEmails(fakeEmails({ emails: [anEmail(3, { sent: 807, bounced: 4, clicked: 96 })] }));
    await screen.findByText('841 חברי מועדון יקבלו מייל');
    expect(rowsOf('כבר נשלחו')).toEqual(['ספרים למתנה' + '6.12. הגיע ל-803, ו-96 לחצו על הכפתור']);
  });

  it('links each row to its email', async () => {
    openEmails(fakeEmails({ emails: [anEmail(7)] }));
    await screen.findByText('841 חברי מועדון יקבלו מייל');
    expect(section('כבר נשלחו').getByRole('link').getAttribute('href')).toBe('/admin/emails/7');
  });

  it('leaves out a group that has nothing in it', async () => {
    openEmails(fakeEmails({ emails: [anEmail(1)] }));
    await screen.findByText('841 חברי מועדון יקבלו מייל');
    expect(screen.queryByRole('region', { name: 'טיוטות' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'נשלח עכשיו' })).toBeNull();
  });

  it('says so when the shop address is missing, calmly', async () => {
    openEmails(fakeEmails({ senderReady: false }));
    const note = await screen.findByText(SENDER_NOT_READY);
    expect(note.closest('[role="alert"]')).toBeNull();
  });

  it('says that an open send of the other mode will not go on', async () => {
    const line = 'השליחה התחילה במצב אחר ולא תמשיך. אפשר לעצור אותה במסך המייל.';
    openEmails(fakeEmails({ dryRun: true, emails: [anEmail(1, { status: 'sending', dryRun: false, handled: 5, total: 9 })] }));
    expect(await screen.findByText(line)).toBeTruthy();
  });

  it('says nothing about time left for an open send of the other mode, which will not go on', async () => {
    openEmails(fakeEmails({ dryRun: true, emails: [anEmail(1, { status: 'sending', dryRun: false, handled: 5, total: 9 })] }));
    await screen.findByText(/במצב אחר/);
    expect(screen.getByText('יצא ל-5 מתוך 9')).toBeTruthy();
    expect(screen.queryByText(/נגמר בעוד/)).toBeNull();
  });

  it('says nothing about time left while quiet hours hold', async () => {
    openEmails(fakeEmails({ quiet: true, emails: [anEmail(1, { status: 'sending', dryRun: false, handled: 5, total: 9 })] }));
    expect(await screen.findByText('יצא ל-5 מתוך 9')).toBeTruthy();
    expect(screen.queryByText(/נגמר בעוד/)).toBeNull();
  });

  it('does not say it about a send of the same mode', async () => {
    openEmails(fakeEmails({ dryRun: false, emails: [anEmail(1, { status: 'sending', dryRun: false, handled: 5, total: 9 })] }));
    await screen.findByText('יצא ל-5 מתוך 9. נגמר בעוד כדקה');
    expect(screen.queryByText(/במצב אחר/)).toBeNull();
  });
});

describe('the practice bar', () => {
  it('says nothing goes out while practising', async () => {
    openEmails(fakeEmails({ dryRun: true }));
    expect(await screen.findByText('מצב תרגול: שום מייל לא יוצא ללקוחות')).toBeTruthy();
  });

  it('is empty when emails really go out', async () => {
    openEmails(fakeEmails());
    await screen.findByText('841 חברי מועדון יקבלו מייל');
    expect(screen.queryByText(/מצב תרגול/)).toBeNull();
  });
});

describe('a stopped send', () => {
  const paused = anEmail(1, { name: 'חנוכה', status: 'paused', note: 'יותר מדי כתובות לא עובדות', total: 841, handled: 300, finishedAt: null });

  it('shows its note and a way to go on', async () => {
    openEmails(fakeEmails({ emails: [paused] }));
    await screen.findByText('יותר מדי כתובות לא עובדות');
    expect(section('נשלח עכשיו').getByRole('button', { name: 'להמשיך' })).toBeTruthy();
  });

  it('goes on when asked, and lists again', async () => {
    const fake = fakeEmails({ emails: [paused] });
    const server = openEmails(fake);
    fireEvent.click(await screen.findByRole('button', { name: 'להמשיך' }));
    await screen.findByText('יצא ל-300 מתוך 841. נגמר בעוד כ-6 דקות');
    expect(server.changes().map((call) => `${call.method} ${call.path}`)).toEqual(['POST /api/admin/emails/1/resume']);
    expect(screen.queryByRole('button', { name: 'להמשיך' })).toBeNull();
  });

  it('says the server\'s words where the button was when it refuses', async () => {
    const fake = fakeEmails({ emails: [paused] });
    fake.next['POST /1/resume'] = { status: 409, body: { error: 'השליחה לא עצרה, אין מה להמשיך.' } };
    openEmails(fake);
    fireEvent.click(await screen.findByRole('button', { name: 'להמשיך' }));
    expect(await screen.findByText('השליחה לא עצרה, אין מה להמשיך.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'להמשיך' })).toBeNull();
  });
});

describe('when the list does not load', () => {
  it('says so and tries again when asked', async () => {
    const fake = fakeEmails({ emails: [anEmail(1)] });
    fake.next['GET '] = { status: 500, body: {} };
    openEmails(fake);
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('המיילים לא נטענו');
    expect(screen.queryByText(/חברי מועדון יקבלו/)).toBeNull();
    fireEvent.click(within(alert).getByRole('button', { name: 'לנסות שוב' }));
    expect(await screen.findByText('841 חברי מועדון יקבלו מייל')).toBeTruthy();
  });
});
