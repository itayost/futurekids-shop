'use client';

import { useRouter } from 'next/navigation';
import { useCart } from '@/components/CartProvider';
import { testProduct } from '@/lib/products';

// Leaves the test product alone in the cart, so the order ships nothing and is
// charged its price exactly, then goes to checkout.
export default function TestPurchaseButton() {
  const router = useRouter();
  const { clearCart, addItem } = useCart();

  const startTest = () => {
    clearCart();
    addItem(testProduct);
    router.push('/checkout');
  };

  return (
    <button
      type="button"
      onClick={startTest}
      className="w-full bg-pink-500 text-white font-black text-lg py-4 rounded-xl border-4 border-[#545454] hard-shadow hover:bg-pink-600 active:translate-y-0.5 transition"
    >
      לקופה עם מוצר הבדיקה
    </button>
  );
}
