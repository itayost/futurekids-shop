import { getAllProducts, hostBundle, productHref } from '@/lib/products';

const SITE = 'https://www.kidcode.org.il';

export interface ButtonPlace {
  label: string;
  url: string;
}

const BUNDLES_LABEL = 'דף המארזים';

/** Pages of the shop a campaign button can lead to: the home page, every product page, and the bundles. */
export const EMAIL_BUTTON_PLACES: readonly ButtonPlace[] = [
  { label: 'דף הבית', url: `${SITE}/` },
  ...getAllProducts().map((product) => ({ label: product.name, url: `${SITE}${productHref(product)}` })),
  { label: BUNDLES_LABEL, url: `${SITE}/bundle` },
  { label: hostBundle.name, url: `${SITE}/bundle/host` },
].filter((place, index, all) => all.findIndex(({ url }) => url === place.url) === index);

export const OTHER_PLACE = 'other';

/**
 * Which option of the list an address is: its own url when it is one of the
 * places, "other" for any other address, and "" while there is none.
 */
export function emailPlaceOf(url: string): string {
  if (url === '') return '';
  return EMAIL_BUTTON_PLACES.some((place) => place.url === url) ? url : OTHER_PLACE;
}
