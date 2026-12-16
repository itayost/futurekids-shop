// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const nav = vi.hoisted(() => ({ path: '/admin' }));
vi.mock('next/navigation', () => ({ usePathname: () => nav.path, useRouter: () => ({ push: vi.fn() }) }));

import { AdminShell } from './AdminShell';
import { anOrder, fakeAdminServer } from './testing';

const open = (path = '/admin') => {
  nav.path = path;
  render(
    <AdminShell>
      <p>תוכן העמוד</p>
    </AdminShell>
  );
};
const signIn = (password: string) => {
  fireEvent.change(screen.getByLabelText('סיסמה'), { target: { value: password } });
  fireEvent.click(screen.getByRole('button', { name: 'כניסה' }));
};

beforeEach(() => vi.spyOn(console, 'error').mockImplementation(() => {}));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('signing in', () => {
  it('asks for the password on every admin page before loading any order', async () => {
    const server = fakeAdminServer();
    server.signedIn = false;
    open('/admin/coupons');
    expect(await screen.findByLabelText('סיסמה')).toBeTruthy();
    expect(screen.queryByText('תוכן העמוד')).toBeNull();
    expect(server.calls.some((call) => call.path === '/api/orders')).toBe(false);

    signIn('right');
    expect(await screen.findByText('תוכן העמוד')).toBeTruthy();
  });

  it('tells a wrong password from too many tries', async () => {
    const server = fakeAdminServer();
    server.signedIn = false;
    open();
    await screen.findByLabelText('סיסמה');

    signIn('wrong');
    expect((await screen.findByRole('alert')).textContent).toContain('הסיסמה לא נכונה');

    server.failNext = { path: '/api/admin/auth', method: 'POST', status: 429 };
    signIn('wrong');
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('יותר מדי ניסיונות'));
  });

  it('comes back to the login when the session has ended', async () => {
    const server = fakeAdminServer();
    server.failNext = { path: '/api/orders', method: 'GET', status: 401 };
    open();
    expect(await screen.findByLabelText('סיסמה')).toBeTruthy();
  });
});

describe('signing out', () => {
  it('returns to the login', async () => {
    fakeAdminServer();
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'יציאה' }));
    expect(await screen.findByLabelText('סיסמה')).toBeTruthy();
  });

  it('says so when it did not work, instead of pretending', async () => {
    const server = fakeAdminServer();
    open();
    server.failNext = { path: '/api/admin/auth', method: 'DELETE', status: 500 };
    fireEvent.click(await screen.findByRole('button', { name: 'יציאה' }));
    expect((await screen.findByRole('alert')).textContent).toContain('היציאה לא הצליחה');
    expect(screen.getByText('תוכן העמוד')).toBeTruthy();
  });
});

describe('the menu', () => {
  it('leads to the five areas and marks the open one', async () => {
    fakeAdminServer();
    open('/admin/coupons');
    const [menu] = await screen.findAllByRole('navigation', { name: 'ניהול' });
    const links = within(menu).getAllByRole('link');
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/admin', '/admin/members', '/admin/coupons', '/admin/whatsapp', '/admin/emails']);
    expect(links.filter((link) => link.getAttribute('aria-current')).map((link) => link.textContent)).toEqual(['קופונים']);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('קופונים');
  });

  it('shows how many orders wait to be sent', async () => {
    fakeAdminServer([anOrder('a'), anOrder('b'), anOrder('c', { status: 'SHIPPED' })]);
    open();
    const [menu] = await screen.findAllByRole('navigation', { name: 'ניהול' });
    await waitFor(() => expect(within(menu).getByText('2 הזמנות לשליחה')).toBeTruthy());
  });

  it('leaves a focused screen with the computer menu only', async () => {
    fakeAdminServer();
    open('/admin/ship');
    const menus = await screen.findAllByRole('navigation', { name: 'ניהול' });
    expect(menus).toHaveLength(1);
    expect(within(menus[0]).getByRole('link', { name: /הזמנות/ }).getAttribute('aria-current')).toBe('page');
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
  });
});
