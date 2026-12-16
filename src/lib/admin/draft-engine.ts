import { useCallback, useEffect, useRef, useState } from 'react';

// One way of keeping a draft while it is written, for every editor of the
// admin. Each editor says how its server is asked and what it answers; the
// order of the saves, and what a late answer may change, are kept here once.

const SAVE_AFTER_MS = 1500;

// The picture as it is shown, and where the server finds it: a file that has
// not gone up yet, or the draft that holds it.
export interface Picture {
  url: string;
  source: { file: File } | { from: number };
}

// What every draft that keeps itself has.
export interface DraftWork {
  // The draft on the server, and which text of it this one comes after. Both
  // null until it was kept once.
  id: number | null;
  revision: number | null;
  picture: Picture | null;
}

export type SaveState =
  | 'untouched'
  | 'saving'
  | 'saved'
  | 'failed'
  // Sent, deleted or changed meanwhile, on another screen.
  | 'gone';

// The words are kept without the picture when the server did not take it.
export type SaveEnd = { kind: 'kept' } | { kind: 'withoutPicture'; problem: string } | { kind: 'failed' };

// What the server said to one save. A save that throws is one whose end
// nobody knows: the line dropped, or the answer was not understood.
export type SaveAnswer =
  // It has this text now. `imageUrl` is where it keeps the picture that went
  // with it, when it says so. `pictureProblem` when it kept the words, and the
  // picture it had before, but not the new one.
  | { kind: 'saved'; id: number; revision: number; imageUrl?: string | null; pictureProblem?: string }
  // It kept nothing, only because of the picture: the rest goes again without it.
  | { kind: 'pictureRefused'; problem: string }
  // A conflict (409): the draft is not this screen's any more.
  | { kind: 'gone'; text: string }
  // Any other refusal: the screen stays editable, with the server's words.
  | { kind: 'refused'; text: string };

export interface DraftStart<W> {
  // Where it is written.
  path: string;
  work: W;
  // It comes back from an earlier screen, which could not keep it.
  isUnsaved: boolean;
}

// A draft she left before the server had all of it.
export interface UnsavedDraft<W> {
  path: string;
  work: W;
  // The last try is still under way.
  isSaving: boolean;
}

export interface DraftEngineOptions<W extends DraftWork> {
  start: DraftStart<W>;
  // What the log calls it when it was not saved.
  name: string;
  // Asks the server to keep this work.
  save: (work: W) => Promise<SaveAnswer>;
  // The address of a draft that was kept.
  pathOf: (id: number) => string;
  keepUnsaved: (item: UnsavedDraft<W>) => void;
  forgetUnsaved: (path: string) => void;
  // The last try, on the way out, kept it.
  onLeft: (id: number, work: W, end: SaveEnd) => void;
  // Where the server keeps a picture that went up as a file, when the answer
  // to the save does not say.
  storedUrl?: (id: number) => Promise<string | null>;
  // Keeping also writes a new draft nobody touched yet.
  keepsUntouched?: boolean;
}

const KEPT: SaveEnd = { kind: 'kept' };
const FAILED: SaveEnd = { kind: 'failed' };

class RefusedError extends Error {}

const isKept = (picture: Picture | null): picture is Picture => picture !== null && 'from' in picture.source;

// What the engine itself changes: only what every draft has.
const shared = <W extends DraftWork>(changes: Partial<DraftWork>) => changes as Partial<W>;

// A draft that is being written. It keeps itself on the server a moment after
// the last change, and on the way out.
export function useDraftEngine<W extends DraftWork>(options: DraftEngineOptions<W>) {
  const { start } = options;
  const [work, setShown] = useState<W>(start.work);
  const [saveState, setSaveState] = useState<SaveState>(start.work.id === null || start.isUnsaved ? 'untouched' : 'saved');
  // What the server said when it would not take the draft any more.
  const [goneText, setGoneText] = useState('');
  // The server's words when it would not take the text, but the draft is still hers.
  const [refusal, setRefusal] = useState('');
  const [pictureProblem, setPictureProblem] = useState<string | null>(null);

  // The editor's functions may be new on every render. The saving must not be.
  const editor = useRef(options);
  useEffect(() => {
    editor.current = options;
  });

  // What the saving reads: always the latest, whatever was drawn. Everything is
  // kept when the saved version is the last one. `confirmed` is the picture the
  // server holds.
  const live = useRef({
    work: start.work,
    version: start.isUnsaved ? 1 : 0,
    saved: 0,
    isOver: false,
    isLeft: false,
    confirmed: isKept(start.work.picture) ? start.work.picture : null,
  });
  const running = useRef<Promise<SaveEnd> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const setWork = useCallback((changes: Partial<W>) => {
    live.current = { ...live.current, work: { ...live.current.work, ...changes } };
    setShown(live.current.work);
  }, []);

  const change = useCallback(
    (changes: Partial<W>) => {
      live.current = { ...live.current, version: live.current.version + 1 };
      setWork(changes);
    },
    [setWork]
  );

  // A picture that was just sent is shown from memory. Its address on the
  // server replaces that, so that the preview does not depend on it.
  const showStored = useCallback(
    async (savedId: number, shown: Picture) => {
      const { storedUrl } = editor.current;
      if (!storedUrl) return;
      try {
        const url = await storedUrl(savedId);
        if (!url || live.current.work.picture !== shown) return;
        const stored = { url, source: shown.source };
        live.current = { ...live.current, confirmed: live.current.confirmed === shown ? stored : live.current.confirmed };
        setWork(shared<W>({ picture: stored }));
      } catch (error) {
        console.error('The address of the picture was not read:', error);
      }
    },
    [setWork]
  );

  // Saves one at a time, and again when something changed meanwhile.
  const saveAll = useCallback(async (): Promise<SaveEnd> => {
    // What became of the picture. A refusal that cost it is told until a
    // picture is kept again; what came with a kept draft, until the next answer.
    let lost: string | null = null;
    let left: string | null = null;
    while (!live.current.isOver && live.current.saved !== live.current.version) {
      const { work: sending, version } = live.current;
      setSaveState('saving');
      setRefusal('');
      const answer = await editor.current.save(sending);
      if (answer.kind === 'gone') {
        setGoneText(answer.text);
        setSaveState('gone');
        return FAILED;
      }
      // Any other refusal leaves it editable, kept as unsaved, with the words.
      if (answer.kind === 'refused') throw new RefusedError(answer.text);

      const sent = sending.picture;
      const isSame = () => live.current.work.picture === sent;
      if (answer.kind === 'pictureRefused') {
        // The words must not be lost with the picture: they go again without it.
        lost = answer.problem;
        setPictureProblem(lost);
        if (isSame()) change(shared<W>({ picture: null }));
        continue;
      }

      live.current = { ...live.current, saved: version };
      setWork(shared<W>({ id: answer.id, revision: answer.revision }));
      left = answer.pictureProblem ?? null;
      if (left !== null) {
        // The server kept the words, and the picture it had before.
        setPictureProblem(left);
        if (isSame()) setWork(shared<W>({ picture: live.current.confirmed }));
      } else if (sent) {
        lost = null;
        const kept: Picture = { url: answer.imageUrl ?? sent.url, source: { from: answer.id } };
        live.current = { ...live.current, confirmed: kept };
        if (isSame()) {
          setWork(shared<W>({ picture: kept }));
          if ('file' in sent.source) void showStored(answer.id, kept);
        }
      } else {
        live.current = { ...live.current, confirmed: null };
      }
      if (live.current.isLeft) continue;
      editor.current.forgetUnsaved(editor.current.start.path);
      // The phone may drop the page in the background: it comes back to this
      // draft, and not to an empty one.
      if (sending.id === null) window.history.replaceState(null, '', editor.current.pathOf(answer.id));
    }
    if (live.current.isOver) return KEPT;
    setSaveState('saved');
    const problem = left ?? lost;
    return problem === null ? KEPT : { kind: 'withoutPicture', problem };
  }, [change, setWork, showStored]);

  const saveNow = useCallback((): Promise<SaveEnd> => {
    clearTimeout(timer.current);
    if (live.current.saved === live.current.version) return Promise.resolve(KEPT);
    running.current ??= saveAll()
      .catch((error) => {
        console.error(`The ${editor.current.name} was not saved:`, error);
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
    const asUnsaved = (isSaving: boolean): UnsavedDraft<W> => {
      const { work: last } = live.current;
      const { start: opened, pathOf } = editor.current;
      return { path: last.id === null ? opened.path : pathOf(last.id), work: last, isSaving };
    };
    const leaving = asUnsaved(true);
    if (live.current.saved !== live.current.version) editor.current.keepUnsaved(leaving);
    const end = await saveNow();
    editor.current.forgetUnsaved(leaving.path);
    const { work: last } = live.current;
    if (end.kind === 'failed' || last.id === null) return editor.current.keepUnsaved(asUnsaved(false));
    editor.current.onLeft(last.id, last, end);
  }, [saveNow]);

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

  // A change she made, kept a moment after the last one.
  const edit = useCallback(
    (changes: Partial<W>) => {
      change(changes);
      saveSoon();
    },
    [change, saveSoon]
  );

  const setPicture = useCallback(
    (next: Picture | null, problem: string | null = null) => {
      setPictureProblem(problem);
      change(shared<W>({ picture: next }));
      saveSoon();
    },
    [change, saveSoon]
  );

  // Everything that is on the screen, on the server.
  const keep = useCallback((): Promise<SaveEnd> => {
    if (editor.current.keepsUntouched && live.current.work.id === null) change({});
    return saveNow();
  }, [change, saveNow]);

  // Writes it as a draft of its own.
  const keepAsNew = useCallback(
    (fresh: Partial<W>) => {
      setWork({ ...fresh, ...shared<W>({ id: null, revision: null }) });
      return keep();
    },
    [keep, setWork]
  );

  // The draft on the server is not this one any more.
  const loseIt = useCallback(() => {
    change({});
    setSaveState('gone');
  }, [change]);

  // From here on nothing more is kept: the draft was sent, or deleted.
  const letGo = useCallback(() => {
    clearTimeout(timer.current);
    live.current = { ...live.current, isOver: true };
    editor.current.forgetUnsaved(editor.current.start.path);
  }, []);

  const latest = useCallback(() => live.current.work, []);

  return { work, saveState, goneText, refusal, pictureProblem, edit, setPicture, keep, keepAsNew, loseIt, letGo, latest };
}
