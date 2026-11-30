'use client';

import { useEffect, useRef } from 'react';
import { cartEcommerce, lineFor } from '@/lib/tracking/ga4';
import { pushEcommerce } from '@/lib/tracking/data-layer';

// view_item for a product page, once per product shown.
export function TrackViewItem({ productId }: { productId: string }) {
  const sent = useRef<string | null>(null);

  useEffect(() => {
    if (sent.current === productId) return;
    sent.current = productId;
    pushEcommerce('view_item', cartEcommerce([lineFor(productId, 1, Date.now())]));
  }, [productId]);

  return null;
}
