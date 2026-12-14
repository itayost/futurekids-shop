'use client';

import { LoadNotice } from '../LoadNotice';
import { useOrders } from './OrdersProvider';

export function LoadState() {
  const { orders, loadFailed, reload } = useOrders();
  return <LoadNotice what="ההזמנות" isLoaded={orders !== null} failed={loadFailed} onRetry={reload} />;
}
