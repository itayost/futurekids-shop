import { Mail, Pencil } from 'lucide-react';

// The picture of an email, or a sign of what it is until it has one.
export function EmailThumb({ imageUrl, isDraft }: { imageUrl: string | null; isDraft: boolean }) {
  const frame = 'h-14 w-11 shrink-0 rounded-md border-2 border-ink';
  if (imageUrl) {
    // eslint-disable-next-line @next/next/no-img-element -- already small, and kept outside this site
    return <img src={imageUrl} alt="" loading="lazy" className={`${frame} object-cover`} />;
  }
  const Icon = isDraft ? Pencil : Mail;
  return (
    <span className={`${frame} flex items-center justify-center bg-field-fill text-quiet`}>
      <Icon aria-hidden className="h-5 w-5" />
    </span>
  );
}
