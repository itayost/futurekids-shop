import type { MarketingConfig } from './config';
import { MARKETING_FOOTER_TEXT } from './consent-text';
import { GraphClient } from './graph';
import { OPT_OUT_BUTTON_LABEL } from './opt-out-text';
import { accessTokenFor } from './token';

export interface MetaTemplate {
  name: string;
  language: string;
  status: string;
  rejectedReason: string | null;
}

export interface NewTemplate {
  name: string;
  metaBody: string;
  usesName: boolean;
  /** The sample first name Meta sees in the body's example. */
  exampleName: string;
  button: { label: string; url: string } | null;
  headerHandle: string | null;
}

export interface MessageImage {
  bytes: Uint8Array;
  mimeType: 'image/jpeg' | 'image/png';
}

export const TEMPLATE_LANGUAGE = 'he';
const MAX_PAGES = 10;
const PAGE_SIZE = '100';
/** Images are the one slow call; the rest keep the default timeout. */
const UPLOAD_TIMEOUT_MS = 30_000;

interface TemplatesPage {
  data?: Array<{ name?: string; language?: string; status?: string; rejected_reason?: string }>;
  paging?: { cursors?: { after?: string }; next?: string };
}

interface UploadSession {
  id?: string;
}

interface UploadResult {
  h?: string;
}

/** Meta says "NONE" when a template has no rejection reason. */
function reasonOrNull(reason: string | undefined): string | null {
  return reason && reason !== 'NONE' ? reason : null;
}

export class TemplateApi {
  private readonly graph: GraphClient;
  private readonly wabaId: string;
  private readonly appId: string | null;

  constructor(options: { graph: GraphClient; wabaId: string; appId: string | null }) {
    this.graph = options.graph;
    this.wabaId = options.wabaId;
    this.appId = options.appId;
  }

  async list(): Promise<MetaTemplate[]> {
    const templates: MetaTemplate[] = [];
    let after: string | null = null;

    for (let page = 0; page < MAX_PAGES; page += 1) {
      const query: Record<string, string> = {
        fields: 'name,language,status,rejected_reason',
        limit: PAGE_SIZE,
      };
      if (after) query.after = after;

      const result: TemplatesPage = await this.graph.request<TemplatesPage>({
        action: 'list templates',
        method: 'GET',
        path: `/${this.wabaId}/message_templates`,
        query,
      });

      if (!Array.isArray(result.data)) throw new Error('Meta sent an unreadable template list');
      for (const item of result.data) {
        if (!item.name) continue;
        templates.push({
          name: item.name,
          language: item.language ?? '',
          status: item.status ?? '',
          rejectedReason: reasonOrNull(item.rejected_reason),
        });
      }

      after = result.paging?.cursors?.after ?? null;
      if (!result.paging?.next || !after) break;
    }

    return templates;
  }

  async create(input: NewTemplate): Promise<{ status: string }> {
    const components: unknown[] = [];
    if (input.headerHandle) {
      components.push({ type: 'HEADER', format: 'IMAGE', example: { header_handle: [input.headerHandle] } });
    }
    components.push({
      type: 'BODY',
      text: input.metaBody,
      ...(input.usesName ? { example: { body_text: [[input.exampleName]] } } : {}),
    });
    components.push({ type: 'FOOTER', text: MARKETING_FOOTER_TEXT });

    const buttons: unknown[] = [];
    if (input.button) buttons.push({ type: 'URL', text: input.button.label, url: input.button.url });
    buttons.push({ type: 'QUICK_REPLY', text: OPT_OUT_BUTTON_LABEL });
    components.push({ type: 'BUTTONS', buttons });

    const result = await this.graph.request<{ status?: string }>({
      action: 'create template',
      method: 'POST',
      path: `/${this.wabaId}/message_templates`,
      json: {
        name: input.name,
        language: TEMPLATE_LANGUAGE,
        category: 'MARKETING',
        parameter_format: 'positional',
        components,
      },
    });
    return { status: result.status ?? '' };
  }

  /** Meta's two-step upload; the handle goes in the template's header example. */
  async uploadImage(image: MessageImage): Promise<string> {
    if (!this.appId) throw new Error('Image upload needs WHATSAPP_APP_ID');

    const session = await this.graph.request<UploadSession>({
      action: 'start image upload',
      method: 'POST',
      path: `/${this.appId}/uploads`,
      query: {
        file_name: image.mimeType === 'image/png' ? 'header.png' : 'header.jpg',
        file_length: String(image.bytes.byteLength),
        file_type: image.mimeType,
      },
      timeoutMs: UPLOAD_TIMEOUT_MS,
    });
    if (!session.id) throw new Error('Meta did not open an image upload');

    const uploaded = await this.graph.request<UploadResult>({
      action: 'upload image',
      method: 'POST',
      path: `/${session.id}`,
      bytes: image.bytes,
      headers: { file_offset: '0' },
      authScheme: 'OAuth',
      timeoutMs: UPLOAD_TIMEOUT_MS,
    });
    if (!uploaded.h) throw new Error('Meta did not return an image handle');
    return uploaded.h;
  }
}

/** The template API for the configured account. */
export function templateApiFor(config: MarketingConfig): TemplateApi {
  const graph = new GraphClient({ accessToken: accessTokenFor(config.token, config.phoneNumberId) });
  return new TemplateApi({ graph, wabaId: config.wabaId, appId: config.appId });
}
