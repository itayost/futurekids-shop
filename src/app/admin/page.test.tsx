// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ usePathname: () => '/admin', useRouter: () => ({ push: vi.fn() }) }));

import { AdminShell } from '@/components/admin/AdminShell';
import { anOrder, fakeAdminServer } from '@/components/admin/testing';
import type { AdminOrder } from '@/lib/admin/orders';
import OrdersPage from './page';

const open = (orders: AdminOrder[], older: string[] = []) => {
  const server = fakeAdminServer(orders, { older });
  render(
    <AdminShell>
      <OrdersPage />
    </AdminShell>
  );
  return server;
};

const dana = anOrder('dana');
const yoav = anOrder('yoav', { first_name: 'יואב', last_name: 'לוי', phone: '0520000118', shipping_method: 'pickup-point', pickup_point_name: 'סופר הדוגמה' });
const unpaid = anOrder('unpaid', { first_name: 'עומר', last_name: 'פז', status: 'PENDING' });
const sent = anOrder('sent', { first_name: 'נועה', last_name: 'מזרחי', status: 'SHIPPED', shipped_at: '2026-12-13T09:00:00.000Z' });

// The phone list; the same orders are also in the computer table.
const names = () => within(screen.getByRole('list', { name: 'הזמנות' })).getAllByRole('link').map((link) => link.textContent);
const filter = (name: RegExp) => screen.getByRole('button', { name });

beforeEach(() => vi.spyOn(console, 'error').mockImplementation(() => {}));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the orders list', () => {
  it('opens on what waits to be sent and leads to the shipping steps', async () => {
    open([dana, yoav, unpaid, sent]);
    expect(await screen.findByRole('heading', { name: '2 הזמנות לשליחה' })).toBeTruthy();
    expect(screen.getByText('אחת עד הבית, אחת לנקודת חלוקה.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'להכין למשלוח' }).getAttribute('href')).toBe('/admin/ship');
    expect(names()).toHaveLength(2);
    expect(names()[0]).toContain('דנה כהן');
    expect(within(screen.getByRole('list', { name: 'הזמנות' })).getAllByRole('link')[0].getAttribute('href')).toBe('/admin/orders/dana');
  });

  it('filters by state, with the number of each', async () => {
    open([dana, yoav, unpaid, sent]);
    fireEvent.click(await screen.findByRole('button', { name: /נשלחו/ }));
    expect(filter(/נשלחו/).getAttribute('aria-pressed')).toBe('true');
    expect(filter(/נשלחו/).textContent).toContain('1');
    expect(names()).toHaveLength(1);
    expect(names()[0]).toContain('נשלחה');

    fireEvent.click(filter(/הכול/));
    expect(names()).toHaveLength(4);
  });

  it('opens on all orders when nothing waits', async () => {
    open([unpaid, sent]);
    expect(await screen.findByText('אין הזמנות שמחכות לשליחה')).toBeTruthy();
    expect(names()).toHaveLength(2);
  });

  it('searches every order and shows where each one stands', async () => {
    open([dana, yoav, sent]);
    fireEvent.change(await screen.findByLabelText('חיפוש בכל ההזמנות: שם, מייל או נייד'), { target: { value: 'נועה' } });
    expect(screen.getByText('נמצאה הזמנה אחת')).toBeTruthy();
    expect(names()[0]).toContain('נשלחה');

    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'אין כזה' } });
    expect(screen.getByText('לא מצאנו הזמנה כזאת')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'לנקות את החיפוש' }));
    expect(names()).toHaveLength(2);
  });

  it('shows 50 at a time', async () => {
    open(Array.from({ length: 60 }, (_, i) => anOrder(`o${i}`)));
    await screen.findByRole('heading', { name: '60 הזמנות לשליחה' });
    expect(names()).toHaveLength(50);
    fireEvent.click(screen.getByRole('button', { name: 'להציג עוד' }));
    expect(names()).toHaveLength(60);
    expect(screen.queryByRole('button', { name: 'להציג עוד' })).toBeNull();
  });

  it('marks one order as sent from the table, and takes it back', async () => {
    const server = open([dana, yoav]);
    fireEvent.click(await screen.findByRole('button', { name: 'לסמן את ההזמנה של דנה כהן כנשלחה' }));
    expect(await screen.findByText('ההזמנה של דנה כהן סומנה כנשלחה')).toBeTruthy();
    expect(server.orders.find((o) => o.id === 'dana')?.status).toBe('SHIPPED');
    expect(names()).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'לבטל' }));
    await waitFor(() => expect(names()).toHaveLength(2));
    expect(server.orders.find((o) => o.id === 'dana')?.status).toBe('PAID');
  });

  it('notices an order that came in while another was being marked', async () => {
    const server = open([dana]);
    await screen.findByRole('heading', { name: 'הזמנה אחת לשליחה' });
    server.orders = [yoav, ...server.orders];
    fireEvent.click(screen.getByRole('button', { name: 'לסמן את ההזמנה של דנה כהן כנשלחה' }));
    await waitFor(() => expect(names()).toHaveLength(1));
    await waitFor(() => expect(names()[0]).toContain('יואב לוי'));
    expect(screen.getByRole('heading', { name: 'הזמנה אחת לשליחה' })).toBeTruthy();
  });

  it('explains how to put back a single order after the last one was marked', async () => {
    open([dana]);
    fireEvent.click(await screen.findByRole('button', { name: 'לסמן את ההזמנה של דנה כהן כנשלחה' }));
    expect(await screen.findByText('סימון בטעות? נכנסים להזמנה ומחזירים רק אותה.')).toBeTruthy();
  });

  it('does not let a slow load bring back an older state', async () => {
    const server = open([dana, yoav]);
    await screen.findByRole('heading', { name: '2 הזמנות לשליחה' });
    const release = server.holdNextLoad();
    fireEvent.click(screen.getByRole('button', { name: 'לסמן את ההזמנה של דנה כהן כנשלחה' }));
    await waitFor(() => expect(names()).toHaveLength(1));
    fireEvent.click(screen.getByRole('button', { name: 'לסמן את ההזמנה של יואב לוי כנשלחה' }));
    expect(await screen.findByText('אין הזמנות שמחכות לשליחה')).toBeTruthy();
    release();
    await new Promise((done) => setTimeout(done, 20));
    expect(screen.getByText('אין הזמנות שמחכות לשליחה')).toBeTruthy();
  });

  it('drops a failed undo together with the notice it belongs to', async () => {
    const server = open([dana, yoav]);
    fireEvent.click(await screen.findByRole('button', { name: 'לסמן את ההזמנה של דנה כהן כנשלחה' }));
    server.failNext = { path: '/api/orders', method: 'PATCH', status: 500 };
    fireEvent.click(await screen.findByRole('button', { name: 'לבטל' }));
    expect((await screen.findByRole('alert')).textContent).toContain('הביטול לא הצליח');

    fireEvent.click(screen.getByRole('button', { name: 'לסמן את ההזמנה של יואב לוי כנשלחה' }));
    expect(await screen.findByText('ההזמנה של יואב לוי סומנה כנשלחה')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says when marking did not work and leaves the order waiting', async () => {
    const server = open([dana]);
    server.failNext = { path: '/api/orders', method: 'PATCH', status: 500 };
    fireEvent.click(await screen.findByRole('button', { name: 'לסמן את ההזמנה של דנה כהן כנשלחה' }));
    expect((await screen.findByRole('alert')).textContent).toContain('הסימון לא הצליח');
    expect(names()).toHaveLength(1);
  });

  it('offers another try when the orders did not load', async () => {
    const server = fakeAdminServer([dana]);
    server.failNext = { path: '/api/orders', method: 'GET', status: 500 };
    render(
      <AdminShell>
        <OrdersPage />
      </AdminShell>
    );
    expect((await screen.findByRole('alert')).textContent).toContain('ההזמנות לא נטענו');
    fireEvent.click(screen.getByRole('button', { name: 'לנסות שוב' }));
    expect(await screen.findByRole('heading', { name: 'הזמנה אחת לשליחה' })).toBeTruthy();
  });

  describe('with older orders that the first load leaves out', () => {
    const search = async (value: string) => fireEvent.change(await screen.findByRole('searchbox'), { target: { value } });

    it('counts them without loading them', async () => {
      const server = open([dana, sent, { ...sent, id: 'old' }], ['old']);
      await screen.findByRole('heading', { name: 'הזמנה אחת לשליחה' });
      expect(filter(/נשלחו/).textContent).toContain('2');
      expect(filter(/הכול/).textContent).toContain('3');
      expect(server.olderLoads).toBe(0);
    });

    it('finds them in a search, loading them once', async () => {
      const server = open([dana, sent], ['sent']);
      await search('נועה');
      expect(screen.queryByText('לא מצאנו הזמנה כזאת')).toBeNull();
      expect(await screen.findByText('נמצאה הזמנה אחת')).toBeTruthy();
      await search('אין כזה');
      expect(screen.getByText('לא מצאנו הזמנה כזאת')).toBeTruthy();
      await search('נועה מ');
      expect(server.olderLoads).toBe(1);
    });

    it('says when a search could not look in them, and tries again', async () => {
      const server = open([dana, sent], ['sent']);
      await screen.findByRole('heading', { name: 'הזמנה אחת לשליחה' });
      server.failNext = { path: '/api/orders', method: 'GET', status: 500 };
      await search('נועה');
      expect((await screen.findByRole('alert')).textContent).toContain('ההזמנות הישנות לא נטענו');
      expect(screen.queryByText('לא מצאנו הזמנה כזאת')).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'לנסות שוב' }));
      expect(await screen.findByText('נמצאה הזמנה אחת')).toBeTruthy();
    });

    it('loads them when the list runs past the recent ones', async () => {
      const recent = Array.from({ length: 55 }, (_, i) => ({ ...sent, id: `new${i}` }));
      const old = Array.from({ length: 10 }, (_, i) => ({ ...sent, id: `old${i}`, created_at: '2026-01-05T09:00:00.000Z', shipped_at: null }));
      const server = open([...recent, ...old], old.map(({ id }) => id));
      expect(await screen.findByText('אין הזמנות שמחכות לשליחה')).toBeTruthy();
      expect(names()).toHaveLength(50);
      expect(server.olderLoads).toBe(0);
      fireEvent.click(screen.getByRole('button', { name: 'להציג עוד' }));
      await waitFor(() => expect(names()).toHaveLength(65));
      expect(server.olderLoads).toBe(1);
      expect(screen.queryByRole('button', { name: 'להציג עוד' })).toBeNull();
    });
  });
});
