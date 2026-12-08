import { sql } from '@/lib/db';

// Removes the member's cart snapshot once their order is paid. The success
// page then empties the cart through CartProvider, whose sync sends an empty
// cart, so nothing re-creates the snapshot (when the page cleared storage
// directly, the provider's pending sync re-saved the bought cart and the buyer
// got a reminder for it). Callers run this fire-and-forget inside the atomic
// PENDING -> PAID winner blocks (verify + IPN).
export async function clearMemberCartForOrder(orderId: string): Promise<void> {
  await sql`
    DELETE FROM member_carts
    WHERE email = (SELECT LOWER(email) FROM orders WHERE id = ${orderId})
  `;
}
