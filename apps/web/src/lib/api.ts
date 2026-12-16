import { ApiError, requestResponse } from './sessionHttp';

function mapPath(path: string) {
  if (path.startsWith('/auth/') || path.startsWith('/administration/')) return path;
  if (path.startsWith('/consumptions')) return path.replace('/consumptions', '/consommations');
  return `/cheques${path}`;
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await requestResponse(mapPath(path), options);
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: 'Erreur réseau' }));
    throw new ApiError(res.status, body.error || `Erreur ${res.status}`);
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

export const api = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, body?: unknown) => request<T>(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) }),
  put: <T>(path: string, body: unknown) => request<T>(path, { method: 'PUT', body: JSON.stringify(body) }),
  patch: <T>(path: string, body?: unknown) => request<T>(path, { method: 'PATCH', body: body === undefined ? undefined : JSON.stringify(body) }),
  delete: <T>(path: string) => request<T>(path, { method: 'DELETE' }),
  csrf: () => request<{ csrfToken: string }>('/auth/csrf'),
};
