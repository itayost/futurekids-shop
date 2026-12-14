import { toPreviewBody } from '@/lib/wa-marketing/compose';
import { MARKETING_FOOTER_TEXT } from '@/lib/whatsapp/consent-text';
import { OPT_OUT_BUTTON_LABEL } from '@/lib/whatsapp/opt-out-text';

interface MessagePreviewProps {
  /** As written, with the name token: the preview swaps in an example name. */
  body: string;
  imageUrl: string | null;
  buttonLabel: string;
}

const BUTTON = 'block rounded-lg bg-white text-center text-sm font-bold text-sky-700 py-2 shadow-sm';

/** How the message looks in WhatsApp. The text is always rendered as text. */
export function MessagePreview({ body, imageUrl, buttonLabel }: MessagePreviewProps) {
  const label = buttonLabel.trim();

  return (
    <div data-testid="message-preview" className="max-w-sm rounded-2xl bg-[#e7f5dc] border-2 border-[#545454] p-2 space-y-2">
      {imageUrl && (
        // eslint-disable-next-line @next/next/no-img-element -- a local blob preview, not a site image
        <img src={imageUrl} alt="התמונה שנבחרה להודעה" className="w-full rounded-lg object-cover" />
      )}
      <p dir="auto" className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] px-1 text-gray-900">
        {toPreviewBody(body)}
      </p>
      <p dir="rtl" className="px-1 text-xs text-gray-600">
        {MARKETING_FOOTER_TEXT}
      </p>
      {label !== '' && <span className={`${BUTTON} break-words`}>{label}</span>}
      <span className={BUTTON}>{OPT_OUT_BUTTON_LABEL}</span>
    </div>
  );
}
