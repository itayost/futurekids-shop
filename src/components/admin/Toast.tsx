import { CircleCheck, X } from 'lucide-react';

interface Props {
  // null hides it. The empty box stays, so that a screen reader hears the next
  // text.
  text: string | null;
  onClose: () => void;
  // A way back, next to the text.
  action?: React.ReactNode;
  // What went wrong with that way back.
  children?: React.ReactNode;
}

// What just happened. It stays in view while the list scrolls, until it is
// closed or replaced.
export function Toast({ text, onClose, action, children }: Props) {
  return (
    <div className={`sticky top-3 z-30 flex flex-col gap-2 ${text === null ? 'hidden' : ''}`}>
      <div role="status" className="flex min-h-[60px] items-center gap-2.5 rounded-xl bg-ink-strong py-2 pe-2 ps-3.5 text-white">
        {text !== null && (
          <>
            <CircleCheck aria-hidden className="h-[22px] w-[22px] shrink-0 text-green-300" />
            <span className="min-w-0 flex-1 break-words font-bold leading-snug">{text}</span>
            {action}
            <button
              type="button"
              aria-label="לסגור את ההודעה"
              onClick={onClose}
              className="flex h-11 w-11 shrink-0 items-center justify-center"
            >
              <X aria-hidden className="h-5 w-5" />
            </button>
          </>
        )}
      </div>
      {children}
    </div>
  );
}
