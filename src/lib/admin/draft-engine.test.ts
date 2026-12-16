// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  useDraftEngine,
  type DraftEngineOptions,
  type DraftStart,
  type DraftWork,
  type Picture,
  type SaveAnswer,
  type SaveEnd,
} from './draft-engine';

// The rules every editor's draft keeps, whatever its server: tried here with a
// server whose answers come only when the test gives them.

interface Note extends DraftWork {
  text: string;
}

const SAVE_AFTER_MS = 1500;
const NEW_PATH = '/notes/new';
const blank: Note = { id: null, revision: null, picture: null, text: '' };
const kept: Note = { id: 7, revision: 3, picture: null, text: 'שלום' };

const pass = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));

const fileOf = (name: string): Picture => ({ url: `blob:${name}`, source: { file: new File(['x'], `${name}.png`, { type: 'image/png' }) } });

interface Asked {
  work: Note;
  answer: (answer: SaveAnswer) => Promise<void>;
  drop: () => Promise<void>;
}

function slowServer() {
  const asked: Asked[] = [];
  let open = 0;
  let mostOpen = 0;
  const save = (work: Note) =>
    new Promise<SaveAnswer>((resolve, reject) => {
      open += 1;
      mostOpen = Math.max(mostOpen, open);
      const settle = async (end: () => void) => {
        open -= 1;
        end();
        await pass();
      };
      asked.push({ work, answer: (answer) => settle(() => resolve(answer)), drop: () => settle(() => reject(new Error('The line dropped'))) });
    });
  return { save, asked, mostOpen: () => mostOpen };
}

function mount(
  storedUrl?: (id: number) => Promise<string | null>,
  start: DraftStart<Note> = { path: NEW_PATH, work: blank, isUnsaved: false },
  extra: Partial<DraftEngineOptions<Note>> = {}
) {
  const server = slowServer();
  const keepUnsaved = vi.fn();
  const forgetUnsaved = vi.fn();
  const onLeft = vi.fn();
  const hook = renderHook(() =>
    useDraftEngine<Note>({
      start,
      name: 'note',
      save: server.save,
      pathOf: (id) => `/notes/${id}`,
      keepUnsaved,
      forgetUnsaved,
      onLeft,
      storedUrl,
      ...extra,
    })
  );
  const draft = () => hook.result.current;
  const write = (text: string) => act(() => draft().edit({ text }));
  const choose = (picture: Picture) => act(() => draft().setPicture(picture));
  return { ...hook, server, draft, write, choose, keepUnsaved, forgetUnsaved, onLeft };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(window.history, 'replaceState');
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('a late answer', () => {
  it('never writes over what was written after the save went out', async () => {
    const { server, draft, write } = mount();
    write('שלום');
    await pass(SAVE_AFTER_MS);
    write('שלום, דנה');

    await server.asked[0].answer({ kind: 'saved', id: 7, revision: 1 });

    expect(draft().work.text).toBe('שלום, דנה');
    expect(draft().latest()).toMatchObject({ id: 7, revision: 1, text: 'שלום, דנה' });
    // The newer words go at once, after the draft they follow.
    expect(draft().saveState).toBe('saving');
    expect(server.asked[1].work).toMatchObject({ id: 7, revision: 1, text: 'שלום, דנה' });
    await server.asked[1].answer({ kind: 'saved', id: 7, revision: 2 });
    expect(draft().saveState).toBe('saved');
  });

  it.each<[string, SaveAnswer]>([
    ['kept it', { kind: 'saved', id: 7, revision: 1, imageUrl: 'https://pictures.example/first.png' }],
    ['kept the words without it', { kind: 'saved', id: 7, revision: 1, pictureProblem: 'התמונה פגומה.' }],
    ['refused it, and kept nothing', { kind: 'pictureRefused', problem: 'התמונה פגומה.' }],
  ])('about a picture that the server %s leaves the one chosen since in place', async (_, answer) => {
    const { server, draft, choose } = mount();
    const first = fileOf('first');
    const second = fileOf('second');
    choose(first);
    await pass(SAVE_AFTER_MS);
    choose(second);

    await server.asked[0].answer(answer);

    expect(draft().work.picture).toBe(second);
    expect(server.asked[1].work.picture).toBe(second);
  });

  it('with the stored address of a picture does not bring back one she changed meanwhile', async () => {
    let tell: (url: string) => void = () => {};
    const { server, draft, choose } = mount(() => new Promise((resolve) => (tell = resolve)));
    choose(fileOf('first'));
    await pass(SAVE_AFTER_MS);
    await server.asked[0].answer({ kind: 'saved', id: 7, revision: 1 });
    const second = fileOf('second');
    choose(second);

    tell('https://pictures.example/first.png');
    await pass();

    expect(draft().work.picture).toBe(second);
  });
});

describe('a picture the server will not take', () => {
  it('when it kept nothing, goes again without it, and is told until a picture is kept', async () => {
    const { server, draft, write, choose } = mount();
    write('שלום');
    choose(fileOf('first'));
    let end: SaveEnd | null = null;
    await act(async () => void draft().keep().then((result) => (end = result)));
    write('שלום, דנה');

    await server.asked[0].answer({ kind: 'pictureRefused', problem: 'התמונה פגומה.' });
    expect(server.asked[1].work).toMatchObject({ id: null, picture: null, text: 'שלום, דנה' });
    await server.asked[1].answer({ kind: 'saved', id: 7, revision: 1 });

    expect(end).toEqual({ kind: 'withoutPicture', problem: 'התמונה פגומה.' });
    expect(draft().pictureProblem).toBe('התמונה פגומה.');
    expect(draft().work.picture).toBeNull();
  });

  it('when it kept the words, shows the picture it holds, and only the last answer is told', async () => {
    const held: Picture = { url: 'https://pictures.example/held.png', source: { from: 7 } };
    const { server, draft, choose } = mount(undefined, { path: '/notes/7', work: { ...kept, picture: held }, isUnsaved: false });
    choose(fileOf('first'));
    let end: SaveEnd | null = null;
    await act(async () => void draft().keep().then((result) => (end = result)));

    await server.asked[0].answer({ kind: 'saved', id: 7, revision: 4, pictureProblem: 'התמונה פגומה.' });

    expect(end).toEqual({ kind: 'withoutPicture', problem: 'התמונה פגומה.' });
    expect(draft().pictureProblem).toBe('התמונה פגומה.');
    expect(draft().work.picture).toBe(held);
    expect(server.asked).toHaveLength(1);

    // A later answer in the same run that has no word about the picture ends it.
    choose(fileOf('second'));
    await act(async () => void draft().keep().then((result) => (end = result)));
    act(() => draft().setPicture(null));
    await server.asked[1].answer({ kind: 'saved', id: 7, revision: 5, pictureProblem: 'התמונה פגומה.' });
    await server.asked[2].answer({ kind: 'saved', id: 7, revision: 6 });
    expect(end).toEqual({ kind: 'kept' });
  });
});

describe('the revision', () => {
  it('only moves forward: one save at a time, each after the answer to the last', async () => {
    const { server, draft, write } = mount();
    write('א');
    await pass(SAVE_AFTER_MS);
    // While the first save is out, nothing else goes: not on a timer, not when asked.
    write('אב');
    await act(async () => void draft().keep());
    write('אבג');
    await pass(SAVE_AFTER_MS);
    expect(server.asked).toHaveLength(1);

    await server.asked[0].answer({ kind: 'saved', id: 7, revision: 1 });
    await server.asked[1].answer({ kind: 'saved', id: 7, revision: 2 });
    write('אבגד');
    await pass(SAVE_AFTER_MS);
    await server.asked[2].answer({ kind: 'saved', id: 7, revision: 3 });

    expect(server.mostOpen()).toBe(1);
    expect(server.asked.map(({ work }) => work.revision)).toEqual([null, 1, 2]);
    expect(server.asked[1].work.text).toBe('אבג');
    expect(draft().latest()).toMatchObject({ id: 7, revision: 3, text: 'אבגד' });
  });
});

describe('a conflict (409)', () => {
  it('locks the screen as gone, with the words of the server, and tries no more', async () => {
    const { server, draft, write } = mount();
    write('שלום');
    let end: SaveEnd | null = null;
    await act(async () => void draft().keep().then((result) => (end = result)));

    await server.asked[0].answer({ kind: 'gone', text: 'המייל כבר נשלח במסך אחר.' });

    expect(end).toEqual({ kind: 'failed' });
    expect(draft().saveState).toBe('gone');
    expect(draft().goneText).toBe('המייל כבר נשלח במסך אחר.');
    expect(draft().work.text).toBe('שלום');
    await pass(SAVE_AFTER_MS * 2);
    expect(server.asked).toHaveLength(1);
    expect(window.history.replaceState).not.toHaveBeenCalled();
  });

  it('found by a later step, after the save, locks it too', async () => {
    const { draft } = mount(undefined, { path: '/notes/7', work: kept, isUnsaved: false });
    act(() => draft().loseIt());
    expect(draft().saveState).toBe('gone');
  });
});

describe('any other refusal', () => {
  it('keeps the screen editable, with the words of the server, until the next save', async () => {
    const { server, draft, write } = mount(undefined, { path: '/notes/7', work: kept, isUnsaved: false });
    write('שם ארוך מדי');
    await pass(SAVE_AFTER_MS);

    await server.asked[0].answer({ kind: 'refused', text: 'השם ארוך מדי.' });

    expect(draft().saveState).toBe('failed');
    expect(draft().refusal).toBe('השם ארוך מדי.');
    expect(draft().goneText).toBe('');
    expect(draft().work.text).toBe('שם ארוך מדי');

    write('שם קצר');
    await pass(SAVE_AFTER_MS);
    expect(draft().saveState).toBe('saving');
    expect(draft().refusal).toBe('');
    expect(server.asked[1].work).toMatchObject({ id: 7, revision: 3, text: 'שם קצר' });
    await server.asked[1].answer({ kind: 'saved', id: 7, revision: 4 });
    expect(draft().saveState).toBe('saved');
  });

  it('whose end nobody knows keeps it editable too, without words', async () => {
    const { server, draft, write } = mount();
    write('שלום');
    await pass(SAVE_AFTER_MS);

    await server.asked[0].drop();

    expect(draft().saveState).toBe('failed');
    expect(draft().refusal).toBe('');
    await act(async () => void draft().keep());
    await server.asked[1].answer({ kind: 'saved', id: 7, revision: 1 });
    expect(draft().saveState).toBe('saved');
    expect(window.history.replaceState).toHaveBeenCalledWith(null, '', '/notes/7');
  });

  it('on the way out keeps what she wrote as unsaved, for the next screen', async () => {
    const { server, write, unmount, keepUnsaved, forgetUnsaved, onLeft } = mount();
    write('שלום');
    unmount();
    expect(keepUnsaved).toHaveBeenLastCalledWith({ path: NEW_PATH, work: { ...blank, text: 'שלום' }, isSaving: true });

    await server.asked[0].answer({ kind: 'refused', text: 'השם ארוך מדי.' });

    expect(forgetUnsaved).toHaveBeenLastCalledWith(NEW_PATH);
    expect(keepUnsaved).toHaveBeenLastCalledWith({ path: NEW_PATH, work: { ...blank, text: 'שלום' }, isSaving: false });
    expect(onLeft).not.toHaveBeenCalled();
  });
});

describe('keeping it as a draft of its own', () => {
  const keptPath = { path: '/notes/7', work: kept, isUnsaved: false };

  it('writes a new draft even when nothing changed, and leaves the old one as it was', async () => {
    const { server, draft } = mount(undefined, keptPath, { keepsUntouched: true });
    let end: SaveEnd | null = null;

    await act(async () => void draft().keepAsNew({}).then((result) => (end = result)));

    expect(server.asked).toHaveLength(1);
    expect(server.asked[0].work).toEqual({ ...kept, id: null, revision: null });
    await server.asked[0].answer({ kind: 'saved', id: 8, revision: 1 });
    expect(end).toEqual({ kind: 'kept' });
    expect(draft().latest()).toMatchObject({ id: 8, revision: 1, text: 'שלום' });
    expect(window.history.replaceState).toHaveBeenCalledWith(null, '', '/notes/8');
  });

  it('takes what is new about the copy with it', async () => {
    const { server, draft } = mount(undefined, keptPath, { keepsUntouched: true });
    await act(async () => void draft().keepAsNew({ text: 'עותק' }));
    expect(server.asked[0].work).toEqual({ ...kept, id: null, revision: null, text: 'עותק' });
  });

  it('without keepsUntouched, a new draft nobody touched is not written', async () => {
    const { server, draft } = mount();
    let end: SaveEnd | null = null;
    await act(async () => void draft().keep().then((result) => (end = result)));
    await pass(SAVE_AFTER_MS);
    expect(server.asked).toHaveLength(0);
    expect(end).toEqual({ kind: 'kept' });
  });
});

describe('the last save, on the way out', () => {
  it.each<[string, SaveAnswer, SaveEnd]>([
    ['kept everything', { kind: 'saved', id: 7, revision: 1 }, { kind: 'kept' }],
    ['kept the words without the picture', { kind: 'saved', id: 7, revision: 1, pictureProblem: 'התמונה פגומה.' }, { kind: 'withoutPicture', problem: 'התמונה פגומה.' }],
  ])('when the server %s, hands the kept draft to the next screen and keeps nothing as unsaved', async (_, answer, end) => {
    const { server, write, choose, unmount, keepUnsaved, forgetUnsaved, onLeft } = mount();
    write('שלום');
    choose(fileOf('first'));
    unmount();
    expect(keepUnsaved).toHaveBeenCalledTimes(1);
    expect(keepUnsaved).toHaveBeenLastCalledWith(expect.objectContaining({ path: NEW_PATH, isSaving: true }));

    await server.asked[0].answer(answer);

    expect(forgetUnsaved).toHaveBeenLastCalledWith(NEW_PATH);
    expect(keepUnsaved).toHaveBeenCalledTimes(1);
    expect(onLeft).toHaveBeenCalledTimes(1);
    expect(onLeft).toHaveBeenCalledWith(7, expect.objectContaining({ id: 7, revision: 1, text: 'שלום' }), end);
    // The screen is gone: its address is not changed any more.
    expect(window.history.replaceState).not.toHaveBeenCalled();
  });
});
