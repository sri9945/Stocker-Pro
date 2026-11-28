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

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body?.error || `Market API error (${res.status})`);
  }
  return res.json() as Promise<T>;
}

export async function fetchMarketIndices(): Promise<{
  indices: LiveQuote[];
  marketStatus: MarketStatus;
  timestamp: number;
}> {
  return fetchJson('/api/market/indices');
}

export async function fetchLiveQuotes(symbols: string[]): Promise<LiveQuote[]> {
  if (symbols.length === 0) return [];
  const encoded = encodeURIComponent(symbols.join(','));
  const data = await fetchJson<{ quotes: LiveQuote[] }>(`/api/market/quotes?symbols=${encoded}`);
  return data.quotes;
}

export async function fetchStockChart(
  symbol: string,
  range: string,
  interval: string
): Promise<StockChartResponse> {
  return fetchJson(
    `/api/market/chart/${encodeURIComponent(symbol)}?range=${encodeURIComponent(range)}&interval=${encodeURIComponent(interval)}`
  );
}

export async function fetchStockFundamentals(symbol: string): Promise<StockFundamentals> {
  return fetchJson(`/api/market/fundamentals/${encodeURIComponent(symbol)}`);
}

export async function searchIndianStocks(query: string): Promise<SearchResultItem[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const data = await fetchJson<{ results: SearchResultItem[] }>(
    `/api/market/search?q=${encodeURIComponent(trimmed)}`
  );
  return data.results;
}

export async function fetchMarketMovers(): Promise<{
  gainers: LiveQuote[];
  losers: LiveQuote[];
  mostActive: LiveQuote[];
  allQuotes: LiveQuote[];
  sectors: SectorPerformance[];
  timestamp: number;
}> {
  return fetchJson('/api/market/movers');
}

export async function fetchMarketSentiment(): Promise<MarketSentimentResponse> {
  return fetchJson('/api/market/sentiment');
}

export async function fetchMarketNews(query?: string): Promise<NewsArticle[]> {
  const suffix = query ? `?q=${encodeURIComponent(query)}` : '';
  const data = await fetchJson<{ articles: NewsArticle[] }>(`/api/market/news${suffix}`);
  return data.articles;
}
