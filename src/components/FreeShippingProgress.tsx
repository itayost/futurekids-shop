import { Check, MapPin, Truck } from 'lucide-react';
import { freeShippingProgress, type ShippingMethod } from '@/lib/shipping';

const LABELS: Record<ShippingMethod, string> = {
  'pickup-point': 'לנקודת חלוקה',
  delivery: 'עד הבית',
};

const ICONS: Record<ShippingMethod, typeof Truck> = {
  'pickup-point': MapPin,
  delivery: Truck,
};

// In the cart, above the totals: how much more each free shipping offer needs,
// so it is plain that one more book or workbook is worth adding. Counts the
// products total after the bundle and sale discounts, as checkout does.
export function FreeShippingProgress({ productsTotal }: { productsTotal: number }) {
  const steps = freeShippingProgress(productsTotal);

  return (
    <ul aria-label="משלוח חינם" className="mb-4 space-y-2.5 rounded-xl border-2 border-[#545454] bg-white p-3">
      {steps.map((step) => {
        const Icon = ICONS[step.method];
        return (
          <li key={step.method}>
            <p className="flex items-center gap-2 text-sm">
              <Icon size={16} className="flex-shrink-0 text-[#545454]" aria-hidden="true" />
              {step.reached ? (
                <span className="flex items-center gap-1 font-black text-emerald-700">
                  משלוח חינם {LABELS[step.method]}
                  <Check size={16} strokeWidth={3} aria-hidden="true" />
                </span>
              ) : (
                <span className="text-gray-700">
                  עוד <b className="font-black text-pink-600">₪{step.remaining}</b> למשלוח חינם{' '}
                  {LABELS[step.method]}
                </span>
              )}
            </p>
            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-gray-200" aria-hidden="true">
              <div
                className={`h-full origin-right rounded-full transition-transform duration-300 motion-reduce:transition-none ${
                  step.reached ? 'bg-emerald-500' : 'bg-pink-500'
                }`}
                style={{ transform: `scaleX(${step.progress})` }}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}
