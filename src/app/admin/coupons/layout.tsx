import { CouponsProvider } from '@/components/admin/coupons/CouponsProvider';

export default function CouponsLayout({ children }: { children: React.ReactNode }) {
  return <CouponsProvider>{children}</CouponsProvider>;
}
