import type { ApiResponse, Cup, MonthCacheEntry, PingStatus } from '../types/cup';

const CACHE_PREFIX = 'cj_month_cache_v1_';

export interface ApiConfig {
  apiUrl: string;
  apiToken: string;
}

export function getDefaultApiConfig(): ApiConfig {
  return {
    apiUrl: (import.meta.env.VITE_API_URL ?? '').trim(),
    apiToken: (import.meta.env.VITE_API_TOKEN ?? '').trim()
  };
}

export function getMonthKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

export function getMonthRange(monthKey: string): { from: string; to: string } {
  const [yStr, mStr] = monthKey.split('-');
  const year = Number(yStr);
  const monthIndex = Number(mStr) - 1;
  const lastDay = new Date(year, monthIndex + 1, 0).getDate();
  return {
    from: `${monthKey}-01`,
    to: `${monthKey}-${String(lastDay).padStart(2, '0')}`
  };
}

export function getCachedMonth(monthKey: string): MonthCacheEntry | null {
  try {
    const raw = localStorage.getItem(`${CACHE_PREFIX}${monthKey}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as MonthCacheEntry;
    if (!Array.isArray(parsed.cups)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function setCachedMonth(monthKey: string, cups: Cup[]): MonthCacheEntry {
  const entry: MonthCacheEntry = {
    monthKey,
    cups,
    updatedAt: Date.now()
  };
  try {
    localStorage.setItem(`${CACHE_PREFIX}${monthKey}`, JSON.stringify(entry));
  } catch {
    // Ignore storage quota errors
  }
  return entry;
}

/**
 * Simple CORS-safe GET request to Apps Script.
 */
async function apiGet<T>(
  config: ApiConfig,
  params: Record<string, string>
): Promise<ApiResponse<T>> {
  if (!config.apiUrl) {
    return { ok: false, error: 'VITE_API_URL belum dikonfigurasi.' };
  }
  const url = new URL(config.apiUrl);
  url.searchParams.set('token', config.apiToken);
  for (const [key, val] of Object.entries(params)) {
    url.searchParams.set(key, val);
  }

  const res = await fetch(url.toString(), { method: 'GET' });
  return (await res.json()) as ApiResponse<T>;
}

/**
 * Simple CORS-safe POST request (text/plain, no preflight OPTIONS).
 */
export async function apiPost<T>(
  config: ApiConfig,
  payload: Record<string, unknown>
): Promise<ApiResponse<T>> {
  if (!config.apiUrl) {
    return { ok: false, error: 'VITE_API_URL belum dikonfigurasi.' };
  }
  const res = await fetch(config.apiUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({
      ...payload,
      token: config.apiToken
    })
  });
  return (await res.json()) as ApiResponse<T>;
}

export async function pingApi(config: ApiConfig = getDefaultApiConfig()): Promise<ApiResponse<PingStatus>> {
  try {
    return await apiGet<PingStatus>(config, { action: 'ping' });
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Gagal menghubungi server.'
    };
  }
}

/**
 * Skeleton SWR fetcher for monthly cups (full CRUD endpoint lands in Tahap 2).
 */
export async function fetchMonthCupsSWR(
  monthKey: string,
  onCacheHit?: (cached: MonthCacheEntry) => void,
  config: ApiConfig = getDefaultApiConfig()
): Promise<ApiResponse<Cup[]>> {
  const cached = getCachedMonth(monthKey);
  if (cached && onCacheHit) {
    onCacheHit(cached);
  }

  if (!config.apiUrl) {
    return cached
      ? { ok: true, data: cached.cups }
      : { ok: false, error: 'VITE_API_URL belum dikonfigurasi.' };
  }

  const { from, to } = getMonthRange(monthKey);
  const res = await apiGet<Cup[]>(config, { action: 'list', from, to });
  if (res.ok && Array.isArray(res.data)) {
    setCachedMonth(monthKey, res.data);
  }
  return res;
}
