import { auth } from './firebase.ts';

// Session bearer token kept strictly in JS memory (never localStorage or sessionStorage)
let inMemorySessionToken: string | null = null;
let authMode: 'session' | 'firebase' | null = null;

export function setInMemorySession(token: string | null, mode: 'session' | 'firebase' | null): void {
  inMemorySessionToken = token;
  authMode = mode;
}

export function clearInMemorySession(): void {
  inMemorySessionToken = null;
  authMode = null;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  payload?: Record<string, unknown>;

  constructor(message: string, status: number, payload?: Record<string, unknown>) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = typeof payload?.code === 'string' ? payload.code : undefined;
    this.payload = payload;
  }
}

export async function apiFetch<T = Record<string, unknown>>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('X-Requested-With', 'TAQVION-CRM');

  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  if (inMemorySessionToken) {
    headers.set('Authorization', `Bearer ${inMemorySessionToken}`);
  } else if (authMode === 'firebase' && auth.currentUser) {
    const idToken = await auth.currentUser.getIdToken(false);
    if (idToken) {
      headers.set('Authorization', `Bearer ${idToken}`);
    }
  }

  const response = await fetch(path, {
    ...init,
    headers,
    credentials: 'include',
  });

  if (!response.ok) {
    let data: Record<string, unknown> = {};
    try {
      data = (await response.json()) as Record<string, unknown>;
    } catch {
      // Non-JSON error response
    }
    const msg =
      typeof data.error === 'string'
        ? data.error
        : response.status === 401
          ? 'Please sign in to continue.'
          : response.status === 404
            ? 'The backend API could not be reached on this URL. Please open the active app URL or re-publish the app so the server routes are running.'
            : response.status >= 500
              ? 'Database connection error. Changes were not saved—please retry.'
              : `Request failed (${response.status}).`;
    throw new ApiError(msg, response.status, data);
  }

  return (await response.json()) as T;
}

export async function downloadAuthenticatedFile(path: string, fallbackFileName: string): Promise<void> {
  const headers = new Headers();
  headers.set('X-Requested-With', 'TAQVION-CRM');
  if (inMemorySessionToken) {
    headers.set('Authorization', `Bearer ${inMemorySessionToken}`);
  } else if (authMode === 'firebase' && auth.currentUser) {
    const idToken = await auth.currentUser.getIdToken(false);
    if (idToken) {
      headers.set('Authorization', `Bearer ${idToken}`);
    }
  }

  const response = await fetch(path, { headers, credentials: 'include' });
  if (!response.ok) {
    let msg = 'Failed to download file.';
    try {
      const data = await response.json();
      if (data?.error) msg = data.error;
    } catch {
      // ignore
    }
    throw new ApiError(msg, response.status);
  }

  const blob = await response.blob();
  const disposition = response.headers.get('Content-Disposition') || '';
  const match = disposition.match(/filename="([^"]+)"/);
  const fileName = match?.[1] || fallbackFileName;

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
