import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import type { ClubOffer } from '@/lib/club-popup';
import { SALE } from '@/lib/sale';

function CouponCode({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard unavailable - the code is visible on screen anyway.
    }
  };

  return (
    <>
      <p className="text-gray-700 font-medium">זה קוד ההנחה שלך - אפשר להשתמש בו כבר עכשיו:</p>
      <button
        onClick={copyCode}
        className="mx-auto flex items-center justify-center gap-3 border-3 border-dashed border-[#545454] rounded-2xl bg-[#fefce8] px-8 py-4 hover:bg-amber-50 transition-colors"
        aria-label="העתקת קוד הקופון"
      >
        <span className="font-mono text-2xl font-black tracking-widest" dir="ltr">
          {code}
        </span>
        {copied ? <Check className="w-5 h-5 text-emerald-600" /> : <Copy className="w-5 h-5 text-gray-500" />}
      </button>
      <p className="text-xs text-gray-500">מזינים את הקוד בשדה הקופון בעמוד התשלום.</p>
    </>
  );
}

export function ClubWelcome({ offer, onClose }: { offer: ClubOffer; onClose: () => void }) {
  return (
    <div className="space-y-4 text-center">
      <div className="inline-flex bg-emerald-500 rounded-full p-2 border-2 border-[#545454]">
        <Check className="w-6 h-6 text-white" strokeWidth={3} />
      </div>
      {offer.kind === 'sale' ? (
        <p className="text-gray-700 font-medium">
          במבצע {SALE.name} ההנחה של {SALE.percent}% כבר כלולה בכל המחירים באתר. לא צריך קוד, פשוט מוסיפים לסל.
        </p>
      ) : (
        <CouponCode code={offer.code} />
      )}
      <button
        onClick={onClose}
        className="btn-retro w-full bg-pink-500 hover:bg-pink-600 text-white py-3 rounded-xl font-black border-2 border-[#545454]"
      >
        להמשיך בקנייה
      </button>
    </div>
  );
}
