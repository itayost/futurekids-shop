import { useCallback } from 'react';
import { useDraftEngine, type DraftStart, type SaveAnswer } from '@/lib/admin/draft-engine';
import { fetchEmail, postDraft } from '@/lib/admin/emails-api';
import { emailPath } from '@/lib/admin/path';
import { useUnsaved } from '../UnsavedProvider';
import { formOf, type EmailText, type EmailWork } from './email-work';
import { useEmails } from './EmailsProvider';

const CONFLICT = 409;

export type EmailDraftStart = DraftStart<EmailWork>;

type Guarded = <T>(work: Promise<T>) => Promise<T>;

// What the email server said, in the words of the engine. It throws when
// nothing is known about what became of the draft.
async function sendDraft(work: EmailWork, guarded: Guarded): Promise<SaveAnswer> {
  const result = await guarded(postDraft(formOf(work)));
  if (!('kind' in result)) {
    return { kind: 'saved', id: result.id, revision: result.revision, pictureProblem: result.imageProblem?.text };
  }
  if (result.kind === 'unclear') throw new Error('The email draft was not kept');
  // Only a conflict says the draft is not this screen's any more. Any
  // other refusal leaves it editable, kept as unsaved, with the words.
  return result.status === CONFLICT ? { kind: 'gone', text: result.text } : { kind: 'refused', text: result.text };
}

// An email that is being written. It keeps itself on the server a moment after
// the last change, and on the way out.
export function useEmailDraft(start: EmailDraftStart) {
  const { guarded, reload } = useEmails();
  const { keepUnsavedEmail, forgetUnsavedEmail } = useUnsaved();
  const { work, saveState, goneText, refusal, pictureProblem, edit: change, setPicture, keep, letGo, latest } =
    useDraftEngine<EmailWork>({
      start,
      name: 'email draft',
      save: (sending) => sendDraft(sending, guarded),
      pathOf: emailPath,
      keepUnsaved: keepUnsavedEmail,
      forgetUnsaved: forgetUnsavedEmail,
      // The list has the draft now.
      onLeft: () => void reload(),
      storedUrl: async (id) => (await guarded(fetchEmail(id))).email.content.imageUrl,
    });

  const edit = useCallback(
    (changes: Partial<EmailText>) => change({ text: { ...latest().text, ...changes } }),
    [change, latest]
  );

  const { text, picture, id } = work;
  return { text, picture, id, saveState, goneText, refusal, pictureProblem, edit, setPicture, keep, letGo, latest };
}
