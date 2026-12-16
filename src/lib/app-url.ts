const SHOP_URL = 'https://www.kidcode.org.il';

/**
 * The site's own address, for links built by the server (payment pages, email
 * links). Never ends with a slash, so `${appBaseUrl()}/path` has exactly one:
 * the setting may be saved with a trailing slash, and a double slash costs a
 * redirect, which some callers (a payment provider's notice) may not follow.
 */
export function appBaseUrl(env: Record<string, string | undefined> = process.env): string {
  const url = (env.NEXT_PUBLIC_APP_URL ?? '').trim().replace(/\/+$/, '');
  return url === '' ? SHOP_URL : url;
}
