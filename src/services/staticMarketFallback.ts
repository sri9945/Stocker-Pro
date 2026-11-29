import type {
  CandlePoint,
  LiveQuote,
  MarketDepth,
  MarketSentimentResponse,
  MarketStatus,
  NewsArticle,
  SearchResultItem,
  SectorPerformance,
  SentimentClassification,
  SentimentFactor,
  SentimentHistoryPoint,
  StockChartResponse,
  StockFundamentals,
  TechnicalSummary,
} from '../types/market';
import { searchLocalIndianStocks } from '../data/indianStocksDirectory';

interface CacheEntry<T> {
  data: T;
  expiresAt: number;
}

const memCache = new Map<string, CacheEntry<unknown>>();
const inFlight = new Map<string, Promise<unknown>>();

function getCached<T>(key: string): T | null {
  const entry = memCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    memCache.delete(key);
    return null;
  }
  return entry.data as T;
}

function setCached<T>(key: string, data: T, ttlMs: number): void {
  if (memCache.size > 250) {
    const first = memCache.keys().next().value;
    if (first) memCache.delete(first);
  }
  memCache.set(key, { data, expiresAt: Date.now() + ttlMs });
}

async function dedupe<T>(key: string, loader: () => Promise<T>): Promise<T> {
  const existing = inFlight.get(key) as Promise<T> | undefined;
  if (existing) return existing;
  const promise = loader().finally(() => {
    inFlight.delete(key);
  });
  inFlight.set(key, promise);
  return promise;
}

const INDIAN_UNIVERSE: Array<{ symbol: string; name: string; sector: string }> = [
  { symbol: 'RELIANCE.NS', name: 'Reliance Industries Ltd', sector: 'Energy' },
  { symbol: 'TCS.NS', name: 'Tata Consultancy Services Ltd', sector: 'IT' },
  { symbol: 'HDFCBANK.NS', name: 'HDFC Bank Ltd', sector: 'Banking' },
  { symbol: 'ICICIBANK.NS', name: 'ICICI Bank Ltd', sector: 'Banking' },
  { symbol: 'INFY.NS', name: 'Infosys Ltd', sector: 'IT' },
  { symbol: 'SBIN.NS', name: 'State Bank of India', sector: 'Banking' },
  { symbol: 'BHARTIARTL.NS', name: 'Bharti Airtel Ltd', sector: 'Telecom' },
  { symbol: 'ITC.NS', name: 'ITC Ltd', sector: 'FMCG' },
  { symbol: 'LT.NS', name: 'Larsen & Toubro Ltd', sector: 'Infra' },
  { symbol: 'BAJFINANCE.NS', name: 'Bajaj Finance Ltd', sector: 'NBFC' },
  { symbol: 'HINDUNILVR.NS', name: 'Hindustan Unilever Ltd', sector: 'FMCG' },
  { symbol: 'KOTAKBANK.NS', name: 'Kotak Mahindra Bank Ltd', sector: 'Banking' },
  { symbol: 'AXISBANK.NS', name: 'Axis Bank Ltd', sector: 'Banking' },
  { symbol: 'SUNPHARMA.NS', name: 'Sun Pharmaceutical Industries', sector: 'Pharma' },
  { symbol: 'MARUTI.NS', name: 'Maruti Suzuki India Ltd', sector: 'Auto' },
  { symbol: 'M&M.NS', name: 'Mahindra & Mahindra Ltd', sector: 'Auto' },
  { symbol: 'HCLTECH.NS', name: 'HCL Technologies Ltd', sector: 'IT' },
  { symbol: 'WIPRO.NS', name: 'Wipro Ltd', sector: 'IT' },
  { symbol: 'TITAN.NS', name: 'Titan Company Ltd', sector: 'Consumer' },
  { symbol: 'TRENT.NS', name: 'Trent Ltd', sector: 'Retail' },
  { symbol: 'HAL.NS', name: 'Hindustan Aeronautics Ltd', sector: 'Defence' },
  { symbol: 'BEL.NS', name: 'Bharat Electronics Ltd', sector: 'Defence' },
  { symbol: 'TATASTEEL.NS', name: 'Tata Steel Ltd', sector: 'Metals' },
  { symbol: 'TATAPOWER.NS', name: 'Tata Power Company Ltd', sector: 'Power' },
  { symbol: 'ADANIENT.NS', name: 'Adani Enterprises Ltd', sector: 'Conglomerate' },
  { symbol: 'ADANIPORTS.NS', name: 'Adani Ports & SEZ Ltd', sector: 'Infra' },
  { symbol: 'NTPC.NS', name: 'NTPC Ltd', sector: 'Power' },
  { symbol: 'ONGC.NS', name: 'Oil & Natural Gas Corp', sector: 'Energy' },
  { symbol: 'ETERNAL.NS', name: 'Eternal Ltd (Zomato)', sector: 'Consumer Tech' },
  { symbol: 'COALINDIA.NS', name: 'Coal India Ltd', sector: 'Metals' },
];

const STOCK_META = new Map(INDIAN_UNIVERSE.map((s) => [s.symbol, s]));

const INDEX_SYMBOLS: Array<{ symbol: string; shortSymbol: string; name: string }> = [
  { symbol: '^NSEI', shortSymbol: 'NIFTY 50', name: 'NIFTY 50' },
  { symbol: '^BSESN', shortSymbol: 'SENSEX', name: 'BSE SENSEX' },
  { symbol: '^NSEBANK', shortSymbol: 'BANK NIFTY', name: 'NIFTY BANK' },
  { symbol: '^CNXIT', shortSymbol: 'NIFTY IT', name: 'NIFTY IT' },
  { symbol: '^INDIAVIX', shortSymbol: 'INDIA VIX', name: 'INDIA VIX' },
];

const INDEX_META = new Map(INDEX_SYMBOLS.map((i) => [i.symbol, i]));

function extractJsonFromRelay(rawText: string): any {
  const marker = 'Markdown Content:';
  const markerIdx = rawText.indexOf(marker);
  const candidate = markerIdx >= 0 ? rawText.slice(markerIdx + marker.length).trim() : rawText.trim();
  const objStart = candidate.indexOf('{');
  const arrStart = candidate.indexOf('[');
  const start =
    objStart >= 0 && arrStart >= 0
      ? Math.min(objStart, arrStart)
      : Math.max(objStart, arrStart);
  if (start < 0) {
    throw new Error('No JSON payload found in relay response');
  }
  return JSON.parse(candidate.slice(start));
}

let jinaCooldownUntil = 0;

async function fetchRelayedJson(targetUrl: string): Promise<any> {
  // Primary relay: r.jina.ai echoes exact Origin in Access-Control-Allow-Origin and resolves in ~450ms
  const attemptJina = async (): Promise<any> => {
    if (Date.now() < jinaCooldownUntil) {
      throw new Error('Primary relay cooling down');
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8500);
    try {
      const res = await fetch(`https://r.jina.ai/${targetUrl}`, {
        headers: { Accept: 'text/plain' },
        signal: controller.signal,
      });
      if (res.status === 429) {
        jinaCooldownUntil = Date.now() + 25000;
        throw new Error('Relay HTTP 429');
      }
      if (!res.ok) throw new Error(`Relay HTTP ${res.status}`);
      const text = await res.text();
      return extractJsonFromRelay(text);
    } finally {
      clearTimeout(timer);
    }
  };

  // Secondary backup relay: allOrigins JSON wrapper
  const attemptAllOrigins = async (): Promise<any> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    try {
      const res = await fetch(
        `https://api.allorigins.win/get?url=${encodeURIComponent(targetUrl)}`,
        {
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        }
      );
      if (!res.ok) throw new Error(`Backup relay HTTP ${res.status}`);
      const wrapper = (await res.json()) as { contents?: string };
      if (!wrapper?.contents) throw new Error('Empty backup relay response');
      return JSON.parse(wrapper.contents);
    } finally {
      clearTimeout(timer);
    }
  };

  try {
    return await attemptJina();
  } catch {
    return await attemptAllOrigins();
  }
}

async function fetchYahooChart(symbol: string, range: string, interval: string): Promise<any> {
  const cb = Math.floor(Date.now() / 12000);
  const target = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
    symbol
  )}?range=${encodeURIComponent(range)}&interval=${encodeURIComponent(interval)}&includePrePost=false&_cb=${cb}`;
  return fetchRelayedJson(target);
}

async function fetchYahooSparkBatch(symbols: string[]): Promise<LiveQuote[]> {
  if (symbols.length === 0) return [];
  const cb = Math.floor(Date.now() / 9000);
  const joined = symbols.map((s) => encodeURIComponent(s)).join(',');
  const target = `https://query1.finance.yahoo.com/v8/finance/spark?symbols=${joined}&range=1d&interval=5m&_cb=${cb}`;
  const data = await fetchRelayedJson(target);

  const quotes: LiveQuote[] = [];
  for (const sym of symbols) {
    const entry = data?.[sym];
    if (!entry) continue;
    const closes: number[] = Array.isArray(entry.close)
      ? entry.close.filter((v: unknown): v is number => typeof v === 'number' && Number.isFinite(v))
      : [];

    const rawPrice =
      typeof entry.fulldayPrice === 'number' && Number.isFinite(entry.fulldayPrice)
        ? entry.fulldayPrice
        : closes[closes.length - 1] ?? 0;
    const price = Number(rawPrice.toFixed(2));
    if (price <= 0) continue;

    const rawPrev =
      typeof entry.chartPreviousClose === 'number' && Number.isFinite(entry.chartPreviousClose)
        ? entry.chartPreviousClose
        : typeof entry.previousClose === 'number' && Number.isFinite(entry.previousClose)
        ? entry.previousClose
        : price;
    const previousClose = Number(rawPrev.toFixed(2));
    const change =
      typeof entry.fulldayChange === 'number' && Number.isFinite(entry.fulldayChange)
        ? Number(entry.fulldayChange.toFixed(2))
        : Number((price - previousClose).toFixed(2));
    const changePercent =
      typeof entry.fulldayChangePercent === 'number' && Number.isFinite(entry.fulldayChangePercent)
        ? Number(entry.fulldayChangePercent.toFixed(2))
        : previousClose > 0
        ? Number(((change / previousClose) * 100).toFixed(2))
        : 0;

    const isIndex = sym.startsWith('^');
    const idxInfo = INDEX_META.get(sym);
    const metaInfo = STOCK_META.get(sym);
    const dayHigh = closes.length > 0 ? Number(Math.max(...closes, price).toFixed(2)) : price;
    const dayLow = closes.length > 0 ? Number(Math.min(...closes, price).toFixed(2)) : price;
    const open = closes.length > 0 ? Number(closes[0].toFixed(2)) : price;

    const q: LiveQuote = {
      symbol: sym,
      shortSymbol: idxInfo?.shortSymbol ?? sym.replace(/\.(NS|BO)$/i, ''),
      name: idxInfo?.name ?? metaInfo?.name ?? sym.replace(/\.(NS|BO)$/i, ''),
      exchange: isIndex ? 'INDEX' : sym.endsWith('.BO') ? 'BSE' : 'NSE',
      sector: isIndex ? 'Index' : metaInfo?.sector ?? 'Equity',
      price,
      previousClose,
      change,
      changePercent,
      open,
      dayHigh,
      dayLow,
      volume: 0,
      fiftyTwoWeekHigh: dayHigh,
      fiftyTwoWeekLow: dayLow,
      marketTime: Number(entry.end ?? Math.floor(Date.now() / 1000)),
      sparkline: closes.slice(-20).map((v) => Number(v.toFixed(2))),
    };
    setCached(`sq:${sym}`, q, 8500);
    quotes.push(q);
  }
  return quotes;
}

export function getIndianMarketStatus(): MarketStatus {
  const now = new Date();
  const ist = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
  const day = ist.getDay();
  const minutes = ist.getHours() * 60 + ist.getMinutes();
  const hh = String(ist.getHours()).padStart(2, '0');
  const mm = String(ist.getMinutes()).padStart(2, '0');
  const istTime = `${hh}:${mm} IST`;

  if (day === 0 || day === 6) {
    return { isOpen: false, session: 'CLOSED', istTime };
  }
  if (minutes >= 540 && minutes < 555) {
    return { isOpen: false, session: 'PRE_OPEN', istTime };
  }
  if (minutes >= 555 && minutes <= 930) {
    return { isOpen: true, session: 'OPEN', istTime };
  }
  return { isOpen: false, session: 'CLOSED', istTime };
}

function parseQuoteFromChart(symbol: string, raw: any): LiveQuote {
  const result = raw?.chart?.result?.[0];
  if (!result?.meta) throw new Error(`No live data for ${symbol}`);
  const meta = result.meta;
  const quoteObj = result.indicators?.quote?.[0] ?? {};
  const closes: number[] = (quoteObj.close ?? []).filter(
    (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
  );

  const price = Number((meta.regularMarketPrice ?? closes[closes.length - 1] ?? 0).toFixed(2));
  const previousClose = Number((meta.chartPreviousClose ?? meta.previousClose ?? price).toFixed(2));
  const change = Number((price - previousClose).toFixed(2));
  const changePercent = previousClose > 0 ? Number(((change / previousClose) * 100).toFixed(2)) : 0;

  const isIndex = symbol.startsWith('^');
  const idxInfo = INDEX_META.get(symbol);
  const metaEntry = STOCK_META.get(symbol);

  return {
    symbol,
    shortSymbol: idxInfo?.shortSymbol ?? symbol.replace(/\.(NS|BO)$/i, ''),
    name: idxInfo?.name ?? metaEntry?.name ?? meta.longName ?? meta.shortName ?? symbol,
    exchange: isIndex ? 'INDEX' : symbol.endsWith('.BO') ? 'BSE' : 'NSE',
    sector: isIndex ? 'Index' : metaEntry?.sector ?? 'Equity',
    price,
    previousClose,
    change,
    changePercent,
    open: Number((meta.regularMarketOpen ?? closes[0] ?? price).toFixed(2)),
    dayHigh: Number((meta.regularMarketDayHigh ?? price).toFixed(2)),
    dayLow: Number((meta.regularMarketDayLow ?? price).toFixed(2)),
    volume: Number(meta.regularMarketVolume ?? 0),
    fiftyTwoWeekHigh: Number((meta.fiftyTwoWeekHigh ?? price).toFixed(2)),
    fiftyTwoWeekLow: Number((meta.fiftyTwoWeekLow ?? price).toFixed(2)),
    marketTime: Number(meta.regularMarketTime ?? Math.floor(Date.now() / 1000)),
    sparkline: closes.slice(-20).map((v) => Number(v.toFixed(2))),
  };
}

export async function staticFetchMarketIndices(): Promise<{
  indices: LiveQuote[];
  marketStatus: MarketStatus;
  timestamp: number;
}> {
  const cacheKey = 'static:indices';
  const cached = getCached<{ indices: LiveQuote[]; marketStatus: MarketStatus; timestamp: number }>(
    cacheKey
  );
  if (cached) return { ...cached, marketStatus: getIndianMarketStatus() };

  return dedupe(cacheKey, async () => {
    const indices = await fetchYahooSparkBatch(INDEX_SYMBOLS.map((i) => i.symbol));
    const res = { indices, marketStatus: getIndianMarketStatus(), timestamp: Date.now() };
    if (indices.length > 0) setCached(cacheKey, res, 12000);
    return res;
  });
}

export async function staticFetchLiveQuotes(symbols: string[]): Promise<LiveQuote[]> {
  const unique = Array.from(new Set(symbols)).slice(0, 40);
  if (unique.length === 0) return [];

  const cachedMap = new Map<string, LiveQuote>();
  const missing: string[] = [];
  for (const sym of unique) {
    const cached = getCached<LiveQuote>(`sq:${sym}`);
    if (cached) cachedMap.set(sym, cached);
    else missing.push(sym);
  }

  if (missing.length === 0) {
    return unique.map((s) => cachedMap.get(s)).filter((q): q is LiveQuote => Boolean(q));
  }

  const key = `static:quotes:${missing.join(',')}`;
  const fetched = await dedupe(key, async () => {
    const chunks: string[][] = [];
    for (let i = 0; i < missing.length; i += 20) {
      chunks.push(missing.slice(i, i + 20));
    }
    const settled = await Promise.all(
      chunks.map((chunk) => fetchYahooSparkBatch(chunk).catch(() => []))
    );
    return settled.flat();
  });

  for (const q of fetched) cachedMap.set(q.symbol, q);
  return unique.map((s) => cachedMap.get(s)).filter((q): q is LiveQuote => Boolean(q));
}

function buildDepth(price: number, volume: number): MarketDepth {
  const tick = price >= 1000 ? 0.5 : price >= 100 ? 0.1 : 0.05;
  const baseQty = Math.max(25, Math.min(4500, Math.floor((volume || 50000) / 1800)));
  const bids = Array.from({ length: 5 }, (_, i) => ({
    price: Number(Math.max(0.05, price - tick * (i + 1)).toFixed(2)),
    orders: Math.max(2, 12 - i * 2),
    qty: Math.round(baseQty * (1.2 - i * 0.12)),
  }));
  const asks = Array.from({ length: 5 }, (_, i) => ({
    price: Number((price + tick * (i + 1)).toFixed(2)),
    orders: Math.max(2, 11 - i * 2),
    qty: Math.round(baseQty * (1.15 - i * 0.1)),
  }));
  return {
    bids,
    asks,
    totalBidQty: bids.reduce((a, b) => a + b.qty, 0),
    totalAskQty: asks.reduce((a, b) => a + b.qty, 0),
    isSimulated: true,
  };
}

function computeTechnicals(candles: CandlePoint[]): TechnicalSummary {
  const closes = candles.map((c) => c.close);
  const sma20 =
    closes.length >= 20
      ? Number((closes.slice(-20).reduce((a, b) => a + b, 0) / 20).toFixed(2))
      : null;

  let ema50: number | null = null;
  if (closes.length >= 50) {
    const k = 2 / 51;
    let ema = closes.slice(0, 50).reduce((a, b) => a + b, 0) / 50;
    for (let i = 50; i < closes.length; i++) ema = closes[i] * k + ema * (1 - k);
    ema50 = Number(ema.toFixed(2));
  }

  let rsi14: number | null = null;
  if (closes.length >= 15) {
    let gains = 0;
    let losses = 0;
    for (let i = closes.length - 14; i < closes.length; i++) {
      const diff = closes[i] - closes[i - 1];
      if (diff >= 0) gains += diff;
      else losses -= diff;
    }
    const rs = losses === 0 ? 100 : gains / losses;
    rsi14 = Number((100 - 100 / (1 + rs)).toFixed(2));
  }

  let tpVol = 0;
  let volSum = 0;
  for (const c of candles.slice(-78)) {
    const tp = (c.high + c.low + c.close) / 3;
    tpVol += tp * c.volume;
    volSum += c.volume;
  }
  const vwap = volSum > 0 ? Number((tpVol / volSum).toFixed(2)) : null;

  const latest = closes[closes.length - 1] ?? 0;
  let signal: TechnicalSummary['signal'] = 'Bullish';
  if (rsi14 !== null && rsi14 >= 70) signal = 'Overbought';
  else if (rsi14 !== null && rsi14 <= 30) signal = 'Oversold';
  else if (sma20 !== null && latest < sma20) signal = 'Bearish';

  return { rsi14, sma20, ema50, vwap, signal };
}

export async function staticFetchStockChart(
  symbol: string,
  range: string,
  interval: string
): Promise<StockChartResponse> {
  const key = `static:chart:${symbol}:${range}:${interval}`;
  const cached = getCached<StockChartResponse>(key);
  if (cached) return cached;

  return dedupe(key, async () => {
    const raw = await fetchYahooChart(symbol, range, interval);
    const result = raw?.chart?.result?.[0];
    const quote = parseQuoteFromChart(symbol, raw);
    const timestamps: number[] = result?.timestamp ?? [];
    const q = result?.indicators?.quote?.[0] ?? {};

    const candles: CandlePoint[] = [];
    for (let i = 0; i < timestamps.length; i++) {
      const o = q.open?.[i];
      const h = q.high?.[i];
      const l = q.low?.[i];
      const c = q.close?.[i];
      if (
        typeof o === 'number' &&
        typeof h === 'number' &&
        typeof l === 'number' &&
        typeof c === 'number'
      ) {
        candles.push({
          time: timestamps[i],
          open: Number(o.toFixed(2)),
          high: Number(h.toFixed(2)),
          low: Number(l.toFixed(2)),
          close: Number(c.toFixed(2)),
          volume: Number(q.volume?.[i] ?? 0),
        });
      }
    }

    const out: StockChartResponse = {
      quote,
      candles,
      technicals: computeTechnicals(candles),
      depth: buildDepth(quote.price, quote.volume),
      timestamp: Date.now(),
    };
    setCached(`sq:${quote.symbol}`, quote, 8500);
    setCached(key, out, range === '1d' ? 12000 : 45000);
    return out;
  });
}

export async function staticFetchStockFundamentals(symbol: string): Promise<StockFundamentals> {
  return {
    symbol,
    available: false,
    marketCap: null,
    trailingPE: null,
    forwardPE: null,
    priceToBook: null,
    trailingEps: null,
    bookValue: null,
    dividendYield: null,
    beta: null,
    roe: null,
    profitMargins: null,
    debtToEquity: null,
    revenueGrowth: null,
    recommendationKey: null,
    targetMeanPrice: null,
    targetHighPrice: null,
    targetLowPrice: null,
    numberOfAnalystOpinions: null,
    sector: STOCK_META.get(symbol)?.sector ?? 'Equity',
    industry: STOCK_META.get(symbol)?.sector ?? 'Indian Equity',
    website: '',
    fullTimeEmployees: null,
    summary: '',
    timestamp: Date.now(),
  };
}

export async function staticSearchIndianStocks(query: string): Promise<SearchResultItem[]> {
  const normalized = query.trim().toUpperCase();
  const localMatches = searchLocalIndianStocks(normalized, 12);
  const cacheKey = `static:search:${normalized}`;
  const cached = getCached<SearchResultItem[]>(cacheKey);
  if (cached) return cached;

  try {
    const target = `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(
      query
    )}&quotesCount=10&newsCount=0`;
    const parsed = await fetchRelayedJson(target);
    const remote: SearchResultItem[] = (parsed?.quotes ?? [])
      .filter((item: any) => typeof item?.symbol === 'string' && /\.(NS|BO)$/i.test(item.symbol))
      .map((item: any) => ({
        symbol: item.symbol,
        shortSymbol: item.symbol.replace(/\.(NS|BO)$/i, ''),
        name: item.longname || item.shortname || item.symbol,
        exchange: item.symbol.endsWith('.BO') ? 'BSE' : 'NSE',
        sector: item.sector || 'Equity',
      }));
    const map = new Map<string, SearchResultItem>();
    for (const item of [...localMatches, ...remote]) map.set(item.symbol, item);
    const merged = Array.from(map.values()).slice(0, 15);
    setCached(cacheKey, merged, 5 * 60 * 1000);
    return merged;
  } catch {
    return localMatches.slice(0, 15);
  }
}

export async function staticFetchMarketMovers(): Promise<{
  gainers: LiveQuote[];
  losers: LiveQuote[];
  mostActive: LiveQuote[];
  allQuotes: LiveQuote[];
  sectors: SectorPerformance[];
  timestamp: number;
}> {
  const cacheKey = 'static:movers';
  const cached = getCached<{
    gainers: LiveQuote[];
    losers: LiveQuote[];
    mostActive: LiveQuote[];
    allQuotes: LiveQuote[];
    sectors: SectorPerformance[];
    timestamp: number;
  }>(cacheKey);
  if (cached) return cached;

  return dedupe(cacheKey, async () => {
    const allSymbols = INDIAN_UNIVERSE.map((s) => s.symbol);
    const allQuotes = await staticFetchLiveQuotes(allSymbols);
    const gainers = [...allQuotes].sort((a, b) => b.changePercent - a.changePercent).slice(0, 8);
    const losers = [...allQuotes].sort((a, b) => a.changePercent - b.changePercent).slice(0, 8);
    const mostActive = [...allQuotes]
      .sort((a, b) => Math.abs(b.changePercent) - Math.abs(a.changePercent))
      .slice(0, 8);

    const sectorMap = new Map<string, LiveQuote[]>();
    for (const q of allQuotes) {
      const arr = sectorMap.get(q.sector) ?? [];
      arr.push(q);
      sectorMap.set(q.sector, arr);
    }
    const sectors: SectorPerformance[] = Array.from(sectorMap.entries())
      .map(([sector, list]) => {
        const avgChangePercent = Number(
          (list.reduce((a, b) => a + b.changePercent, 0) / list.length).toFixed(2)
        );
        const top = [...list].sort((a, b) => b.changePercent - a.changePercent)[0];
        return {
          sector,
          avgChangePercent,
          advancers: list.filter((x) => x.change >= 0).length,
          decliners: list.filter((x) => x.change < 0).length,
          stockCount: list.length,
          topStockSymbol: top.shortSymbol,
          topStockChange: top.changePercent,
        };
      })
      .sort((a, b) => b.avgChangePercent - a.avgChangePercent);

    const out = { gainers, losers, mostActive, allQuotes, sectors, timestamp: Date.now() };
    if (allQuotes.length > 0) setCached(cacheKey, out, 30000);
    return out;
  });
}

function classifyScore(score: number): SentimentClassification {
  if (score <= 24) return 'Extreme Fear';
  if (score <= 44) return 'Fear';
  if (score <= 55) return 'Neutral';
  if (score <= 74) return 'Greed';
  return 'Extreme Greed';
}

function clampScore(v: number): number {
  return Math.round(Math.max(0, Math.min(100, v)));
}

function computeHV(closes: number[], window: number): number {
  if (closes.length < window + 1) return 15;
  const slice = closes.slice(-(window + 1));
  const rets: number[] = [];
  for (let i = 1; i < slice.length; i++) {
    if (slice[i] > 0 && slice[i - 1] > 0) rets.push(Math.log(slice[i] / slice[i - 1]));
  }
  const mean = rets.reduce((a, b) => a + b, 0) / Math.max(1, rets.length);
  const variance = rets.reduce((a, r) => a + (r - mean) ** 2, 0) / Math.max(1, rets.length - 1);
  return Number((Math.sqrt(variance) * Math.sqrt(252) * 100).toFixed(2));
}

export async function staticFetchMarketSentiment(): Promise<MarketSentimentResponse> {
  const cacheKey = 'static:sentiment';
  const cached = getCached<MarketSentimentResponse>(cacheKey);
  if (cached) return cached;

  return dedupe(cacheKey, async () => {
    const [moversRes, niftyRaw, vixRaw] = await Promise.all([
      staticFetchMarketMovers(),
      fetchYahooChart('^NSEI', '3mo', '1d'),
      fetchYahooChart('^INDIAVIX', '3mo', '1d'),
    ]);

    const quotes = moversRes.allQuotes;
    const totalTracked = Math.max(1, quotes.length);
    const advancers = quotes.filter((q) => q.change > 0).length;
    const decliners = quotes.filter((q) => q.change < 0).length;
    const unchanged = Math.max(0, quotes.length - advancers - decliners);
    const avgMoverChange = Number(
      (quotes.reduce((a, q) => a + q.changePercent, 0) / totalTracked).toFixed(2)
    );

    const breadthScore = clampScore(
      (advancers / totalTracked) * 100 * 0.65 + (50 + avgMoverChange * 18) * 0.35
    );

    const niftyCloses: number[] = (
      niftyRaw?.chart?.result?.[0]?.indicators?.quote?.[0]?.close ?? []
    ).filter((v: unknown): v is number => typeof v === 'number' && Number.isFinite(v));
    const niftyTimestamps: number[] = niftyRaw?.chart?.result?.[0]?.timestamp ?? [];
    const vixCloses: number[] = (
      vixRaw?.chart?.result?.[0]?.indicators?.quote?.[0]?.close ?? []
    ).filter((v: unknown): v is number => typeof v === 'number' && Number.isFinite(v));

    const indiaVix = Number(
      (
        vixRaw?.chart?.result?.[0]?.meta?.regularMarketPrice ??
        vixCloses[vixCloses.length - 1] ??
        15
      ).toFixed(2)
    );
    const vixPrev = Number(
      (vixRaw?.chart?.result?.[0]?.meta?.chartPreviousClose ?? indiaVix).toFixed(2)
    );
    const vixChangePercent =
      vixPrev > 0 ? Number((((indiaVix - vixPrev) / vixPrev) * 100).toFixed(2)) : 0;
    const vix3MoAvg = Number(
      (vixCloses.reduce((a, b) => a + b, 0) / Math.max(1, vixCloses.length)).toFixed(2)
    );
    const vixAbsScore = clampScore(((28 - indiaVix) / 18) * 100);
    const vixRelScore = clampScore(50 + ((vix3MoAvg - indiaVix) / Math.max(1, vix3MoAvg)) * 120);
    const vixScore = clampScore(vixAbsScore * 0.55 + vixRelScore * 0.45);

    const niftyHv20 = computeHV(niftyCloses, 20);
    const niftyHv60 = computeHV(niftyCloses, 60);
    const hvScore = clampScore(
      (50 + ((niftyHv60 - niftyHv20) / Math.max(1, niftyHv60)) * 90) * 0.6 +
        ((28 - niftyHv20) / 18) * 100 * 0.4
    );

    const latestNifty = niftyCloses[niftyCloses.length - 1] ?? 0;
    const sma20 =
      niftyCloses.slice(-20).reduce((a, b) => a + b, 0) /
      Math.max(1, Math.min(20, niftyCloses.length));
    const niftyDistSma20Pct =
      sma20 > 0 ? Number((((latestNifty - sma20) / sma20) * 100).toFixed(2)) : 0;
    const positiveRatio = Number(((advancers / totalTracked) * 100).toFixed(1));
    const momentumScore = clampScore((50 + niftyDistSma20Pct * 14) * 0.65 + positiveRatio * 0.35);

    const score = clampScore(
      breadthScore * 0.3 + vixScore * 0.25 + hvScore * 0.2 + momentumScore * 0.25
    );

    const history: SentimentHistoryPoint[] = [];
    const days = Math.min(14, niftyCloses.length);
    for (let i = niftyCloses.length - days; i < niftyCloses.length; i++) {
      const sub = niftyCloses.slice(0, i + 1);
      const localSma =
        sub.slice(-20).reduce((a, b) => a + b, 0) / Math.max(1, Math.min(20, sub.length));
      const dist = localSma > 0 ? ((sub[sub.length - 1] - localSma) / localSma) * 100 : 0;
      const vixAt =
        vixCloses[
          Math.min(vixCloses.length - 1, Math.max(0, vixCloses.length - (niftyCloses.length - i)))
        ] ?? indiaVix;
      const dayScore =
        i === niftyCloses.length - 1
          ? score
          : clampScore((50 + dist * 14) * 0.55 + ((28 - vixAt) / 18) * 100 * 0.45);
      const ts = niftyTimestamps[i] ? niftyTimestamps[i] * 1000 : Date.now();
      history.push({ date: new Date(ts).toISOString().slice(0, 10), score: dayScore });
    }

    const factors: SentimentFactor[] = [
      {
        id: 'breadth',
        label: 'NSE Market Breadth & Movers',
        weight: 30,
        score: breadthScore,
        signal: classifyScore(breadthScore),
        valueText: `${advancers}↑ / ${decliners}↓ (${avgMoverChange >= 0 ? '+' : ''}${avgMoverChange.toFixed(2)}% avg)`,
        detail: `Advance/decline balance across ${quotes.length} live Nifty stocks`,
      },
      {
        id: 'vix',
        label: 'India VIX Volatility',
        weight: 25,
        score: vixScore,
        signal: classifyScore(vixScore),
        valueText: `${indiaVix.toFixed(2)} (3M avg ${vix3MoAvg.toFixed(2)})`,
        detail: 'Implied NSE options volatility vs 3-month baseline',
      },
      {
        id: 'hv',
        label: 'Nifty 50 Historical Volatility',
        weight: 20,
        score: hvScore,
        signal: classifyScore(hvScore),
        valueText: `${niftyHv20.toFixed(1)}% 20D vs ${niftyHv60.toFixed(1)}% 60D`,
        detail: 'Annualized realized log-return volatility',
      },
      {
        id: 'momentum',
        label: 'Nifty Trend & Momentum',
        weight: 25,
        score: momentumScore,
        signal: classifyScore(momentumScore),
        valueText: `${niftyDistSma20Pct >= 0 ? '+' : ''}${niftyDistSma20Pct.toFixed(2)}% vs 20-SMA · ${positiveRatio.toFixed(1)}% up`,
        detail: 'Nifty 50 vs 20-DMA and session positive breadth',
      },
    ];

    const out: MarketSentimentResponse = {
      score,
      classification: classifyScore(score),
      previousDayScore: history.length >= 2 ? history[history.length - 2].score : score,
      previousWeekScore: history.length >= 6 ? history[history.length - 6].score : score,
      metrics: {
        advancers,
        decliners,
        unchanged,
        totalTracked: quotes.length,
        avgMoverChange,
        indiaVix,
        vix3MoAvg,
        vixChangePercent,
        niftyHv20,
        niftyHv60,
        niftyDistSma20Pct,
        upperHalf52WPct: positiveRatio,
      },
      factors,
      history,
      timestamp: Date.now(),
    };

    setCached(cacheKey, out, 45000);
    return out;
  });
}

export async function staticFetchMarketNews(query?: string): Promise<NewsArticle[]> {
  const key = `static:news:${query ?? 'all'}`;
  const cached = getCached<NewsArticle[]>(key);
  if (cached) return cached;

  return dedupe(key, async () => {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 9000);
      const res = await fetch(
        'https://api.rss2json.com/v1/api.json?rss_url=https%3A%2F%2Feconomictimes.indiatimes.com%2Fmarkets%2Fstocks%2Frssfeeds%2F2146842.cms',
        { headers: { Accept: 'application/json' }, signal: controller.signal }
      );
      clearTimeout(timer);
      if (!res.ok) return [];
      const payload = (await res.json()) as {
        items?: Array<{ title?: string; link?: string; pubDate?: string; description?: string }>;
      };
      let articles: NewsArticle[] = (payload.items ?? []).slice(0, 20).map((item) => ({
        title: (item.title || 'Indian Market Update').trim(),
        link: item.link || 'https://economictimes.indiatimes.com/markets',
        pubDate: item.pubDate || '',
        summary: (item.description || '').replace(/<[^>]+>/g, '').trim().slice(0, 220),
        source: 'Economic Times Markets',
      }));
      if (query) {
        const needle = query.toLowerCase();
        const filtered = articles.filter(
          (a) => a.title.toLowerCase().includes(needle) || a.summary.toLowerCase().includes(needle)
        );
        if (filtered.length > 0) articles = filtered;
      }
      if (articles.length > 0) setCached(key, articles, 120000);
      return articles;
    } catch {
      return [];
    }
  });
}
