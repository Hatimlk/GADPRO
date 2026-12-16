import { requestResponse } from '../../lib/sessionHttp';

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await requestResponse(`/logistique${path}`, options);
  if (!response.ok) {
    const body = await response.json().catch(() => ({ error: 'Erreur réseau.' }));
    const detail=Array.isArray(body.details)&&body.details[0]?`${body.details[0].field||'champ'} : ${body.details[0].message}`:'';
    throw new Error(`${body.error||`Erreur ${response.status}`}${detail?` — ${detail}`:''}`);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

export const logisticsApi = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, body: unknown) => request<T>(path, { method: 'POST', body: JSON.stringify(body) }),
  patch: <T>(path: string, body: unknown) => request<T>(path, { method: 'PATCH', body: JSON.stringify(body) }),
  upload: <T>(path: string, body: FormData) => request<T>(path, { method: 'POST', body }),
  delete: <T>(path: string) => request<T>(path, { method: 'DELETE' }),
  download: async (path: string, filename: string) => {
    const response = await requestResponse(`/logistique${path}`);
    if (!response.ok) throw new Error((await response.json().catch(() => null))?.error || 'Téléchargement impossible.');
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement('a'); link.href = url; link.download = filename; link.click(); URL.revokeObjectURL(url);
  },
};
