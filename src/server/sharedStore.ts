import { getCache } from '@vercel/functions';

interface LocalEntry {
  value: unknown;
  expiresAt: number;
}

interface GlobalWithKv {
  __uxoKvMap?: Map<string, LocalEntry>;
}

const g = globalThis as unknown as GlobalWithKv;

function getLocalMap(): Map<string, LocalEntry> {
  if (!g.__uxoKvMap) {
    g.__uxoKvMap = new Map<string, LocalEntry>();
  }
  return g.__uxoKvMap;
}

function useVercelRuntimeCache(): boolean {
  return Boolean(process.env.VERCEL);
}

/**
 * Shared key-value store backed by Vercel Runtime Cache in production
 * (shared across all serverless function instances in the region) and
 * an in-process Map in local development / unit tests.
 */
export async function kvGet<T>(key: string): Promise<T | null> {
  if (useVercelRuntimeCache()) {
    try {
      const cache = getCache({ namespace: 'uxo-rt' });
      const val = (await cache.get(key)) as T | null | undefined;
      if (val !== undefined && val !== null) {
        return val;
      }
    } catch {
      // Fall back to local map if runtime cache is unavailable
    }
  }

  const map = getLocalMap();
  const entry = map.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    map.delete(key);
    return null;
  }
  return entry.value as T;
}

export async function kvSet<T>(key: string, value: T, ttlSeconds = 1800): Promise<void> {
  const map = getLocalMap();
  map.set(key, {
    value,
    expiresAt: Date.now() + ttlSeconds * 1000,
  });

  if (useVercelRuntimeCache()) {
    try {
      const cache = getCache({ namespace: 'uxo-rt' });
      await cache.set(key, value, {
        ttl: ttlSeconds,
        name: key.split(':')[0] || 'uxo-rt',
      });
    } catch {
      // Local map still holds the value for the warm instance
    }
  }
}

export async function kvDelete(key: string): Promise<void> {
  getLocalMap().delete(key);

  if (useVercelRuntimeCache()) {
    try {
      const cache = getCache({ namespace: 'uxo-rt' });
      await cache.delete(key);
    } catch {
      // Ignore cleanup errors
    }
  }
}
