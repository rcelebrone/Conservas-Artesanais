export type AdminClientResult<T> =
  | { ok: true; status: number; data: T }
  | { ok: false; status: number; error: string };

export async function fetchAdminJson<T>(
  url: string,
  init: RequestInit = {},
  fallbackError = "Erro ao comunicar com o painel administrativo."
): Promise<AdminClientResult<T>> {
  try {
    const res = await fetch(url, {
      cache: "no-store",
      ...init,
    });
    const data = (await res.json()) as T & { error?: string };
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        error: data?.error ?? fallbackError,
      };
    }
    return { ok: true, status: res.status, data };
  } catch {
    return {
      ok: false,
      status: 0,
      error: fallbackError,
    };
  }
}
