// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const nav = vi.hoisted(() => ({ id: 'dana-1', push: vi.fn() }));
vi.mock('next/navigation', () => ({
  usePathname: () => `/admin/orders/${nav.id}`,
  useRouter: () => ({ push: nav.push }),
  useParams: () => ({ id: nav.id }),
}));

import { AdminShell } from '@/components/admin/AdminShell';
import { anOrder, fakeAdminServer } from '@/components/admin/testing';
import type { AdminOrder } from '@/lib/admin/orders';
import OrderPage from './page';

const open = (order: Partial<AdminOrder> = {}, id = 'dana-1', older: string[] = []) => {
  nav.id = id;
  const server = fakeAdminServer([anOrder('dana-1', order)], { older });
  render(
    <AdminShell>
      <OrderPage />
    </AdminShell>
  );
  return server;
};
const contact = () => within(screen.getByRole('group', { name: 'יצירת קשר' }));
const button = (name: string | RegExp) => screen.findByRole('button', { name });

beforeEach(() => {
  nav.push.mockClear();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the order page', () => {
  it('shows who, where, how to reach them and what they ordered', async () => {
    open({ shipping_cost: '20.00', total: '109.00' });
    expect(await screen.findByRole('heading', { level: 1, name: 'דנה כהן' })).toBeTruthy();
    expect(screen.getByText('שולמה, מחכה לשליחה')).toBeTruthy();
    expect(screen.getByText('רחוב הדוגמה 1, רמת גן')).toBeTruthy();
    expect(screen.getByText('משלוח עד הבית, 20 ₪')).toBeTruthy();
    expect(screen.getByText('050-000-0034')).toBeTruthy();
    expect(screen.getByText('DANA-1')).toBeTruthy();
    expect(screen.getByText('בינה מלאכותית לילדים')).toBeTruthy();
    expect(contact().getByRole('link', { name: 'שיחה' }).getAttribute('href')).toBe('tel:0500000034');
    expect(contact().getByRole('link', { name: 'וואטסאפ' }).getAttribute('href')).toBe('https://wa.me/972500000034');
    expect(contact().getByRole('link', { name: 'מייל' }).getAttribute('href')).toBe('mailto:dana-1@example.com');
  });

  it('shows how the total came about', async () => {
    open({ bundle_name: 'חבילת מומחים', bundle_discount: '30', coupon_code: 'CLUB10', coupon_discount: '9', shipping_cost: '20', total: 70 });
    const bill = within(await screen.findByRole('region', { name: 'מה הוזמן' }));
    const amounts = bill.getAllByRole('definition').map((value) => value.textContent);
    expect(bill.getAllByRole('term').map((name) => name.textContent)).toEqual(['חבילת מומחים', 'קופון CLUB10', 'משלוח', 'סך הכול']);
    expect(amounts).toEqual(['-30 ₪', '-9 ₪', '20 ₪', '70 ₪']);
  });

  it('marks as sent and takes it back', async () => {
    const server = open();
    fireEvent.click(await button('לסמן כנשלחה'));
    expect(await screen.findByText('נשלחה היום')).toBeTruthy();
    expect(server.changes()[0].body).toEqual({ orderIds: ['dana-1'], status: 'SHIPPED', from: 'PAID' });

    fireEvent.click(await button('להחזיר לשליחה'));
    expect(await screen.findByText('שולמה, מחכה לשליחה')).toBeTruthy();
    expect(server.orders[0].status).toBe('PAID');
  });

  it('offers every other state', async () => {
    const server = open({ status: 'PENDING' });
    fireEvent.click(await button(/לשנות למצב אחר/));
    for (const name of ['נשלחה', 'נמסרה', 'בוטלה']) expect(screen.getByRole('button', { name })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'שולמה, מחכה לשליחה' }));
    await waitFor(() => expect(server.orders[0].status).toBe('PAID'));
    expect(await button('לסמן כנשלחה')).toBeTruthy();
  });

  it('says when a change did not work and keeps the state', async () => {
    const server = open();
    server.failNext = { path: '/api/orders', method: 'PATCH', status: 500 };
    fireEvent.click(await button('לסמן כנשלחה'));
    expect((await screen.findByRole('alert')).textContent).toContain('השינוי לא נשמר');
    expect(screen.getByText('שולמה, מחכה לשליחה')).toBeTruthy();
  });

  it('shows where the order really stands when it moved in another tab', async () => {
    const server = open();
    await button('לסמן כנשלחה');
    server.orders = [{ ...server.orders[0], status: 'CANCELLED' }];
    fireEvent.click(await button('לסמן כנשלחה'));
    expect((await screen.findByRole('alert')).textContent).toContain('השתנתה בינתיים');
    expect(screen.getByText('בוטלה')).toBeTruthy();
    expect(server.orders[0].status).toBe('CANCELLED');
  });

  it('deletes only after a second step', async () => {
    const server = open();
    fireEvent.click(await button(/למחוק את ההזמנה/));
    expect(server.changes()).toHaveLength(0);
    fireEvent.click(await button('לא למחוק'));
    expect(screen.queryByRole('button', { name: 'למחוק לתמיד' })).toBeNull();

    fireEvent.click(await button(/למחוק את ההזמנה/));
    fireEvent.click(await button('למחוק לתמיד'));
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith('/admin'));
    expect(server.orders).toHaveLength(0);
    expect(screen.getByRole('heading', { name: 'ההזמנה נמחקה' })).toBeTruthy();
  });

  it('reads well for an old order with little on record', async () => {
    open({
      shipping_method: null,
      shipping_cost: null,
      phone: '03-1234567',
      email: '',
      items: [{ id: 'x', productId: 'gone', productName: 'ספר שירד מהאתר', quantity: 2, price: '40' }],
    });
    expect(await screen.findByText('בלי דרך משלוח')).toBeTruthy();
    expect(screen.getByText('ספר שירד מהאתר')).toBeTruthy();
    expect(screen.getByText('2 עותקים')).toBeTruthy();
    expect(contact().queryByRole('link', { name: 'וואטסאפ' })).toBeNull();
    expect(contact().queryByRole('link', { name: 'מייל' })).toBeNull();
  });

  it('explains an address that leads to no order', async () => {
    open({}, 'nobody');
    expect(await screen.findByRole('heading', { name: 'ההזמנה לא נמצאה' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'להזמנות' }).getAttribute('href')).toBe('/admin');
  });

  it('opens an older order that the first load leaves out', async () => {
    open({ status: 'SHIPPED', shipped_at: '2026-01-06T09:00:00.000Z' }, 'dana-1', ['dana-1']);
    expect(await screen.findByRole('heading', { level: 1, name: 'דנה כהן' })).toBeTruthy();
    expect(screen.queryByText('ההזמנה לא נמצאה')).toBeNull();
  });

  it('deletes an older order', async () => {
    const server = open({ status: 'CANCELLED' }, 'dana-1', ['dana-1']);
    fireEvent.click(await button(/למחוק את ההזמנה/));
    fireEvent.click(await button('למחוק לתמיד'));
    await waitFor(() => expect(server.orders).toEqual([]));
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith('/admin'));
  });

  it('follows an older order that changed in another tab', async () => {
    const server = open({ status: 'SHIPPED', shipped_at: '2026-01-06T09:00:00.000Z' }, 'dana-1', ['dana-1']);
    await button(/להחזיר/);
    server.orders = server.orders.map((order) => ({ ...order, status: 'CANCELLED', shipped_at: null }));
    const later = Date.now() + 2 * 60_000;
    vi.spyOn(Date, 'now').mockReturnValue(later);
    document.dispatchEvent(new Event('visibilitychange'));
    await waitFor(() => expect(screen.queryByRole('button', { name: /להחזיר/ })).toBeNull());
    expect(screen.getByRole('heading', { level: 1, name: 'דנה כהן' })).toBeTruthy();
    expect(server.olderLoads).toBe(2);

    // Nothing changed since, so coming back again does not load them again.
    vi.spyOn(Date, 'now').mockReturnValue(later + 2 * 60_000);
    const loads = () => server.calls.filter(({ method, path }) => method === 'GET' && path === '/api/orders').length;
    const before = loads();
    document.dispatchEvent(new Event('visibilitychange'));
    await waitFor(() => expect(loads()).toBe(before + 1));
    await new Promise((done) => setTimeout(done, 20));
    expect(server.olderLoads).toBe(2);
  });

  it('says so when an older order changed and could not be read again', async () => {
    const server = open({ status: 'SHIPPED', shipped_at: '2026-01-06T09:00:00.000Z' }, 'dana-1', ['dana-1']);
    await button(/להחזיר/);
    server.orders = server.orders.map((order) => ({ ...order, status: 'CANCELLED', shipped_at: null }));
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 2 * 60_000);
    server.failOlder = true;
    document.dispatchEvent(new Event('visibilitychange'));
    expect((await screen.findByRole('alert')).textContent).toContain('ההזמנות הישנות לא נטענו');
    server.failOlder = false;
    fireEvent.click(await button('לנסות שוב'));
    expect(await screen.findByRole('heading', { level: 1, name: 'דנה כהן' })).toBeTruthy();
  });

  it('puts an older order back in the queue', async () => {
    const server = open({ status: 'SHIPPED', shipped_at: '2026-01-06T09:00:00.000Z' }, 'dana-1', ['dana-1']);
    await screen.findByRole('heading', { level: 1, name: 'דנה כהן' });
    fireEvent.click(await button(/להחזיר/));
    await waitFor(() => expect(server.orders[0].status).toBe('PAID'));
    expect(await screen.findByText('שולמה, מחכה לשליחה')).toBeTruthy();
  });
});
