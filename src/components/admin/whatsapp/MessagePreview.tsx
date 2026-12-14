import { SquareArrowOutUpLeft } from 'lucide-react';
import { toPreviewBody } from '@/lib/wa-marketing/compose';
import type { MarketingMessage } from '@/lib/wa-marketing/types';
import { MARKETING_FOOTER_TEXT } from '@/lib/whatsapp/consent-text';
import { OPT_OUT_BUTTON_LABEL } from '@/lib/whatsapp/opt-out-text';

// The colours of WhatsApp itself.
const BUTTON = 'flex min-h-[42px] items-center justify-center gap-2 rounded-[10px] bg-white px-3 py-2 text-center text-[15px] font-bold text-[#0369a1]';

interface Props {
  // As written, with the name token: an example name takes its place.
  body: string;
  imageUrl: string | null;
  buttonLabel: string;
}

// How the message looks on a customer's phone. What was written is drawn as
// text, whatever it holds.
export function MessagePreview({ body, imageUrl, buttonLabel }: Props) {
  const text = toPreviewBody(body).trim();
  const label = buttonLabel.trim();

  return (
    <div className="flex max-w-[380px] flex-col gap-1 rounded-2xl border-2 border-ink bg-[#e6efdc] p-2.5">
      <div className="flex flex-col gap-2 rounded-xl bg-white p-1.5">
        {imageUrl && (
          // eslint-disable-next-line @next/next/no-img-element -- a file that was just chosen, or kept outside this site
          <img src={imageUrl} alt="התמונה של ההודעה" className="aspect-[1.4] w-full rounded-lg object-cover" />
        )}
        <p dir="auto" className="whitespace-pre-wrap px-1 leading-normal text-[#262626] [overflow-wrap:anywhere]">
          {text || <span className="text-quiet">כאן יופיע מה שכותבים.</span>}
        </p>
        <p className="px-1 pb-1 text-[13px] leading-normal text-quiet">{MARKETING_FOOTER_TEXT}</p>
      </div>
      {label !== '' && (
        <span className={BUTTON}>
          <SquareArrowOutUpLeft aria-hidden className="h-4 w-4 shrink-0" />
          <span className="min-w-0 break-words">{label}</span>
        </span>
      )}
      <span className={BUTTON}>{OPT_OUT_BUTTON_LABEL}</span>
    </div>
  );
}

export const previewOf = ({ body, imageUrl, button }: MarketingMessage): Props => ({
  body,
  imageUrl,
  buttonLabel: button?.label ?? '',
});
