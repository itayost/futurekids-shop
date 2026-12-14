import { describe, expect, it } from 'vitest';
import { statusNoteText } from './statusNote';

describe('statusNoteText', () => {
  it.each([
    ['ABUSIVE_CONTENT', 'Meta דחתה: התוכן נחשב פוגעני.'],
    ['INCORRECT_CATEGORY', 'Meta דחתה: הקטגוריה לא מתאימה לתוכן.'],
    ['INVALID_FORMAT', 'Meta דחתה: מבנה ההודעה לא תקין.'],
    ['PROMOTIONAL', 'Meta דחתה: התוכן שיווקי מדי.'],
    ['SCAM', 'Meta דחתה: ההודעה נראית כמו הונאה.'],
    ['TAG_CONTENT_MISMATCH', 'Meta דחתה: השפה או הקטגוריה לא תואמות לתוכן.'],
    ['', 'Meta דחתה את ההודעה בלי לציין סיבה.'],
    ['NONE', 'Meta דחתה את ההודעה בלי לציין סיבה.'],
    ['SOMETHING_NEW', 'Meta דחתה את ההודעה (SOMETHING_NEW).'],
  ])('rejected %s', (note, text) => {
    expect(statusNoteText('rejected', note)).toBe(text);
  });

  it('translates the unavailable codes and leaves others as they are', () => {
    expect(statusNoteText('unavailable', 'PAUSED')).toBe('Meta השהתה את ההודעה.');
    expect(statusNoteText('unavailable', 'DISABLED')).toBe('Meta השביתה את ההודעה.');
    expect(statusNoteText('unavailable', 'other')).toBe('other');
  });

  it('leaves the note of other statuses as it is', () => {
    expect(statusNoteText('pending', 'INVALID_FORMAT')).toBe('INVALID_FORMAT');
    expect(statusNoteText('approved', '')).toBe('');
  });
});
