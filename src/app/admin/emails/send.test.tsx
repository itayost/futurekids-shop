// @vitest-environment jsdom
import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', async () => (await import('@/components/admin/testing-nav')).navigation);

import { aCampaign, fakeEmails } from '@/components/admin/emails/testing';
import { nav } from '@/components/admin/testing-nav';
import { SENDER_NOT_READY } from '@/lib/email-campaigns/shop';
import { buttonNamed, openAt, pass, press, typeInto, withScreenClock } from './testing-steps';

withScreenClock();

const SEND = '/admin/emails/4/send';
const tested = (over = {}) => aCampaign(4, { revision: 3, testedRevision: 3, ...over });
const number = () => screen.getByLabelText<HTMLInputElement>(/^כדי לאשר, כותבים כאן/);
const sends = (server: Awaited<ReturnType<typeof openAt>>) => server.changes().filter(({ path }) => path.endsWith('/send'));
const open = (start: Parameters<typeof fakeEmails>[0] = {}) => {
  const emails = fakeEmails({ campaigns: [tested()], audiences: { all: 841, nonBuyers: 424 }, ...start });
  return openAt(emails, SEND).then((server) => ({ emails, server }));
};

describe('the send screen', () => {
  it('asks how many, with both audiences and the first one picked', async () => {
    await open();
    expect(screen.getByRole('heading', { name: 'לשלוח ל-841 אנשים?' })).toBeTruthy();
    expect(screen.getByRole('listitem', { current: 'step' }).textContent).toBe('שליחה');
    const all = screen.getByRole<HTMLInputElement>('radio', { name: /כל חברי המועדון: 841/ });
    const non = screen.getByRole<HTMLInputElement>('radio', { name: /רק מי שעוד לא קנה: 424/ });
    expect([all.checked, non.checked]).toEqual([true, false]);
    expect(screen.getByText('מי שהסיר את עצמו לא נספר כאן')).toBeTruthy();
    expect(screen.getByText('חברי מועדון שאין להם הזמנה ששולמה')).toBeTruthy();
    expect(screen.getByText('פרסומת: חידה חדשה לכל ערב של חנוכה')).toBeTruthy();
    expect(screen.getByRole('link', { name: /לבדיקה/ }).getAttribute('href')).toBe('/admin/emails/4/check');
    expect(screen.getByRole('link', { name: 'עוד לא, לחזור למיילים' }).getAttribute('href')).toBe('/admin/emails');
  });

  it("follows the mockup's order: the question, the email, who, when and how long, the confirmation", async () => {
    await open();
    const after = (first: Element, second: Element) => Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);
    const question = screen.getByRole('heading', { name: 'לשלוח ל-841 אנשים?' });
    const lead = screen.getByText('פרסומת: חידה חדשה לכל ערב של חנוכה').closest('div.rounded-\\[14px\\]') as Element;
    const who = screen.getByRole('group', { name: 'למי' });
    const when = screen.getByText('מתי', { selector: 'dt' });
    const confirm = number();
    expect(lead).toBeTruthy();
    expect(lead.contains(who) || who.contains(lead)).toBe(false);
    expect(lead.contains(when)).toBe(false);
    expect([after(question, lead), after(lead, who), after(who, when), after(when, confirm)]).toEqual([true, true, true, true]);
  });

  it('says when and for how long: a batch a minute, at least one minute', async () => {
    await open();
    const text = document.body.textContent;
    expect(text).toContain('מתחילים עכשיו');
    expect(text).toContain('משישי ב-16:00 ועד מוצאי שבת השליחה מחכה לבד');
    expect(text).toContain('בערך 9 דקות');
    expect(text).toContain('המיילים יוצאים במנות קטנות, כדי שלא ייחשבו לספאם');
    expect(text).toContain('שליחה אמיתית. מייל שיצא אי אפשר להחזיר.');
  });

  it('takes the minutes from the batch size, and never fewer than one', async () => {
    await open({ batchSize: 50 });
    expect(document.body.textContent).toContain('בערך 17 דקות');
    fireEvent.click(screen.getByRole('radio', { name: /רק מי שעוד לא קנה/ }));
    expect(document.body.textContent).toContain('בערך 9 דקות');
  });

  it('says one minute for a few people', async () => {
    await open({ audiences: { all: 30, nonBuyers: 3 } });
    expect(document.body.textContent).toContain('בערך דקה');
  });

  it('keeps the button shut until the number is typed, and sends the confirmed count and mode', async () => {
    const { server } = await open();
    expect(buttonNamed('לשלוח ל-841 אנשים')?.disabled).toBe(true);
    typeInto(/^כדי לאשר/, '84');
    expect(buttonNamed('לשלוח ל-841 אנשים')?.disabled).toBe(true);
    typeInto(/^כדי לאשר/, ' 841 ');
    expect(buttonNamed('לשלוח ל-841 אנשים')?.disabled).toBe(false);
    press('לשלוח ל-841 אנשים');
    await pass();
    expect(sends(server).map(({ body }) => body)).toEqual([{ audience: 'all', confirmedCount: 841, revision: 3, dryRun: false }]);
    expect(nav.path()).toBe('/admin/emails/4');
  });

  it('sends once when pressed twice', async () => {
    const { server } = await open();
    typeInto(/^כדי לאשר/, '841');
    const button = screen.getByRole('button', { name: 'לשלוח ל-841 אנשים' });
    fireEvent.click(button);
    fireEvent.click(button);
    await pass();
    expect(sends(server)).toHaveLength(1);
  });

  it('counts the other audience, and a number typed for one does not confirm the other', async () => {
    const { server } = await open();
    typeInto(/^כדי לאשר/, '841');
    fireEvent.click(screen.getByRole('radio', { name: /רק מי שעוד לא קנה/ }));
    expect(screen.getByRole('heading', { name: 'לשלוח ל-424 אנשים?' })).toBeTruthy();
    expect(number().value).toBe('');
    expect(buttonNamed('לשלוח ל-424 אנשים')?.disabled).toBe(true);
    typeInto(/^כדי לאשר/, '424');
    press('לשלוח ל-424 אנשים');
    await pass();
    expect(sends(server)[0].body).toMatchObject({ audience: 'non_buyers', confirmedCount: 424 });
  });

  it('shows the new number, clears the typed one and says why when the list changed', async () => {
    const { emails, server } = await open();
    emails.audiences = { all: 830, nonBuyers: 424 };
    typeInto(/^כדי לאשר/, '841');
    press('לשלוח ל-841 אנשים');
    await pass();
    expect(screen.getByRole('heading', { name: 'לשלוח ל-830 אנשים?' })).toBeTruthy();
    expect(number().value).toBe('');
    expect(screen.getByRole('alert').textContent).toContain('הרשימה השתנתה בינתיים');
    expect(nav.path()).toBe(SEND);
    typeInto(/^כדי לאשר/, '830');
    press('לשלוח ל-830 אנשים');
    await pass();
    expect(sends(server).map(({ body }) => (body as { confirmedCount: number }).confirmedCount)).toEqual([841, 830]);
    expect(nav.path()).toBe('/admin/emails/4');
  });

  it('shows a refusal in place and stays', async () => {
    const { emails } = await open();
    emails.next['POST /4/send'] = { status: 409, body: { error: 'כבר יש שליחה פתוחה.' } };
    typeInto(/^כדי לאשר/, '841');
    press('לשלוח ל-841 אנשים');
    await pass();
    expect(screen.getByRole('alert').textContent).toBe('כבר יש שליחה פתוחה.');
    expect(nav.path()).toBe(SEND);
  });

  it('does not offer another try when it is not known whether it started', async () => {
    const { emails, server } = await open();
    emails.next['POST /4/send'] = 'network';
    typeInto(/^כדי לאשר/, '841');
    press('לשלוח ל-841 אנשים');
    await pass();
    expect(screen.getByRole('alert').textContent).toContain('לא ברור אם השליחה התחילה');
    expect(buttonNamed('לשלוח ל-841 אנשים')).toBeNull();
    expect(screen.getByRole('link', { name: 'למצב המייל' }).getAttribute('href')).toBe('/admin/emails/4');
    expect(sends(server)).toHaveLength(1);
  });

  it('is a practice in a dry run, and says so', async () => {
    const { server } = await open({ dryRun: true });
    expect(screen.getByRole('heading', { name: 'לתרגל שליחה ל-841 אנשים?' })).toBeTruthy();
    expect(screen.getByText('זה תרגול. אף אחד לא יקבל כלום.')).toBeTruthy();
    expect(screen.getByText('מצב תרגול: שום מייל לא יוצא ללקוחות')).toBeTruthy();
    typeInto(/^כדי לאשר/, '841');
    press('להתחיל את התרגול');
    await pass();
    expect(sends(server)[0].body).toMatchObject({ dryRun: true });
  });

  it('refuses a real send while the shop address is missing, but not a practice', async () => {
    await open({ senderReady: false });
    expect(screen.getByText(SENDER_NOT_READY)).toBeTruthy();
    typeInto(/^כדי לאשר/, '841');
    expect(buttonNamed('לשלוח ל-841 אנשים')?.disabled).toBe(true);
  });

  it('lets a practice go on without the shop address', async () => {
    await open({ senderReady: false, dryRun: true });
    expect(screen.queryByText(SENDER_NOT_READY)).toBeNull();
    typeInto(/^כדי לאשר/, '841');
    expect(buttonNamed('להתחיל את התרגול')?.disabled).toBe(false);
  });

  it('sends nothing for an email nobody checked, and leads to the check', async () => {
    await open({ campaigns: [aCampaign(4, { revision: 3, testedRevision: 2 })] });
    expect(screen.getByText('את הנוסח הזה עוד לא בדקת אצלך.')).toBeTruthy();
    expect(screen.queryByLabelText(/^כדי לאשר/)).toBeNull();
    expect(screen.getByRole('link', { name: 'לבדיקה אצלי' }).getAttribute('href')).toBe('/admin/emails/4/check');
  });

  it('lets a practice start without a test', async () => {
    await open({ campaigns: [aCampaign(4, { revision: 3, testedRevision: null })], dryRun: true });
    expect(number()).toBeTruthy();
  });

  it('has nobody to send to when the count is zero', async () => {
    await open({ audiences: { all: 0, nonBuyers: 0 } });
    expect(screen.getByText('כרגע אין למי לשלוח: כל חברי המועדון הסירו את עצמם, או שהרשימה ריקה.')).toBeTruthy();
    expect(screen.queryByLabelText(/^כדי לאשר/)).toBeNull();
  });

  it('shows an email that already went out as sent', async () => {
    await open({ campaigns: [tested({ status: 'sending' })] });
    expect(screen.getByText('המייל הזה כבר יצא.')).toBeTruthy();
    expect(screen.queryByLabelText(/^כדי לאשר/)).toBeNull();
  });
});
