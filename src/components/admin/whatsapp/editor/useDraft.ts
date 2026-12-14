import { useCallback, useEffect, useRef, useState } from 'react';
import type { EditorStart } from '@/lib/admin/message-editor';
import { editMessagePath } from '@/lib/admin/path';
import { saveDraft } from '@/lib/admin/whatsapp-api';
import type { DraftProblem, MessageDraft } from '@/lib/wa-marketing/compose';
import type { MarketingMessage } from '@/lib/wa-marketing/types';
import { useWhatsapp } from '../WhatsappProvider';

const SAVE_AFTER_MS = 1500;

// The picture as it is shown, and where the server finds it: a file that has
// not gone up yet, or the message that holds it.
export interface Picture {
  url: string;
  source: { file: File } | { from: number };
}

export type SaveState =
  | 'untouched'
  | 'saving'
  | 'saved'
  | 'failed'
  // Sent to Meta or deleted meanwhile, on another screen.
  | 'gone';

interface Form {
  draft: MessageDraft;
  picture: Picture | null;
}

export const asMessage = (id: number, fixesId: number | null, { draft, picture }: Form): MarketingMessage => {
  const now = new Date().toISOString();
  const { title, body, buttonLabel: label, buttonUrl: url } = draft;
  return {
    id,
    name: '',
    title,
    body,
    imageUrl: picture && 'from' in picture.source ? picture.url : null,
    button: label || url ? { label, url } : null,
    status: 'draft',
    statusNote: '',
    fixesId,
    createdAt: now,
    updatedAt: now,
  };
};

// A message that is being written. It keeps itself on the server a moment after
// the last change, and on the way out.
export function useDraft(start: EditorStart) {
  const { guarded, showMessage } = useWhatsapp();
  const [form, setForm] = useState<Form>({
    draft: start.draft,
    picture: start.picture && { url: start.picture.url, source: { from: start.picture.from } },
  });
  const [id, setId] = useState(start.id);
  const [saveState, setSaveState] = useState<SaveState>(start.id === null ? 'untouched' : 'saved');
  const [pictureProblem, setPictureProblem] = useState<string | null>(null);

  // What the saving reads: always the latest, whatever was drawn.
  const live = useRef({ ...form, id: start.id, version: 0, saved: 0, isOver: false });
  const running = useRef<Promise<boolean> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const change = useCallback((update: (form: Form) => Form) => {
    const { draft, picture } = update(live.current);
    live.current = { ...live.current, draft, picture, version: live.current.version + 1 };
    setForm({ draft, picture });
  }, []);

  // true once everything is kept. Saves one at a time, and again when
  // something changed meanwhile.
  const saveAll = useCallback(async (): Promise<boolean> => {
    while (!live.current.isOver && live.current.saved !== live.current.version) {
      const { draft, picture, version, id: savedId } = live.current;
      setSaveState('saving');
      const result = await guarded(saveDraft({ id: savedId, fixesId: start.fixesId, draft, picture: picture && picture.source }));
      if (result.kind === 'gone') {
        setSaveState('gone');
        return false;
      }
      if (result.kind === 'problems') {
        // Only a picture is refused here, and the words must not be lost with
        // it.
        if (!picture) throw new Error('The draft was refused');
        setPictureProblem(result.problems.map(({ text }: DraftProblem) => text).join(' '));
        change((current) => (current.picture === picture ? { ...current, picture: null } : current));
        continue;
      }
      live.current = { ...live.current, id: result.id, saved: version };
      setId(result.id);
      if (picture && live.current.picture === picture) {
        const kept = { url: result.imageUrl ?? picture.url, source: { from: result.id } };
        live.current = { ...live.current, picture: kept };
        setForm(({ draft: shown }) => ({ draft: shown, picture: kept }));
      }
      // The phone may drop the page in the background: it comes back to this
      // draft, and not to an empty one.
      if (savedId === null) window.history.replaceState(null, '', editMessagePath(result.id));
    }
    setSaveState('saved');
    return true;
  }, [change, guarded, start.fixesId]);

  const saveNow = useCallback((): Promise<boolean> => {
    clearTimeout(timer.current);
    if (live.current.saved === live.current.version) return Promise.resolve(true);
    running.current ??= saveAll()
      .catch((error) => {
        console.error('The draft was not saved:', error);
        setSaveState('failed');
        return false;
      })
      .finally(() => {
        running.current = null;
      });
    return running.current;
  }, [saveAll]);

  const saveSoon = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void saveNow(), SAVE_AFTER_MS);
  }, [saveNow]);

  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') void saveNow();
    };
    document.addEventListener('visibilitychange', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      clearTimeout(timer.current);
      if (live.current.isOver || live.current.version === 0) return;
      void saveNow().then((isKept) => {
        const { id: keptId } = live.current;
        if (isKept && keptId !== null) showMessage(asMessage(keptId, start.fixesId, live.current));
      });
    };
  }, [saveNow, showMessage, start.fixesId]);

  const edit = useCallback(
    (changes: Partial<MessageDraft>) => {
      change((current) => ({ ...current, draft: { ...current.draft, ...changes } }));
      saveSoon();
    },
    [change, saveSoon]
  );

  const setPicture = useCallback(
    (picture: Picture | null, problem: string | null = null) => {
      setPictureProblem(problem);
      change((current) => ({ ...current, picture }));
      saveSoon();
    },
    [change, saveSoon]
  );

  // The id of the draft once all of it is kept, also when it is a copy nobody
  // touched yet. null when it could not be kept.
  const keep = useCallback(async (): Promise<number | null> => {
    const { id: savedId, version } = live.current;
    if (savedId === null) live.current = { ...live.current, version: version + 1 };
    return (await saveNow()) ? live.current.id : null;
  }, [saveNow]);

  // Writes it as a message of its own.
  const keepAsNew = useCallback(() => {
    live.current = { ...live.current, id: null };
    return keep();
  }, [keep]);

  // From here on nothing more is kept: the draft was sent, or deleted.
  const letGo = useCallback(() => {
    clearTimeout(timer.current);
    live.current = { ...live.current, isOver: true };
  }, []);

  return { ...form, id, saveState, pictureProblem, edit, setPicture, keep, keepAsNew, letGo };
}
