import { useCallback } from 'react';
import { useDraftEngine, type DraftStart as StartOf, type SaveAnswer } from '@/lib/admin/draft-engine';
import { editMessagePath } from '@/lib/admin/path';
import { saveDraft } from '@/lib/admin/whatsapp-api';
import type { DraftProblem, MessageDraft } from '@/lib/wa-marketing/compose';
import { useUnsaved } from '../../UnsavedProvider';
import { useWhatsapp } from '../WhatsappProvider';
import { asMessage, newEditor, type Work } from './work';

export type DraftStart = StartOf<Work>;

type Guarded = <T>(work: Promise<T>) => Promise<T>;

// What the WhatsApp server said, in the words of the engine. It throws when
// the draft was not kept.
async function sendDraft(work: Work, guarded: Guarded): Promise<SaveAnswer> {
  const result = await guarded(saveDraft({ ...work, picture: work.picture && work.picture.source }));
  if (result.kind === 'gone') return { kind: 'gone', text: '' };
  if (result.kind === 'saved') return { kind: 'saved', id: result.id, revision: result.revision, imageUrl: result.imageUrl };
  // Only a picture is refused here, and the words must not be lost with it.
  if (!work.picture) throw new Error('The draft was refused');
  return { kind: 'pictureRefused', problem: result.problems.map(({ text }: DraftProblem) => text).join(' ') };
}

// A message that is being written. It keeps itself on the server a moment after
// the last change, and on the way out.
export function useDraft(start: DraftStart) {
  const { guarded, showMessage, setNotice } = useWhatsapp();
  const { keepUnsaved, forgetUnsaved } = useUnsaved();
  const { work, saveState, pictureProblem, edit: change, setPicture, keep, keepAsNew: asNew, loseIt, letGo, latest } =
    useDraftEngine<Work>({
      start,
      name: 'draft',
      save: (sending) => sendDraft(sending, guarded),
      pathOf: editMessagePath,
      keepUnsaved,
      forgetUnsaved,
      onLeft: (id, left, end) => {
        showMessage(asMessage(id, left));
        if (end.kind === 'withoutPicture') setNotice(`ההודעה נשמרה בלי התמונה. ${end.problem}`);
      },
      // Also a copy nobody touched yet.
      keepsUntouched: true,
    });

  const edit = useCallback(
    (changes: Partial<MessageDraft>) => change({ draft: { ...latest().draft, ...changes } }),
    [change, latest]
  );

  // Writes it as a message of its own.
  const keepAsNew = useCallback(() => asNew({ editor: newEditor() }), [asNew]);

  const { draft, picture, id } = work;
  return { draft, picture, id, saveState, pictureProblem, edit, setPicture, keep, keepAsNew, loseIt, letGo, latest };
}
