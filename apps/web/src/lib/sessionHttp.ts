export const API_BASE = (import.meta.env.VITE_API_URL as string) || '/api';

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export const SESSION_EXPIRED = 'progad:session-expired';
let sessionGeneration = 0;
let refresh: Promise<boolean> | undefined;

export function resetSessionRequests() {
  sessionGeneration += 1;
  refresh = undefined;
}

function csrfToken() {
  return document.cookie.split('; ').find((value) => value.startsWith('gadimat_csrf='))?.slice('gadimat_csrf='.length) || '';
}

function send(path: string, options: RequestInit) {
  const headers = new Headers(options.headers);
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (!['GET', 'HEAD'].includes(options.method ?? 'GET')) {
    headers.set('X-CSRF-Token', decodeURIComponent(csrfToken()));
  }
  return fetch(API_BASE + path, { ...options, credentials: 'include', cache: 'no-store', headers });
}

function refreshSession() {
  if (!csrfToken()) return Promise.resolve(false);
  if (!refresh) {
    const generation = sessionGeneration;
    refresh = send('/auth/refresh', { method: 'POST' })
      .then((response) => {
        if (response.status === 401 || response.status === 403) return false;
        if (!response.ok) throw new ApiError(response.status, 'Impossible de vérifier la session.');
        return true;
      })
      .finally(() => {
        if (generation === sessionGeneration) refresh = undefined;
      });
  }
  return refresh;
}

export async function requestResponse(path: string, options: RequestInit = {}) {
  const generation = sessionGeneration;
  const pendingRefresh = refresh;
  if (pendingRefresh) await pendingRefresh;
  const assertCurrentSession = () => {
    if (generation !== sessionGeneration) throw new DOMException('Session modifiée.', 'AbortError');
  };
  assertCurrentSession();
  const csrfBeforeRequest = csrfToken();
  let response = await send(path, options);
  assertCurrentSession();
  if (response.status === 401 && !['/auth/login', '/auth/csrf'].includes(path)) {
    const currentCsrf = csrfToken();
    if ((currentCsrf && currentCsrf !== csrfBeforeRequest) || await refreshSession()) {
      assertCurrentSession();
      response = await send(path, options);
      assertCurrentSession();
    }
    assertCurrentSession();
    if (response.status === 401 && path !== '/auth/me' && path !== '/auth/logout') {
      window.dispatchEvent(new Event(SESSION_EXPIRED));
    }
  }
  return response;
}
