import type { EmailContent, EmailProblem } from './types';

export const LIMITS = {
  name: 80,
  subject: 120,
  preheader: 150,
  headline: 120,
  body: 5000,
  buttonLabel: 25,
  buttonUrl: 2000,
} as const;

/** Room for a text that is still too long: the owner shortens it, the server never cuts it. */
export const OVERSHOOT = 4;
type TextField = keyof typeof LIMITS;
/** The most a field takes at all. Past it the drafts route answers 400. */
export const ceilingOf = (field: TextField): number => LIMITS[field] * OVERSHOOT;

export const SUBJECT_PREFIX = 'פרסומת: ';
export const TEST_PREFIX = 'בדיקה · ';
export const NAME_TOKEN = '«שם פרטי»';

const REQUIRED_TEXT = 'צריך למלא את השדה הזה.';
const HTTPS_TEXT = 'הקישור צריך להתחיל ב-https://';

// The prefix as the owner may type it anyway, with or without the space.
const TYPED_PREFIX = new RegExp(`^${SUBJECT_PREFIX.trim()}\\s*`);

/** The subject without a typed leading prefix: what the owner wrote after it. */
const bareSubject = (subject: string): string => subject.trim().replace(TYPED_PREFIX, '');

/** The subject as sent and previewed: the prefix once, added by code, even if it was typed too. */
export function fullSubject(subject: string, kind: 'real' | 'test'): string {
  const base = `${SUBJECT_PREFIX}${bareSubject(subject)}`;
  return kind === 'test' ? `${TEST_PREFIX}${base}` : base;
}

export function applyName(text: string, firstName: string): string {
  const name = firstName.trim();
  if (name) return text.split(NAME_TOKEN).join(name);
  return text.split(` ${NAME_TOKEN}`).join('').split(NAME_TOKEN).join('');
}

function isHttps(value: string): boolean {
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

type Rule = { field: keyof typeof LIMITS; required: boolean };

const RULES: Rule[] = [
  { field: 'subject', required: true },
  { field: 'preheader', required: false },
  { field: 'headline', required: true },
  { field: 'body', required: true },
  { field: 'buttonLabel', required: true },
  { field: 'buttonUrl', required: true },
  { field: 'name', required: false },
];

export function emailProblems(content: EmailContent): EmailProblem[] {
  const problems: EmailProblem[] = [];
  for (const { field, required } of RULES) {
    const value = content[field];
    const limit = LIMITS[field];
    // A subject of only the typed prefix would go out as the prefix with nothing after it.
    const written = field === 'subject' ? bareSubject(value) : value;
    if (required && written.trim() === '') {
      problems.push({ field, text: REQUIRED_TEXT });
    } else if (value.length > limit) {
      problems.push({ field, text: `עד ${limit} תווים.` });
    } else if (field === 'buttonUrl' && !isHttps(value.trim())) {
      problems.push({ field, text: HTTPS_TEXT });
    }
  }
  return problems;
}
