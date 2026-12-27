import { vi } from 'vitest';
import type { AdminOrder, OrderStatus } from '@/lib/admin/orders';
import { readAddress, type Person } from '@/lib/admin/people';
import type { Coupon } from '@/lib/coupons';
import type { FakeEmails } from './emails/testing';
import type { FakeWhatsapp } from './whatsapp/testing';

// Test helpers only: one order, one person, one coupon, and a stand-in for the
// admin API that keeps them in memory, so a test sees what the owner would see.

export function anOrder(id: string, over: Partial<AdminOrder> = {}): AdminOrder {
  return {
    id,
    email: `${id}@example.com`,
    first_name: 'דנה',
    last_name: 'כהן',
    phone: '0500000034',
    address: 'רחוב הדוגמה 1',
    city: 'רמת גן',
    status: 'PAID',
    total: 89,
    created_at: '2026-12-14T09:41:00.000Z',
    paid_at: null,
    shipped_at: null,
    exported_at: null,
    shipping_method: 'delivery',
    shipping_cost: 0,
    pickup_point_code: null,
    pickup_point_name: null,
    bundle_discount: null,
    bundle_name: null,
    coupon_code: null,
    coupon_discount: null,
    items: [{ id: `${id}-1`, productId: 'ai-book', productName: 'בינה מלאכותית לילדים', quantity: 1, price: 89 }],
    ...over,
  };
}

export function aPerson(id: string, over: Partial<Person> = {}): Person {
  return {
    key: id,
    id,
    name: 'דנה כהן',
    email: `${id}@example.com`,
    phone: null,
    joinedAt: '2026-12-07T09:41:00.000Z',
    cart: null,
    ordersCount: 0,
    whatsapp: false,
    removed: null,
    ...over,
  };
}

export function aCoupon(code: string, over: Partial<Coupon> = {}): Coupon {
  return {
    id: code.toLowerCase(),
    code,
    discount_type: 'percent',
    discount_value: 10,
    min_subtotal: null,
    max_uses: null,
    used_count: 0,
    active: true,
    expires_at: null,
    ...over,
  };
}

export interface Call {
  method: string;
  path: string;
  // The fields of a form, or the JSON.
  body: Record<string, unknown>;
}

export const answer = (status: number, body: unknown = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const readBody = (body: RequestInit['body']): Call['body'] => {
  if (body instanceof FormData) return Object.fromEntries(body);
  return body ? JSON.parse(String(body)) : {};
};

export function fakeAdminServer(
  initial: AdminOrder[] = [],
  {
    older = [],
    people = [],
    coupons = [],
    whatsapp,
    emails,
  }: {
    // Ids of orders the first load leaves out, unless they wait for something.
    older?: string[];
    people?: Person[];
    coupons?: Coupon[];
    whatsapp?: FakeWhatsapp;
    emails?: FakeEmails;
  } = {}
) {
  const server = {
    orders: initial,
    people,
    coupons,
    signedIn: true,
    password: 'right',
    calls: [] as Call[],
    olderLoads: 0,
    // Refuses the load of the older orders for as long as it is set.
    failOlder: false,
    // Answers this status once for the next matching request.
    failNext: null as { path: string; method: string; status: number } | null,
    // Answers the next load of the orders late, with the orders as they are now.
    held: null as Promise<void> | null,
    holdNextLoad: () => {
      let release = () => {};
      server.held = new Promise((done) => {
        release = done;
      });
      return () => release();
    },
    changes: () => server.calls.filter((call) => call.method !== 'GET' && call.path !== '/api/admin/auth'),
  };

  const isOlder = (o: AdminOrder) => older.includes(o.id) && o.status !== 'PAID' && o.status !== 'PENDING';
  const load = (part: string | null) => {
    const left = server.orders.filter(isOlder);
    if (part === 'older') {
      server.olderLoads += 1;
      if (server.failOlder) return answer(500);
      return answer(200, { orders: left });
    }
    const sent = left.filter((o) => o.status !== 'CANCELLED').length;
    return answer(200, { orders: server.orders.filter((o) => !isOlder(o)), older: { all: left.length, sent, version: JSON.stringify(left) } });
  };

  const patch = ({ orderIds, status, from }: Record<string, unknown>) => {
    const ids = orderIds as string[];
    const hit = (o: AdminOrder) => ids.includes(o.id) && (!from || o.status === from);
    const changed = server.orders.filter(hit).map((o) => o.id);
    const shipped_at = status === 'SHIPPED' ? new Date().toISOString() : null;
    server.orders = server.orders.map((o) => (hit(o) ? { ...o, status: status as OrderStatus, shipped_at } : o));
    return changed.length > 0
      ? answer(200, { orders: server.orders.filter((o) => changed.includes(o.id)).map(({ id }) => ({ id, status, shipped_at })) })
      : answer(404);
  };

  const exportFile = ({ type, again }: Record<string, unknown>) => {
    const hit = (o: AdminOrder) => o.status === 'PAID' && o.shipping_method === type && Boolean(o.exported_at) === Boolean(again);
    if (!server.orders.some(hit)) return answer(409);
    const exported_at = new Date().toISOString();
    server.orders = server.orders.map((o) => (hit(o) ? { ...o, exported_at } : o));
    return new Response('csv', { status: 200, headers: { 'Content-Disposition': 'attachment; filename="chita-home.csv"' } });
  };

  const remove = ({ address: text }: Record<string, unknown>) => {
    const address = readAddress(String(text));
    if (!address) return answer(400);
    const removed = { at: new Date().toISOString(), reason: 'admin' as const };
    const { kind, value } = address;
    const isKnown = server.people.some((person) => person[kind] === value);
    const blocked = aPerson(value, { id: null, name: '', email: null, phone: null, joinedAt: null, [kind]: value, removed });
    server.people = isKnown
      ? server.people.map((person) => (person[kind] === value ? { ...person, cart: null, whatsapp: false, removed } : person))
      : [blocked, ...server.people];
    return answer(200, { removed: true });
  };

  const changeCoupons = ({ method, body }: Call, id: string | null) => {
    if (method === 'GET') return answer(200, { coupons: server.coupons });
    if (method === 'DELETE') {
      server.coupons = server.coupons.filter((coupon) => coupon.id !== id);
      return answer(200);
    }
    if (method === 'POST') {
      if (server.coupons.some(({ code }) => code === body.code)) return answer(409);
      const coupon = aCoupon(String(body.code), body as Partial<Coupon>);
      server.coupons = [coupon, ...server.coupons];
      return answer(200, { coupon });
    }
    const found = server.coupons.find((coupon) => coupon.id === body.id);
    if (!found) return answer(404);
    const coupon = { ...found, ...body };
    server.coupons = server.coupons.map((other) => (other.id === coupon.id ? coupon : other));
    return answer(200, { coupon });
  };

  const auth = ({ method, body }: Call) => {
    if (method === 'POST') server.signedIn = body.password === server.password;
    if (method === 'DELETE') server.signedIn = false;
    if (method === 'GET') return answer(200, { authenticated: server.signedIn });
    return answer(method === 'POST' && !server.signedIn ? 401 : 200);
  };

  const handle = (call: Call, url: URL) => {
    const fail = server.failNext;
    if (fail && fail.path === call.path && fail.method === call.method) {
      server.failNext = null;
      return answer(fail.status);
    }
    if (call.path === '/api/admin/auth') return auth(call);
    if (!server.signedIn) return answer(401);
    if (call.path.startsWith('/api/admin/whatsapp/')) {
      return whatsapp?.handle(call, url) ?? answer(200, { waiting: 0, stopped: false });
    }
    if (call.path.startsWith('/api/admin/emails')) {
      return emails?.handle(call) ?? answer(200, { stopped: false });
    }
    if (call.path === '/api/admin/orders/export') return exportFile(call.body);
    if (call.path === '/api/coupons') return changeCoupons(call, url.searchParams.get('id'));
    if (call.path === '/api/admin/members') return answer(200, { people: server.people });
    if (call.path === '/api/admin/members/removals') return remove(call.body);
    if (call.method === 'PATCH') return patch(call.body);
    if (call.method === 'DELETE') {
      server.orders = server.orders.filter((o) => o.id !== url.searchParams.get('id'));
      return answer(200);
    }
    return load(url.searchParams.get('part'));
  };

  vi.stubGlobal('fetch', async (input: string, init: RequestInit = {}) => {
    const url = new URL(input, 'http://localhost');
    const call: Call = {
      method: init.method ?? 'GET',
      path: url.pathname,
      body: readBody(init.body),
    };
    server.calls.push(call);
    const response = handle(call, url);
    if (server.held && call.method === 'GET' && call.path === '/api/orders') {
      const held = server.held;
      server.held = null;
      await held;
    }
    return response;
  });

  return server;
}
