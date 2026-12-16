// @vitest-environment jsdom
import { act, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', async () => (await import('@/components/admin/testing-nav')).navigation);

import { nav } from '@/components/admin/testing-nav';
import { aMessage, fakeWhatsapp } from '@/components/admin/whatsapp/testing';
import { follow, press, section } from './testing';
import { choose, field, LIST, NEW, noteOf, open, pass, png, SAVE_AFTER_MS, SUBMIT, type, withEditorClock, write } from './testing-editor';

// Writing a message on a bad line, and leaving in the middle of it.

const EDIT = '/admin/whatsapp/messages/4/edit';
const isSave = (path: string) => path.endsWith('/drafts');
const isSubmit = (path: string, method?: string) => path.endsWith('/messages') && method === 'POST';

type Ask = () => Promise<Response>;

// What the line does to the next requests of this kind.
function onTheLine(isHit: (path: string, method?: string) => boolean, handle: (ask: Ask) => Promise<Response>) {
  const real = globalThis.fetch;
  vi.stubGlobal('fetch', (path: string, init?: RequestInit) => {
    const ask = () => real(path, init);
    return isHit(path, init?.method) ? handle(ask) : ask();
  });
  return () => vi.stubGlobal('fetch', real);
}
const late = (ms: number) => async (ask: Ask) => {
  await new Promise((done) => setTimeout(done, ms));
  return ask();
};
const lost = async (ask: Ask): Promise<Response> => {
  await ask();
  throw new TypeError('Failed to fetch');
};
const down = () => Promise.reject(new TypeError('Failed to fetch'));

const go = async (path: string, ms = 0) => {
  act(() => nav.go(path));
  await pass(ms);
};
const unsavedNote = () => screen.queryByText(/לא נשמר/);

withEditorClock();

// What Next does: the router hears of an address that is replaced.
const replaceState = window.history.replaceState;
beforeEach(() => {
  window.history.replaceState = (_data: unknown, _title: string, url?: string | URL | null) => {
    if (url) nav.go(String(url));
  };
});
afterEach(() => {
  window.history.replaceState = replaceState;
});

describe('a late answer', () => {
  it('to the first save does not change the address of the screen she went to', async () => {
    await open();
    onTheLine(isSave, late(800));
    write();
    await go(LIST, 2000);
    expect(nav.path()).toBe(LIST);
    expect(section('טיוטות').getByRole('link', { name: /ספר החידות/ })).toBeTruthy();
  });

  it('about the approval does not move her from the screen she went to', async () => {
    const { whatsapp } = await open();
    write();
    await pass(SAVE_AFTER_MS);
    onTheLine(isSubmit, late(4000));
    press(SUBMIT);
    await pass();
    await go('/admin/whatsapp/reminders', 5000);
    expect(whatsapp.messages[0].status).toBe('pending');
    expect(nav.path()).toBe('/admin/whatsapp/reminders');
    await go(LIST);
    expect(section('בבדיקה של Meta').getByRole('link', { name: /ספר החידות/ })).toBeTruthy();
  });

  it('leaves the message closed while it is on its way to Meta', async () => {
    const { saves } = await open();
    write();
    await pass(SAVE_AFTER_MS);
    onTheLine(isSubmit, late(4000));
    press(SUBMIT);
    await pass();
    expect(field('מה כותבים ללקוחות').matches(':disabled')).toBe(true);
    expect(screen.getByRole('button', { name: 'למחוק את הטיוטה' }).matches(':disabled')).toBe(true);
    expect(saves()).toHaveLength(1);
  });

  it('opens the draft with its last words, also when she comes back before they were kept', async () => {
    const whatsapp = fakeWhatsapp({ messages: [aMessage(4, { status: 'draft', body: 'טקסט ישן' })] });
    await open(whatsapp, EDIT);
    onTheLine(isSave, late(2000));
    type('מה כותבים ללקוחות', 'טקסט חדש וארוך');
    await go(LIST, 300);
    await go(EDIT, 300);
    expect(screen.queryByLabelText('מה כותבים ללקוחות')).toBeNull();
    expect(screen.getByText('רגע, שומרים את מה שכתבת...')).toBeTruthy();
    await pass(2000);
    expect(field('מה כותבים ללקוחות').value).toBe('טקסט חדש וארוך');
    type('שם ההודעה', 'שם אחר');
    await pass(5000);
    expect(whatsapp.messages).toMatchObject([{ id: 4, title: 'שם אחר', body: 'טקסט חדש וארוך' }]);
  });
});

describe('a lost answer', () => {
  it('to the first save does not make the message twice', async () => {
    const { whatsapp, saves } = await open();
    const lineIsBack = onTheLine(isSave, lost);
    write();
    await pass(SAVE_AFTER_MS);
    expect(screen.getByRole('alert').textContent).toContain('לא נשמר');
    lineIsBack();
    type('שם ההודעה', 'שם אחר');
    await pass(SAVE_AFTER_MS);
    expect(saves()).toHaveLength(2);
    expect(whatsapp.messages).toMatchObject([{ title: 'שם אחר', status: 'draft' }]);
  });

  it('to a later save does not close her own message to her', async () => {
    const { whatsapp } = await open();
    write();
    await pass(SAVE_AFTER_MS);
    const lineIsBack = onTheLine(isSave, lost);
    type('שם ההודעה', 'נשמר, והתשובה אבדה');
    await pass(SAVE_AFTER_MS);
    lineIsBack();
    press('לנסות שוב');
    await pass();
    expect(screen.queryByRole('alert')?.textContent ?? '').toBe('');
    press(SUBMIT);
    await pass();
    expect(whatsapp.messages).toMatchObject([{ title: 'נשמר, והתשובה אבדה', status: 'pending' }]);
  });
});

describe('leaving while nothing can be kept', () => {
  it('says so on the next screen, and has all of it when she comes back', async () => {
    const { whatsapp } = await open();
    const lineIsBack = onTheLine(isSave, down);
    write();
    choose(png());
    await pass();
    await go(LIST);
    expect(whatsapp.messages).toHaveLength(0);
    expect(unsavedNote()?.textContent).toContain('ספר החידות');

    act(() => follow('לחזור להודעה'));
    await pass();
    expect(nav.path()).toBe(NEW);
    expect(unsavedNote()).toBeNull();
    expect(field('מה כותבים ללקוחות').value).toBe('שלום, יש ספר חדש');
    lineIsBack();
    await pass(SAVE_AFTER_MS);
    expect(whatsapp.messages).toMatchObject([{ title: 'ספר החידות', imageUrl: 'https://pictures.example/new.png' }]);
    await go(LIST);
    expect(unsavedNote()).toBeNull();
  });

  it('says it outside the WhatsApp screens too, and keeps it there', async () => {
    const whatsapp = fakeWhatsapp({ messages: [aMessage(4, { status: 'draft' })] });
    await open(whatsapp, EDIT);
    onTheLine(isSave, down);
    type('שם ההודעה', 'שם חדש');
    await go('/admin');
    expect(unsavedNote()?.textContent).toContain('שם חדש');
    act(() => follow('לחזור להודעה'));
    await pass();
    expect(nav.path()).toBe(EDIT);
    expect(field('שם ההודעה').value).toBe('שם חדש');
  });

  it('lets her give up what she wrote', async () => {
    await open();
    onTheLine(isSave, down);
    write();
    await go(LIST);
    press('לוותר על מה שכתבתי');
    expect(unsavedNote()).toBeNull();
    await go(NEW);
    expect(field('מה כותבים ללקוחות').value).toBe('');
  });

  it('has it after she signed in again', async () => {
    const { server, whatsapp } = await open();
    server.signedIn = false;
    write();
    await pass(SAVE_AFTER_MS);
    type('סיסמה', server.password);
    press('כניסה');
    await pass();
    await pass();
    expect(field('מה כותבים ללקוחות').value).toBe('שלום, יש ספר חדש');
    await pass(SAVE_AFTER_MS);
    expect(whatsapp.messages).toMatchObject([{ title: 'ספר החידות' }]);
  });

  it('has it when the draft was sent meanwhile on another screen, to keep as a new one', async () => {
    const whatsapp = fakeWhatsapp({ messages: [aMessage(4, { status: 'draft' })] });
    await open(whatsapp, EDIT);
    whatsapp.messages = [aMessage(4, { status: 'pending' })];
    type('שם ההודעה', 'שם חדש');
    await go(LIST);
    expect(unsavedNote()?.textContent).toContain('שם חדש');
    act(() => follow('לחזור להודעה'));
    await pass(SAVE_AFTER_MS);
    press('לשמור כהודעה חדשה');
    await pass();
    expect(whatsapp.messages.map(({ id, title }) => [id, title])).toEqual([[5, 'שם חדש'], [4, 'ספר החידות']]);
    await go(LIST);
    expect(unsavedNote()).toBeNull();
  });

  it('says when only the picture was not taken', async () => {
    const { whatsapp } = await open();
    whatsapp.next['PUT /messages/drafts'] = { status: 400, body: { problems: [{ field: 'image', text: 'התמונה צריכה להיות JPG או PNG.' }] } };
    write();
    choose(png());
    await pass();
    await go(LIST);
    expect(whatsapp.messages).toMatchObject([{ title: 'ספר החידות', imageUrl: null }]);
    expect(screen.getByText('ההודעה נשמרה בלי התמונה. התמונה צריכה להיות JPG או PNG.')).toBeTruthy();
  });

  it('says the picture has to be chosen again when its message was deleted', async () => {
    const whatsapp = fakeWhatsapp({ messages: [aMessage(2, { status: 'rejected', imageUrl: 'https://pictures.example/1.png' })] });
    await open(whatsapp, '/admin/whatsapp/messages/2/edit');
    whatsapp.messages = [];
    type('שם ההודעה', 'שם חדש');
    await pass(SAVE_AFTER_MS);
    expect(noteOf(/^תמונה/)).toContain('אפשר לבחור אותה שוב');
    expect(whatsapp.messages).toMatchObject([{ title: 'שם חדש', imageUrl: null }]);
  });
});
