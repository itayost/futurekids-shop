// Query parameters that may reach analytics. Everything else is dropped, since
// links such as the payment return (orderId, payment_id, doc_id) or a reminder
// email can carry identifiers that must not leave the site.
const KEPT_PARAMS = /^(utm_[a-z_]+|gclid|gbraid|wbraid|fbclid)$/;

export function sanitizeUrl(href: string): string {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return '';
  }

  const kept = new URLSearchParams();
  url.searchParams.forEach((value, key) => {
    if (KEPT_PARAMS.test(key)) kept.append(key, value);
  });

  url.search = kept.toString();
  url.hash = '';
  return url.toString();
}
