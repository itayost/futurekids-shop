// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const nav = vi.hoisted(() => ({ path: '/admin/ship', push: vi.fn() }));
vi.mock('next/navigation', () => ({ usePathname: () => nav.path, useRouter: () => ({ push: nav.push }) }));
vi.mock('@/lib/products', () => ({
  getProductById: (id: string) => (id === 'new-book' ? { name: 'ספר חדש', preorder: { shipsBy: 'ינואר 2027' } } : { name: id }),
}));

import { AdminShell } from '@/components/admin/AdminShell';
import { NoticeBar } from '@/components/admin/orders/NoticeBar';
import { anOrder, fakeAdminServer } from '@/components/admin/testing';
import type { AdminOrder } from '@/lib/admin/orders';
import ShipPage from './page';

const IN_FILE = new Date().toISOString();
const dana = anOrder('dana');
const michal = anOrder('michal', { first_name: 'מיכל', last_name: 'ביטון' });
const yoav = anOrder('yoav', { first_name: 'יואב', last_name: 'לוי', shipping_method: 'pickup-point' });

const open = (orders: AdminOrder[]) => {
  const server = fakeAdminServer(orders);
  render(
    <AdminShell>
      <ShipPage />
      <NoticeBar />
    </AdminShell>
  );
  return server;
};
const button = (name: string | RegExp) => screen.findByRole('button', { name });
const statuses = (server: ReturnType<typeof fakeAdminServer>) => Object.fromEntries(server.orders.map((o) => [o.id, o.status]));

beforeEach(() => {
  nav.push.mockClear();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:file', revokeObjectURL: () => {} }));
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the shipping steps', () => {
  it('starts with the files and has nothing to mark yet', async () => {
    open([dana, michal, yoav]);
    expect(await screen.findByRole('heading', { level: 1, name: '3 הזמנות לשליחה' })).toBeTruthy();
    expect(await button('עד הבית, 2 הזמנות')).toBeTruthy();
    expect(await button('נקודות חלוקה, הזמנה אחת')).toBeTruthy();
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: /לסמן/ })).toBeNull();
  });

  it('after one file, offers the other and marks only the first', async () => {
    const server = open([dana, michal, yoav]);
    fireEvent.click(await button('עד הבית, 2 הזמנות'));
    expect(await screen.findByRole('checkbox', { name: /דנה כהן/ })).toBeTruthy();
    expect(server.changes()[0].body).toEqual({ type: 'delivery', again: false, preorders: false });
    expect(screen.queryByRole('checkbox', { name: /יואב לוי/ })).toBeNull();
    expect(await button('נקודות חלוקה, הזמנה אחת')).toBeTruthy();

    fireEvent.click(await button('לסמן 2 הזמנות כנשלחו'));
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith('/admin'));
    expect(statuses(server)).toEqual({ dana: 'SHIPPED', michal: 'SHIPPED', yoav: 'PAID' });
  });

  it('leaves an unticked order waiting, and undoes the rest together', async () => {
    const server = open([
      { ...dana, exported_at: IN_FILE },
      { ...michal, exported_at: IN_FILE },
      { ...yoav, exported_at: IN_FILE },
    ]);
    expect(await screen.findByRole('heading', { name: /הקבצים ירדו היום/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: /מיכל ביטון/ }));
    fireEvent.click(await button('לסמן 2 הזמנות כנשלחו'));
    expect(await screen.findByText('2 הזמנות סומנו כנשלחו')).toBeTruthy();
    expect(statuses(server)).toEqual({ dana: 'SHIPPED', michal: 'PAID', yoav: 'SHIPPED' });

    fireEvent.click(await button('לבטל לכולן'));
    expect(await screen.findByText('2 הזמנות חזרו לרשימת השליחה')).toBeTruthy();
    expect(statuses(server)).toEqual({ dana: 'PAID', michal: 'PAID', yoav: 'PAID' });
  });

  it('does not mark an order that came in after the download', async () => {
    open([dana, { ...michal, exported_at: IN_FILE }]);
    expect(await screen.findByRole('checkbox', { name: /מיכל ביטון/ })).toBeTruthy();
    expect(screen.queryByRole('checkbox', { name: /דנה כהן/ })).toBeNull();
    expect(await button('עד הבית, הזמנה אחת')).toBeTruthy();
  });

  it('downloads the same file again on request', async () => {
    const server = open([{ ...dana, exported_at: IN_FILE }]);
    fireEvent.click(await button('להוריד שוב'));
    await waitFor(() => expect(server.changes()).toHaveLength(1));
    expect(server.changes()[0].body).toEqual({ type: 'delivery', again: true, preorders: false });
  });

  it('counts only the last file, and still marks an order left from an earlier one', async () => {
    open([{ ...dana, exported_at: IN_FILE }, { ...michal, exported_at: '2026-12-01T09:00:00.000Z' }]);
    expect(await screen.findByText(/יש בו הזמנה אחת/)).toBeTruthy();
    expect(await button('לסמן 2 הזמנות כנשלחו')).toBeTruthy();
  });

  it('finds the file again when the download broke after it was recorded', async () => {
    const server = open([dana]);
    const create = await button('עד הבית, הזמנה אחת');
    server.failNext = { path: '/api/admin/orders/export', method: 'POST', status: 500 };
    server.orders = [{ ...dana, exported_at: IN_FILE }];
    fireEvent.click(create);
    expect((await screen.findByRole('alert')).textContent).toContain('הקובץ לא ירד');
    expect(await button('להוריד שוב')).toBeTruthy();
  });

  it('tells the truth when an order was cancelled in the meantime', async () => {
    const server = open([{ ...dana, exported_at: IN_FILE }, { ...michal, exported_at: IN_FILE }]);
    await button('לסמן 2 הזמנות כנשלחו');
    server.orders = server.orders.map((o) => (o.id === 'michal' ? { ...o, status: 'CANCELLED' as const } : o));
    fireEvent.click(await button('לסמן 2 הזמנות כנשלחו'));
    expect(await screen.findByText(/הזמנה אחת סומנה כנשלחה. הזמנה אחת כבר לא חיכתה לשליחה/)).toBeTruthy();
    expect(statuses(server)).toEqual({ dana: 'SHIPPED', michal: 'CANCELLED' });
  });

  it('says when a file or the marking did not work', async () => {
    const server = open([dana, { ...michal, exported_at: IN_FILE }]);
    server.failNext = { path: '/api/admin/orders/export', method: 'POST', status: 500 };
    fireEvent.click(await button('עד הבית, הזמנה אחת'));
    expect((await screen.findByRole('alert')).textContent).toContain('הקובץ לא ירד');

    server.failNext = { path: '/api/orders', method: 'PATCH', status: 500 };
    fireEvent.click(await button('לסמן הזמנה אחת כנשלחה'));
    await waitFor(() => expect(screen.getAllByRole('alert').some((a) => a.textContent?.includes('הסימון לא הצליח'))).toBe(true));
    expect(nav.push).not.toHaveBeenCalled();
  });

  it('includes pre-orders only when asked', async () => {
    const waiting = anOrder('waiting', { items: [{ id: 'w', productId: 'new-book', productName: 'ספר חדש', quantity: 1, price: 89 }] });
    const server = open([dana, waiting]);
    expect(await button('עד הבית, הזמנה אחת')).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: /לכלול הזמנות רכישה מוקדמת/ }));
    fireEvent.click(await button('עד הבית, 2 הזמנות'));
    await waitFor(() => expect(server.changes()).toHaveLength(1));
    expect(server.changes()[0].body).toEqual({ type: 'delivery', again: false, preorders: true });
  });

  it('points to an order that fits no file', async () => {
    open([dana, anOrder('old', { first_name: 'רועי', last_name: '', shipping_method: null })]);
    expect((await screen.findByRole('link', { name: 'רועי' })).getAttribute('href')).toBe('/admin/orders/old');
  });

  it('has nothing to ask when nothing waits', async () => {
    open([]);
    expect(await screen.findByRole('heading', { level: 1, name: 'אין הזמנות שמחכות לשליחה' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /עד הבית/ })).toBeNull();
  });
});
