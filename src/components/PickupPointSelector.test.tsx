// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import PickupPointSelector from './PickupPointSelector';
import type { PickupPoint } from '@/types';

const point = {
  code: '1',
  name: 'חנות הדוגמה',
  city: 'עיר הדוגמה',
  street: 'הדוגמה',
  house: '1',
  latitude: '32.0',
  longitude: '34.8',
  remarks: '',
} as PickupPoint;

const NOTE = /המשלוח ינותב לנקודת האיסוף הקרובה ביותר האפשרית/;

const answer = (ok: boolean) =>
  vi.stubGlobal('fetch', vi.fn(async () => ({
    ok,
    status: ok ? 200 : 500,
    json: async () => ({ cities: [point.city], points: [point] }),
  })));

beforeEach(() => answer(true));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the note that a parcel may go to another pickup point', () => {
  it('shows before a point is picked', async () => {
    render(<PickupPointSelector selectedPoint={null} onSelect={() => {}} />);
    expect(await screen.findByText(NOTE)).toBeTruthy();
  });

  it('shows under the picked point', async () => {
    render(<PickupPointSelector selectedPoint={point} onSelect={() => {}} />);
    const note = await screen.findByText(NOTE);
    const picked = screen.getByText(point.name);
    expect(picked.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('is left out when pickup points are unavailable', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    answer(false);
    render(<PickupPointSelector selectedPoint={null} onSelect={() => {}} />);
    await screen.findByText('בחירת נקודת איסוף אינה זמינה כרגע');
    expect(screen.queryByText(NOTE)).toBeNull();
  });
});
