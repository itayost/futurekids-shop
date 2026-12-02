import { Suspense } from 'react';
import { BundleChooser } from '@/components/shop/BundleChooser';
import { TopicSamples } from '@/components/shop/TopicSamples';

export default function BundlePage() {
  return (
    <div className="bg-gradient-to-br from-amber-50 via-pink-50/50 to-sky-50/50">
      <Suspense fallback={<div className="min-h-[70vh] py-20 text-center">טוען...</div>}>
        <BundleChooser />
      </Suspense>
      <TopicSamples />
    </div>
  );
}
