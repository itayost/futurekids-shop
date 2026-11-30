import type { Metadata } from 'next';
import Link from 'next/link';
import { isAdmin } from '@/lib/admin-auth';
import { testProduct } from '@/lib/products';
import TestPurchaseButton from './TestPurchaseButton';

// An internal page for testing a real ₪1 payment. Nothing links here and search
// engines are asked not to index it. Only a signed-in admin gets the button, and
// the checkout API refuses the test product to anyone else.
export const metadata: Metadata = {
  title: 'בדיקת תשלום',
  robots: {
    index: false,
    follow: false,
  },
};

export default async function TestPurchasePage() {
  const signedIn = await isAdmin();

  return (
    <div className="bg-amber-50 min-h-screen">
      <div className="container mx-auto px-6 py-16">
        <div className="bg-white border-4 border-[#545454] rounded-3xl p-8 hard-shadow max-w-2xl mx-auto">
          <h1 className="text-3xl font-black mb-4">בדיקת תשלום</h1>
          {signedIn ? (
            <>
              <p className="text-lg mb-3">
                עמוד פנימי לבדיקת רכישה אמיתית ב-₪{testProduct.price}: סליקה, אירועי מעקב ומיילים.
              </p>
              <ul className="list-disc ps-6 mb-6 space-y-1 text-[#545454]">
                <li>המוצר לא מופיע באתר ולא נשלח, וההזמנה לא נכנסת לקובץ המשלוחים.</li>
                <li>הסל מתרוקן ונשאר בו רק מוצר הבדיקה, כך שהמשלוח חינם והחיוב הוא ₪{testProduct.price} בדיוק.</li>
                <li>בקופה בוחרים נקודת איסוף כרגיל. ההזמנה תופיע בניהול ותישלח עליה קבלה מ-iCount.</li>
              </ul>
              <TestPurchaseButton />
            </>
          ) : (
            <p className="text-lg">
              העמוד זמין רק למנהל מחובר.{' '}
              <Link href="/admin" className="font-bold text-pink-600 underline">
                כניסה לניהול
              </Link>
              , ואחר כך חוזרים לכתובת הזו.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
