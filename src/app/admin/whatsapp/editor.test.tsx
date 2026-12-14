// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', async () => (await import('@/components/admin/testing-nav')).navigation);

import { nav } from '@/components/admin/testing-nav';
import { aMessage, fakeWhatsapp } from '@/components/admin/whatsapp/testing';
import { UNKNOWN_OUTCOME_NOTE } from '@/lib/wa-marketing/message-notes';
import NewMessagePage from './messages/new/page';
import { openWhatsapp, press, section } from './testing';

const NEW = '/admin/whatsapp/messages/new';
const SAVE_AFTER_MS = 1500;

const pass = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));
const field = (label: string | RegExp) => screen.getByLabelText<HTMLInputElement>(label);
const type = (label: string | RegExp, text: string) => fireEvent.change(field(label), { target: { value: text } });
const noteOf = (label: string | RegExp) =>
  document.getElementById(field(label).getAttribute('aria-describedby') ?? '')?.textContent ?? '';
const SUBMIT = 'לשלוח לאישור של Meta';

async function open(whatsapp = fakeWhatsapp(), path = NEW) {
  const server = openWhatsapp(whatsapp, path);
  await pass();
  await pass();
  const saves = () => server.changes().filter(({ path: address }) => address.endsWith('/drafts'));
  const submits = () => server.changes().filter(({ method, path: address }) => method === 'POST' && address.endsWith('/messages'));
  return { whatsapp, server, saves, submits };
}

const write = () => {
  type('שם ההודעה', 'ספר החידות');
  type('מה כותבים ללקוחות', 'שלום, יש ספר חדש');
};

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-14T10:00:00.000Z') });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  URL.createObjectURL = vi.fn(() => 'blob:picture');
  URL.revokeObjectURL = vi.fn();
});
afterEach(async () => {
  cleanup();
  // What was written is kept on the way out, before the server is gone.
  await pass();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('keeping what is written', () => {
  it('keeps a new message by itself, once, a moment after the last change', async () => {
    const { whatsapp, saves } = await open();
    type('שם ההודעה', 'ספר');
    await pass(SAVE_AFTER_MS - 100);
    write();
    await pass(SAVE_AFTER_MS - 100);
    expect(saves()).toHaveLength(0);
    await pass(100);
    expect(saves()).toHaveLength(1);
    expect(whatsapp.messages[0]).toMatchObject({ title: 'ספר החידות', body: 'שלום, יש ספר חדש', status: 'draft' });
    expect(screen.getByText('נשמר כטיוטה, אפשר לצאת ולחזור')).toBeTruthy();

    type('מה כותבים ללקוחות', 'שלום, יש ספר חדש ויפה');
    await pass(SAVE_AFTER_MS);
    expect(whatsapp.messages).toHaveLength(1);
    expect(whatsapp.messages[0].body).toBe('שלום, יש ספר חדש ויפה');
  });

  it('keeps nothing before something is written', async () => {
    const { saves } = await open();
    await pass(10_000);
    act(() => nav.go('/admin/whatsapp/messages'));
    await pass();
    expect(saves()).toHaveLength(0);
  });

  it('keeps the last words on the way out, and the list has them', async () => {
    const { whatsapp } = await open();
    write();
    act(() => nav.go('/admin/whatsapp/messages'));
    await pass();
    expect(whatsapp.messages[0]).toMatchObject({ title: 'ספר החידות' });
    expect(section('טיוטות').getByRole('link', { name: /ספר החידות/ })).toBeTruthy();
  });

  it('keeps it when the phone moves to another app', async () => {
    const { saves } = await open();
    write();
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    await pass();
    expect(saves()).toHaveLength(1);
  });

  it('says that it was not kept, and keeps it with the next try', async () => {
    const { whatsapp } = await open();
    whatsapp.next['PUT /messages/drafts'] = 'network';
    write();
    await pass(SAVE_AFTER_MS);
    expect(screen.getByRole('alert').textContent).toContain('לא נשמר');
    press('לנסות שוב');
    await pass();
    expect(screen.queryByRole('alert')?.textContent ?? '').toBe('');
    expect(whatsapp.messages[0]).toMatchObject({ title: 'ספר החידות' });
  });

  it('offers a new message when this one was sent from somewhere else', async () => {
    const whatsapp = fakeWhatsapp({ messages: [aMessage(4, { status: 'draft' })] });
    await open(whatsapp, '/admin/whatsapp/messages/4/edit');
    whatsapp.messages = [aMessage(4, { status: 'pending' })];
    type('מה כותבים ללקוחות', 'שלום, יש ספר חדש');
    await pass(SAVE_AFTER_MS);
    expect(screen.getByRole('alert').textContent).toContain('כבר נשלחה לאישור, או שנמחקה');
    press('לשמור כהודעה חדשה');
    await pass();
    expect(whatsapp.messages.map(({ id, status }) => [id, status])).toEqual([[5, 'draft'], [4, 'pending']]);
  });
});

describe('what the editor opens with', () => {
  it('opens the draft when the address of a new message became its own', async () => {
    // Back and then forward: the page is the one of a new message, the address
    // is not.
    const draft = aMessage(4, { status: 'draft' });
    openWhatsapp(fakeWhatsapp({ messages: [draft] }), '/admin/whatsapp/messages/4/edit', <NewMessagePage />);
    await pass();
    await pass();
    expect(field('שם ההודעה').value).toBe('ספר החידות');
  });

  it('goes on with a draft, and says what Meta had against it', async () => {
    const draft = aMessage(4, { status: 'draft', statusNote: 'Meta לא קיבלה את ההודעה (קוד 100).' });
    const { whatsapp } = await open(fakeWhatsapp({ messages: [draft] }), '/admin/whatsapp/messages/4/edit');
    expect(field('שם ההודעה').value).toBe('ספר החידות');
    expect(field('מה כתוב על הכפתור').value).toBe('להציץ בספר');
    expect(screen.getByText('Meta לא קיבלה את ההודעה (קוד 100).')).toBeTruthy();
    type('שם ההודעה', 'שם חדש');
    await pass(SAVE_AFTER_MS);
    expect(whatsapp.messages).toHaveLength(1);
    expect(whatsapp.messages[0]).toMatchObject({ id: 4, title: 'שם חדש' });
  });

  it('writes a new message in place of one Meta refused', async () => {
    const refused = aMessage(2, { status: 'rejected', imageUrl: 'https://pictures.example/1.png' });
    const { whatsapp } = await open(fakeWhatsapp({ messages: [refused] }), '/admin/whatsapp/messages/2/edit');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('תיקון ההודעה');
    type('מה כותבים ללקוחות', 'שלום, יש ספר חדש');
    await pass(SAVE_AFTER_MS);
    expect(whatsapp.messages).toHaveLength(2);
    expect(whatsapp.messages[0]).toMatchObject({ fixesId: 2, status: 'draft', imageUrl: 'https://pictures.example/1.png' });
    expect(whatsapp.messages[1]).toEqual(refused);
  });

  it('does not write over a message Meta may already have', async () => {
    const unclear = aMessage(4, { status: 'draft', statusNote: UNKNOWN_OUTCOME_NOTE });
    await open(fakeWhatsapp({ messages: [unclear] }), '/admin/whatsapp/messages/4/edit');
    expect(screen.queryByLabelText('שם ההודעה')).toBeNull();
    expect(screen.getByRole('link', { name: 'למצב ההודעה' }).getAttribute('href')).toBe('/admin/whatsapp/messages/4');
  });

  it('says when there is no such message', async () => {
    await open(fakeWhatsapp(), '/admin/whatsapp/messages/99/edit');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('לא מצאנו את ההודעה הזאת');
  });
});

describe('writing', () => {
  it('puts the first name where the cursor is, once', async () => {
    await open();
    type('מה כותבים ללקוחות', 'היי , יש ספר');
    const area = field('מה כותבים ללקוחות');
    area.setSelectionRange(4, 4);
    press('להוסיף שם פרטי');
    expect(area.value).toBe('היי «שם פרטי», יש ספר');
    expect(document.activeElement).toBe(area);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'להוסיף שם פרטי' }).disabled).toBe(true);
  });

  it('counts what is left', async () => {
    await open();
    expect(screen.getByText('נשארו 1024 תווים')).toBeTruthy();
    type('מה כותבים ללקוחות', 'א'.repeat(1030));
    expect(screen.getByText('6 תווים יותר מדי')).toBeTruthy();
  });

  it('shows the message as Dana will see it, as plain text', async () => {
    await open();
    type('מה כותבים ללקוחות', 'היי «שם פרטי», <b>יש ספר</b>');
    const preview = section('איך זה ייראה');
    expect(preview.getByText('היי דנה, <b>יש ספר</b>')).toBeTruthy();
    expect(preview.getByText('הסרה מרשימה')).toBeTruthy();
    expect(preview.getByText(/נשלח מ-KidCode/)).toBeTruthy();
  });

  it('leads the button to a page that is picked by its name', async () => {
    const { whatsapp } = await open();
    write();
    expect(screen.queryByLabelText('מה כתוב על הכפתור')).toBeNull();
    type('לאן הכפתור מוביל', 'https://www.kidcode.org.il/riddles');
    type('מה כתוב על הכפתור', 'להציץ');
    expect(screen.queryByLabelText('הקישור')).toBeNull();
    await pass(SAVE_AFTER_MS);
    expect(whatsapp.messages[0].button).toEqual({ label: 'להציץ', url: 'https://www.kidcode.org.il/riddles' });

    type('לאן הכפתור מוביל', 'other');
    type('הקישור', 'https://example.com/a');
    await pass(SAVE_AFTER_MS);
    expect(whatsapp.messages[0].button).toEqual({ label: 'להציץ', url: 'https://example.com/a' });

    type('לאן הכפתור מוביל', 'none');
    await pass(SAVE_AFTER_MS);
    expect(whatsapp.messages[0].button).toBeNull();
  });
});

describe('the picture', () => {
  const choose = (file: File) => fireEvent.change(screen.getByLabelText(/^תמונה/), { target: { files: [file] } });
  const png = (size = 10, kind = 'image/png') => new File([new Uint8Array(size)], 'cover.png', { type: kind });

  it('goes up once, and stays with the message', async () => {
    const { whatsapp, saves } = await open();
    write();
    choose(png());
    await pass(SAVE_AFTER_MS);
    expect(saves()[0].body.image).toBeInstanceOf(File);
    expect(whatsapp.messages[0].imageUrl).toBe('https://pictures.example/new.png');

    type('שם ההודעה', 'שם אחר');
    await pass(SAVE_AFTER_MS);
    expect(saves()[1].body.image).toBeUndefined();
    expect(whatsapp.messages[0].imageUrl).toBe('https://pictures.example/new.png');

    press('להסיר תמונה');
    await pass(SAVE_AFTER_MS);
    expect(whatsapp.messages[0].imageUrl).toBeNull();
  });

  it('says what is wrong with a file, and keeps the rest', async () => {
    const { whatsapp } = await open();
    write();
    choose(png(10, 'application/pdf'));
    await pass();
    expect(screen.getByText('התמונה צריכה להיות JPG או PNG.')).toBeTruthy();
    await pass(SAVE_AFTER_MS);
    expect(whatsapp.messages[0]).toMatchObject({ title: 'ספר החידות', imageUrl: null });
  });

  it('keeps the text when the server does not take the picture', async () => {
    const { whatsapp } = await open();
    whatsapp.next['PUT /messages/drafts'] = { status: 400, body: { problems: [{ field: 'image', text: 'לא הצלחנו לשמור את התמונה. נסו שוב.' }] } };
    write();
    choose(png());
    await pass(SAVE_AFTER_MS);
    expect(screen.getByText('לא הצלחנו לשמור את התמונה. נסו שוב.')).toBeTruthy();
    expect(whatsapp.messages[0]).toMatchObject({ title: 'ספר החידות', imageUrl: null });
  });

  it('is not offered while pictures cannot be kept', async () => {
    const whatsapp = fakeWhatsapp();
    whatsapp.imagesEnabled = false;
    await open(whatsapp);
    expect(screen.queryByLabelText(/^תמונה/)).toBeNull();
  });
});

describe('sending to Meta for approval', () => {
  it('keeps the last words first, sends once, and shows where the message stands', async () => {
    const { whatsapp, saves, submits } = await open();
    write();
    press(SUBMIT);
    press(/^(שולח|לשלוח) לאישור/);
    await pass();
    expect(saves()).toHaveLength(1);
    expect(submits().map(({ body }) => body)).toEqual([{ draftId: 1 }]);
    expect(whatsapp.messages[0].status).toBe('pending');
    expect(nav.path()).toBe('/admin/whatsapp/messages/1');
    expect(screen.getByRole('heading', { name: 'עכשיו מחכים לאישור' })).toBeTruthy();
  });

  it('says what to fix, next to each field, and goes to the first one', async () => {
    const { submits } = await open();
    type('שם ההודעה', 'ספר החידות');
    type('מה כותבים ללקוחות', '«שם פרטי», יש ספר');
    type('לאן הכפתור מוביל', 'other');
    type('הקישור', 'kidcode.org.il');
    type('מה כתוב על הכפתור', 'להציץ');
    press('איך זה ייראה');
    press(SUBMIT);
    await pass();
    expect(submits()).toHaveLength(0);
    expect(screen.getByRole('alert').textContent).toBe('שני דברים לתקן לפני ששולחים לאישור. כל מה שכתבת נשמר.');
    expect(noteOf('מה כותבים ללקוחות')).toContain('השם הפרטי לא יכול לפתוח');
    expect(noteOf('הקישור')).toContain('https://');
    expect(field('הקישור').getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(field('מה כותבים ללקוחות'));
    // The form is what is seen now, and not the preview.
    expect(screen.getByRole('button', { name: 'כתיבה' }).getAttribute('aria-pressed')).toBe('true');

    type('מה כותבים ללקוחות', 'היי «שם פרטי», יש ספר');
    expect(field('מה כותבים ללקוחות').getAttribute('aria-invalid')).toBeNull();
  });

  it('says what only the server knows, next to the field', async () => {
    const { whatsapp } = await open();
    whatsapp.problems = [{ field: 'body', text: 'כבר יש הודעה עם הטקסט הזה.' }];
    write();
    press(SUBMIT);
    await pass();
    expect(noteOf('מה כותבים ללקוחות')).toContain('כבר יש הודעה עם הטקסט הזה.');
    expect(nav.path()).toBe(NEW);
  });

  it('says what Meta had against it, and stays', async () => {
    const { whatsapp } = await open();
    whatsapp.next['POST /messages'] = { status: 502, body: { metaError: 'הטקסט מפר את המדיניות.' } };
    write();
    press(SUBMIT);
    await pass();
    expect(screen.getByRole('alert').textContent).toContain('הטקסט מפר את המדיניות.');
    expect(nav.path()).toBe(NEW);
    press(SUBMIT);
    await pass();
    expect(nav.path()).toBe('/admin/whatsapp/messages/1');
  });

  it.each([
    ['the line drops', 'network'],
    ['something else answers', { status: 504, body: 'gateway' }],
    ['Meta did not answer the server', { status: 502, body: { metaError: UNKNOWN_OUTCOME_NOTE } }],
  ] as const)('never says to try again when %s', async (_, planned) => {
    const { whatsapp } = await open();
    whatsapp.next['POST /messages'] = planned;
    write();
    press(SUBMIT);
    await pass();
    expect(screen.getByRole('alert').textContent).toContain('לא ברור אם ההודעה הגיעה ל-Meta');
    expect(screen.getByRole('alert').textContent).not.toContain('לנסות שוב');
    expect(screen.queryByRole('button', { name: SUBMIT })).toBeNull();
    expect(within(screen.getByRole('alert')).getByRole('link', { name: 'לרשימת ההודעות' })).toBeTruthy();
  });

  it('does not send what was not kept', async () => {
    const { whatsapp, submits } = await open();
    whatsapp.next['PUT /messages/drafts'] = 'network';
    write();
    press(SUBMIT);
    await pass();
    expect(screen.getByRole('alert').textContent).toContain('לא נשמר');
    expect(submits()).toHaveLength(0);
  });

  it('shows the login when the session is over', async () => {
    const { server } = await open();
    write();
    server.signedIn = false;
    press(SUBMIT);
    await pass();
    expect(screen.getByLabelText('סיסמה')).toBeTruthy();
  });
});

describe('deleting a draft', () => {
  it('asks first, and does not bring it back', async () => {
    const draft = aMessage(4, { status: 'draft' });
    const { whatsapp } = await open(fakeWhatsapp({ messages: [draft] }), '/admin/whatsapp/messages/4/edit');
    type('שם ההודעה', 'שם חדש');
    press('למחוק את הטיוטה');
    expect(whatsapp.messages).toHaveLength(1);
    press('להשאיר');
    press('למחוק את הטיוטה');
    press('למחוק');
    await pass(SAVE_AFTER_MS);
    expect(whatsapp.messages).toHaveLength(0);
    expect(nav.path()).toBe('/admin/whatsapp/messages');
    expect(screen.getByText('הטיוטה נמחקה')).toBeTruthy();
  });
});
