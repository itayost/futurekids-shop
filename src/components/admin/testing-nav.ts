import { useSyncExternalStore } from 'react';

// Test helper only: the address bar, so that a test can walk between screens.
// vi.mock('next/navigation', async () => (await import('@/components/admin/testing-nav')).navigation);

let path = '/admin';
const listeners = new Set<() => void>();

export const nav = {
  path: () => path,
  go: (next: string) => {
    path = next;
    listeners.forEach((listener) => listener());
  },
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const usePath = () => useSyncExternalStore(subscribe, nav.path);

// The admin pages about one thing are /admin/<area>/<id>, and about one
// message /admin/whatsapp/messages/<id>.
const idIn = (pathname: string) => pathname.replace('/whatsapp/messages/', '/messages/').split('/')[3];

const router = { push: nav.go, replace: nav.go };

export const navigation = {
  usePathname: () => usePath().split('?')[0],
  useRouter: () => router,
  useParams: () => ({ id: idIn(usePath().split('?')[0]) }),
  useSearchParams: () => new URLSearchParams(usePath().split('?')[1]),
};
