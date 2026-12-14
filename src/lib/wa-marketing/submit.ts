import { describeError, redact } from '@/lib/cart-sequence/redact';
import { WhatsAppSendError, WhatsAppTokenError } from '@/lib/whatsapp/graph';
import type { MessageImage, TemplateApi } from '@/lib/whatsapp/template-api';
import { EXAMPLE_NAME, checkDraft, metaTemplateName, toMetaBody, usesName, type DraftProblem, type MessageDraft } from './compose';
import type { storeImage } from './images';
import {
  NOT_SENT_NOTE,
  UNKNOWN_OUTCOME_NOTE,
  deleteDraft,
  fromMetaStatus,
  insertDraft,
  listMessages,
  setMessageStatus,
  syncMessages,
} from './messages';

export type SubmitResult =
  | { ok: true; id: number }
  | { ok: false; problems: DraftProblem[] }
  | { ok: false; metaError: string };

const IMAGE_NOT_STORED: DraftProblem = { field: 'image', text: 'לא הצלחנו לשמור את התמונה. נסו שוב.' };

/**
 * Three endings: Meta refused with a code (its reason); nothing was sent
 * (no token, or the upload failed before creation); or creation was tried and
 * nobody knows.
 */
function failureNote(error: unknown, creationAttempted: boolean): string {
  if (error instanceof WhatsAppTokenError) return NOT_SENT_NOTE;
  const refusedWithCode = error instanceof WhatsAppSendError && error.code !== null;
  if (!refusedWithCode) return creationAttempted ? UNKNOWN_OUTCOME_NOTE : NOT_SENT_NOTE;
  return refusalReason(error as WhatsAppSendError);
}

function refusalReason(error: WhatsAppSendError): string {
  const own = error.userMessage ? redact(error.userMessage).trim() : '';
  return own !== '' ? own : `Meta לא קיבלה את ההודעה (קוד ${error.code}).`;
}

/** A failed sync must not stop a message from being sent; the stored statuses are just older. */
async function trySync(api: Pick<TemplateApi, 'list'>): Promise<void> {
  try {
    await syncMessages(api);
  } catch (error) {
    console.error('WhatsApp message sync failed:', describeError(error));
  }
}

export async function submitMessage(
  input: { draft: MessageDraft; image: MessageImage | null; replacesId: number | null },
  deps: { api: TemplateApi; storeImage: typeof storeImage; now: () => Date },
): Promise<SubmitResult> {
  const { draft, image, replacesId } = input;

  await trySync(deps.api);

  const sent = (await listMessages()).filter((message) => message.status !== 'draft');
  const problems = checkDraft(draft, sent.map((message) => toMetaBody(message.body)));
  if (problems.length > 0) return { ok: false, problems };

  const name = metaTemplateName(deps.now());

  let imageUrl: string | null = null;
  if (image) {
    try {
      imageUrl = await deps.storeImage(image, name);
    } catch (error) {
      console.error('WhatsApp image storage failed:', describeError(error));
      return { ok: false, problems: [IMAGE_NOT_STORED] };
    }
  }

  const id = await insertDraft({ name, draft, imageUrl });

  let creationAttempted = false;
  try {
    const headerHandle = image ? await deps.api.uploadImage(image) : null;
    const label = draft.buttonLabel.trim();
    const url = draft.buttonUrl.trim();
    // Written first: if this run dies after Meta got the message, the row still says so.
    await setMessageStatus(id, 'draft', UNKNOWN_OUTCOME_NOTE);
    creationAttempted = true;
    const created = await deps.api.create({
      name,
      metaBody: toMetaBody(draft.body),
      usesName: usesName(draft.body),
      exampleName: EXAMPLE_NAME,
      button: label !== '' && url !== '' ? { label, url } : null,
      headerHandle,
    });
    const next = fromMetaStatus(created.status);
    await setMessageStatus(id, next.status === 'unavailable' ? 'pending' : next.status, '');
  } catch (error) {
    console.error('WhatsApp message submit failed:', describeError(error));
    const note = failureNote(error, creationAttempted);
    await setMessageStatus(id, 'draft', note);
    return { ok: false, metaError: note };
  }

  if (replacesId !== null) {
    try {
      await deleteDraft(replacesId);
    } catch (error) {
      // Meta has the new message; a leftover old draft is harmless.
      console.error('WhatsApp old draft removal failed:', describeError(error));
    }
  }
  return { ok: true, id };
}
