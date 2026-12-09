import { HubTokenError, type AccessTokenProvider } from './token';

const GRAPH_API_VERSION = 'v23.0';
/** Graph error code for an expired or revoked access token. */
const INVALID_TOKEN_CODE = 190;

export interface TemplateSendInput {
  to: string;
  templateName: string;
  language: string;
  bodyParameters: string[];
  /** Dynamic part appended to the template's URL button (button index 0). */
  urlButtonSuffix?: string;
}

export interface TextSendInput {
  to: string;
  body: string;
}

export interface WhatsAppClientOptions {
  phoneNumberId: string;
  /** A fixed token (`staticToken`) or the nexora hub's (`hubToken`). */
  accessToken: AccessTokenProvider;
  fetchImpl?: typeof fetch;
}

interface GraphResponse {
  messages?: { id: string }[];
  error?: { code?: number; message?: string };
}

/** A slow Meta call must not outlive the cron's maxDuration. */
const SEND_TIMEOUT_MS = 15_000;

/**
 * Thrown for any failed send. `code` is the Graph error code when Meta
 * supplied one, otherwise null. Messages never contain the recipient number
 * or the access token.
 */
export class WhatsAppSendError extends Error {
  readonly code: number | null;

  constructor(message: string, code: number | null) {
    super(message);
    this.name = 'WhatsAppSendError';
    this.code = code;
  }
}

/**
 * WhatsApp rejects template parameters containing newlines, tabs, or runs of
 * four or more spaces.
 */
export function sanitizeTemplateParameter(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

export class WhatsAppClient {
  private readonly phoneNumberId: string;
  private readonly tokens: AccessTokenProvider;
  private readonly fetchImpl: typeof fetch;

  constructor(options: WhatsAppClientOptions) {
    this.phoneNumberId = options.phoneNumberId;
    this.tokens = options.accessToken;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  /** Only a HubTokenError's message is known to hold no key or address. */
  private async accessToken(): Promise<string> {
    try {
      return await this.tokens.get();
    } catch (error) {
      const reason = error instanceof HubTokenError ? error.message : 'token provider failed';
      throw new WhatsAppSendError(`WhatsApp access token unavailable: ${reason}`, null);
    }
  }

  private async post(payload: unknown): Promise<string> {
    const accessToken = await this.accessToken();
    const response = await this.fetchImpl(
      `https://graph.facebook.com/${GRAPH_API_VERSION}/${this.phoneNumberId}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      },
    );

    const body = (await response.json().catch(() => ({}))) as GraphResponse;

    if (!response.ok || body.error) {
      const code = typeof body.error?.code === 'number' ? body.error.code : null;
      if (code === INVALID_TOKEN_CODE) this.tokens.invalidate();
      const detail = body.error?.message ?? `HTTP ${response.status}`;
      const label = code === null ? '' : ` (${code})`;
      throw new WhatsAppSendError(`WhatsApp send failed${label}: ${detail}`, code);
    }

    const id = body.messages?.[0]?.id;
    if (!id) throw new WhatsAppSendError('WhatsApp send returned no message id', null);

    return id;
  }

  async sendTemplate(input: TemplateSendInput): Promise<string> {
    const parameters = input.bodyParameters.map((value) => ({
      type: 'text' as const,
      text: sanitizeTemplateParameter(value),
    }));

    const components = [
      ...(parameters.length > 0 ? [{ type: 'body', parameters }] : []),
      ...(input.urlButtonSuffix
        ? [
            {
              type: 'button',
              sub_type: 'url',
              index: '0',
              parameters: [{ type: 'text', text: input.urlButtonSuffix }],
            },
          ]
        : []),
    ];

    return this.post({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: input.to,
      type: 'template',
      template: {
        name: input.templateName,
        language: { code: input.language },
        ...(components.length > 0 ? { components } : {}),
      },
    });
  }

  /**
   * Free-form message. Meta only permits these inside the 24 hour window
   * opened by the customer's own last message, so callers must be replying.
   */
  async sendText(input: TextSendInput): Promise<string> {
    return this.post({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: input.to,
      type: 'text',
      text: { body: input.body },
    });
  }
}
