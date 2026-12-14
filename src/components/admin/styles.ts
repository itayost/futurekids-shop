// The few looks every admin screen shares. Colours are the tokens in globals.css.
const BUTTON =
  'inline-flex items-center justify-center gap-2 rounded-xl border-2 border-ink text-center transition-[transform,box-shadow,background-color] duration-100 motion-reduce:transition-none disabled:cursor-default disabled:border-quiet disabled:bg-rule disabled:text-quiet disabled:shadow-none';
const PRESS = 'hover:-translate-x-px hover:-translate-y-px active:translate-x-0.5 active:translate-y-0.5 active:shadow-[1px_1px_0_0_#545454] disabled:translate-x-0 disabled:translate-y-0';

export const PRIMARY = `${BUTTON} ${PRESS} min-h-[54px] bg-marker-pink-deep px-5 py-2 text-lg font-black text-white shadow-[4px_4px_0_0_#545454] hover:bg-[#be185d]`;
export const SECOND = `${BUTTON} ${PRESS} min-h-12 bg-white px-4 py-2 font-bold text-ink-strong shadow-[2px_2px_0_0_#545454] hover:bg-yellow-100`;
export const DANGER = `${BUTTON} ${PRESS} min-h-[50px] bg-brick px-4 py-2 text-[17px] font-black text-white shadow-[4px_4px_0_0_#545454] hover:bg-[#9c2f2d]`;
export const TEXT =
  'inline-flex min-h-11 items-center gap-2 px-1 text-[15px] font-bold text-ink underline underline-offset-4 hover:text-ink-strong disabled:text-quiet disabled:no-underline';

const CARD_SHAPE = 'rounded-2xl border-4 bg-white';
export const CARD = `${CARD_SHAPE} border-ink shadow-[6px_6px_0_0_#545454]`;
export const ALARM_CARD = `${CARD_SHAPE} border-brick shadow-[6px_6px_0_0_#b83c3a]`;
export const SHEET = 'overflow-hidden rounded-[14px] border-2 border-ink bg-white divide-y divide-rule';
export const ERROR = 'rounded-xl border-2 border-brick bg-brick-wash px-4 py-3 font-bold text-ink-strong';
// The box of an error is there before the error is, so that a screen reader
// hears it come. While it is empty it takes no place among the others.
export const LIVE = 'empty:absolute';
// Worth knowing, and nothing went wrong.
export const NOTE = 'rounded-xl border-2 border-ink bg-pink-wash px-4 py-3 leading-normal text-ink-strong';
