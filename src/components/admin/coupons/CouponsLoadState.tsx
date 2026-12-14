'use client';

import { LoadNotice } from '../LoadNotice';
import { useCoupons } from './CouponsProvider';

export function CouponsLoadState() {
  const { coupons, loadFailed, reload } = useCoupons();
  return <LoadNotice what="הקופונים" isLoaded={coupons !== null} failed={loadFailed} onRetry={reload} />;
}
