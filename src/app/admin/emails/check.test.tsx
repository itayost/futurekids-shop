// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', async () => (await import('@/components/admin/testing-nav')).navigation);

import { aCampaign, CHANGED_TEXT, fakeEmails } from '@/components/admin/emails/testing';
import { LIVE } from '@/components/admin/styles';
import { nav } from '@/components/admin/testing-nav';
import { SENDER_NOT_READY } from '@/lib/email-campaigns/shop';
import { buttonNamed, openAt, pass, press, typeInto, withScreenClock } from './testing-steps';

withScreenClock();

const CHECK = '/admin/emails/4/check';
const GO_ON = 'נראה טוב, להמשיך לשליחה';
const SEND_TEST = 'לשלוח אליי';
const draft = (over = {}) => fakeEmails({ campaigns: [aCampaign(4, { revision: 3, ...over })] });
const tests = (server: Awaited<ReturnType<typeof openAt>>) => server.changes().filter(({ path }) => path.endsWith('/test'));

describe('the check screen', () => {
  it('shows the step, the address field and what the inbox will show', async () => {
    await openAt(draft(), CHECK);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('חנוכה: חידה לכל ערב');
    expect(screen.getByRole('listitem', { current: 'step' }).textContent).toBe('בדיקה אצלי');
    expect(screen.getByRole('heading', { name: 'קודם רואים אותו אצלך' })).toBeTruthy();
    expect(screen.getByText('המייל יגיע רק לכתובת הזאת, עם "בדיקה" בתחילת הנושא.')).toBeTruthy();
    expect(screen.getByLabelText('המייל שלי')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'ככה זה נראה בתיבת הדואר' })).toBeTruthy();
    expect(screen.getAllByText('פרסומת: חידה חדשה לכל ערב של חנוכה').length).toBeGreaterThan(0);
    expect(screen.getByText('שמונה נרות, שמונה חידות')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'לכתיבה' }).getAttribute('href')).toBe('/admin/emails/4');
    expect(screen.getByRole('link', { name: 'משהו לא נראה טוב, לחזור לכתיבה' }).getAttribute('href')).toBe('/admin/emails/4');
  });

  it('sends the test with the address and the revision, and says when and about the spam folder', async () => {
    const server = await openAt(draft(), CHECK);
    typeInto('המייל שלי', ' shop@example.com ');
    press(SEND_TEST);
    await pass();
    expect(tests(server).map(({ body }) => body)).toEqual([{ to: 'shop@example.com', revision: 3 }]);
    const line = screen.getByText(/^נשלח ב-12:42/);
    expect(line.textContent).toBe('נשלח ב-12:42. לא הגיע תוך דקה? כדאי להציץ גם בתיקיית הספאם.');
    expect(line.closest('[role="status"]')).toBeTruthy();
  });

  it('keeps the status box in the page before the line comes, so a screen reader hears it', async () => {
    await openAt(draft(), CHECK);
    const card = screen.getByRole('heading', { name: 'קודם רואים אותו אצלך' }).closest('section')!;
    expect(card.querySelector('[role="status"]')?.className).toBe(LIVE);
  });

  it('says so when the email does not load again after a test', async () => {
    const emails = draft();
    const server = await openAt(emails, CHECK);
    emails.next['GET /4'] = { status: 500, body: {} };
    typeInto('המייל שלי', 'shop@example.com');
    press(SEND_TEST);
    await pass();
    expect(tests(server)).toHaveLength(1);
    expect(screen.getByText('פרטי המייל לא התעדכנו. מה שמוצג כאן הוא מהטעינה הקודמת.')).toBeTruthy();
    expect(screen.getByLabelText('המייל שלי')).toBeTruthy();
  });

  it('does not send while the address is empty', async () => {
    const server = await openAt(draft(), CHECK);
    expect(buttonNamed(SEND_TEST)?.disabled).toBe(true);
    typeInto('המייל שלי', '   ');
    expect(buttonNamed(SEND_TEST)?.disabled).toBe(true);
    expect(tests(server)).toHaveLength(0);
  });

  it('opens the way on only once this revision was tested', async () => {
    await openAt(draft(), CHECK);
    expect(buttonNamed(GO_ON)?.disabled).toBe(true);
    typeInto('המייל שלי', 'shop@example.com');
    press(SEND_TEST);
    await pass();
    expect(buttonNamed(GO_ON)?.disabled).toBe(false);
    press(GO_ON);
    expect(nav.path()).toBe('/admin/emails/4/send');
  });

  it('is open at once for an email whose current revision was tested before', async () => {
    await openAt(draft({ testedRevision: 3 }), CHECK);
    expect(buttonNamed(GO_ON)?.disabled).toBe(false);
  });

  it('stays shut for a revision that is not the tested one', async () => {
    await openAt(draft({ testedRevision: 2 }), CHECK);
    expect(buttonNamed(GO_ON)?.disabled).toBe(true);
  });

  it('is open in a dry run, which needs no test and sends nothing', async () => {
    await openAt(fakeEmails({ campaigns: [aCampaign(4, { revision: 3 })], dryRun: true }), CHECK);
    expect(buttonNamed(GO_ON)?.disabled).toBe(false);
  });

  it('says the words changed when the server did not record the test, and stays shut', async () => {
    const emails = draft();
    emails.next['POST /4/test'] = { status: 200, body: { sentAt: '2026-12-16T10:42:00.000Z', tested: false } };
    await openAt(emails, CHECK);
    typeInto('המייל שלי', 'shop@example.com');
    press(SEND_TEST);
    await pass();
    expect(screen.getByText('הנוסח השתנה בזמן הבדיקה. כדאי לשלוח בדיקה נוספת.')).toBeTruthy();
    expect(buttonNamed(GO_ON)?.disabled).toBe(true);
  });

  it('shows a refusal in place, with no status line', async () => {
    const emails = draft();
    emails.next['POST /4/test'] = { status: 409, body: { error: SENDER_NOT_READY } };
    await openAt(emails, CHECK);
    typeInto('המייל שלי', 'shop@example.com');
    press(SEND_TEST);
    await pass();
    expect(screen.getByRole('alert').textContent).toBe(SENDER_NOT_READY);
    expect(screen.queryByText(/^נשלח ב-/)).toBeNull();
    expect(buttonNamed(GO_ON)?.disabled).toBe(true);
  });

  it("shows the email service's refusal of the test in place, as the route answers it with a 4xx", async () => {
    const refused = 'שירות המיילים לא קיבל את המייל. כדאי לבדוק את הכתובת.';
    const emails = draft();
    emails.next['POST /4/test'] = { status: 422, body: { error: refused } };
    await openAt(emails, CHECK);
    typeInto('המייל שלי', 'shop@example.com');
    press(SEND_TEST);
    await pass();
    expect(screen.getByRole('alert').textContent).toBe(refused);
    expect(screen.queryByText(/לא ברור אם הבדיקה יצאה/)).toBeNull();
    expect(buttonNamed(GO_ON)?.disabled).toBe(true);
  });

  it('says when it is not known what became of the test', async () => {
    const emails = draft();
    emails.next['POST /4/test'] = 'network';
    await openAt(emails, CHECK);
    typeInto('המייל שלי', 'shop@example.com');
    press(SEND_TEST);
    await pass();
    expect(screen.getByRole('alert').textContent).toContain('לא ברור אם הבדיקה יצאה');
  });

  it('shows the answer of a revision that changed elsewhere', async () => {
    const emails = draft();
    emails.next['POST /4/test'] = { status: 409, body: { error: CHANGED_TEXT } };
    await openAt(emails, CHECK);
    typeInto('המייל שלי', 'shop@example.com');
    press(SEND_TEST);
    await pass();
    expect(screen.getByRole('alert').textContent).toBe(CHANGED_TEXT);
  });

  it('shows an email that went out as sent, with the way to it', async () => {
    await openAt(fakeEmails({ campaigns: [aCampaign(4, { status: 'sending' })] }), CHECK);
    expect(screen.getByText('המייל הזה כבר יצא, אז אי אפשר לבדוק אותו שוב.')).toBeTruthy();
    expect(screen.queryByLabelText('המייל שלי')).toBeNull();
    expect(screen.getByRole('link', { name: 'למצב המייל' }).getAttribute('href')).toBe('/admin/emails/4');
  });
});
