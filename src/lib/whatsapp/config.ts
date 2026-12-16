/** A token set in the environment, or one fetched from the nexora hub that connected the number. */
export type TokenSource =
  | { kind: 'static'; accessToken: string }
  | { kind: 'hub'; hubUrl: string; apiKey: string };

/** What the webhook needs to read replies and confirm an opt-out. */
export interface WebhookConfig {
  phoneNumberId: string;
  token: TokenSource;
  appSecret: string;
  verifyToken: string;
  dryRun: boolean;
}

/** Everything the cart reminders need: the webhook's settings plus approved templates. */
export interface WhatsAppConfig extends WebhookConfig {
  cartTemplates: string[];
}

type Env = Record<string, string | undefined>;

const CART_TEMPLATE_KEYS = [
  'WHATSAPP_CART_TEMPLATE_STEP1',
  'WHATSAPP_CART_TEMPLATE_STEP2',
  'WHATSAPP_CART_TEMPLATE_STEP3',
] as const;

function read(env: Env, key: string): string | null {
  const value = env[key];
  return value ? value : null;
}

function isHttpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * WHATSAPP_ACCESS_TOKEN wins; otherwise both hub settings are needed.
 * WHATSAPP_HUB_URL is the hub's https origin; any path on it is ignored.
 */
function tokenSource(env: Env): TokenSource | null {
  const accessToken = read(env, 'WHATSAPP_ACCESS_TOKEN');
  if (accessToken) return { kind: 'static', accessToken };

  const hubUrl = read(env, 'WHATSAPP_HUB_URL');
  const apiKey = read(env, 'WHATSAPP_HUB_API_KEY');
  if (!hubUrl || !apiKey) return null;
  if (!isHttpsUrl(hubUrl)) {
    console.warn('[whatsapp] WHATSAPP_HUB_URL must be an https address; WhatsApp stays off');
    return null;
  }
  return { kind: 'hub', hubUrl, apiKey };
}

/**
 * Meta's webhook check needs only the verify token. The hub runs that check
 * while it connects the number, before the number id or the token exist here.
 */
export function loadVerifyToken(env: Env = process.env): string | null {
  return read(env, 'WHATSAPP_VERIFY_TOKEN');
}

/** Null until the number, its token, the app secret and the verify token are all set. */
export function loadWebhookConfig(env: Env = process.env): WebhookConfig | null {
  const phoneNumberId = read(env, 'WHATSAPP_PHONE_NUMBER_ID');
  const appSecret = read(env, 'WHATSAPP_APP_SECRET');
  const verifyToken = loadVerifyToken(env);
  const token = tokenSource(env);
  if (!phoneNumberId || !appSecret || !verifyToken || !token) return null;

  return {
    phoneNumberId,
    token,
    appSecret,
    verifyToken,
    dryRun: env.WHATSAPP_DRY_RUN !== 'false',
  };
}

/**
 * Null when WhatsApp is not fully configured, templates included. Only the
 * exact value "false" for WHATSAPP_DRY_RUN turns real sending on.
 */
export function loadWhatsAppConfig(env: Env = process.env): WhatsAppConfig | null {
  const webhook = loadWebhookConfig(env);
  if (!webhook) return null;

  const cartTemplates: string[] = [];
  for (const key of CART_TEMPLATE_KEYS) {
    const template = read(env, key);
    if (!template) break;
    cartTemplates.push(template);
  }
  if (cartTemplates.length === 0) return null;

  return { ...webhook, cartTemplates };
}

/** What marketing campaigns need: the webhook's settings (so opt-outs can arrive) plus the account and limits. */
export interface MarketingConfig extends WebhookConfig {
  wabaId: string;
  /** Null turns image headers off. */
  appId: string | null;
  sendsPerMinute: number;
  dailyCap: number;
}

const DEFAULT_SENDS_PER_MINUTE = 30;
const DEFAULT_DAILY_CAP = 200;

function positiveInteger(value: string | null, fallback: number): number {
  if (value === null || !/^\d+$/.test(value)) return fallback;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

/** Null where the webhook is not configured, or the WhatsApp business account id is missing. */
export function loadMarketingConfig(env: Env = process.env): MarketingConfig | null {
  const webhook = loadWebhookConfig(env);
  const wabaId = read(env, 'WHATSAPP_WABA_ID');
  if (!webhook || !wabaId) return null;

  return {
    ...webhook,
    wabaId,
    appId: read(env, 'WHATSAPP_APP_ID'),
    sendsPerMinute: positiveInteger(read(env, 'CAMPAIGN_SEND_RATE_PER_MINUTE'), DEFAULT_SENDS_PER_MINUTE),
    dailyCap: positiveInteger(read(env, 'CAMPAIGN_DAILY_CAP'), DEFAULT_DAILY_CAP),
  };
}
