import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getCachedMonth,
  getMonthKey,
  getMonthRange,
  pingApi,
  setCachedMonth
} from './client';
import type { Cup } from '../types/cup';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    }
  };
}

describe('API client & SWR cache', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('computes month key and range accurately', () => {
    const date = new Date(2026, 1, 15); // Feb 2026
    expect(getMonthKey(date)).toBe('2026-02');
    expect(getMonthRange('2026-02')).toEqual({
      from: '2026-02-01',
      to: '2026-02-28'
    });
  });

  it('stores and retrieves monthly SWR cache', () => {
    const sampleCup: Cup = {
      id: 'cup-1',
      brewed_at: 1766640000000,
      local_date: '2026-12-25',
      name: 'V60 Ethiopia',
      category: 'V60',
      roast: '',
      temperature: 'hot',
      caffeine_mg: 150,
      image_file_id: '',
      dose_g: null,
      water_g: null,
      grinder: '',
      clicks: '',
      water_temp_c: null,
      brew_time_sec: null,
      notes: '',
      created_at: 1766640000000,
      updated_at: 1766640000000
    };

    setCachedMonth('2026-12', [sampleCup]);
    const cached = getCachedMonth('2026-12');
    expect(cached).not.toBeNull();
    expect(cached?.cups).toHaveLength(1);
    expect(cached?.cups[0].name).toBe('V60 Ethiopia');
  });

  it('returns unauthorized error from pingApi when server rejects token', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      json: async () => ({ ok: false, error: 'unauthorized' })
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await pingApi({
      apiUrl: 'https://script.google.com/macros/s/test/exec',
      apiToken: 'wrong'
    });

    expect(res.ok).toBe(false);
    expect(res.error).toBe('unauthorized');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
