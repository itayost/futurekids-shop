'use client';

import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { isFocusedPath } from '@/lib/admin/path';
import { messageName } from '@/lib/admin/whatsapp-text';
import { ERROR, SECOND, TEXT } from './styles';
import type { Work } from './whatsapp/editor/work';

// A message she left before the server had all of it.
export interface Unsaved {
  // Where it is written.
  path: string;
  work: Work;
  // The last try is still under way.
  isSaving: boolean;
}

interface UnsavedContextValue {
  unsaved: Unsaved[];
  keepUnsaved: (item: Unsaved) => void;
  forgetUnsaved: (path: string) => void;
}

const UnsavedContext = createContext<UnsavedContextValue>({
  unsaved: [],
  keepUnsaved: () => {},
  forgetUnsaved: () => {},
});

export const useUnsaved = () => useContext(UnsavedContext);

// Around the login too: what she wrote waits there until she signed in again.
export function UnsavedProvider({ children }: { children: React.ReactNode }) {
  const [unsaved, setUnsaved] = useState<Unsaved[]>([]);
  const forgetUnsaved = useCallback(
    (path: string) => setUnsaved((current) => current.filter((item) => item.path !== path)),
    []
  );
  const keepUnsaved = useCallback(
    (item: Unsaved) => setUnsaved((current) => [...current.filter(({ path }) => path !== item.path), item]),
    []
  );
  const value = useMemo(() => ({ unsaved, keepUnsaved, forgetUnsaved }), [unsaved, keepUnsaved, forgetUnsaved]);
  return <UnsavedContext value={value}>{children}</UnsavedContext>;
}

// Wherever she went, what was not saved is said there, with the way back.
export function UnsavedNotes() {
  const { unsaved, forgetUnsaved } = useUnsaved();
  const isFocused = isFocusedPath(usePathname());
  const waiting = isFocused ? [] : unsaved.filter(({ isSaving }) => !isSaving);
  if (waiting.length === 0) return null;
  return (
    <div role="alert" className="mx-auto flex max-w-2xl flex-col gap-3 px-4 pt-5 md:px-0">
      {waiting.map(({ path, work }) => (
        <div key={path} className={`${ERROR} flex flex-col items-start gap-3`}>
          <p className="min-w-0 break-words leading-normal">
            מה שכתבת ב&quot;{messageName(work.draft)}&quot; לא נשמר. הוא עוד כאן, עד שסוגרים את הדף.
          </p>
          <div className="flex flex-wrap items-center gap-x-[18px] gap-y-1">
            <Link href={path} className={SECOND}>
              לחזור להודעה
            </Link>
            <button type="button" onClick={() => forgetUnsaved(path)} className={TEXT}>
              לוותר על מה שכתבתי
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
