'use client';

import { useEffect, useRef } from 'react';
import { listEcommerce } from '@/lib/tracking/ga4';
import { pushEcommerce } from '@/lib/tracking/data-layer';

interface Props {
  listId: string;
  listName: string;
  productIds: string[];
}

// view_item_list for a group of products, once per distinct list shown.
export function TrackItemList({ listId, listName, productIds }: Props) {
  const key = `${listId}:${productIds.join(',')}`;
  const sent = useRef<string | null>(null);

  useEffect(() => {
    if (sent.current === key) return;
    sent.current = key;
    pushEcommerce('view_item_list', listEcommerce(listId, listName, productIds, Date.now()));
    // `key` stands for listId and productIds together.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return null;
}
