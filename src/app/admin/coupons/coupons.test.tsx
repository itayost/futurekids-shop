// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', async () => (await import('@/components/admin/testing-nav')).navigation);

import { AdminShell } from '@/components/admin/AdminShell';
import { aCoupon, fakeAdminServer } from '@/components/admin/testing';
import { nav, usePath } from '@/components/admin/testing-nav';
import type { Coupon } from '@/lib/coupons';
import CouponsLayout from './layout';
import NewCouponPage from './new/page';
import CouponsPage from './page';
import CouponPage from './[id]/page';
import EditCouponPage from './[id]/edit/page';

function Screens() {
  const path = usePath();
  if (path === '/admin/coupons') return <CouponsPage />;
  if (path === '/admin/coupons/new') return <NewCouponPage />;
  return path.endsWith('/edit') ? <EditCouponPage /> : <CouponPage />;
}

const open = (coupons: Coupon[], path = '/admin/coupons') => {
  const server = fakeAdminServer([], { coupons });
  nav.go(path);
  render(
    <AdminShell>
      <CouponsLayout>
        <Screens />
      </CouponsLayout>
    </AdminShell>
  );
  return server;
};

const club = aCoupon('CLUB10', { used_count: 12 });
const welcome = aCoupon('WELCOME', {
  discount_type: 'fixed',
  discount_value: 20,
  min_subtotal: 150,
  max_uses: 100,
  used_count: 31,
  expires_at: '2099-12-31T00:00:00.000Z',
});
const summer = aCoupon('SUMMER15', { discount_value: 15, used_count: 48, expires_at: '2020-08-31T00:00:00.000Z' });
const ALL = [club, welcome, summer];

const rows = () => within(screen.getByRole('list', { name: 'קופונים' })).getAllByRole('listitem');
const theSwitch = (code: string) => screen.findByRole('switch', { name: `הקופון ${code}` });
const type = (label: RegExp | string, text: string) => fireEvent.change(screen.getByLabelText(label), { target: { value: text } });
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const describedBy = (label: RegExp | string) =>
  document.getElementById(screen.getByLabelText(label).getAttribute('aria-describedby') ?? '')?.textContent;

beforeEach(() => vi.spyOn(console, 'error').mockImplementation(() => {}));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('the coupons list', () => {
  it('says what each coupon gives, how much it was used and whether it works', async () => {
    open(ALL);
    await theSwitch('CLUB10');
    const [first, second, third] = rows();
    expect(first.textContent).toContain('10% הנחה');
    expect(first.textContent).toContain('נוצל 12 פעמים');
    expect(second.textContent).toContain('20 ₪ הנחה, מעל 150 ₪');
    expect(second.textContent).toContain('נוצל 31 מתוך 100, עד 31.12.2099 כולל');
    expect(third.textContent).toContain('הסתיים');
    expect(within(third).queryByRole('switch')).toBeNull();
    expect(within(second).getByRole('link').getAttribute('href')).toBe('/admin/coupons/welcome');
    expect(screen.getByRole('link', { name: 'קופון חדש' }).getAttribute('href')).toBe('/admin/coupons/new');
  });

  it('turns a coupon off and on again', async () => {
    const server = open(ALL);
    const button = await theSwitch('CLUB10');
    expect(button.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(button);
    await waitFor(() => expect(button.getAttribute('aria-checked')).toBe('false'));
    expect(server.coupons[0].active).toBe(false);
    fireEvent.click(button);
    await waitFor(() => expect(button.getAttribute('aria-checked')).toBe('true'));
  });

  it('says so when the switch did not go through, and shows where it stands', async () => {
    const server = open(ALL);
    const button = await theSwitch('CLUB10');
    server.failNext = { path: '/api/coupons', method: 'PATCH', status: 500 };
    fireEvent.click(button);
    expect((await screen.findByRole('alert')).textContent).toContain('השינוי לא נשמר');
    expect(button.getAttribute('aria-checked')).toBe('true');
  });

  it('drops a coupon that was deleted elsewhere', async () => {
    const server = open(ALL);
    const button = await theSwitch('CLUB10');
    server.coupons = [welcome];
    fireEvent.click(button);
    await waitFor(() => expect(rows()).toHaveLength(1));
  });

  it('says that no coupon works while the site is on sale', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-14T10:00:00Z') });
    open(ALL);
    await theSwitch('CLUB10');
    expect(screen.getByText(/בזמן מבצע אף קופון לא עובד/)).toBeTruthy();
    cleanup();

    vi.setSystemTime(new Date('2026-11-28T10:00:00Z'));
    open(ALL);
    await theSwitch('CLUB10');
    expect(screen.queryByText(/בזמן מבצע אף קופון לא עובד/)).toBeNull();
  });

  it('says when there are none yet', async () => {
    open([]);
    expect(await screen.findByText('אין עדיין קופונים.')).toBeTruthy();
  });
});

describe('a new coupon', () => {
  it('shows what customers will get, and is created', async () => {
    const server = open(ALL, '/admin/coupons/new');
    await screen.findByRole('heading', { level: 1, name: 'קופון חדש' });
    expect(screen.getByRole('status', { name: 'מה הלקוחות יקבלו' }).textContent).toContain('ממלאים קוד והנחה');

    type('הקוד שהלקוחות מקלידים', 'gift10');
    type('כמה אחוזים', '10');
    type('רק מעל סכום של', '150');
    type('עד תאריך', '2099-12-31');
    expect(screen.getByRole('status', { name: 'מה הלקוחות יקבלו' }).textContent).toContain(
      '10% הנחה עם הקוד GIFT10, בהזמנה מעל 150 ₪, עד 31.12.2099 כולל.'
    );

    press('ליצור את הקופון');
    expect(await screen.findByText('הקופון GIFT10 נוצר ופועל')).toBeTruthy();
    expect(server.changes()[0].body).toEqual({
      code: 'GIFT10',
      discount_type: 'percent',
      discount_value: 10,
      min_subtotal: 150,
      max_uses: null,
      expires_at: '2099-12-31',
    });
    expect(nav.path()).toBe('/admin/coupons');
    expect(rows()[0].textContent).toContain('GIFT10');
  });

  it('can be an amount in shekels', async () => {
    open(ALL, '/admin/coupons/new');
    fireEvent.click(await screen.findByRole('radio', { name: 'סכום בשקלים' }));
    type('הקוד שהלקוחות מקלידים', 'TEN');
    type('כמה שקלים', '10');
    expect(screen.getByRole('status', { name: 'מה הלקוחות יקבלו' }).textContent).toContain('10 ₪ הנחה עם הקוד TEN.');
  });

  it('shows each mistake at its field, and goes to the first one', async () => {
    const server = open(ALL, '/admin/coupons/new');
    await screen.findByRole('heading', { level: 1, name: 'קופון חדש' });
    expect(describedBy('הקוד שהלקוחות מקלידים')).toBe('באנגלית ובמספרים, בלי רווחים');
    type('הקוד שהלקוחות מקלידים', 'חנוכה 10');
    type('כמה אחוזים', '120');
    type('עד תאריך', '2020-01-01');
    press('ליצור את הקופון');

    expect(describedBy('הקוד שהלקוחות מקלידים')).toContain('רק אותיות באנגלית');
    expect(describedBy('כמה אחוזים')).toContain('עד 100');
    expect(describedBy('עד תאריך')).toBe('התאריך הזה כבר עבר');
    expect(document.activeElement).toBe(screen.getByLabelText('הקוד שהלקוחות מקלידים'));
    expect(server.changes()).toEqual([]);

    type('כמה אחוזים', '12');
    expect(screen.getByLabelText('כמה אחוזים').getAttribute('aria-invalid')).toBeNull();
  });

  it('says when the code is taken, and when saving failed', async () => {
    const server = open(ALL, '/admin/coupons/new');
    await screen.findByRole('heading', { level: 1, name: 'קופון חדש' });
    type('הקוד שהלקוחות מקלידים', 'club10');
    type('כמה אחוזים', '10');
    press('ליצור את הקופון');
    await waitFor(() => expect(describedBy('הקוד שהלקוחות מקלידים')).toBe('כבר יש קופון עם הקוד הזה'));

    type('הקוד שהלקוחות מקלידים', 'club11');
    expect(describedBy('הקוד שהלקוחות מקלידים')).toBe('באנגלית ובמספרים, בלי רווחים');
    server.failNext = { path: '/api/coupons', method: 'POST', status: 500 };
    press('ליצור את הקופון');
    expect((await screen.findByRole('alert')).textContent).toContain('הקופון לא נשמר');
    expect(nav.path()).toBe('/admin/coupons/new');
  });
});

describe('one coupon', () => {
  it('shows its terms and its switch', async () => {
    open(ALL, '/admin/coupons/welcome');
    expect(await screen.findByRole('heading', { level: 1, name: 'WELCOME' })).toBeTruthy();
    expect(screen.getByText('הקופון פועל')).toBeTruthy();
    expect(screen.getAllByRole('definition').map((value) => value.textContent)).toEqual([
      '20 ₪',
      'בהזמנה מעל 150 ₪',
      '31 פעמים מתוך 100',
      '31.12.2099, כולל',
    ]);
    fireEvent.click(await theSwitch('WELCOME'));
    expect(await screen.findByText('הקופון כבוי')).toBeTruthy();
  });

  it('says why it is over, and what brings it back', async () => {
    open([summer, { ...welcome, used_count: 100 }], '/admin/coupons/summer15');
    expect(await screen.findByText('הקופון הסתיים')).toBeTruthy();
    expect(screen.getByText(/היום האחרון שלו עבר/)).toBeTruthy();
    expect(screen.queryByRole('switch')).toBeNull();
    act(() => nav.go('/admin/coupons/welcome'));
    expect(screen.getByText(/כל השימושים נוצלו/)).toBeTruthy();
  });

  it('warns about the coupon every new member is promised', async () => {
    open(ALL, '/admin/coupons/club10');
    expect(await screen.findByText(/מובטח לכל המצטרפים למועדון/)).toBeTruthy();
    act(() => nav.go('/admin/coupons/welcome'));
    expect(screen.queryByText(/מובטח לכל המצטרפים למועדון/)).toBeNull();
  });

  it('is edited, without changing its code', async () => {
    const server = open(ALL, '/admin/coupons/summer15/edit');
    await screen.findByRole('heading', { level: 1, name: 'עריכת SUMMER15' });
    expect(screen.queryByLabelText('הקוד שהלקוחות מקלידים')).toBeNull();
    expect((screen.getByLabelText('כמה אחוזים') as HTMLInputElement).value).toBe('15');
    expect((screen.getByLabelText('עד תאריך') as HTMLInputElement).value).toBe('2020-08-31');

    // A last day that passed may stay as it is.
    type('כמה אחוזים', '20');
    press('לשמור');
    expect(await screen.findByText('הקופון SUMMER15 עודכן')).toBeTruthy();
    expect(server.changes()).toEqual([
      {
        method: 'PUT',
        path: '/api/coupons',
        body: { id: 'summer15', discount_type: 'percent', discount_value: 20, min_subtotal: null, max_uses: null, expires_at: '2020-08-31' },
      },
    ]);
    expect(nav.path()).toBe('/admin/coupons');
  });

  // The form that was here before took any code.
  it('can be edited when its code is one that is not allowed today', async () => {
    const server = open([aCoupon('חנוכה 10', { id: 'old' })], '/admin/coupons/old/edit');
    await screen.findByRole('button', { name: 'לשמור' });
    type('כמה אחוזים', '15');
    expect(screen.getByRole('status', { name: 'מה הלקוחות יקבלו' }).textContent).toContain('15% הנחה עם הקוד חנוכה 10.');
    press('לשמור');
    await waitFor(() => expect(nav.path()).toBe('/admin/coupons'));
    expect(server.coupons[0].discount_value).toBe(15);
  });

  it('says it is gone when it was deleted elsewhere while being edited', async () => {
    const server = open(ALL, '/admin/coupons/welcome/edit');
    await screen.findByRole('button', { name: 'לשמור' });
    server.coupons = [club];
    press('לשמור');
    expect(await screen.findByRole('heading', { level: 1, name: 'לא מצאנו את הקופון הזה' })).toBeTruthy();
  });

  it('is deleted after a second step', async () => {
    const server = open(ALL, '/admin/coupons/welcome');
    fireEvent.click(await screen.findByRole('button', { name: /למחוק את הקופון/ }));
    expect(screen.getByRole('heading', { name: 'למחוק את WELCOME?' })).toBeTruthy();
    press('לא למחוק');
    expect(server.changes()).toEqual([]);

    press(/למחוק את הקופון/);
    press('למחוק לתמיד');
    expect(await screen.findByText('הקופון WELCOME נמחק')).toBeTruthy();
    expect(server.coupons.map(({ code }) => code)).toEqual(['CLUB10', 'SUMMER15']);
    expect(nav.path()).toBe('/admin/coupons');
  });

  it('says when there is no such coupon', async () => {
    open(ALL, '/admin/coupons/gone');
    expect(await screen.findByRole('heading', { level: 1, name: 'לא מצאנו את הקופון הזה' })).toBeTruthy();
  });
});
