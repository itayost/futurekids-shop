import localFont from 'next/font/local';

// Hand-lettered display face echoing the cover titles of the riddles book.
// Its own module, so only the riddles page preloads it. Split as in rubik.ts;
// Latin comes last in the stack and brings the stand-in.
const karantinaHebrew = localFont({
  src: './karantina/karantina-hebrew.woff2',
  variable: '--font-hand-hebrew',
  weight: '700',
  display: 'swap',
  adjustFontFallback: false,
  declarations: [{ prop: 'unicode-range', value: 'U+0307, U+0590-05FF, U+20AA, U+25CC, U+FB1D-FB4F' }],
});

const karantinaLatin = localFont({
  src: './karantina/karantina-latin.woff2',
  variable: '--font-hand-latin',
  weight: '700',
  display: 'swap',
  declarations: [
    {
      prop: 'unicode-range',
      value:
        'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD',
    },
  ],
});

/** Sets the two CSS variables the `.hand` class reads. */
export const handVariables = `${karantinaHebrew.variable} ${karantinaLatin.variable}`;
