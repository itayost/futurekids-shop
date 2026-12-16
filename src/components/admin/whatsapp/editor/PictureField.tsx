import { useEffect, useId } from 'react';
import { ImagePlus } from 'lucide-react';
import { SECOND, TEXT } from '../../styles';
import { PICTURE_TYPES, readyPicture, type PictureLimit } from './picture';
import type { Picture } from './work';

interface Props {
  picture: Picture | null;
  problem: string | null;
  onChange: (picture: Picture | null, problem?: string) => void;
  inputRef: React.Ref<HTMLInputElement>;
  // WhatsApp's, unless the screen says otherwise.
  limit?: PictureLimit;
  label?: string;
}

export function PictureField({ picture, problem, onChange, inputRef, limit, label = 'תמונה' }: Props) {
  const id = useId();
  const url = picture?.url;

  // A chosen file is shown from memory, until it is on the server.
  useEffect(() => {
    if (!url?.startsWith('blob:')) return;
    return () => URL.revokeObjectURL(url);
  }, [url]);

  const choose = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    const ready = await readyPicture(file, limit);
    // So that the same file can be chosen again.
    input.value = '';
    if (typeof ready === 'string') return onChange(picture, ready);
    onChange({ url: URL.createObjectURL(ready), source: { file: ready } });
  };

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-[15px] font-bold text-ink-strong">
        {label} <span className="font-normal text-quiet">(לא חובה)</span>
      </label>
      <div className="flex items-center gap-3.5 rounded-xl border-2 border-ink bg-white p-2.5 has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus">
        <input
          ref={inputRef}
          id={id}
          type="file"
          accept={PICTURE_TYPES}
          onChange={choose}
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem ? `${id}-note` : undefined}
          className="sr-only"
        />
        {url && (
          // eslint-disable-next-line @next/next/no-img-element -- a file that was just chosen, or kept outside this site
          <img src={url} alt="" className="h-[76px] w-[58px] shrink-0 rounded-md border-2 border-ink object-cover" />
        )}
        {url ? (
          <div className="flex min-w-0 flex-wrap items-center gap-x-[18px]">
            <label htmlFor={id} className={`${TEXT} cursor-pointer`}>
              להחליף
            </label>
            <button type="button" onClick={() => onChange(null)} className={TEXT}>
              להסיר תמונה
            </button>
          </div>
        ) : (
          <label htmlFor={id} className={`${SECOND} cursor-pointer`}>
            <ImagePlus aria-hidden className="h-5 w-5" />
            לבחור תמונה
          </label>
        )}
      </div>
      {problem && (
        <p id={`${id}-note`} className="text-sm font-bold leading-normal text-brick">
          {problem}
        </p>
      )}
    </div>
  );
}
