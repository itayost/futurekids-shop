// What every admin screen needs to talk to the admin API.

// The session ended: the frame answers this with the login.
export class SignedOutError extends Error {}

const NOT_SIGNED_IN = 401;

// Throws unless the answer is fine, or carries one of the allowed statuses.
export async function request(url: string, init?: RequestInit, allowed: number[] = []): Promise<Response> {
  const response = await fetch(url, init);
  if (response.status === NOT_SIGNED_IN) throw new SignedOutError();
  if (!response.ok && !allowed.includes(response.status)) throw new Error(`${url} answered ${response.status}`);
  return response;
}

export const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

const KEEP_FILE_MS = 60 * 1000;

export function saveFile(file: Blob, name: string): void {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  // Safari reads the file after the click returns, so it must still be there.
  setTimeout(() => URL.revokeObjectURL(url), KEEP_FILE_MS);
}
