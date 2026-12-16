import { MessageCircle, Pencil } from 'lucide-react';
import type { MarketingMessage } from '@/lib/wa-marketing/types';

const SIZES = {
  small: { box: 'h-14 w-11 rounded-md', icon: 'h-5 w-5' },
  large: { box: 'h-[84px] w-16 rounded-md md:h-[152px] md:w-[116px]', icon: 'h-7 w-7 md:h-10 md:w-10' },
};

// The picture of a message, or a sign in its place.
export function Thumb({ message, size = 'small' }: { message: MarketingMessage; size?: keyof typeof SIZES }) {
  const { box, icon } = SIZES[size];
  const frame = `${box} shrink-0 border-2 border-ink`;
  if (message.imageUrl) {
    // eslint-disable-next-line @next/next/no-img-element -- already small, and kept outside this site
    return <img src={message.imageUrl} alt="" loading="lazy" className={`${frame} object-cover`} />;
  }
  const Icon = message.status === 'draft' ? Pencil : MessageCircle;
  return (
    <span className={`${frame} flex items-center justify-center bg-field-fill text-quiet`}>
      <Icon aria-hidden className={icon} />
    </span>
  );
}
