import type {
  LiveQuote,
  MarketSentimentResponse,
  MarketStatus,
  NewsArticle,
  SearchResultItem,
  SectorPerformance,
  StockChartResponse,
  StockFundamentals,
} from '../types/market';
import {
  staticFetchLiveQuotes,
  staticFetchMarketIndices,
  staticFetchMarketMovers,
  staticFetchMarketNews,
  staticFetchMarketSentiment,
  staticFetchStockChart,
  staticFetchStockFundamentals,
  staticSearchIndianStocks,
} from './staticMarketFallback';
import { searchLocalIndianStocks } from '../data/indianStocksDirectory';

const API_BASE = ((import.meta.env.VITE_API_BASE_URL as string | undefined) || '').replace(/\/+$/, '');
const MARKET_SNAPSHOT_KEY = 'stockerpro_market_snapshot_v1';

// Automatically switches to client-side live feed when hosted on static platforms (e.g. GitHub Pages)
// where Express /api/* routes are not present and VITE_API_BASE_URL is not configured.
let staticHostDetected =
  !API_BASE &&
  typeof window !== 'undefined' &&
  /\.github\.io$/i.test(window.location.hostname);

export function isStaticHostMode(): boolean {
  return staticHostDetected;
}

// Fast in-memory caches for instant stock switching and zero-latency repeated searches
const searchCache = new Map<string, { items: SearchResultItem[]; expiresAt: number }>();
const chartMemoryCache = new Map<string, StockChartResponse>();

export interface CachedMarketSnapshot {
  indices: LiveQuote[];
  quotesMap: Record<string, LiveQuote>;
  sentiment: MarketSentimentResponse | null;
  savedAt: number;
}

export function loadCachedMarketSnapshot(): CachedMarketSnapshot | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(MARKET_SNAPSHOT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedMarketSnapshot;
    // Ignore snapshots older than 24 hours
    if (!parsed || Date.now() - (parsed.savedAt ?? 0) > 24 * 60 * 60 * 1000) {
      return null;
    }
    return {
      indices: Array.isArray(parsed.indices) ? parsed.indices : [],
      quotesMap: parsed.quotesMap && typeof parsed.quotesMap === 'object' ? parsed.quotesMap : {},
      sentiment: parsed.sentiment ?? null,
      savedAt: parsed.savedAt ?? Date.now(),
    };
  } catch {
    return null;
  }
}

export function saveCachedMarketSnapshot(partial: Partial<CachedMarketSnapshot>): void {
  if (typeof window === 'undefined') return;
  try {
    const current = loadCachedMarketSnapshot() ?? {
      indices: [],
      quotesMap: {},
      sentiment: null,
      savedAt: Date.now(),
    };
    const merged: CachedMarketSnapshot = {
      indices: partial.indices && partial.indices.length > 0 ? partial.indices : current.indices,
      quotesMap: partial.quotesMap
        ? { ...current.quotesMap, ...partial.quotesMap }
        : current.quotesMap,
      sentiment: partial.sentiment !== undefined ? partial.sentiment : current.sentiment,
      savedAt: Date.now(),
    };
    window.localStorage.setItem(MARKET_SNAPSHOT_KEY, JSON.stringify(merged));
  } catch {
    // Ignore storage quota errors
  }
}

export function getCachedStockChart(
  symbol: string,
  range: string,
  interval?: string
): StockChartResponse | null {
  return chartMemoryCache.get(`${symbol}:${range}:${interval ?? 'default'}`) ?? null;
}

class StaticHostUnavailableError extends Error {
  constructor() {
    super('Backend API unavailable on static host');
  }
}

async function fetchBackendJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  if (staticHostDetected) {
    throw new StaticHostUnavailableError();
  }
  const url = `${API_BASE}${path}`;
  const res = await fetch(url, { headers: { Accept: 'application/json' }, signal });
  const contentType = res.headers.get('content-type') || '';

  if (res.status === 404 && !contentType.includes('application/json')) {
    staticHostDetected = true;
    throw new StaticHostUnavailableError();
  }
  if (!res.ok) {
    const body = contentType.includes('application/json') ? await res.json().catch(() => ({})) : {};
    throw new Error(body?.error || `Market API error (${res.status})`);
  }
  if (!contentType.includes('application/json')) {
    staticHostDetected = true;
    throw new StaticHostUnavailableError();
  }
  return res.json() as Promise<T>;
}

async function withStaticFallback<T>(backendCall: () => Promise<T>, fallbackCall: () => Promise<T>): Promise<T> {
  if (staticHostDetected) {
    return fallbackCall();
  }
  try {
    return await backendCall();
  } catch (err) {
    // Respect user-initiated search abort
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    // On static hosts without /api/* or if backend /api/* fails (network "Failed to fetch", 502, 504, etc.),
    // immediately fall back to direct client-side MoneyControl CORS feed!
    return fallbackCall();
  }
}

export async function fetchMarketIndices(): Promise<{
  indices: LiveQuote[];
  marketStatus: MarketStatus;
  timestamp: number;
}> {
  const res = await withStaticFallback(
    () => fetchBackendJson<{ indices: LiveQuote[]; marketStatus: MarketStatus; timestamp: number }>('/api/market/indices'),
    () => staticFetchMarketIndices()
  );
  if (res.indices.length > 0) {
    saveCachedMarketSnapshot({ indices: res.indices });
  }
  return res;
}

export async function fetchLiveQuotes(symbols: string[]): Promise<LiveQuote[]> {
  if (symbols.length === 0) return [];
  const encoded = encodeURIComponent(symbols.join(','));
  const quotes = await withStaticFallback(
    async () => {
      const data = await fetchBackendJson<{ quotes: LiveQuote[] }>(`/api/market/quotes?symbols=${encoded}`);
      return data.quotes;
    },
    () => staticFetchLiveQuotes(symbols)
  );
  if (quotes.length > 0) {
    const map: Record<string, LiveQuote> = {};
    for (const q of quotes) map[q.symbol] = q;
    saveCachedMarketSnapshot({ quotesMap: map });
  }
  return quotes;
}

export async function fetchStockChart(
  symbol: string,
  range: string,
  interval: string
): Promise<StockChartResponse> {
  const res = await withStaticFallback(
    () =>
      fetchBackendJson<StockChartResponse>(
        `/api/market/chart/${encodeURIComponent(symbol)}?range=${encodeURIComponent(range)}&interval=${encodeURIComponent(interval)}`
      ),
    () => staticFetchStockChart(symbol, range, interval)
  );
  chartMemoryCache.set(`${symbol}:${range}:${interval}`, res);
  if (res.quote) {
    saveCachedMarketSnapshot({ quotesMap: { [res.quote.symbol]: res.quote } });
  }
  return res;
}

export async function fetchStockFundamentals(symbol: string): Promise<StockFundamentals> {
  return withStaticFallback(
    () => fetchBackendJson(`/api/market/fundamentals/${encodeURIComponent(symbol)}`),
    () => staticFetchStockFundamentals(symbol)
  );
}

export async function searchIndianStocks(
  query: string,
  signal?: AbortSignal
): Promise<SearchResultItem[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const key = trimmed.toUpperCase();

  const cached = searchCache.get(key);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.items;
  }

  const localInstant = searchLocalIndianStocks(trimmed, 12);
  const remote = await withStaticFallback(
    async () => {
      const data = await fetchBackendJson<{ results: SearchResultItem[] }>(
        `/api/market/search?q=${encodeURIComponent(trimmed)}`,
        signal
      );
      return data.results;
    },
    () => staticSearchIndianStocks(trimmed)
  );

  const mergedMap = new Map<string, SearchResultItem>();
  for (const item of [...localInstant, ...remote]) {
    mergedMap.set(item.symbol, item);
  }
  const merged = Array.from(mergedMap.values()).slice(0, 16);
  searchCache.set(key, { items: merged, expiresAt: Date.now() + 5 * 60 * 1000 });
  return merged;
}

export async function fetchMarketMovers(): Promise<{
  gainers: LiveQuote[];
  losers: LiveQuote[];
  mostActive: LiveQuote[];
  allQuotes: LiveQuote[];
  sectors: SectorPerformance[];
  timestamp: number;
}> {
  return withStaticFallback(
    () => fetchBackendJson('/api/market/movers'),
    () => staticFetchMarketMovers()
  );
}

export async function fetchMarketSentiment(): Promise<MarketSentimentResponse> {
  const res = await withStaticFallback(
    () => fetchBackendJson<MarketSentimentResponse>('/api/market/sentiment'),
    () => staticFetchMarketSentiment()
  );
  saveCachedMarketSnapshot({ sentiment: res });
  return res;
}

export async function fetchMarketNews(query?: string): Promise<NewsArticle[]> {
  const suffix = query ? `?q=${encodeURIComponent(query)}` : '';
  return withStaticFallback(
    async () => {
      const data = await fetchBackendJson<{ articles: NewsArticle[] }>(`/api/market/news${suffix}`);
      return data.articles;
    },
    () => staticFetchMarketNews(query)
  );
}
