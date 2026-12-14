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

const ID = 3;
export const navigation = {
  usePathname: usePath,
  useRouter: () => ({ push: nav.go }),
  // The admin pages about one thing are /admin/<area>/<id>.
  useParams: () => ({ id: usePath().split('/')[ID] }),
};
