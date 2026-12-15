const DEFAULT_PROD_API_BASE = 'https://pixelforge-api-derx.onrender.com';

const rawApiBase =
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim().replace(/\/$/, '') ||
  (import.meta.env.PROD ? DEFAULT_PROD_API_BASE : '');
const API_BASE =
  rawApiBase && !/^https?:\/\//i.test(rawApiBase) ? `https://${rawApiBase}` : rawApiBase;

export function apiUrl(path: string): string {
  return `${API_BASE}${path.startsWith('/') ? path : `/${path}`}`;
}

async function parseErrorResponse(res: Response): Promise<string> {
  try {
    const json = (await res.json()) as { error?: { message?: string } };
    if (json?.error?.message) return json.error.message;
  } catch {
    // Non-JSON response
  }
  return `Server request failed (${res.status} ${res.statusText}).`;
}

export function decodeResultHeader<T>(res: Response): T | null {
  const raw = res.headers.get('X-PixelForge-Result');
  if (!raw) return null;
  try {
    const bin = atob(raw);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      bytes[i] = bin.charCodeAt(i);
    }
    const text = new TextDecoder().decode(bytes);
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

export async function postFormDataForBlob<T>(
  path: string,
  formData: FormData,
  signal?: AbortSignal,
): Promise<{ blob: Blob; meta: T | null }> {
  const res = await fetch(apiUrl(path), {
    method: 'POST',
    body: formData,
    signal,
  });

  if (!res.ok) {
    throw new Error(await parseErrorResponse(res));
  }

  const meta = decodeResultHeader<T>(res);
  const blob = await res.blob();
  return { blob, meta };
}

export async function postFormDataForJson<T>(
  path: string,
  formData: FormData,
  signal?: AbortSignal,
): Promise<T> {
  const res = await fetch(apiUrl(path), {
    method: 'POST',
    body: formData,
    signal,
  });

  if (!res.ok) {
    throw new Error(await parseErrorResponse(res));
  }

  return (await res.json()) as T;
}

export async function postJson<T>(
  path: string,
  payload: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const res = await fetch(apiUrl(path), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  });

  if (!res.ok) {
    throw new Error(await parseErrorResponse(res));
  }

  return (await res.json()) as T;
}
