import { useCallback, useEffect, useRef, useState } from 'react';
import { MAX_IMAGE_BYTES, type DraftProblem } from '@/lib/wa-marketing/compose';

const TEXT = {
  big: 'התמונה גדולה מדי: עד 4MB.',
  type: 'התמונה צריכה להיות JPG או PNG.',
} as const;

interface Chosen {
  file: File;
  url: string;
}

/** Problems with a chosen image, the same ones the server reports. */
export function imageProblems(file: File | null): DraftProblem[] {
  if (!file) return [];
  if (file.size > MAX_IMAGE_BYTES) return [{ field: 'image', text: TEXT.big }];
  if (file.type !== 'image/jpeg' && file.type !== 'image/png') return [{ field: 'image', text: TEXT.type }];
  return [];
}

/**
 * The image the person picked and an address to show it at. The address is
 * released when the image changes and when the page goes away.
 */
export function useChosenImage() {
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const urlRef = useRef<string | null>(null);

  const choose = useCallback((file: File | null) => {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = file ? URL.createObjectURL(file) : null;
    setChosen(file && urlRef.current ? { file, url: urlRef.current } : null);
  }, []);

  useEffect(
    () => () => {
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    },
    [],
  );

  return { file: chosen?.file ?? null, url: chosen?.url ?? null, choose };
}
