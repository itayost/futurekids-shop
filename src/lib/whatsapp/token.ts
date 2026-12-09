import type { TokenSource } from './config';

/**
 * Where the WhatsApp access token comes from. `invalidate` drops a cached
 * token after Meta rejects it, so the next send fetches a fresh one.
 */
export interface AccessTokenProvider {
  get(): Promise<string>;
  invalidate(): void;
}

const HUB_TTL_MS = 10 * 60_000;
const HUB_TIMEOUT_MS = 10_000;
/** Status reported for a hub that could not be reached or sent a reply without a token. */
const BAD_GATEWAY = 502;

/** The hub refused or could not serve the token. The message never holds the key, hub address or number id. */
export class HubTokenError extends Error {
  readonly status: number;

  constructor(status: number) {
    super(`hub token request failed with status ${status}`);
    this.name = 'HubTokenError';
    this.status = status;
  }
}

export function staticToken(accessToken: string): AccessTokenProvider {
  return { get: () => Promise.resolve(accessToken), invalidate: () => {} };
}

interface HubTokenOptions {
  hubUrl: string;
  apiKey: string;
  phoneNumberId: string;
  fetchImpl?: typeof fetch;
  now?: () => number;
}

async function fetchHubToken(url: URL, apiKey: string, fetchImpl: typeof fetch): Promise<string> {
  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(HUB_TIMEOUT_MS),
    });
  } catch {
    throw new HubTokenError(BAD_GATEWAY);
  }
  if (response.status !== 200) throw new HubTokenError(response.status);

  const payload: unknown = await response.json().catch(() => null);
  const accessToken = (payload as { accessToken?: unknown } | null)?.accessToken;
  if (typeof accessToken !== 'string' || accessToken === '') throw new HubTokenError(BAD_GATEWAY);
  return accessToken;
}

/**
 * The number was connected through the nexora hub, which holds its token.
 * One request serves every call for 10 minutes, calls made while it is
 * pending share it, and a failed request is dropped at once.
 */
export function hubToken(options: HubTokenOptions): AccessTokenProvider {
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? Date.now;
  const url = new URL('/api/v1/credentials', options.hubUrl);
  url.searchParams.set('phone_number_id', options.phoneNumberId);

  let entry: { token: Promise<string>; expiresAt: number } | null = null;

  return {
    get() {
      if (entry && now() < entry.expiresAt) return entry.token;

      const current = { token: fetchHubToken(url, options.apiKey, fetchImpl), expiresAt: now() + HUB_TTL_MS };
      current.token.catch(() => {
        if (entry === current) entry = null;
      });
      entry = current;
      return current.token;
    },
    invalidate() {
      entry = null;
    },
  };
}

// One hub provider per number for the life of the server instance, so its
// cache outlasts a single request.
const hubProviders = new Map<string, AccessTokenProvider>();

export function accessTokenFor(source: TokenSource, phoneNumberId: string): AccessTokenProvider {
  if (source.kind === 'static') return staticToken(source.accessToken);

  const key = `${source.hubUrl}|${source.apiKey}|${phoneNumberId}`;
  const existing = hubProviders.get(key);
  if (existing) return existing;
  const created = hubToken({ hubUrl: source.hubUrl, apiKey: source.apiKey, phoneNumberId });
  hubProviders.set(key, created);
  return created;
}
