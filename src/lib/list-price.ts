// A product's list price can change on a set date with no deploy, like the sale
// and promos do: `priceChange` holds the new price and the moment it applies.
// Sales and promos take their percent off whichever list price is current.
export interface PriceChange {
  price: number;
  // Epoch ms from which `price` is the list price, for good.
  from: number;
}

interface Listed {
  price: number;
  priceChange?: PriceChange;
}

export function listPriceOf(product: Listed, now: number): number {
  const change = product.priceChange;
  return change && now >= change.from ? change.price : product.price;
}

// Every list price a product has over time, in order, with the window each one
// holds for. A product with no change has a single era with no edges.
export interface PriceEra {
  price: number;
  startsAt: number | null;
  endsAt: number | null;
}

export function priceEras(product: Listed): PriceEra[] {
  const change = product.priceChange;
  if (!change) return [{ price: product.price, startsAt: null, endsAt: null }];
  return [
    { price: product.price, startsAt: null, endsAt: change.from },
    { price: change.price, startsAt: change.from, endsAt: null },
  ];
}
