import { GraphClient, WhatsAppSendError } from './graph';
import type { AccessTokenProvider } from './token';

export { WhatsAppSendError };

export interface TemplateSendInput {
  to: string;
  templateName: string;
  language: string;
  bodyParameters: string[];
  /** Dynamic part appended to the template's URL button (button index 0). */
  urlButtonSuffix?: string;
  /** Public link to the image shown above the body, for a template with an image header. */
  headerImageUrl?: string;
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

interface SendResponse {
  messages?: { id: string }[];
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
  private readonly graph: GraphClient;

  constructor(options: WhatsAppClientOptions) {
    this.phoneNumberId = options.phoneNumberId;
    this.graph = new GraphClient({ accessToken: options.accessToken, fetchImpl: options.fetchImpl });
  }

  private async post(payload: unknown): Promise<string> {
    const body = await this.graph.request<SendResponse>({
      action: 'send',
      method: 'POST',
      path: `/${this.phoneNumberId}/messages`,
      json: payload,
    });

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
      ...(input.headerImageUrl
        ? [{ type: 'header', parameters: [{ type: 'image', image: { link: input.headerImageUrl } }] }]
        : []),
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
