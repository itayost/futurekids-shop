import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchEmail, postDraft } from '@/lib/admin/emails-api';
import { emailPath } from '@/lib/admin/path';
import { useUnsaved, type UnsavedEmail } from '../UnsavedProvider';
import type { SaveState } from '../whatsapp/editor/useDraft';
import type { Picture } from '../whatsapp/editor/work';
import { formOf, type EmailText, type EmailWork } from './email-work';
import { useEmails } from './EmailsProvider';

const SAVE_AFTER_MS = 1500;
const CONFLICT = 409;

class RefusedError extends Error {}

// The words are kept without the picture when the server did not take it.
type SaveEnd = { kind: 'kept' } | { kind: 'withoutPicture'; problem: string } | { kind: 'failed' };

const KEPT: SaveEnd = { kind: 'kept' };
const FAILED: SaveEnd = { kind: 'failed' };

type Form = Pick<EmailWork, 'text' | 'picture'>;

export interface EmailDraftStart {
  // Where it is written.
  path: string;
  work: EmailWork;
  // It comes back from an earlier screen, which could not keep it.
  isUnsaved: boolean;
}

const isKept = (picture: Picture | null): picture is Picture => picture !== null && 'from' in picture.source;

// An email that is being written. It keeps itself on the server a moment after
// the last change, and on the way out.
export function useEmailDraft({ path, work: start, isUnsaved }: EmailDraftStart) {
  const emails = useEmails();
  const { keepUnsavedEmail, forgetUnsavedEmail } = useUnsaved();
  const [{ text, picture }, setForm] = useState<Form>(start);
  const [id, setId] = useState(start.id);
  const [saveState, setSaveState] = useState<SaveState>(start.id === null || isUnsaved ? 'untouched' : 'saved');
  // What the server said when it would not take the draft any more.
  const [goneText, setGoneText] = useState('');
  // The server's words when it would not take the text, but the draft is still hers.
  const [refusal, setRefusal] = useState('');
  const [pictureProblem, setPictureProblem] = useState<string | null>(null);

  // The area's own functions may be new on every render. The saving must not be.
  const area = useRef(emails);
  useEffect(() => {
    area.current = emails;
  });

  // What the saving reads: always the latest, whatever was drawn. Everything is
  // kept when the saved version is the last one. `confirmed` is the picture the
  // server holds.
  const live = useRef({
    work: start,
    version: isUnsaved ? 1 : 0,
    saved: 0,
    isOver: false,
    isLeft: false,
    confirmed: isKept(start.picture) ? start.picture : null,
  });
  const running = useRef<Promise<SaveEnd> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const setWork = useCallback((changes: Partial<EmailWork>) => {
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

  // A picture that was just sent is shown from memory. Its address on the
  // server replaces that, so that the preview does not depend on it.
  const showStored = useCallback(
    async (savedId: number, shown: Picture) => {
      try {
        const { email } = await area.current.guarded(fetchEmail(savedId));
        const url = email.content.imageUrl;
        if (!url || live.current.work.picture !== shown) return;
        const stored = { url, source: shown.source };
        live.current = { ...live.current, confirmed: live.current.confirmed === shown ? stored : live.current.confirmed };
        setWork({ picture: stored });
      } catch (error) {
        console.error('The address of the picture was not read:', error);
      }
    },
    [setWork]
  );

  // Saves one at a time, and again when something changed meanwhile.
  const saveAll = useCallback(async (): Promise<SaveEnd> => {
    let problem: string | null = null;
    while (!live.current.isOver && live.current.saved !== live.current.version) {
      const { work, version } = live.current;
      setSaveState('saving');
      setRefusal('');
      const result = await area.current.guarded(postDraft(formOf(work)));
      if ('kind' in result) {
        if (result.kind === 'unclear') throw new Error('The email draft was not kept');
        // Only a conflict says the draft is not this screen's any more. Any
        // other refusal leaves it editable, kept as unsaved, with the words.
        if (result.status !== CONFLICT) throw new RefusedError(result.text);
        setGoneText(result.text);
        setSaveState('gone');
        return FAILED;
      }

      live.current = { ...live.current, saved: version };
      setWork({ id: result.id, revision: result.revision });
      const sent = work.picture;
      const isSame = () => live.current.work.picture === sent;
      if (result.imageProblem) {
        // The server kept the words, and the picture it had before.
        problem = result.imageProblem.text;
        setPictureProblem(problem);
        if (isSame()) setWork({ picture: live.current.confirmed });
      } else {
        problem = null;
        const kept: Picture | null = sent && { url: sent.url, source: { from: result.id } };
        live.current = { ...live.current, confirmed: kept };
        if (sent && kept && isSame()) {
          setWork({ picture: kept });
          if ('file' in sent.source) void showStored(result.id, kept);
        }
      }
      if (live.current.isLeft) continue;
      forgetUnsavedEmail(path);
      // The phone may drop the page in the background: it comes back to this
      // draft, and not to an empty one.
      if (work.id === null) window.history.replaceState(null, '', emailPath(result.id));
    }
    if (live.current.isOver) return KEPT;
    setSaveState('saved');
    return problem === null ? KEPT : { kind: 'withoutPicture', problem };
  }, [forgetUnsavedEmail, path, setWork, showStored]);

  const saveNow = useCallback((): Promise<SaveEnd> => {
    clearTimeout(timer.current);
    if (live.current.saved === live.current.version) return Promise.resolve(KEPT);
    running.current ??= saveAll()
      .catch((error) => {
        console.error('The email draft was not saved:', error);
        setRefusal(error instanceof RefusedError ? error.message : '');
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
    const asUnsaved = (isSaving: boolean): UnsavedEmail => {
      const { work } = live.current;
      return { path: work.id === null ? path : emailPath(work.id), work, isSaving };
    };
    const leaving = asUnsaved(true);
    if (live.current.saved !== live.current.version) keepUnsavedEmail(leaving);
    const end = await saveNow();
    forgetUnsavedEmail(leaving.path);
    if (end.kind === 'failed' || live.current.work.id === null) return keepUnsavedEmail(asUnsaved(false));
    // The list has the draft now.
    void area.current.reload();
  }, [forgetUnsavedEmail, keepUnsavedEmail, path, saveNow]);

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
    (changes: Partial<EmailText>) => {
      change({ text: { ...live.current.work.text, ...changes } });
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

  // Everything that is on the screen, on the server.
  const keep = useCallback((): Promise<SaveEnd> => saveNow(), [saveNow]);

  // From here on nothing more is kept: the draft was deleted.
  const letGo = useCallback(() => {
    clearTimeout(timer.current);
    live.current = { ...live.current, isOver: true };
    forgetUnsavedEmail(path);
  }, [forgetUnsavedEmail, path]);

  const latest = useCallback(() => live.current.work, []);

  return { text, picture, id, saveState, goneText, refusal, pictureProblem, edit, setPicture, keep, letGo, latest };
}
