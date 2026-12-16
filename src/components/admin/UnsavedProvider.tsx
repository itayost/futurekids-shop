'use client';

import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { isFocusedPath } from '@/lib/admin/path';
import { emailName } from '@/lib/admin/emails-text';
import { messageName } from '@/lib/admin/whatsapp-text';
import type { EmailWork } from './emails/email-work';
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

// The same for an email.
export interface UnsavedEmail {
  path: string;
  work: EmailWork;
  isSaving: boolean;
}

interface UnsavedContextValue {
  unsaved: Unsaved[];
  keepUnsaved: (item: Unsaved) => void;
  forgetUnsaved: (path: string) => void;
  unsavedEmails: UnsavedEmail[];
  keepUnsavedEmail: (item: UnsavedEmail) => void;
  forgetUnsavedEmail: (path: string) => void;
}

const UnsavedContext = createContext<UnsavedContextValue>({
  unsaved: [],
  keepUnsaved: () => {},
  forgetUnsaved: () => {},
  unsavedEmails: [],
  keepUnsavedEmail: () => {},
  forgetUnsavedEmail: () => {},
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
  const [unsavedEmails, setUnsavedEmails] = useState<UnsavedEmail[]>([]);
  const forgetUnsavedEmail = useCallback(
    (path: string) => setUnsavedEmails((current) => current.filter((item) => item.path !== path)),
    []
  );
  const keepUnsavedEmail = useCallback(
    (item: UnsavedEmail) => setUnsavedEmails((current) => [...current.filter(({ path }) => path !== item.path), item]),
    []
  );
  const value = useMemo(
    () => ({ unsaved, keepUnsaved, forgetUnsaved, unsavedEmails, keepUnsavedEmail, forgetUnsavedEmail }),
    [unsaved, keepUnsaved, forgetUnsaved, unsavedEmails, keepUnsavedEmail, forgetUnsavedEmail]
  );
  return <UnsavedContext value={value}>{children}</UnsavedContext>;
}

interface Waiting {
  path: string;
  text: string;
  back: string;
  forget: () => void;
}

// Wherever she went, what was not saved is said there, with the way back.
export function UnsavedNotes() {
  const { unsaved, forgetUnsaved, unsavedEmails, forgetUnsavedEmail } = useUnsaved();
  const isFocused = isFocusedPath(usePathname());
  if (isFocused) return null;
  const waiting: Waiting[] = [
    ...unsaved
      .filter(({ isSaving }) => !isSaving)
      .map(({ path, work }) => ({
        path,
        text: `מה שכתבת ב"${messageName(work.draft)}" לא נשמר. הוא עוד כאן, עד שסוגרים את הדף.`,
        back: 'לחזור להודעה',
        forget: () => forgetUnsaved(path),
      })),
    ...unsavedEmails
      .filter(({ isSaving }) => !isSaving)
      .map(({ path, work }) => ({
        path,
        text: `מה שכתבת במייל "${emailName(work.text)}" לא נשמר. הוא עוד כאן, עד שסוגרים את הדף.`,
        back: 'לחזור למייל',
        forget: () => forgetUnsavedEmail(path),
      })),
  ];
  if (waiting.length === 0) return null;
  return (
    <div role="alert" className="mx-auto flex max-w-2xl flex-col gap-3 px-4 pt-5 md:px-0">
      {waiting.map(({ path, text, back, forget }) => (
        <div key={path} className={`${ERROR} flex flex-col items-start gap-3`}>
          <p className="min-w-0 break-words leading-normal">{text}</p>
          <div className="flex flex-wrap items-center gap-x-[18px] gap-y-1">
            <Link href={path} className={SECOND}>
              {back}
            </Link>
            <button type="button" onClick={forget} className={TEXT}>
              לוותר על מה שכתבתי
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
