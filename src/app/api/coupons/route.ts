import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { isAdmin, unauthorized } from '@/lib/admin-auth';
import { readCode, readTerms } from '@/lib/admin/coupons';
import { parseCouponRow } from '@/lib/coupons';

const UNIQUE_VIOLATION = '23505';

const refuse = (error: string, status = 400) => NextResponse.json({ error }, { status });
const firstOf = (errors: object): string => Object.values(errors)[0];

async function bodyOf(request: Request): Promise<Record<string, unknown>> {
  const body: unknown = await request.json().catch(() => null);
  return typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
}

export async function GET() {
  if (!(await isAdmin())) return unauthorized();
  const rows = await sql`SELECT * FROM coupons ORDER BY created_at DESC`;
  return NextResponse.json({ coupons: rows.map(parseCouponRow) });
}

export async function POST(request: NextRequest) {
  if (!(await isAdmin())) return unauthorized();
  const body = await bodyOf(request);
  const read = readCode(body.code);
  if (!read.ok) return refuse(read.error);
  const checked = readTerms(body);
  if (!checked.ok) return refuse(firstOf(checked.errors));

  const { discount_type, discount_value, min_subtotal, max_uses, expires_at } = checked.terms;
  try {
    const rows = await sql`
      INSERT INTO coupons (code, discount_type, discount_value, min_subtotal, max_uses, expires_at)
      VALUES (${read.code}, ${discount_type}, ${discount_value}, ${min_subtotal}, ${max_uses}, ${expires_at})
      RETURNING *
    `;
    return NextResponse.json({ coupon: parseCouponRow(rows[0]) });
  } catch (error) {
    if ((error as { code?: string })?.code === UNIQUE_VIOLATION) return refuse('קוד קופון כבר קיים', 409);
    console.error('Create coupon error:', error);
    return refuse('שגיאה ביצירת קופון', 500);
  }
}

// Changes what a coupon gives and its limits. The code stays: orders and the
// club emails refer to a coupon by it.
export async function PUT(request: NextRequest) {
  if (!(await isAdmin())) return unauthorized();
  const body = await bodyOf(request);
  if (typeof body.id !== 'string' || !body.id) return refuse('Missing id');
  const checked = readTerms(body);
  if (!checked.ok) return refuse(firstOf(checked.errors));

  const { discount_type, discount_value, min_subtotal, max_uses, expires_at } = checked.terms;
  try {
    const rows = await sql`
      UPDATE coupons
      SET discount_type = ${discount_type}, discount_value = ${discount_value}, min_subtotal = ${min_subtotal},
          max_uses = ${max_uses}, expires_at = ${expires_at}
      WHERE id = ${body.id}
      RETURNING *
    `;
    if (rows.length === 0) return refuse('Not found', 404);
    return NextResponse.json({ coupon: parseCouponRow(rows[0]) });
  } catch (error) {
    console.error('Edit coupon error:', error);
    return refuse('שגיאה בעדכון הקופון', 500);
  }
}

export async function PATCH(request: NextRequest) {
  if (!(await isAdmin())) return unauthorized();
  const body = await bodyOf(request);
  if (!body.id) return refuse('Missing id');
  if (typeof body.active !== 'boolean') return refuse('Invalid active flag');
  try {
    const rows = await sql`UPDATE coupons SET active = ${body.active} WHERE id = ${body.id} RETURNING *`;
    if (rows.length === 0) return refuse('Not found', 404);
    return NextResponse.json({ coupon: parseCouponRow(rows[0]) });
  } catch (error) {
    console.error('Update coupon error:', error);
    return refuse('Failed to update coupon');
  }
}

export async function DELETE(request: NextRequest) {
  if (!(await isAdmin())) return unauthorized();
  const id = new URL(request.url).searchParams.get('id');
  if (!id) return refuse('Missing id');
  try {
    await sql`DELETE FROM coupons WHERE id = ${id}`;
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Delete coupon error:', error);
    return refuse('Failed to delete coupon');
  }
}
