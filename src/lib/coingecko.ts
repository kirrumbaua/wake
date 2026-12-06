const PRO_BASE = "https://pro-api.coingecko.com/api/v3";

interface CacheItem<T> {
  value: T;
  expiresAt: number;
}

const responseCache = new Map<string, CacheItem<unknown>>();
const inflightMap = new Map<string, Promise<CoinGeckoFetchResult<unknown>>>();

export function resolveCoinGeckoApiKey(): string {
  return process.env.COINGECKO_API_KEY?.trim() ?? "";
}

export interface CoinGeckoFetchResult<T> {
  ok: boolean;
  status: number;
  cached: boolean;
  durationMs: number;
  endpoint: string;
  timestampIso: string;
  data: T | null;
  error?: string;
}

export async function fetchCoinGeckoPro<T>(
  endpointPath: string,
  ttlMs = 60_000
): Promise<CoinGeckoFetchResult<T>> {
  const apiKey = resolveCoinGeckoApiKey();
  const normalizedPath = endpointPath.startsWith("/")
    ? endpointPath
    : `/${endpointPath}`;
  const now = Date.now();
  const hit = responseCache.get(normalizedPath);

  if (hit && hit.expiresAt > now) {
    return {
      ok: true,
      status: 200,
      cached: true,
      durationMs: 1,
      endpoint: normalizedPath,
      timestampIso: new Date(now).toISOString(),
      data: hit.value as T,
    };
  }

  const inflight = inflightMap.get(normalizedPath);
  if (inflight) {
    return inflight as Promise<CoinGeckoFetchResult<T>>;
  }

  const promise = (async (): Promise<CoinGeckoFetchResult<T>> => {
    const start = Date.now();
    if (!apiKey) {
      return {
        ok: false,
        status: 401,
        cached: false,
        durationMs: 0,
        endpoint: normalizedPath,
        timestampIso: new Date().toISOString(),
        data: null,
        error: "COINGECKO_API_KEY is not configured",
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 14_000);
    try {
      const res = await fetch(`${PRO_BASE}${normalizedPath}`, {
        headers: {
          "x-cg-pro-api-key": apiKey,
          Accept: "application/json",
        },
        signal: controller.signal,
        cache: "no-store",
      });
      const durationMs = Date.now() - start;
      const timestampIso = new Date().toISOString();

      if (!res.ok) {
        // Stale-if-error resilience for rate limits or transient 5xx
        if ((res.status === 429 || res.status >= 500) && hit) {
          return {
            ok: true,
            status: 200,
            cached: true,
            durationMs,
            endpoint: normalizedPath,
            timestampIso,
            data: hit.value as T,
          };
        }
        const errText = await res.text().catch(() => "");
        return {
          ok: false,
          status: res.status,
          cached: false,
          durationMs,
          endpoint: normalizedPath,
          timestampIso,
          data: null,
          error: errText.slice(0, 180) || `HTTP ${res.status}`,
        };
      }

      const json = (await res.json()) as T;
      responseCache.set(normalizedPath, {
        value: json,
        expiresAt: Date.now() + ttlMs,
      });

      return {
        ok: true,
        status: res.status,
        cached: false,
        durationMs,
        endpoint: normalizedPath,
        timestampIso,
        data: json,
      };
    } catch (err) {
      const durationMs = Date.now() - start;
      if (hit) {
        return {
          ok: true,
          status: 200,
          cached: true,
          durationMs,
          endpoint: normalizedPath,
          timestampIso: new Date().toISOString(),
          data: hit.value as T,
        };
      }
      return {
        ok: false,
        status: 0,
        cached: false,
        durationMs,
        endpoint: normalizedPath,
        timestampIso: new Date().toISOString(),
        data: null,
        error: err instanceof Error ? err.message : "Network error",
      };
    } finally {
      clearTimeout(timer);
      inflightMap.delete(normalizedPath);
    }
  })();

  inflightMap.set(normalizedPath, promise as Promise<CoinGeckoFetchResult<unknown>>);
  return promise;
}

export function clearCoinGeckoCache(): void {
  responseCache.clear();
  inflightMap.clear();
}
