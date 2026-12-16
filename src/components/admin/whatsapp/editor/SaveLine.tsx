import { CircleCheck, LoaderCircle } from 'lucide-react';
import type { SaveState } from '@/lib/admin/draft-engine';

// Where the words are now. What went wrong is said louder, elsewhere.
export function SaveLine({ state }: { state: SaveState }) {
  if (state === 'failed' || state === 'gone') return null;
  const look = 'flex min-h-[22px] items-center gap-1.5 text-sm text-quiet';
  if (state === 'saved') {
    return (
      <p className={look}>
        <CircleCheck aria-hidden className="h-[18px] w-[18px] shrink-0 text-done" />
        נשמר כטיוטה, אפשר לצאת ולחזור
      </p>
    );
  }
  return (
    <p className={look}>
      {state === 'saving' && <LoaderCircle aria-hidden className="h-[18px] w-[18px] shrink-0 animate-spin motion-reduce:animate-none" />}
      {state === 'saving' ? 'שומר...' : 'מה שכותבים נשמר לבד'}
    </p>
  );
}
