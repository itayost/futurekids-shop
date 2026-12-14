import { Suspense } from 'react';
import { ClubProvider } from '@/components/admin/club/ClubProvider';

export default function ClubLayout({ children }: { children: React.ReactNode }) {
  // The provider reads the address, which a page that is built ahead does not have.
  return (
    <Suspense>
      <ClubProvider>{children}</ClubProvider>
    </Suspense>
  );
}
