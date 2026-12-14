'use client';

import { Lock } from 'lucide-react';
import { useWhatsapp } from './WhatsappProvider';

// The empty box stays, so that a screen reader hears the text when it comes.
export function PracticeBar() {
  const { server } = useWhatsapp();
  return (
    <div role="status">
      {server?.dryRun && (
        <p className="flex min-h-[45px] items-center justify-center gap-2 border-b-4 border-ink bg-sun px-4 py-2 text-center text-[15px] font-bold leading-snug text-ink-strong">
          <Lock aria-hidden className="h-[18px] w-[18px] shrink-0" strokeWidth={2.5} />
          מצב תרגול: שום הודעה לא יוצאת ללקוחות
        </p>
      )}
    </div>
  );
}
