import { sql } from '@/lib/db';
import { getProductById } from '@/lib/products';
import type { CartItem } from '@/types';
import { RESTORE_TTL_MS } from './steps';

// newRestoreToken() makes 16 random bytes as base64url: 22 characters.
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;

interface SequenceRow {
  items: unknown;
  created_at: string | Date;
}

function toCartItem(entry: unknown): CartItem[] {
  if (typeof entry !== 'object' || entry === null) return [];
  const { productId, quantity } = entry as { productId?: unknown; quantity?: unknown };
  if (typeof productId !== 'string') return [];
  if (typeof quantity !== 'number' || !Number.isInteger(quantity) || quantity <= 0) return [];
  const product = getProductById(productId);
  if (!product) return [];
  return [
    {
      productId: product.id,
      slug: product.slug,
      name: product.name,
      price: product.price,
      quantity,
      image: product.image,
    },
  ];
}

// Rebuilds the cart behind a reminder link from the live catalogue. Null for an
// unknown token or one older than the restore window. The sequence's status does
// not matter: restoring a cart is harmless.
export async function restoreItemsForToken(token: string, now: Date): Promise<CartItem[] | null> {
  if (!TOKEN_PATTERN.test(token)) return null;

  const rows = (await sql`
    SELECT items, created_at FROM wa_cart_sequences WHERE restore_token = ${token} LIMIT 1
  `) as SequenceRow[];
  const row = rows[0];
  if (!row) return null;

  if (now.getTime() - new Date(row.created_at).getTime() > RESTORE_TTL_MS) return null;
  if (!Array.isArray(row.items)) return [];
  return row.items.flatMap(toCartItem);
}
