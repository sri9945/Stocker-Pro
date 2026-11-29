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

const API_BASE = ((import.meta.env.VITE_API_BASE_URL as string | undefined) || '').replace(/\/+$/, '');

// Automatically switches to client-side live feed when hosted on static platforms (e.g. GitHub Pages)
// where Express /api/* routes are not present and VITE_API_BASE_URL is not configured.
let staticHostDetected =
  !API_BASE &&
  typeof window !== 'undefined' &&
  /\.github\.io$/i.test(window.location.hostname);

export function isStaticHostMode(): boolean {
  return staticHostDetected;
}

class StaticHostUnavailableError extends Error {
  constructor() {
    super('Backend API unavailable on static host');
  }
}

async function fetchBackendJson<T>(path: string): Promise<T> {
  if (staticHostDetected) {
    throw new StaticHostUnavailableError();
  }
  const url = `${API_BASE}${path}`;
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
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
  try {
    return await backendCall();
  } catch (err) {
    if (err instanceof StaticHostUnavailableError || staticHostDetected) {
      return fallbackCall();
    }
    throw err;
  }
}

export async function fetchMarketIndices(): Promise<{
  indices: LiveQuote[];
  marketStatus: MarketStatus;
  timestamp: number;
}> {
  return withStaticFallback(
    () => fetchBackendJson('/api/market/indices'),
    () => staticFetchMarketIndices()
  );
}

export async function fetchLiveQuotes(symbols: string[]): Promise<LiveQuote[]> {
  if (symbols.length === 0) return [];
  const encoded = encodeURIComponent(symbols.join(','));
  return withStaticFallback(
    async () => {
      const data = await fetchBackendJson<{ quotes: LiveQuote[] }>(`/api/market/quotes?symbols=${encoded}`);
      return data.quotes;
    },
    () => staticFetchLiveQuotes(symbols)
  );
}

export async function fetchStockChart(
  symbol: string,
  range: string,
  interval: string
): Promise<StockChartResponse> {
  return withStaticFallback(
    () =>
      fetchBackendJson(
        `/api/market/chart/${encodeURIComponent(symbol)}?range=${encodeURIComponent(range)}&interval=${encodeURIComponent(interval)}`
      ),
    () => staticFetchStockChart(symbol, range, interval)
  );
}

export async function fetchStockFundamentals(symbol: string): Promise<StockFundamentals> {
  return withStaticFallback(
    () => fetchBackendJson(`/api/market/fundamentals/${encodeURIComponent(symbol)}`),
    () => staticFetchStockFundamentals(symbol)
  );
}

export async function searchIndianStocks(query: string): Promise<SearchResultItem[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];
  return withStaticFallback(
    async () => {
      const data = await fetchBackendJson<{ results: SearchResultItem[] }>(
        `/api/market/search?q=${encodeURIComponent(trimmed)}`
      );
      return data.results;
    },
    () => staticSearchIndianStocks(trimmed)
  );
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
  return withStaticFallback(
    () => fetchBackendJson('/api/market/sentiment'),
    () => staticFetchMarketSentiment()
  );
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
