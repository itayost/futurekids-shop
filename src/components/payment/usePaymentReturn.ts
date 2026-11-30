'use client';

import { useEffect, useState } from 'react';
import { readPaymentReturnCookie } from '@/lib/payment-return';

// What the buyer came back from iCount with (order id, iCount references, an
// error message), read from the cookie src/proxy.ts sets; the URL itself is
// already clean. Null until read, on the first render after mount.
export function usePaymentReturn(): URLSearchParams | null {
  const [params, setParams] = useState<URLSearchParams | null>(null);

  useEffect(() => {
    // The cookie only exists in the browser, so it is read after mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setParams(readPaymentReturnCookie(document.cookie));
  }, []);

  return params;
}
