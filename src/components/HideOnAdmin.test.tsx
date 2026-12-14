// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

const nav = vi.hoisted(() => ({ path: '/' }));
vi.mock('next/navigation', () => ({ usePathname: () => nav.path }));

import HideOnAdmin from './HideOnAdmin';

afterEach(cleanup);

it.each([
  ['/', true],
  ['/products/ai', true],
  ['/administration', true],
  ['/admin', false],
  ['/admin/orders/1', false],
])('on %s shows the shop parts: %s', (path, shown) => {
  nav.path = path;
  render(<HideOnAdmin>סל</HideOnAdmin>);
  expect(screen.queryByText('סל') !== null).toBe(shown);
});
