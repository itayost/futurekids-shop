import { bundles } from './products';

// The researchers bundle, the one most buyers take.
export const DEFAULT_BUNDLE_INDEX = 1;

// Which bundle /bundle opens on, from its `selected` parameter.
export function bundleIndexFrom(param: string | null): number {
  const index = param === null || param === '' ? NaN : Number(param);
  return Number.isInteger(index) && index >= 0 && index < bundles.length ? index : DEFAULT_BUNDLE_INDEX;
}
