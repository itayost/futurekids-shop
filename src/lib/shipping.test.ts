import { describe, expect, it } from 'vitest';
import { FREE_SHIPPING_FROM, SHIPPING_COSTS, freeShippingProgress, isShippingMethod, shippingCostFor } from './shipping';

describe('shippingCostFor', () => {
  it('charges for a pickup point below ₪120', () => {
    expect(shippingCostFor('pickup-point', 105)).toBe(SHIPPING_COSTS['pickup-point']);
    expect(shippingCostFor('pickup-point', 119)).toBe(SHIPPING_COSTS['pickup-point']);
  });

  it('ships to a pickup point free from ₪120', () => {
    expect(shippingCostFor('pickup-point', 120)).toBe(0);
    expect(shippingCostFor('pickup-point', 135)).toBe(0);
  });

  it('charges for home delivery below ₪300, even when a pickup point would be free', () => {
    expect(shippingCostFor('delivery', 135)).toBe(SHIPPING_COSTS.delivery);
    expect(shippingCostFor('delivery', 299)).toBe(SHIPPING_COSTS.delivery);
  });

  it('delivers home free from ₪300, and the pickup point stays free too', () => {
    expect(shippingCostFor('delivery', 300)).toBe(0);
    expect(shippingCostFor('pickup-point', 300)).toBe(0);
  });

  it('keeps the thresholds the announcement bar promises', () => {
    expect(FREE_SHIPPING_FROM).toEqual({ 'pickup-point': 120, delivery: 300 });
  });
});

describe('isShippingMethod', () => {
  it('accepts the two methods and nothing else', () => {
    expect(isShippingMethod('pickup-point')).toBe(true);
    expect(isShippingMethod('delivery')).toBe(true);
    expect(isShippingMethod('express')).toBe(false);
    expect(isShippingMethod(null)).toBe(false);
  });
});

// What the cart shows: how far the products total is from each free shipping
// threshold, pickup point first.
describe('freeShippingProgress', () => {
  const at = (total: number) => freeShippingProgress(total);

  it('lists the pickup point first, then home delivery', () =>
    expect(at(50).map((step) => step.method)).toEqual(['pickup-point', 'delivery']));

  it('says how much is left to each threshold below ₪120', () => {
    const [pickup, delivery] = at(63);
    expect(pickup).toMatchObject({ threshold: 120, remaining: 57, reached: false });
    expect(delivery).toMatchObject({ threshold: 300, remaining: 237, reached: false });
  });

  it('marks the pickup point free from exactly ₪120', () => {
    const [pickup, delivery] = at(120);
    expect(pickup).toMatchObject({ remaining: 0, reached: true, progress: 1 });
    expect(delivery).toMatchObject({ remaining: 180, reached: false });
  });

  it('marks both free from ₪300', () => {
    for (const step of at(300)) expect(step).toMatchObject({ remaining: 0, reached: true, progress: 1 });
  });

  it('caps progress at 1 past a threshold', () =>
    expect(at(450).map((step) => step.progress)).toEqual([1, 1]));

  it('reports progress as the share of each threshold', () => {
    const [pickup, delivery] = at(90);
    expect(pickup.progress).toBeCloseTo(0.75);
    expect(delivery.progress).toBeCloseTo(0.3);
  });

  it('agrees with what checkout charges, at and around each threshold', () => {
    for (const total of [0, 119, 120, 121, 299, 300, 301]) {
      for (const step of at(total)) {
        expect(step.reached).toBe(shippingCostFor(step.method, total) === 0);
      }
    }
  });

  it('treats an empty or invalid total as nothing yet', () => {
    for (const total of [0, -5, Number.NaN]) {
      const [pickup] = at(total);
      expect(pickup).toMatchObject({ remaining: 120, reached: false, progress: 0 });
    }
  });
});
