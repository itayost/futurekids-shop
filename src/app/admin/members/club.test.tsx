// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', async () => (await import('@/components/admin/testing-nav')).navigation);

import { AdminShell } from '@/components/admin/AdminShell';
import { anOrder, aPerson, fakeAdminServer } from '@/components/admin/testing';
import { nav, usePath } from '@/components/admin/testing-nav';
import type { AdminOrder } from '@/lib/admin/orders';
import type { Person } from '@/lib/admin/people';
import BlockPage from './block/page';
import ClubLayout from './layout';
import ClubPage from './page';
import PersonPage from './[id]/page';
import RemovePage from './[id]/remove/page';

function Screens() {
  const path = usePath();
  if (path.split('?')[0] === '/admin/members') return <ClubPage />;
  if (path === '/admin/members/block') return <BlockPage />;
  return path.endsWith('/remove') ? <RemovePage /> : <PersonPage />;
}

const open = (people: Person[], { path = '/admin/members', orders = [] as AdminOrder[] } = {}) => {
  const server = fakeAdminServer(orders, { people });
  nav.go(path);
  render(
    <AdminShell>
      <ClubLayout>
        <Screens />
      </ClubLayout>
    </AdminShell>
  );
  return server;
};

const dana = aPerson('dana', { phone: '+972500000034', whatsapp: true });
const yoav = aPerson('yoav', { name: 'יואב לוי', cart: { total: 129, at: '2026-12-02T10:00:00.000Z' }, ordersCount: 2 });
const reader = aPerson('reader', { name: '' });
const tamar = aPerson('tamar', { name: 'תמר', removed: { at: '2025-12-06T10:00:00.000Z', reason: null } });
const ido = aPerson('ido', {
  id: null,
  name: 'עידן',
  email: null,
  phone: '+972530000958',
  joinedAt: null,
  removed: { at: '2025-11-22T10:00:00.000Z', reason: 'reply' },
});
const EVERYONE = [dana, yoav, reader, tamar, ido];

// The phone list; the same people are also in the computer table.
const rows = () => within(screen.getByRole('list', { name: 'חברי המועדון' })).getAllByRole('listitem').map((row) => row.textContent);
const search = (text: string) => fireEvent.change(screen.getByLabelText('חיפוש לפי שם, מייל או נייד'), { target: { value: text } });
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const loaded = () => screen.findByRole('list', { name: 'חברי המועדון' });
const go = (path: string) => act(() => nav.go(path));

beforeEach(() => vi.spyOn(console, 'error').mockImplementation(() => {}));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the club list', () => {
  it('shows everyone who joined, with their open cart and orders', async () => {
    open(EVERYONE);
    await loaded();
    expect(rows()).toHaveLength(4);
    expect(rows()[0]).toContain('dana@example.com');
    expect(rows()[1]).toContain('סל פתוח, 129 ₪');
    expect(rows()[0]).toContain('וואטסאפ ומייל');
    expect(rows()[1]).toContain('רק מייל, 2 הזמנות');
    expect(rows()[2]).toContain('ללא שם');
    expect(rows()[3]).toContain('הוסרו מהמייל');
    const [first] = within(await loaded()).getAllByRole('link');
    expect(first.getAttribute('href')).toBe('/admin/members/dana');
  });

  it('counts and filters', async () => {
    open(EVERYONE);
    await loaded();
    expect(screen.getByRole('button', { name: /כולם/ }).textContent).toContain('4');
    press(/סל פתוח/);
    expect(rows()).toHaveLength(1);
    press(/הוסרו/);
    expect(screen.getByRole('button', { name: /הוסרו/ }).textContent).toContain('2');
    expect(screen.getByText(/לא נשלחת שום הודעה שיווקית/)).toBeTruthy();
    expect(rows()[1]).toContain('השיבו "הסר" בוואטסאפ');
    expect(rows()[1]).toContain('053-000-0958');
    expect(within(await loaded()).queryByRole('link')).toBeNull();
  });

  it('shows who gets WhatsApp messages', async () => {
    const omer = aPerson('wa-20261214', { name: 'עומר', email: null, phone: '+972500000088', whatsapp: true });
    open([...EVERYONE, omer]);
    await loaded();
    expect(screen.getByRole('button', { name: /וואטסאפ/, pressed: false }).textContent).toContain('2');
    press(/וואטסאפ/);
    expect(rows()).toHaveLength(2);
    expect(rows()[1]).toContain('050-000-0088');
    expect(rows()[1]).toContain('רק וואטסאפ');
  });

  it('opens on the WhatsApp list when the WhatsApp screens lead to it', async () => {
    open(EVERYONE, { path: '/admin/members?show=whatsapp' });
    await loaded();
    expect(rows()).toHaveLength(1);
    expect(screen.getByRole('button', { name: /וואטסאפ/, pressed: true })).toBeTruthy();
  });

  it('shows 50 at a time', async () => {
    open(Array.from({ length: 60 }, (_, i) => aPerson(`p${i}`)));
    await loaded();
    expect(rows()).toHaveLength(50);
    press('להציג עוד');
    expect(rows()).toHaveLength(60);
  });

  it('saves the list as a file', async () => {
    const createObjectURL = vi.fn((file: Blob) => `blob:${file.size}`);
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() }));
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    open(EVERYONE);
    await loaded();
    fireEvent.click(screen.getAllByRole('button', { name: /לאקסל/ })[0]);
    expect(click).toHaveBeenCalledOnce();
    const text = await createObjectURL.mock.calls[0][0].text();
    expect(text).toContain('dana@example.com,דנה כהן');
    expect(text).toContain('tamar@example.com');
    expect(text).toContain(',050-000-0034');
    expect(text).not.toContain('עידן');
  });

  it('says when nobody is in a filter', async () => {
    open([dana]);
    await loaded();
    press(/סל פתוח/);
    expect(screen.getByText('אין כרגע סלים פתוחים.')).toBeTruthy();
    cleanup();
    open([yoav]);
    await loaded();
    press(/וואטסאפ/);
    expect(screen.getByText(/עוד אף אחד לא הצטרף לוואטסאפ/)).toBeTruthy();
  });

  it('offers another try when the club did not load', async () => {
    const server = open([dana], { path: '/admin/members/dana' });
    server.failNext = { path: '/api/admin/members', method: 'GET', status: 500 };
    expect((await screen.findByRole('alert')).textContent).toContain('חברי המועדון לא נטענו');
    press('לנסות שוב');
    expect(await screen.findByRole('heading', { level: 1, name: 'דנה כהן' })).toBeTruthy();
  });
});

describe('looking for someone', () => {
  it('finds people whatever filter is open, also those who were removed', async () => {
    open(EVERYONE);
    await loaded();
    press(/סל פתוח/);
    search('עידן');
    expect(screen.getByText('נמצא אדם אחד')).toBeTruthy();
    expect(rows()[0]).toContain('השיבו "הסר" בוואטסאפ');
    search('+972 50-000-0034');
    expect(rows()[0]).toContain('דנה כהן');
  });

  it('keeps the search when coming back from a person', async () => {
    open(EVERYONE);
    await loaded();
    search('דנה');
    go('/admin/members/dana');
    go('/admin/members');
    expect(rows()).toHaveLength(1);
  });

  it('offers to block an address that is not in the club', async () => {
    const server = open(EVERYONE);
    await loaded();
    search('lior@example.com');
    expect(screen.getByRole('heading', { name: 'lior@example.com לא במועדון' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'לחסום את הכתובת' }).getAttribute('href')).toBe('/admin/members/block');

    go('/admin/members/block');
    expect(screen.getByRole('heading', { name: 'לחסום את lior@example.com?' })).toBeTruthy();
    press('לחסום');
    expect(await screen.findByText('הכתובת נחסמה. לא יישלחו אליה הודעות שיווקיות.')).toBeTruthy();
    expect(server.changes()).toEqual([{ method: 'POST', path: '/api/admin/members/removals', body: { address: 'lior@example.com' } }]);
    expect(nav.path()).toBe('/admin/members');
    expect(screen.getByRole('button', { name: /הוסרו/ }).getAttribute('aria-pressed')).toBe('true');
    expect(rows()[0]).toContain('lior@example.com');
  });

  it('offers to block a whole number, even when part of the search matches', async () => {
    open(EVERYONE);
    await loaded();
    search('050-000-0655');
    expect(screen.getByRole('heading', { name: '050-000-0655 לא במועדון' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'לחסום את המספר' })).toBeTruthy();
    search('a@example.com');
    expect(rows()[0]).toContain('dana@example.com');
    expect(screen.getByRole('link', { name: 'לחסום את הכתובת' })).toBeTruthy();
  });

  it('does not offer it for someone who is here, or for part of an address', async () => {
    open(EVERYONE);
    await loaded();
    for (const text of ['dana@example.com', 'tamar@example.com', '0530000958', 'אין כזה', '0500']) {
      search(text);
      expect(screen.queryByRole('link', { name: /לחסום/ })).toBeNull();
    }
  });

  it('says when nobody was found, and clears', async () => {
    open(EVERYONE);
    await loaded();
    search('אין כזה');
    expect(screen.getByText('לא מצאנו')).toBeTruthy();
    press('לנקות את החיפוש');
    expect(rows()).toHaveLength(4);
  });

  it('says so when blocking did not work', async () => {
    const server = open(EVERYONE);
    await loaded();
    search('lior@example.com');
    go('/admin/members/block');
    server.failNext = { path: '/api/admin/members/removals', method: 'POST', status: 500 };
    press('לחסום');
    expect((await screen.findByRole('alert')).textContent).toContain('החסימה לא הושלמה');
    expect(nav.path()).toBe('/admin/members/block');
  });

  it('has nothing to block without a search', async () => {
    open(EVERYONE, { path: '/admin/members/block' });
    expect(await screen.findByText(/מחפשים קודם את הכתובת/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'לחסום' })).toBeNull();
  });
});

describe('one person', () => {
  const herOrder = anOrder('order-1', { email: 'Dana@example.com' });

  it('shows how to reach them, what they get and what they ordered', async () => {
    open(EVERYONE, { path: '/admin/members/dana', orders: [herOrder, anOrder('other', { email: 'other@example.com' })] });
    expect(await screen.findByRole('heading', { level: 1, name: 'דנה כהן' })).toBeTruthy();
    const contact = within(screen.getByRole('group', { name: 'יצירת קשר' }));
    expect(contact.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
      'tel:0500000034',
      'https://wa.me/972500000034',
      'mailto:dana@example.com',
    ]);
    const orders = within(await screen.findByRole('region', { name: 'הזמנות' }));
    expect(orders.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(['/admin/orders/order-1']);
    expect(orders.getByText(/שולמה, מחכה לשליחה/)).toBeTruthy();
    expect(screen.getByRole('link', { name: /להסיר מכל הדיוור/ }).getAttribute('href')).toBe('/admin/members/dana/remove');
  });

  it('gets email, or WhatsApp, or both', async () => {
    const omer = aPerson('wa-1', { name: 'עומר', email: null, phone: '+972500000088', whatsapp: true });
    open([dana, yoav, omer], { path: '/admin/members/dana' });
    expect(await screen.findByText('וואטסאפ ומייל')).toBeTruthy();
    go('/admin/members/yoav');
    expect(screen.getByText('רק מייל')).toBeTruthy();
    go('/admin/members/wa-1');
    expect(screen.getByText('רק וואטסאפ')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'הזמנות' })).toBeNull();
  });

  it('is removed by the number when there is no email', async () => {
    const omer = aPerson('wa-1', { name: 'עומר', email: null, phone: '+972500000088', whatsapp: true });
    const server = open([omer], { path: '/admin/members/wa-1/remove' });
    expect(await screen.findByText(/לא יישלחו למספר הזה יותר הודעות/)).toBeTruthy();
    press('להסיר את עומר');
    await screen.findByText('לא יישלח יותר דיוור אל עומר');
    expect(server.changes()[0].body).toEqual({ address: '+972500000088' });
  });

  it('is removed after a second step, with the list showing it', async () => {
    const server = open(EVERYONE, { path: '/admin/members/dana/remove' });
    expect(await screen.findByRole('heading', { name: 'להסיר את דנה כהן מכל הדיוור?' })).toBeTruthy();
    expect(document.activeElement?.textContent).toBe('לא להסיר');
    press('להסיר את דנה כהן');
    expect(await screen.findByText('לא יישלח יותר דיוור אל דנה כהן')).toBeTruthy();
    expect(server.changes()).toEqual([{ method: 'POST', path: '/api/admin/members/removals', body: { address: 'dana@example.com' } }]);
    expect(nav.path()).toBe('/admin/members');
    await waitFor(() => expect(rows()[0]).toContain('הסרה ידנית'));
    expect(rows()[0]).toContain('היום');
  });

  it('stays when the answer is no', async () => {
    const server = open(EVERYONE, { path: '/admin/members/dana/remove' });
    fireEvent.click(await screen.findByRole('button', { name: 'לא להסיר' }));
    expect(nav.path()).toBe('/admin/members/dana');
    expect(server.changes()).toEqual([]);
  });

  it('says so when removing did not work', async () => {
    const server = open(EVERYONE, { path: '/admin/members/dana/remove' });
    server.failNext = { path: '/api/admin/members/removals', method: 'POST', status: 500 };
    fireEvent.click(await screen.findByRole('button', { name: 'להסיר את דנה כהן' }));
    expect((await screen.findByRole('alert')).textContent).toContain('ההסרה לא הושלמה');
  });

  it('is called by their email when there is no name', async () => {
    open(EVERYONE, { path: '/admin/members/reader/remove' });
    expect(await screen.findByRole('heading', { name: 'להסיר את reader@example.com מכל הדיוור?' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'להסיר' })).toBeTruthy();
  });

  it('cannot be removed twice', async () => {
    open(EVERYONE, { path: '/admin/members/tamar' });
    expect(await screen.findByText(/לא מקבלים/)).toBeTruthy();
    expect(screen.queryByRole('link', { name: /להסיר/ })).toBeNull();
    go('/admin/members/tamar/remove');
    expect(screen.queryByRole('button', { name: /להסיר/ })).toBeNull();
  });

  it('says when there is no such person', async () => {
    open(EVERYONE, { path: '/admin/members/nobody' });
    expect(await screen.findByRole('heading', { level: 1, name: 'לא מצאנו את האדם הזה' })).toBeTruthy();
  });
});
