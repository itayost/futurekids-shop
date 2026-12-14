import localFont from 'next/font/local';

// Google's own files, kept here so a build never depends on Google answering.
// One file per script, joined in the font stack in globals.css, which also
// holds the stand-in shown while they load. next/font needs these options
// written out as literals.
const rubikHebrew = localFont({
  src: './rubik/rubik-hebrew.woff2',
  variable: '--font-rubik-hebrew',
  weight: '400 900',
  display: 'swap',
  adjustFontFallback: false,
  declarations: [{ prop: 'unicode-range', value: 'U+0307, U+0590-05FF, U+20AA, U+25CC, U+FB1D-FB4F' }],
});

const rubikLatin = localFont({
  src: './rubik/rubik-latin.woff2',
  variable: '--font-rubik-latin',
  weight: '400 900',
  display: 'swap',
  adjustFontFallback: false,
  declarations: [
    {
      prop: 'unicode-range',
      value:
        'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD',
    },
  ],
});

/** Sets the two CSS variables the site's font stack reads. */
export const rubikVariables = `${rubikHebrew.variable} ${rubikLatin.variable}`;
