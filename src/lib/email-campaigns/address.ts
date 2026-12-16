/**
 * The bare, lowercased address of a recipient as Resend reports it: the shop
 * sends `Name <email>`, and an event or list entry can carry that form. Takes
 * the part inside the last angle brackets when there is one, else the whole value.
 */
export function bareAddress(value: string): string {
  const inside = /<([^<>]*)>\s*$/.exec(value);
  return (inside ? inside[1] : value).trim().toLowerCase();
}

/**
 * The lowercased domain of an address as `bareAddress` reads it, or null when
 * the value has no local part or no domain.
 */
export function addressDomain(value: string): string | null {
  const address = bareAddress(value);
  const at = address.lastIndexOf('@');
  const domain = at > 0 ? address.slice(at + 1) : '';
  return domain === '' ? null : domain;
}
