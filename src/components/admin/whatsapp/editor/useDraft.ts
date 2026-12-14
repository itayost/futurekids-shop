import { useCallback, useEffect, useRef, useState } from 'react';
import { editMessagePath } from '@/lib/admin/path';
import { saveDraft } from '@/lib/admin/whatsapp-api';
import type { DraftProblem, MessageDraft } from '@/lib/wa-marketing/compose';
import { useUnsaved, type Unsaved } from '../../UnsavedProvider';
import { useWhatsapp } from '../WhatsappProvider';
import { asMessage, newEditor, type Picture, type Work } from './work';

const SAVE_AFTER_MS = 1500;

export type SaveState =
  | 'untouched'
  | 'saving'
  | 'saved'
  | 'failed'
  // Sent to Meta, deleted or changed meanwhile, on another screen.
  | 'gone';

// The words are kept without the picture when the server did not take it.
type SaveEnd = { kind: 'kept' } | { kind: 'withoutPicture'; problem: string } | { kind: 'failed' };

const KEPT: SaveEnd = { kind: 'kept' };
const FAILED: SaveEnd = { kind: 'failed' };

type Form = Pick<Work, 'draft' | 'picture'>;

export interface DraftStart {
  // Where it is written.
  path: string;
  work: Work;
  // It comes back from an earlier screen, which could not keep it.
  isUnsaved: boolean;
}

// A message that is being written. It keeps itself on the server a moment after
// the last change, and on the way out.
export function useDraft({ path, work: start, isUnsaved }: DraftStart) {
  const { guarded, showMessage, setNotice } = useWhatsapp();
  const { keepUnsaved, forgetUnsaved } = useUnsaved();
  const [{ draft, picture }, setForm] = useState<Form>(start);
  const [id, setId] = useState(start.id);
  const [saveState, setSaveState] = useState<SaveState>(start.id === null || isUnsaved ? 'untouched' : 'saved');
  const [pictureProblem, setPictureProblem] = useState<string | null>(null);

  // What the saving reads: always the latest, whatever was drawn. Everything is
  // kept when the saved version is the last one.
  const live = useRef({ work: start, version: isUnsaved ? 1 : 0, saved: 0, isOver: false, isLeft: false });
  const running = useRef<Promise<SaveEnd> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const setWork = useCallback((changes: Partial<Work>) => {
    live.current = { ...live.current, work: { ...live.current.work, ...changes } };
    setForm(live.current.work);
    setId(live.current.work.id);
  }, []);

  const change = useCallback(
    (changes: Partial<Form>) => {
      live.current = { ...live.current, version: live.current.version + 1 };
      setWork(changes);
    },
    [setWork]
  );

  // Saves one at a time, and again when something changed meanwhile.
  const saveAll = useCallback(async (): Promise<SaveEnd> => {
    let refused: string | null = null;
    while (!live.current.isOver && live.current.saved !== live.current.version) {
      const { work, version } = live.current;
      setSaveState('saving');
      const result = await guarded(saveDraft({ ...work, picture: work.picture && work.picture.source }));
      if (result.kind === 'gone') {
        setSaveState('gone');
        return FAILED;
      }
      if (result.kind === 'problems') {
        // Only a picture is refused here, and the words must not be lost with
        // it.
        if (!work.picture) throw new Error('The draft was refused');
        refused = result.problems.map(({ text }: DraftProblem) => text).join(' ');
        setPictureProblem(refused);
        if (live.current.work.picture === work.picture) change({ picture: null });
        continue;
      }

      const { id: savedId, revision, imageUrl } = result;
      live.current = { ...live.current, saved: version };
      setWork({ id: savedId, revision });
      if (work.picture) refused = null;
      if (work.picture && live.current.work.picture === work.picture) {
        setWork({ picture: { url: imageUrl ?? work.picture.url, source: { from: savedId } } });
      }
      if (live.current.isLeft) continue;
      forgetUnsaved(path);
      // The phone may drop the page in the background: it comes back to this
      // draft, and not to an empty one.
      if (work.id === null) window.history.replaceState(null, '', editMessagePath(savedId));
    }
    if (live.current.isOver) return KEPT;
    setSaveState('saved');
    return refused === null ? KEPT : { kind: 'withoutPicture', problem: refused };
  }, [change, forgetUnsaved, guarded, path, setWork]);

  const saveNow = useCallback((): Promise<SaveEnd> => {
    clearTimeout(timer.current);
    if (live.current.saved === live.current.version) return Promise.resolve(KEPT);
    running.current ??= saveAll()
      .catch((error) => {
        console.error('The draft was not saved:', error);
        setSaveState('failed');
        return FAILED;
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

  // The last try, after the screen is gone. Until it ends the draft stays
  // closed, and what could not be kept is told on the next screen.
  const leave = useCallback(async () => {
    const asUnsaved = (isSaving: boolean): Unsaved => {
      const { work } = live.current;
      return { path: work.id === null ? path : editMessagePath(work.id), work, isSaving };
    };
    const leaving = asUnsaved(true);
    if (live.current.saved !== live.current.version) keepUnsaved(leaving);
    const end = await saveNow();
    forgetUnsaved(leaving.path);
    const { work } = live.current;
    if (end.kind === 'failed' || work.id === null) return keepUnsaved(asUnsaved(false));
    showMessage(asMessage(work.id, work));
    if (end.kind === 'withoutPicture') setNotice(`ההודעה נשמרה בלי התמונה. ${end.problem}`);
  }, [forgetUnsaved, keepUnsaved, path, saveNow, setNotice, showMessage]);

  useEffect(() => {
    live.current = { ...live.current, isLeft: false };
    if (live.current.saved !== live.current.version) saveSoon();
    const onHide = () => {
      if (document.visibilityState === 'hidden') void saveNow();
    };
    document.addEventListener('visibilitychange', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      clearTimeout(timer.current);
      live.current = { ...live.current, isLeft: true };
      if (!live.current.isOver && live.current.version > 0) void leave();
    };
  }, [leave, saveNow, saveSoon]);

  const edit = useCallback(
    (changes: Partial<MessageDraft>) => {
      change({ draft: { ...live.current.work.draft, ...changes } });
      saveSoon();
    },
    [change, saveSoon]
  );

  const setPicture = useCallback(
    (next: Picture | null, problem: string | null = null) => {
      setPictureProblem(problem);
      change({ picture: next });
      saveSoon();
    },
    [change, saveSoon]
  );

  // Everything that is on the screen, on the server: also a copy nobody touched
  // yet.
  const keep = useCallback((): Promise<SaveEnd> => {
    if (live.current.work.id === null) change({});
    return saveNow();
  }, [change, saveNow]);

  // Writes it as a message of its own.
  const keepAsNew = useCallback(() => {
    setWork({ id: null, revision: null, editor: newEditor() });
    return keep();
  }, [keep, setWork]);

  // The draft on the server is not this one any more.
  const loseIt = useCallback(() => {
    change({});
    setSaveState('gone');
  }, [change]);

  // From here on nothing more is kept: the draft was sent, or deleted.
  const letGo = useCallback(() => {
    clearTimeout(timer.current);
    live.current = { ...live.current, isOver: true };
    forgetUnsaved(path);
  }, [forgetUnsaved, path]);

  const latest = useCallback(() => live.current.work, []);

  return { draft, picture, id, saveState, pictureProblem, edit, setPicture, keep, keepAsNew, loseIt, letGo, latest };
}
