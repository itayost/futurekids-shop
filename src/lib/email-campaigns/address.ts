/**
 * The bare, lowercased address of a recipient as Resend reports it: the shop
 * sends `Name <email>`, and an event or list entry can carry that form. Takes
 * the part inside the last angle brackets when there is one, else the whole value.
 */
export function bareAddress(value: string): string {
  const inside = /<([^<>]*)>\s*$/.exec(value);
  return (inside ? inside[1] : value).trim().toLowerCase();
}
