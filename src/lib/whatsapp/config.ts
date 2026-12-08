export interface WhatsAppConfig {
  phoneNumberId: string;
  accessToken: string;
  appSecret: string;
  verifyToken: string;
  cartTemplates: string[];
  dryRun: boolean;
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

/**
 * Returns null when WhatsApp is not fully configured. Only the exact value
 * "false" for WHATSAPP_DRY_RUN turns real sending on.
 */
export function loadWhatsAppConfig(env: Env = process.env): WhatsAppConfig | null {
  const phoneNumberId = read(env, 'WHATSAPP_PHONE_NUMBER_ID');
  const accessToken = read(env, 'WHATSAPP_ACCESS_TOKEN');
  const appSecret = read(env, 'WHATSAPP_APP_SECRET');
  const verifyToken = read(env, 'WHATSAPP_VERIFY_TOKEN');

  const cartTemplates: string[] = [];
  for (const key of CART_TEMPLATE_KEYS) {
    const template = read(env, key);
    if (!template) break;
    cartTemplates.push(template);
  }

  if (!phoneNumberId || !accessToken || !appSecret || !verifyToken) return null;
  if (cartTemplates.length === 0) return null;

  return {
    phoneNumberId,
    accessToken,
    appSecret,
    verifyToken,
    cartTemplates,
    dryRun: env.WHATSAPP_DRY_RUN !== 'false',
  };
}
