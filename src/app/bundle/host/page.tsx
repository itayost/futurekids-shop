import type { Metadata } from 'next';
import { HostBundle } from '@/components/shop/HostBundle';
import { hostBundle } from '@/lib/products';

const DESCRIPTION =
  'מארז לעבודה בקבוצה בבית ספר או במסגרת בית מארח: שלושת ספרי KidCode עם ארבע חוברות פעילות לכל נושא, או נושא אחד עם ארבע חוברות.';

export const metadata: Metadata = {
  title: `${hostBundle.name} | KidCode`,
  description: DESCRIPTION,
  alternates: { canonical: '/bundle/host' },
};

export default function HostBundlePage() {
  return (
    <div className="bg-gradient-to-br from-amber-50 via-pink-50/50 to-sky-50/50">
      <HostBundle />
    </div>
  );
}
