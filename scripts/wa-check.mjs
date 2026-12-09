// WhatsApp Cloud API account check. Run by hand, never by the app.
//
// Commands:
//   node --env-file=.env.local scripts/wa-check.mjs info
//     Prints the phone number's display name, verification and quality state,
//     messaging tier, platform and status, plus the WABA's subscribed apps.
//   node --env-file=.env.local scripts/wa-check.mjs send <phone> <template> [lang]
//     Sends one template with no parameters (lang defaults to en_US) and
//     prints the returned message id.
//   node --env-file=.env.local scripts/wa-check.mjs send-cart <phone> [firstName] [urlSuffix]
//     The go-live check for the step-1 cart reminder. Sends the template named
//     by WHATSAPP_CART_TEMPLATE_STEP1 with exactly the payload the app sends
//     (scripts/wa-cart-payload.mjs, held to WhatsAppClient.sendTemplate by its
//     test): language he, one body parameter (firstName, default the app's
//     fallback name), and the URL button at index 0 with urlSuffix (default a
//     fresh random token shaped like a real restore token; no series has it,
//     so the button leads to checkout with the cart that browser already has).
//     Give the phone in E.164, for example +9725XXXXXXXX. Prints only the
//     HTTP status, then Meta's message id or its error code.
//   node --env-file=.env.local scripts/wa-check.mjs subscribe <callbackUrl>
//     Sets the per-account webhook override on the WABA. Confirm the parameter
//     names against Meta's current webhook-override docs before running. Not
//     needed for a number connected through the nexora hub: the hub sets the
//     override on the number itself.
//
// Token: WHATSAPP_ACCESS_TOKEN when set. Otherwise WHATSAPP_HUB_URL and
// WHATSAPP_HUB_API_KEY fetch it, and the WABA id, from the nexora hub, as the
// app does.
import { randomBytes } from 'node:crypto';
import { argv, env, exit } from 'node:process';
import { cartTemplatePayload } from './wa-cart-payload.mjs';

const GRAPH_URL = 'https://graph.facebook.com/v23.0';
const REQUIRED_ENV = ['WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_VERIFY_TOKEN'];
const PHONE_FIELDS = [
  'display_phone_number',
  'verified_name',
  'quality_rating',
  'messaging_limit_tier',
  'platform_type',
  'status',
];
const DEFAULT_TEMPLATE_LANG = 'en_US';
// The app's FALLBACK_FIRST_NAME in src/lib/cart-sequence/run.ts.
const DEFAULT_CART_FIRST_NAME = 'לקוח/ה';
// Restore tokens are 16 random bytes in base64url (src/lib/cart-sequence/steps.ts).
const RESTORE_TOKEN_BYTES = 16;

const missing = REQUIRED_ENV.filter((name) => !env[name]);
const hasTokenSource = env.WHATSAPP_ACCESS_TOKEN || (env.WHATSAPP_HUB_URL && env.WHATSAPP_HUB_API_KEY);
if (!hasTokenSource) missing.push('WHATSAPP_ACCESS_TOKEN (or WHATSAPP_HUB_URL and WHATSAPP_HUB_API_KEY)');
if (missing.length > 0) {
  console.error(`Missing environment variables: ${missing.join(', ')}`);
  exit(1);
}

const { WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_VERIFY_TOKEN } = env;

// The hub answers only for numbers connected to this destination. Neither the
// key nor the token is ever printed. Mirrors fetchHubToken in
// src/lib/whatsapp/token.ts, which a plain .mjs script cannot import.
async function credentialsFromHub() {
  const url = new URL('/api/v1/credentials', env.WHATSAPP_HUB_URL);
  if (url.protocol !== 'https:') throw new Error('WHATSAPP_HUB_URL must be https');
  url.searchParams.set('phone_number_id', WHATSAPP_PHONE_NUMBER_ID);
  const response = await fetch(url, { headers: { Authorization: `Bearer ${env.WHATSAPP_HUB_API_KEY}` } });
  if (response.status !== 200) throw new Error(`hub credentials request failed with status ${response.status}`);
  const body = await response.json();
  if (!body.accessToken) throw new Error('hub reply has no access token');
  return { accessToken: body.accessToken, wabaId: body.wabaId };
}

const hub = env.WHATSAPP_ACCESS_TOKEN ? null : await credentialsFromHub();
const WHATSAPP_ACCESS_TOKEN = env.WHATSAPP_ACCESS_TOKEN || hub.accessToken;
const WHATSAPP_WABA_ID = env.WHATSAPP_WABA_ID || hub?.wabaId;
if (!WHATSAPP_WABA_ID) {
  console.error('Missing environment variable: WHATSAPP_WABA_ID');
  exit(1);
}

// Calls the Graph API. The token goes in the Authorization header only and is
// never included in thrown messages. Graph errors surface as code and message.
async function graph(method, path, { query, form, json } = {}) {
  const url = new URL(`${GRAPH_URL}/${path}`);
  if (query) {
    for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
  }

  const headers = { Authorization: `Bearer ${WHATSAPP_ACCESS_TOKEN}` };
  let body;
  if (form) {
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
    body = new URLSearchParams(form).toString();
  } else if (json) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(json);
  }

  const response = await fetch(url, { method, headers, body });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.error) {
    const code = data.error?.code ?? 'unknown';
    const message = data.error?.message ?? response.statusText;
    throw new Error(`Graph API ${response.status} (code ${code}): ${message}`);
  }
  return data;
}

async function runInfo() {
  const phone = await graph('GET', WHATSAPP_PHONE_NUMBER_ID, {
    query: { fields: PHONE_FIELDS.join(',') },
  });
  for (const field of PHONE_FIELDS) {
    console.log(`${field}: ${phone[field] ?? '(none)'}`);
  }

  const waba = await graph('GET', `${WHATSAPP_WABA_ID}/subscribed_apps`);
  const apps = (waba.data ?? []).map((entry) => entry.whatsapp_business_api_data?.name ?? entry.id);
  console.log(`subscribed_apps: ${apps.length > 0 ? apps.join(', ') : '(none)'}`);
}

async function runSend(args) {
  const [to, templateName, lang = DEFAULT_TEMPLATE_LANG] = args;
  if (!to || !templateName) {
    throw new Error('Usage: send <phone> <template> [lang]');
  }

  const result = await graph('POST', `${WHATSAPP_PHONE_NUMBER_ID}/messages`, {
    json: {
      messaging_product: 'whatsapp',
      to,
      type: 'template',
      template: { name: templateName, language: { code: lang } },
    },
  });
  console.log(`message id: ${result.messages?.[0]?.id ?? '(none returned)'}`);
}

// Sends the real cart template payload. Prints the HTTP status and Meta's
// message id or error code, and nothing else: no token, no phone, no message
// text from Meta.
async function runSendCart(args) {
  const [
    to,
    firstName = DEFAULT_CART_FIRST_NAME,
    urlSuffix = randomBytes(RESTORE_TOKEN_BYTES).toString('base64url'),
  ] = args;
  if (!to) {
    throw new Error('Usage: send-cart <phone> [firstName] [urlSuffix]');
  }
  const templateName = env.WHATSAPP_CART_TEMPLATE_STEP1;
  if (!templateName) {
    throw new Error('Missing environment variable: WHATSAPP_CART_TEMPLATE_STEP1');
  }

  const response = await fetch(`${GRAPH_URL}/${WHATSAPP_PHONE_NUMBER_ID}/messages`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${WHATSAPP_ACCESS_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(cartTemplatePayload({ to, templateName, firstName, urlSuffix })),
  });
  const data = await response.json().catch(() => ({}));

  console.log(`HTTP ${response.status}`);
  const messageId = data.messages?.[0]?.id;
  if (response.ok && !data.error && messageId) {
    console.log(`message id: ${messageId}`);
    return;
  }
  console.log(`error code: ${data.error?.code ?? '(none returned)'}`);
  exit(1);
}

async function runSubscribe(args) {
  const [callbackUrl] = args;
  if (!callbackUrl) {
    throw new Error('Usage: subscribe <callbackUrl>');
  }
  let parsed;
  try {
    parsed = new URL(callbackUrl);
  } catch {
    throw new Error('callbackUrl is not a valid URL');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('callbackUrl must use https');
  }

  await graph('POST', `${WHATSAPP_WABA_ID}/subscribed_apps`, {
    form: {
      override_callback_uri: callbackUrl,
      verify_token: WHATSAPP_VERIFY_TOKEN,
    },
  });
  console.log(`webhook override set to ${parsed.origin}${parsed.pathname}`);
}

const [command, ...args] = argv.slice(2);
const commands = { info: runInfo, send: runSend, 'send-cart': runSendCart, subscribe: runSubscribe };

if (!commands[command]) {
  console.error(
    'Usage: wa-check.mjs <info | send <phone> <template> [lang] | ' +
      'send-cart <phone> [firstName] [urlSuffix] | subscribe <callbackUrl>>',
  );
  exit(1);
}

try {
  await commands[command](args);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  exit(1);
}
