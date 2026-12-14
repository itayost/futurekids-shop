import { describeError, redact } from '@/lib/cart-sequence/redact';
import { WhatsAppSendError } from '@/lib/whatsapp/graph';
import type { MessageImage, TemplateApi } from '@/lib/whatsapp/template-api';
import { checkDraft, metaTemplateName, toMetaBody, usesName, type DraftProblem, type MessageDraft } from './compose';
import type { storeImage } from './images';
import { deleteDraft, fromMetaStatus, insertDraft, listMessages, setMessageStatus, syncMessages } from './messages';

export type SubmitResult =
  | { ok: true; id: number }
  | { ok: false; problems: DraftProblem[] }
  | { ok: false; metaError: string };

const UNKNOWN_OUTCOME_NOTE = 'לא ברור אם ההודעה הגיעה ל-Meta. רעננו את הדף בעוד כמה דקות.';
const IMAGE_NOT_STORED: DraftProblem = { field: 'image', text: 'לא הצלחנו לשמור את התמונה. נסו שוב.' };

function refusalNote(error: unknown): string {
  if (!(error instanceof WhatsAppSendError) || error.code === null) return UNKNOWN_OUTCOME_NOTE;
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
    } catch {
      return { ok: false, problems: [IMAGE_NOT_STORED] };
    }
  }

  const id = await insertDraft({ name, draft, imageUrl });

  try {
    const headerHandle = image ? await deps.api.uploadImage(image) : null;
    const label = draft.buttonLabel.trim();
    const url = draft.buttonUrl.trim();
    const created = await deps.api.create({
      name,
      metaBody: toMetaBody(draft.body),
      usesName: usesName(draft.body),
      button: label !== '' && url !== '' ? { label, url } : null,
      headerHandle,
    });
    const next = fromMetaStatus(created.status);
    await setMessageStatus(id, next.status === 'unavailable' ? 'pending' : next.status, '');
  } catch (error) {
    const note = refusalNote(error);
    await setMessageStatus(id, 'draft', note);
    return { ok: false, metaError: note };
  }

  if (replacesId !== null) await deleteDraft(replacesId);
  return { ok: true, id };
}
