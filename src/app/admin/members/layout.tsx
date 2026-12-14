import { ClubProvider } from '@/components/admin/club/ClubProvider';

export default function ClubLayout({ children }: { children: React.ReactNode }) {
  return <ClubProvider>{children}</ClubProvider>;
}
