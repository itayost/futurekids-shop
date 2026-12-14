import { HubTokenError, type AccessTokenProvider } from './token';

const GRAPH_API_VERSION = 'v23.0';
const GRAPH_ORIGIN = 'https://graph.facebook.com';
/** Graph error code for an expired or revoked access token. */
const INVALID_TOKEN_CODE = 190;
/** A slow Meta call must not outlive the cron's maxDuration. */
const DEFAULT_TIMEOUT_MS = 15_000;

/**
 * Thrown for any failed Graph call. `code` is the Graph error code when Meta
 * supplied one, otherwise null. `userMessage` is Meta's error_user_msg.
 * Messages never contain the recipient number or the access token.
 */
export class WhatsAppSendError extends Error {
  readonly code: number | null;
  readonly userMessage: string | null;

  constructor(message: string, code: number | null, userMessage: string | null = null) {
    super(message);
    this.name = 'WhatsAppSendError';
    this.code = code;
    this.userMessage = userMessage;
  }
}

/** The access token could not be had, so nothing was sent to Meta. */
export class WhatsAppTokenError extends WhatsAppSendError {
  constructor(message: string) {
    super(message, null);
    this.name = 'WhatsAppTokenError';
  }
}

export interface GraphRequest {
  /** Names the call in error messages: "WhatsApp <action> failed (code): detail". */
  action: string;
  method: 'GET' | 'POST';
  path: string; // '/<id>/messages'
  query?: Record<string, string>;
  json?: unknown;
  bytes?: Uint8Array;
  /** Extra headers. Authorization is always set by the client and cannot be replaced here. */
  headers?: Record<string, string>;
  /** "OAuth" is for Meta's resumable byte upload; everything else uses Bearer. */
  authScheme?: 'Bearer' | 'OAuth';
  timeoutMs?: number; // default 15_000
}

interface GraphErrorBody {
  error?: { code?: number; message?: string; error_user_msg?: string };
}

export interface GraphClientOptions {
  accessToken: AccessTokenProvider;
  fetchImpl?: typeof fetch;
}

export class GraphClient {
  private readonly tokens: AccessTokenProvider;
  private readonly fetchImpl: typeof fetch;

  constructor(options: GraphClientOptions) {
    this.tokens = options.accessToken;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  /**
   * Only a HubTokenError's message is known to hold no key or address. It is
   * kept as the standard cause so a caller can read its status.
   */
  private async accessToken(): Promise<string> {
    try {
      return await this.tokens.get();
    } catch (error) {
      const hubError = error instanceof HubTokenError ? error : null;
      const reason = hubError ? hubError.message : 'token provider failed';
      const failure = new WhatsAppTokenError(`WhatsApp access token unavailable: ${reason}`);
      if (hubError) failure.cause = hubError;
      throw failure;
    }
  }

  async request<T>(request: GraphRequest): Promise<T> {
    const accessToken = await this.accessToken();

    const url = new URL(`${GRAPH_ORIGIN}/${GRAPH_API_VERSION}${request.path}`);
    for (const [key, value] of Object.entries(request.query ?? {})) url.searchParams.set(key, value);

    const headers: Record<string, string> = {};
    for (const [name, value] of Object.entries(request.headers ?? {})) {
      if (name.toLowerCase() !== 'authorization') headers[name] = value;
    }
    headers.Authorization = `${request.authScheme ?? 'Bearer'} ${accessToken}`;
    let body: BodyInit | undefined;
    if (request.json !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(request.json);
    } else if (request.bytes) {
      body = request.bytes as unknown as BodyInit;
    }

    const response = await this.fetchImpl(url.toString(), {
      method: request.method,
      headers,
      body,
      signal: AbortSignal.timeout(request.timeoutMs ?? DEFAULT_TIMEOUT_MS),
    });

    const parsed = (await response.json().catch(() => ({}))) as GraphErrorBody & T;

    if (!response.ok || parsed.error) {
      const code = typeof parsed.error?.code === 'number' ? parsed.error.code : null;
      if (code === INVALID_TOKEN_CODE) this.tokens.invalidate();
      const detail = parsed.error?.message ?? `HTTP ${response.status}`;
      const label = code === null ? '' : ` (${code})`;
      throw new WhatsAppSendError(
        `WhatsApp ${request.action} failed${label}: ${detail}`,
        code,
        parsed.error?.error_user_msg ?? null,
      );
    }

    return parsed as T;
  }
}
