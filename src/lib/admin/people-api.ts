import { json, request } from './api';
import type { Person } from './people';

export async function fetchPeople(): Promise<Person[]> {
  const { people } = (await (await request('/api/admin/members')).json()) as { people: Person[] };
  return people;
}

// An email or a number, the way it was typed or is shown.
export async function removeAddress(address: string): Promise<void> {
  await request('/api/admin/members/removals', json('POST', { address }));
}
