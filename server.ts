import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '100kb' }));

app.use('/api', (_req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept');
  if (_req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

app.get('/favicon.ico', (_req, res) => {
  res.status(204).end();
});

// Allowed Indian market ticker regex: prevents path traversal or SSRF injection
const SYMBOL_REGEX = /^[A-Z0-9.\-^&]{1,32}$/;
const ALLOWED_RANGES = new Set(['1d', '5d', '1w', '1mo', '3mo', '6mo', 'ytd', '1y', '3y', '5y', 'max']);
const ALLOWED_INTERVALS = new Set(['1m', '2m', '5m', '15m', '30m', '60m', '1d', '1wk', '1mo']);

const YAHOO_HOSTS = [
  'https://query1.finance.yahoo.com',
  'https://query2.finance.yahoo.com',
];

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

interface CacheEntry<T> {
  data: T;
  expiresAt: number;
}

const cache = new Map<string, CacheEntry<unknown>>();

function getCached<T>(key: string): T | null {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    cache.delete(key);
    return null;
  }
  return entry.data as T;
}

function setCached<T>(key: string, data: T, ttlMs: number): void {
  if (cache.size > 500) {
    const firstKey = cache.keys().next().value;
    if (firstKey) cache.delete(firstKey);
  }
  cache.set(key, { data, expiresAt: Date.now() + ttlMs });
}

async function fetchYahooJson(relativePath: string): Promise<any> {
  let lastError: unknown;
  for (const host of YAHOO_HOSTS) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      const res = await fetch(`${host}${relativePath}`, {
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'application/json',
        },
        signal: controller.signal,
      });
      clearTimeout(timeout);
      if (!res.ok) {
        lastError = new Error(`Yahoo Finance HTTP ${res.status}`);
        continue;
      }
      return await res.json();
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Failed to fetch market data');
}

export interface LiveQuote {
  symbol: string;
  shortSymbol: string;
  name: string;
  exchange: 'NSE' | 'BSE' | 'INDEX';
  sector: string;
  price: number;
  previousClose: number;
  change: number;
  changePercent: number;
  open: number;
  dayHigh: number;
  dayLow: number;
  volume: number;
  fiftyTwoWeekHigh: number;
  fiftyTwoWeekLow: number;
  marketTime: number;
  sparkline: number[];
}

const SECTOR_MAP: Record<string, string> = {
  'RELIANCE.NS': 'Energy & Retail',
  'TCS.NS': 'IT Services',
  'HDFCBANK.NS': 'Banking',
  'ICICIBANK.NS': 'Banking',
  'INFY.NS': 'IT Services',
  'SBIN.NS': 'Banking',
  'BHARTIARTL.NS': 'Telecom',
  'ITC.NS': 'FMCG',
  'LT.NS': 'Infrastructure',
  'BAJFINANCE.NS': 'Financial Services',
  'AXISBANK.NS': 'Banking',
  'KOTAKBANK.NS': 'Banking',
  'MARUTI.NS': 'Automobile',
  'SUNPHARMA.NS': 'Pharma',
  'TITAN.NS': 'Consumer Durables',
  'WIPRO.NS': 'IT Services',
  'HCLTECH.NS': 'IT Services',
  'TATASTEEL.NS': 'Metals',
  'TATAPOWER.NS': 'Power & Energy',
  'ADANIENT.NS': 'Conglomerate',
  'ADANIPORTS.NS': 'Infrastructure',
  'NTPC.NS': 'Power & Energy',
  'POWERGRID.NS': 'Power & Energy',
  'ONGC.NS': 'Oil & Gas',
  'COALINDIA.NS': 'Mining & Energy',
  'M&M.NS': 'Automobile',
  'ASIANPAINT.NS': 'Consumer Goods',
  'TRENT.NS': 'Retail',
  'HAL.NS': 'Aerospace & Defence',
  'BEL.NS': 'Aerospace & Defence',
  'HINDUNILVR.NS': 'FMCG',
  'ULTRACEMCO.NS': 'Cement',
  'BAJAJFINSV.NS': 'Financial Services',
  'JSWSTEEL.NS': 'Metals',
  'DRREDDY.NS': 'Pharma',
  'TECHM.NS': 'IT Services',
  'INDUSINDBK.NS': 'Banking',
  'ETERNAL.NS': 'Consumer Tech',
  'IRCTC.NS': 'Railways & Travel',
  'SUZLON.NS': 'Power & Energy',
  'DIXON.NS': 'Consumer Durables',
  'BAJAJ-AUTO.NS': 'Automobile',
  'CIPLA.NS': 'Pharma',
  'NESTLEIND.NS': 'FMCG',
  'HEROMOTOCO.NS': 'Automobile',
  'GRASIM.NS': 'Cement',
  'HINDALCO.NS': 'Metals',
  'BPCL.NS': 'Oil & Gas',
  'APOLLOHOSP.NS': 'Pharma',
  'EICHERMOT.NS': 'Automobile',
  'BRITANNIA.NS': 'FMCG',
  'SHRIRAMFIN.NS': 'Financial Services',
};

const MOVER_UNIVERSE = [
  'RELIANCE.NS',
  'TCS.NS',
  'HDFCBANK.NS',
  'ICICIBANK.NS',
  'INFY.NS',
  'SBIN.NS',
  'BHARTIARTL.NS',
  'ITC.NS',
  'LT.NS',
  'BAJFINANCE.NS',
  'AXISBANK.NS',
  'KOTAKBANK.NS',
  'MARUTI.NS',
  'SUNPHARMA.NS',
  'TITAN.NS',
  'WIPRO.NS',
  'HCLTECH.NS',
  'TATASTEEL.NS',
  'TATAPOWER.NS',
  'ADANIENT.NS',
  'ADANIPORTS.NS',
  'NTPC.NS',
  'POWERGRID.NS',
  'ONGC.NS',
  'COALINDIA.NS',
  'M&M.NS',
  'ASIANPAINT.NS',
  'TRENT.NS',
  'HAL.NS',
  'BEL.NS',
  'HINDUNILVR.NS',
  'ETERNAL.NS',
  'ULTRACEMCO.NS',
  'BAJAJFINSV.NS',
  'JSWSTEEL.NS',
  'DRREDDY.NS',
  'TECHM.NS',
  'CIPLA.NS',
  'BAJAJ-AUTO.NS',
  'NESTLEIND.NS',
  'HINDALCO.NS',
  'APOLLOHOSP.NS',
  'EICHERMOT.NS',
  'SHRIRAMFIN.NS',
];

interface YahooSession {
  cookie: string;
  crumb: string;
  expiresAt: number;
}

let yahooSession: YahooSession | null = null;

async function getYahooSession(forceRefresh = false): Promise<YahooSession> {
  if (!forceRefresh && yahooSession && Date.now() < yahooSession.expiresAt) {
    return yahooSession;
  }
  const c1 = new AbortController();
  const t1 = setTimeout(() => c1.abort(), 7000);
  const r1 = await fetch('https://fc.yahoo.com', {
    redirect: 'manual',
    headers: { 'User-Agent': USER_AGENT },
    signal: c1.signal,
  });
  clearTimeout(t1);

  const rawCookies =
    typeof (r1.headers as any).getSetCookie === 'function'
      ? ((r1.headers as any).getSetCookie() as string[])
      : [r1.headers.get('set-cookie')].filter((v): v is string => Boolean(v));
  const cookie = rawCookies.map((c) => c.split(';')[0]).join('; ');

  const c2 = new AbortController();
  const t2 = setTimeout(() => c2.abort(), 7000);
  const r2 = await fetch('https://query2.finance.yahoo.com/v1/test/getcrumb', {
    headers: { 'User-Agent': USER_AGENT, Cookie: cookie },
    signal: c2.signal,
  });
  clearTimeout(t2);
  if (!r2.ok) {
    throw new Error(`Yahoo crumb fetch failed (${r2.status})`);
  }
  const crumb = (await r2.text()).trim();
  if (!crumb) throw new Error('Empty Yahoo crumb');

  yahooSession = {
    cookie,
    crumb,
    expiresAt: Date.now() + 25 * 60 * 1000,
  };
  return yahooSession;
}

async function fetchYahooSummary(symbol: string): Promise<any> {
  const modules = 'summaryDetail,defaultKeyStatistics,financialData,assetProfile';
  for (let attempt = 0; attempt < 2; attempt++) {
    const session = await getYahooSession(attempt === 1);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(
      `https://query2.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(
        symbol
      )}?modules=${modules}&crumb=${encodeURIComponent(session.crumb)}`,
      {
        headers: {
          'User-Agent': USER_AGENT,
          Cookie: session.cookie,
          Accept: 'application/json',
        },
        signal: controller.signal,
      }
    );
    clearTimeout(timeout);
    if (res.status === 401 || res.status === 403) {
      yahooSession = null;
      continue;
    }
    if (!res.ok) {
      throw new Error(`Yahoo quoteSummary HTTP ${res.status}`);
    }
    return await res.json();
  }
  throw new Error('Unable to authenticate with market fundamentals feed');
}

const INDEX_SYMBOLS: Array<{ symbol: string; label: string }> = [
  { symbol: '^NSEI', label: 'NIFTY 50' },
  { symbol: '^BSESN', label: 'SENSEX' },
  { symbol: '^NSEBANK', label: 'NIFTY BANK' },
  { symbol: '^CNXIT', label: 'NIFTY IT' },
  { symbol: '^INDIAVIX', label: 'INDIA VIX' },
];

function getIndianMarketSession(): {
  isOpen: boolean;
  session: 'OPEN' | 'PRE_OPEN' | 'CLOSED';
  istTime: string;
} {
  const now = new Date();
  const istFormatter = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const parts = istFormatter.formatToParts(now);
  const weekday = parts.find((p) => p.type === 'weekday')?.value ?? 'Mon';
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  const second = parts.find((p) => p.type === 'second')?.value ?? '00';
  const totalMinutes = hour * 60 + minute;
  const isWeekday = !['Sat', 'Sun'].includes(weekday);

  let session: 'OPEN' | 'PRE_OPEN' | 'CLOSED' = 'CLOSED';
  if (isWeekday && totalMinutes >= 540 && totalMinutes < 555) {
    session = 'PRE_OPEN';
  } else if (isWeekday && totalMinutes >= 555 && totalMinutes <= 930) {
    session = 'OPEN';
  }

  return {
    isOpen: session === 'OPEN',
    session,
    istTime: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:${second} IST`,
  };
}

function parseExchange(symbol: string): 'NSE' | 'BSE' | 'INDEX' {
  if (symbol.startsWith('^')) return 'INDEX';
  if (symbol.endsWith('.BO')) return 'BSE';
  return 'NSE';
}

function toShortSymbol(symbol: string): string {
  return symbol.replace(/\.(NS|BO)$/i, '');
}

async function fetchSingleQuote(symbol: string, labelOverride?: string): Promise<LiveQuote | null> {
  const cacheKey = `quote:${symbol}`;
  const cached = getCached<LiveQuote>(cacheKey);
  if (cached) return cached;

  try {
    const json = await fetchYahooJson(
      `/v8/finance/chart/${encodeURIComponent(symbol)}?interval=15m&range=1d`
    );
    const result = json?.chart?.result?.[0];
    if (!result?.meta) return null;
    const meta = result.meta;
    const quoteSeries = result?.indicators?.quote?.[0];
    const rawCloses: Array<number | null> = quoteSeries?.close ?? [];
    const sparkline = rawCloses
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
      .slice(-24);

    const price = Number(meta.regularMarketPrice ?? sparkline[sparkline.length - 1] ?? 0);
    const previousClose = Number(meta.chartPreviousClose ?? meta.previousClose ?? price);
    if (!price || !Number.isFinite(price)) return null;

    const change = Number((price - previousClose).toFixed(2));
    const changePercent =
      previousClose > 0 ? Number(((change / previousClose) * 100).toFixed(2)) : 0;

    const opens: Array<number | null> = quoteSeries?.open ?? [];
    const firstOpen = opens.find((v): v is number => typeof v === 'number' && Number.isFinite(v));

    const quote: LiveQuote = {
      symbol: meta.symbol || symbol,
      shortSymbol: labelOverride || toShortSymbol(meta.symbol || symbol),
      name: labelOverride || meta.longName || meta.shortName || toShortSymbol(symbol),
      exchange: parseExchange(symbol),
      sector: SECTOR_MAP[symbol] || (symbol.startsWith('^') ? 'Index' : 'Indian Equity'),
      price: Number(price.toFixed(2)),
      previousClose: Number(previousClose.toFixed(2)),
      change,
      changePercent,
      open: Number((firstOpen ?? meta.regularMarketPrice ?? price).toFixed(2)),
      dayHigh: Number((meta.regularMarketDayHigh ?? price).toFixed(2)),
      dayLow: Number((meta.regularMarketDayLow ?? price).toFixed(2)),
      volume: Number(meta.regularMarketVolume ?? 0),
      fiftyTwoWeekHigh: Number((meta.fiftyTwoWeekHigh ?? price).toFixed(2)),
      fiftyTwoWeekLow: Number((meta.fiftyTwoWeekLow ?? price).toFixed(2)),
      marketTime: Number(meta.regularMarketTime ?? Math.floor(Date.now() / 1000)),
      sparkline,
    };

    setCached(cacheKey, quote, 1500);
    return quote;
  } catch {
    return null;
  }
}

const INDEX_META_MAP = new Map<string, string>([
  ['^NSEI', 'NIFTY 50'],
  ['^BSESN', 'SENSEX'],
  ['^NSEBANK', 'BANK NIFTY'],
  ['^CNXIT', 'NIFTY IT'],
  ['^INDIAVIX', 'INDIA VIX'],
]);

async function fetchYahooSparkServerBatch(symbols: string[]): Promise<LiveQuote[]> {
  if (symbols.length === 0) return [];
  const joined = symbols.map((s) => encodeURIComponent(s)).join(',');
  const data = await fetchYahooJson(
    `/v8/finance/spark?symbols=${joined}&range=1d&interval=5m`
  );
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
    if (!price || !Number.isFinite(price)) continue;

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

    const label = INDEX_META_MAP.get(sym);
    const dayHigh = closes.length > 0 ? Number(Math.max(...closes, price).toFixed(2)) : price;
    const dayLow = closes.length > 0 ? Number(Math.min(...closes, price).toFixed(2)) : price;
    const open = closes.length > 0 ? Number(closes[0].toFixed(2)) : price;

    const quote: LiveQuote = {
      symbol: sym,
      shortSymbol: label || toShortSymbol(sym),
      name: label || toShortSymbol(sym),
      exchange: parseExchange(sym),
      sector: SECTOR_MAP[sym] || (sym.startsWith('^') ? 'Index' : 'Indian Equity'),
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
      sparkline: closes.slice(-24).map((v) => Number(v.toFixed(2))),
    };
    setCached(`quote:${sym}`, quote, 900);
    quotes.push(quote);
  }
  return quotes;
}

const SERVER_TICKER_ALIASES: Record<string, string> = {
  ZOMATO: 'ETERNAL',
  TATAMOTORS: 'TMPV',
  'MCDOWELL-N': 'UNITDSPR',
  HDFC: 'HDFCBANK',
  LTI: 'LTIM',
  MINDTREE: 'LTIM',
};

function resolveAliasSymbol(symbol: string): string {
  if (symbol.startsWith('^')) return symbol;
  const rawShort = toShortSymbol(symbol);
  const mapped = SERVER_TICKER_ALIASES[rawShort];
  if (!mapped) return symbol;
  return `${mapped}.${symbol.endsWith('.BO') ? 'BO' : 'NS'}`;
}

async function fetchQuotesBatch(symbols: string[]): Promise<LiveQuote[]> {
  const unique = Array.from(new Set(symbols)).slice(0, 50);
  const bySymbol = new Map<string, LiveQuote>();
  const missing: string[] = [];

  for (const sym of unique) {
    const cached = getCached<LiveQuote>(`quote:${sym}`);
    if (cached) bySymbol.set(sym, cached);
    else missing.push(sym);
  }

  if (missing.length > 0) {
    const aliasToRequested = new Map<string, string[]>();
    const fetchTargets: string[] = [];
    for (const sym of missing) {
      const target = resolveAliasSymbol(sym);
      const list = aliasToRequested.get(target) ?? [];
      list.push(sym);
      aliasToRequested.set(target, list);
      if (!fetchTargets.includes(target)) fetchTargets.push(target);
    }

    const chunks: string[][] = [];
    for (let i = 0; i < fetchTargets.length; i += 20) {
      chunks.push(fetchTargets.slice(i, i + 20));
    }
    const batchResults = await Promise.all(
      chunks.map((chunk) => fetchYahooSparkServerBatch(chunk).catch(() => []))
    );
    for (const list of batchResults) {
      for (const q of list) {
        const originals = aliasToRequested.get(q.symbol) ?? [q.symbol];
        for (const orig of originals) {
          const normalized = orig === q.symbol ? q : { ...q, symbol: orig };
          setCached(`quote:${orig}`, normalized, 900);
          bySymbol.set(orig, normalized);
        }
      }
    }

    // Fallback to individual Yahoo chart lookup or MoneyControl for any missing symbol
    const stillMissing = missing.filter((sym) => !bySymbol.has(sym)).slice(0, 10);
    if (stillMissing.length > 0) {
      await Promise.all(
        stillMissing.map(async (sym) => {
          const target = resolveAliasSymbol(sym);
          const single = await fetchSingleQuote(target);
          if (single) {
            const normalized = sym === single.symbol ? single : { ...single, symbol: sym };
            setCached(`quote:${sym}`, normalized, 1500);
            bySymbol.set(sym, normalized);
            return;
          }
          const mc = await fetchMoneyControlChartFallback(sym, '1d', '5m').catch(() => null);
          if (mc?.quote) {
            setCached(`quote:${sym}`, mc.quote, 1500);
            bySymbol.set(sym, mc.quote);
          }
        })
      );
    }
  }

  return unique.map((sym) => bySymbol.get(sym)).filter((q): q is LiveQuote => Boolean(q));
}

function computeRSI(closes: number[], period = 14): number | null {
  if (closes.length < period + 1) return null;
  let gains = 0;
  let losses = 0;
  for (let i = closes.length - period; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff > 0) gains += diff;
    else losses += Math.abs(diff);
  }
  const avgGain = gains / period;
  const avgLoss = losses / period;
  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return Number((100 - 100 / (1 + rs)).toFixed(2));
}

function computeSMA(closes: number[], period: number): number | null {
  if (closes.length < period) return null;
  const slice = closes.slice(-period);
  const sum = slice.reduce((acc, v) => acc + v, 0);
  return Number((sum / period).toFixed(2));
}

function computeEMA(closes: number[], period: number): number | null {
  if (closes.length < period) return null;
  const k = 2 / (period + 1);
  let ema = closes.slice(0, period).reduce((a, b) => a + b, 0) / period;
  for (let i = period; i < closes.length; i++) {
    ema = closes[i] * k + ema * (1 - k);
  }
  return Number(ema.toFixed(2));
}

function buildSimulatedDepth(price: number, volume: number) {
  const tick = price >= 1000 ? 0.5 : price >= 100 ? 0.1 : 0.05;
  const baseQty = Math.max(25, Math.floor((volume || 500000) / 18000));
  const bids = Array.from({ length: 5 }, (_, idx) => {
    const levelPrice = Number(Math.max(tick, price - tick * (idx + 1)).toFixed(2));
    const orders = 6 + ((idx * 7 + Math.floor(price)) % 22);
    const qty = Math.round(baseQty * (1.2 - idx * 0.14) * (1 + ((idx * 13) % 5) * 0.08));
    return { price: levelPrice, orders, qty };
  });
  const asks = Array.from({ length: 5 }, (_, idx) => {
    const levelPrice = Number((price + tick * (idx + 1)).toFixed(2));
    const orders = 5 + ((idx * 9 + Math.floor(price)) % 20);
    const qty = Math.round(baseQty * (1.15 - idx * 0.12) * (1 + ((idx * 11) % 5) * 0.09));
    return { price: levelPrice, orders, qty };
  });
  return {
    bids,
    asks,
    totalBidQty: bids.reduce((sum, b) => sum + b.qty, 0),
    totalAskQty: asks.reduce((sum, a) => sum + a.qty, 0),
    isSimulated: true,
  };
}

function stripHtmlAndDecode(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

// 1. Live Indian Indices & Market Status
app.get('/api/market/indices', async (_req, res) => {
  try {
    const cacheKey = 'market:indices';
    const cached = getCached<any>(cacheKey);
    const marketStatus = getIndianMarketSession();
    if (cached) {
      res.json({ indices: cached, marketStatus, timestamp: Date.now() });
      return;
    }

    const indices = await fetchYahooSparkServerBatch(INDEX_SYMBOLS.map((idx) => idx.symbol));
    if (indices.length > 0) {
      setCached(cacheKey, indices, 1000);
    }
    res.json({ indices, marketStatus, timestamp: Date.now() });
  } catch {
    res.status(502).json({ error: 'Unable to fetch live Indian indices right now.' });
  }
});

// 2. Live Batch Quotes for Watchlists & Holdings
app.get('/api/market/quotes', async (req, res) => {
  try {
    const raw = typeof req.query.symbols === 'string' ? req.query.symbols : '';
    const requested = raw
      .split(',')
      .map((s) => s.trim().toUpperCase())
      .filter((s) => SYMBOL_REGEX.test(s));

    if (requested.length === 0) {
      res.json({ quotes: [], timestamp: Date.now() });
      return;
    }

    const quotes = await fetchQuotesBatch(requested);
    res.json({ quotes, timestamp: Date.now() });
  } catch {
    res.status(502).json({ error: 'Unable to fetch live quotes.' });
  }
});


const MC_INDEX_IDS: Record<string, { mcId: string; shortSymbol: string; name: string }> = {
  '^NSEI': { mcId: 'in;NSX', shortSymbol: 'NIFTY 50', name: 'NIFTY 50' },
  '^BSESN': { mcId: 'in;SEN', shortSymbol: 'SENSEX', name: 'BSE SENSEX' },
  '^NSEBANK': { mcId: 'in;nbx', shortSymbol: 'BANK NIFTY', name: 'NIFTY BANK' },
  '^CNXIT': { mcId: 'in;cnit', shortSymbol: 'NIFTY IT', name: 'NIFTY IT' },
  '^CRSMID': { mcId: 'in;ccx', shortSymbol: 'MIDCAP 100', name: 'NIFTY MIDCAP 100' },
};

async function fetchMoneyControlChartFallback(symbol: string, range: string, interval: string) {
  const isIndex = symbol.startsWith('^');
  const rawShort = toShortSymbol(symbol);
  const mcShort = SERVER_TICKER_ALIASES[rawShort] ?? rawShort;
  const resMap: Record<string, string> = {
    '1m': '1',
    '2m': '1',
    '5m': '5',
    '15m': '15',
    '30m': '30',
    '60m': '60',
    '1d': '1D',
    '1wk': '1W',
    '1mo': '1M',
  };
  let resolution = resMap[interval] || '5';
  let lookbackSec = 86400 * 5;
  let countback = 90;
  if (range === '5d' || range === '1w') {
    lookbackSec = 86400 * 9;
    countback = 200;
  } else if (range === '1mo') {
    lookbackSec = 86400 * 35;
    countback = 160;
  } else if (range === '3mo') {
    lookbackSec = 86400 * 100;
    countback = 90;
  } else if (range === '6mo') {
    lookbackSec = 86400 * 190;
    countback = 135;
  } else if (range === 'ytd' || range === '1y') {
    lookbackSec = 86400 * 370;
    countback = 260;
  } else if (range === '3y') {
    lookbackSec = 86400 * 365 * 3;
    resolution = resolution === '1' || resolution === '5' || resolution === '15' ? '1D' : resolution;
    countback = 200;
  } else if (range === '5y' || range === 'max') {
    lookbackSec = 86400 * 365 * (range === 'max' ? 12 : 5);
    if (!['1D', '1W', '1M'].includes(resolution)) resolution = range === 'max' ? '1M' : '1W';
    countback = 220;
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const idxMeta = MC_INDEX_IDS[symbol];
  const makeUrl = (res: string, lb: number) =>
    isIndex
      ? `https://priceapi.moneycontrol.com/techCharts/indianMarket/index/history?symbol=${encodeURIComponent(
          idxMeta?.mcId ?? 'in;NSX'
        )}&resolution=${encodeURIComponent(res)}&from=${nowSec - lb}&to=${nowSec}&countback=${countback}&currencyCode=INR`
      : `https://priceapi.moneycontrol.com/techCharts/indianMarket/stock/history?symbol=${encodeURIComponent(
          mcShort
        )}&resolution=${encodeURIComponent(res)}&from=${nowSec - lb}&to=${nowSec}&countback=${countback}&currencyCode=INR`;

  let mcJson: any = await fetch(makeUrl(resolution, lookbackSec)).then((r) => r.json()).catch(() => null);
  if (mcJson?.s !== 'ok' || !Array.isArray(mcJson?.t) || mcJson.t.length === 0) {
    mcJson = await fetch(makeUrl('1D', Math.max(lookbackSec, 86400 * 60)))
      .then((r) => r.json())
      .catch(() => null);
  }
  if (mcJson?.s !== 'ok' || !Array.isArray(mcJson?.t) || mcJson.t.length === 0) {
    return null;
  }

  const candles: Array<{ time: number; open: number; high: number; low: number; close: number; volume: number }> = [];
  const seen = new Set<number>();
  for (let i = 0; i < mcJson.t.length; i++) {
    const t = mcJson.t[i];
    const o = mcJson.o?.[i];
    const h = mcJson.h?.[i];
    const l = mcJson.l?.[i];
    const c = mcJson.c?.[i];
    const v = mcJson.v?.[i] ?? 0;
    if (
      typeof t === 'number' &&
      !seen.has(t) &&
      typeof o === 'number' &&
      typeof h === 'number' &&
      typeof l === 'number' &&
      typeof c === 'number' &&
      Number.isFinite(o) &&
      Number.isFinite(h) &&
      Number.isFinite(l) &&
      Number.isFinite(c)
    ) {
      seen.add(t);
      candles.push({
        time: t,
        open: Number(o.toFixed(2)),
        high: Number(h.toFixed(2)),
        low: Number(l.toFixed(2)),
        close: Number(c.toFixed(2)),
        volume: Math.round(Number(v || 0)),
      });
    }
  }
  candles.sort((a, b) => a.time - b.time);
  if (candles.length === 0) return null;

  const closeArr = candles.map((c) => c.close);
  const price = candles[candles.length - 1].close;
  const previousClose = candles[0].open || price;
  const change = Number((price - previousClose).toFixed(2));
  const changePercent = previousClose > 0 ? Number(((change / previousClose) * 100).toFixed(2)) : 0;
  const rsi14 = computeRSI(closeArr, 14);
  const sma20 = computeSMA(closeArr, 20);
  const ema50 = computeEMA(closeArr, 50);

  let pvSum = 0;
  let vSum = 0;
  for (const c of candles) {
    pvSum += ((c.high + c.low + c.close) / 3) * c.volume;
    vSum += c.volume;
  }
  const vwap = vSum > 0 ? Number((pvSum / vSum).toFixed(2)) : null;

  const quote: LiveQuote = {
    symbol,
    shortSymbol: idxMeta?.shortSymbol ?? rawShort,
    name: idxMeta?.name ?? rawShort,
    exchange: parseExchange(symbol),
    sector: SECTOR_MAP[symbol] || 'Indian Equity',
    price: Number(price.toFixed(2)),
    previousClose: Number(previousClose.toFixed(2)),
    change,
    changePercent,
    open: candles[0].open,
    dayHigh: Number(Math.max(...candles.slice(-40).map((c) => c.high)).toFixed(2)),
    dayLow: Number(Math.min(...candles.slice(-40).map((c) => c.low)).toFixed(2)),
    volume: candles.slice(-40).reduce((s, c) => s + c.volume, 0),
    fiftyTwoWeekHigh: Number(Math.max(...candles.map((c) => c.high)).toFixed(2)),
    fiftyTwoWeekLow: Number(Math.min(...candles.map((c) => c.low)).toFixed(2)),
    marketTime: candles[candles.length - 1].time,
    sparkline: closeArr.slice(-24),
  };

  return {
    quote,
    candles,
    technicals: {
      rsi14,
      sma20,
      ema50,
      vwap,
      signal:
        rsi14 !== null
          ? rsi14 > 65
            ? 'Overbought'
            : rsi14 < 35
            ? 'Oversold'
            : sma20 !== null && price >= sma20
            ? 'Bullish'
            : 'Bearish'
          : change >= 0
          ? 'Bullish'
          : 'Bearish',
    },
    depth: buildSimulatedDepth(quote.price, quote.volume),
    timestamp: Date.now(),
  };
}

// 3. Real-Time OHLCV Chart + Technicals + Depth
app.get('/api/market/chart/:symbol', async (req, res) => {
  const symbol = String(req.params.symbol || '').trim().toUpperCase();
  if (!SYMBOL_REGEX.test(symbol)) {
    res.status(400).json({ error: 'Invalid stock symbol format.' });
    return;
  }

  const rawRange = String(req.query.range || '1d');
  const range = ALLOWED_RANGES.has(rawRange) ? rawRange : '1d';
  const yahooRange = range === '1w' ? '5d' : range === '3y' ? '5y' : range;
  const interval = ALLOWED_INTERVALS.has(String(req.query.interval || ''))
    ? String(req.query.interval)
    : range === '1d'
    ? '1m'
    : range === '5d' || range === '1w'
    ? '15m'
    : range === '1mo'
    ? '60m'
    : range === '5y' || range === 'max'
    ? '1wk'
    : '1d';

  const cacheKey = `chart:${symbol}:${range}:${interval}`;
  const cached = getCached<any>(cacheKey);
  if (cached) {
    res.json(cached);
    return;
  }

  try {
    const rawShort = toShortSymbol(symbol);
    const aliasedSymbol =
      !symbol.startsWith('^') && SERVER_TICKER_ALIASES[rawShort]
        ? `${SERVER_TICKER_ALIASES[rawShort]}.${symbol.endsWith('.BO') ? 'BO' : 'NS'}`
        : symbol;

    const json = await fetchYahooJson(
      `/v8/finance/chart/${encodeURIComponent(aliasedSymbol)}?interval=${interval}&range=${yahooRange}`
    );
    const result = json?.chart?.result?.[0];
    if (!result?.meta) {
      throw new Error('No Yahoo chart result');
    }

    const meta = result.meta;
    const timestamps: number[] = result.timestamp ?? [];
    const quoteSeries = result.indicators?.quote?.[0] ?? {};
    const opens: Array<number | null> = quoteSeries.open ?? [];
    const highs: Array<number | null> = quoteSeries.high ?? [];
    const lows: Array<number | null> = quoteSeries.low ?? [];
    const closes: Array<number | null> = quoteSeries.close ?? [];
    const volumes: Array<number | null> = quoteSeries.volume ?? [];

    const candles: Array<{
      time: number;
      open: number;
      high: number;
      low: number;
      close: number;
      volume: number;
    }> = [];

    const seenTimes = new Set<number>();
    for (let i = 0; i < timestamps.length; i++) {
      const t = timestamps[i];
      const o = opens[i];
      const h = highs[i];
      const l = lows[i];
      const c = closes[i];
      const v = volumes[i] ?? 0;
      if (
        typeof t === 'number' &&
        !seenTimes.has(t) &&
        typeof o === 'number' &&
        typeof h === 'number' &&
        typeof l === 'number' &&
        typeof c === 'number' &&
        Number.isFinite(o) &&
        Number.isFinite(h) &&
        Number.isFinite(l) &&
        Number.isFinite(c)
      ) {
        seenTimes.add(t);
        candles.push({
          time: t,
          open: Number(o.toFixed(2)),
          high: Number(h.toFixed(2)),
          low: Number(l.toFixed(2)),
          close: Number(c.toFixed(2)),
          volume: Number(v || 0),
        });
      }
    }

    candles.sort((a, b) => a.time - b.time);
    if (candles.length === 0) {
      throw new Error('Empty candles from Yahoo');
    }

    const price = Number(meta.regularMarketPrice ?? candles[candles.length - 1]?.close ?? 0);
    const previousClose = Number(meta.chartPreviousClose ?? meta.previousClose ?? price);
    const change = Number((price - previousClose).toFixed(2));
    const changePercent =
      previousClose > 0 ? Number(((change / previousClose) * 100).toFixed(2)) : 0;

    const closeArr = candles.map((c) => c.close);
    const rsi14 = computeRSI(closeArr, 14);
    const sma20 = computeSMA(closeArr, 20);
    const ema50 = computeEMA(closeArr, 50);

    let pvSum = 0;
    let vSum = 0;
    for (const c of candles) {
      const typical = (c.high + c.low + c.close) / 3;
      pvSum += typical * c.volume;
      vSum += c.volume;
    }
    const vwap = vSum > 0 ? Number((pvSum / vSum).toFixed(2)) : null;

    const quote: LiveQuote = {
      symbol,
      shortSymbol: toShortSymbol(symbol),
      name: meta.longName || meta.shortName || toShortSymbol(symbol),
      exchange: parseExchange(symbol),
      sector: SECTOR_MAP[symbol] || 'Indian Equity',
      price: Number(price.toFixed(2)),
      previousClose: Number(previousClose.toFixed(2)),
      change,
      changePercent,
      open: Number((candles[0]?.open ?? price).toFixed(2)),
      dayHigh: Number((meta.regularMarketDayHigh ?? price).toFixed(2)),
      dayLow: Number((meta.regularMarketDayLow ?? price).toFixed(2)),
      volume: Number(meta.regularMarketVolume ?? 0),
      fiftyTwoWeekHigh: Number((meta.fiftyTwoWeekHigh ?? price).toFixed(2)),
      fiftyTwoWeekLow: Number((meta.fiftyTwoWeekLow ?? price).toFixed(2)),
      marketTime: Number(meta.regularMarketTime ?? Math.floor(Date.now() / 1000)),
      sparkline: closeArr.slice(-24),
    };

    const payload = {
      quote,
      candles,
      technicals: {
        rsi14,
        sma20,
        ema50,
        vwap,
        signal:
          rsi14 !== null
            ? rsi14 > 65
              ? 'Overbought'
              : rsi14 < 35
              ? 'Oversold'
              : sma20 !== null && price >= sma20
              ? 'Bullish'
              : 'Bearish'
            : change >= 0
            ? 'Bullish'
            : 'Bearish',
      },
      depth: buildSimulatedDepth(quote.price, quote.volume),
      timestamp: Date.now(),
    };

    setCached(cacheKey, payload, range === '1d' ? 3000 : 15000);
    res.json(payload);
  } catch {
    try {
      const mcPayload = await fetchMoneyControlChartFallback(symbol, range, interval);
      if (mcPayload) {
        setCached(cacheKey, mcPayload, range === '1d' ? 3000 : 15000);
        res.json(mcPayload);
        return;
      }
    } catch {
      // Fall through to 502
    }
    res.status(502).json({ error: 'Unable to fetch chart data for symbol.' });
  }
});

// 4. Search ALL Indian NSE & BSE Stocks
app.get('/api/market/search', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim().slice(0, 60);
    if (q.length < 1) {
      res.json({ results: [] });
      return;
    }

    const cacheKey = `search:${q.toUpperCase()}`;
    const cached = getCached<any[]>(cacheKey);
    if (cached) {
      res.json({ results: cached });
      return;
    }

    const json = await fetchYahooJson(
      `/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=20&newsCount=0&region=IN`
    );

    const rawQuotes: any[] = Array.isArray(json?.quotes) ? json.quotes : [];
    const indianQuotes = rawQuotes
      .filter((item) => {
        const sym = String(item?.symbol || '');
        const exch = String(item?.exchange || '').toUpperCase();
        return (
          sym.endsWith('.NS') ||
          sym.endsWith('.BO') ||
          exch === 'NSI' ||
          exch === 'BSE'
        );
      })
      .map((item) => {
        const sym = String(item.symbol).toUpperCase();
        return {
          symbol: sym,
          shortSymbol: toShortSymbol(sym),
          name: String(item.longname || item.shortname || toShortSymbol(sym)),
          exchange: sym.endsWith('.BO') ? ('BSE' as const) : ('NSE' as const),
          sector: String(item.sector || SECTOR_MAP[sym] || 'Indian Equity'),
        };
      });

    // Fallback direct ticker resolution if user typed an exact NSE symbol not in search top results
    const upperClean = q.toUpperCase().replace(/[^A-Z0-9&\-]/g, '');
    if (
      upperClean.length >= 2 &&
      upperClean.length <= 16 &&
      !indianQuotes.some((item) => item.shortSymbol === upperClean)
    ) {
      const direct = await fetchSingleQuote(`${upperClean}.NS`);
      if (direct) {
        indianQuotes.unshift({
          symbol: direct.symbol,
          shortSymbol: direct.shortSymbol,
          name: direct.name,
          exchange: 'NSE',
          sector: direct.sector,
        });
      }
    }

    const deduped = Array.from(
      new Map(indianQuotes.map((item) => [item.symbol, item])).values()
    ).slice(0, 15);

    setCached(cacheKey, deduped, 60000);
    res.json({ results: deduped });
  } catch {
    res.status(502).json({ error: 'Search temporarily unavailable.' });
  }
});

// 5. Real-Time Top Gainers, Top Losers & Most Active Indian Stocks
app.get('/api/market/movers', async (_req, res) => {
  try {
    const cacheKey = 'market:movers';
    const cached = getCached<any>(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }

    const quotes = await fetchQuotesBatch(MOVER_UNIVERSE);
    const gainers = [...quotes]
      .sort((a, b) => b.changePercent - a.changePercent)
      .slice(0, 10);
    const losers = [...quotes]
      .sort((a, b) => a.changePercent - b.changePercent)
      .slice(0, 10);
    const mostActive = [...quotes]
      .sort((a, b) => b.volume - a.volume)
      .slice(0, 12);

    // Aggregate real-time Indian Sector Performance Heatmap
    const sectorBuckets = new Map<string, LiveQuote[]>();
    for (const q of quotes) {
      const list = sectorBuckets.get(q.sector) ?? [];
      list.push(q);
      sectorBuckets.set(q.sector, list);
    }
    const sectors = Array.from(sectorBuckets.entries())
      .map(([sector, list]) => {
        const avgChangePercent = Number(
          (list.reduce((sum, item) => sum + item.changePercent, 0) / list.length).toFixed(2)
        );
        const advancers = list.filter((item) => item.changePercent >= 0).length;
        const decliners = list.length - advancers;
        const topStock = [...list].sort((a, b) => b.changePercent - a.changePercent)[0];
        return {
          sector,
          avgChangePercent,
          advancers,
          decliners,
          stockCount: list.length,
          topStockSymbol: topStock?.shortSymbol ?? '',
          topStockChange: topStock?.changePercent ?? 0,
        };
      })
      .sort((a, b) => b.avgChangePercent - a.avgChangePercent);

    const payload = {
      gainers,
      losers,
      mostActive,
      allQuotes: quotes,
      sectors,
      timestamp: Date.now(),
    };
    setCached(cacheKey, payload, 20000);
    res.json(payload);
  } catch {
    res.status(502).json({ error: 'Unable to load Indian market movers.' });
  }
});

function clampScore(value: number): number {
  if (!Number.isFinite(value)) return 50;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function classifySentiment(
  score: number
): 'Extreme Fear' | 'Fear' | 'Neutral' | 'Greed' | 'Extreme Greed' {
  if (score <= 24) return 'Extreme Fear';
  if (score <= 44) return 'Fear';
  if (score <= 55) return 'Neutral';
  if (score <= 74) return 'Greed';
  return 'Extreme Greed';
}

function computeAnnualizedVol(closes: number[]): number | null {
  if (closes.length < 5) return null;
  const returns: number[] = [];
  for (let i = 1; i < closes.length; i++) {
    if (closes[i - 1] > 0 && closes[i] > 0) {
      returns.push(Math.log(closes[i] / closes[i - 1]));
    }
  }
  if (returns.length < 4) return null;
  const mean = returns.reduce((sum, r) => sum + r, 0) / returns.length;
  const variance =
    returns.reduce((sum, r) => sum + Math.pow(r - mean, 2), 0) / (returns.length - 1);
  return Number((Math.sqrt(variance) * Math.sqrt(252) * 100).toFixed(2));
}

function extractDailyBars(json: any): Array<{ time: number; close: number }> {
  const result = json?.chart?.result?.[0];
  const timestamps: number[] = result?.timestamp ?? [];
  const closes: Array<number | null> = result?.indicators?.quote?.[0]?.close ?? [];
  const byDay = new Map<string, { time: number; close: number }>();
  for (let i = 0; i < timestamps.length; i++) {
    const t = timestamps[i];
    const c = closes[i];
    if (typeof t === 'number' && typeof c === 'number' && Number.isFinite(c) && c > 0) {
      const dayKey = new Date(t * 1000).toISOString().slice(0, 10);
      byDay.set(dayKey, { time: t, close: Number(c.toFixed(2)) });
    }
  }
  return Array.from(byDay.values()).sort((a, b) => a.time - b.time);
}

// 5a. Real-Time Indian Market Sentiment (Fear & Greed Index from NSE Movers + India VIX + Nifty 50 Historical Volatility)
app.get('/api/market/sentiment', async (_req, res) => {
  try {
    const cacheKey = 'market:sentiment';
    const cached = getCached<any>(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }

    const cachedMovers = getCached<{ allQuotes: LiveQuote[] }>('market:movers');
    const [quotes, niftyHistoryJson, vixHistoryJson, liveVixQuote] = await Promise.all([
      cachedMovers?.allQuotes?.length
        ? Promise.resolve(cachedMovers.allQuotes)
        : fetchQuotesBatch(MOVER_UNIVERSE),
      fetchYahooJson('/v8/finance/chart/%5ENSEI?interval=1d&range=3mo'),
      fetchYahooJson('/v8/finance/chart/%5EINDIAVIX?interval=1d&range=3mo'),
      fetchSingleQuote('^INDIAVIX', 'INDIA VIX'),
    ]);

    const niftyBars = extractDailyBars(niftyHistoryJson);
    const vixBars = extractDailyBars(vixHistoryJson);
    const niftyCloses = niftyBars.map((b) => b.close);
    const vixCloses = vixBars.map((b) => b.close);

    // Factor 1 (30%): Live Market Breadth & Movers (44 NSE Nifty 50 / Next 50 stocks)
    const totalStocks = Math.max(1, quotes.length);
    const advancers = quotes.filter((q) => q.changePercent > 0).length;
    const decliners = quotes.filter((q) => q.changePercent < 0).length;
    const unchanged = Math.max(0, totalStocks - advancers - decliners);
    const advanceRatio = (advancers / totalStocks) * 100;
    const avgMoverChange =
      quotes.length > 0
        ? Number((quotes.reduce((s, q) => s + q.changePercent, 0) / quotes.length).toFixed(2))
        : 0;
    // Blend A/D breadth (65%) with average mover direction (+/-2.5% maps to 0..100) (35%)
    const moverDirectionScore = clampScore(50 + avgMoverChange * 20);
    const breadthScore = clampScore(advanceRatio * 0.65 + moverDirectionScore * 0.35);

    // Factor 2 (25%): India VIX Implied Volatility vs 3-Month Mean
    const currentVix =
      liveVixQuote?.price ?? vixCloses[vixCloses.length - 1] ?? 15;
    const vix3MoAvg =
      vixCloses.length > 0
        ? Number((vixCloses.reduce((s, v) => s + v, 0) / vixCloses.length).toFixed(2))
        : currentVix;
    // Absolute VIX band (10 = 95 Greed, 28 = 5 Fear) blended with relative deviation from 3M mean
    const vixAbsoluteScore = clampScore(100 - ((currentVix - 10) / 18) * 90);
    const vixRelativeScore =
      vix3MoAvg > 0
        ? clampScore(50 - ((currentVix - vix3MoAvg) / vix3MoAvg) * 95)
        : 50;
    const vixScore = clampScore(vixAbsoluteScore * 0.55 + vixRelativeScore * 0.45);

    // Factor 3 (20%): Nifty 50 Realized Historical Volatility (20D vs 60D Annualized)
    const hv20 = computeAnnualizedVol(niftyCloses.slice(-21)) ?? 14;
    const hv60 = computeAnnualizedVol(niftyCloses.slice(-61)) ?? hv20;
    const hvRatio = hv60 > 0 ? hv20 / hv60 : 1;
    // Calm/compressing volatility (<1.0x baseline) => Greed; spiking (>1.35x) => Fear
    const hvRelativeScore = clampScore(55 - (hvRatio - 1) * 90);
    const hvAbsoluteScore = clampScore(100 - ((hv20 - 8) / 20) * 90);
    const volatilityScore = clampScore(hvRelativeScore * 0.5 + hvAbsoluteScore * 0.5);

    // Factor 4 (25%): Nifty 50 Trend Momentum & 52-Week Range Strength
    const latestNifty = niftyCloses[niftyCloses.length - 1] ?? 0;
    const sma20 = computeSMA(niftyCloses, 20) ?? latestNifty;
    const sma50 = computeSMA(niftyCloses, 50) ?? sma20;
    const distFromSma20Pct =
      sma20 > 0 ? Number((((latestNifty - sma20) / sma20) * 100).toFixed(2)) : 0;
    const distFromSma50Pct =
      sma50 > 0 ? Number((((latestNifty - sma50) / sma50) * 100).toFixed(2)) : 0;
    const momentumTrendScore = clampScore(50 + distFromSma20Pct * 11 + distFromSma50Pct * 6);

    const upperHalfCount = quotes.filter((q) => {
      const span = q.fiftyTwoWeekHigh - q.fiftyTwoWeekLow;
      if (span <= 0) return false;
      return (q.price - q.fiftyTwoWeekLow) / span >= 0.5;
    }).length;
    const upperHalfPct = Number(((upperHalfCount / totalStocks) * 100).toFixed(1));
    const momentumScore = clampScore(momentumTrendScore * 0.65 + upperHalfPct * 0.35);

    // Composite India Fear & Greed Index (0–100)
    const compositeScore = clampScore(
      breadthScore * 0.3 +
        vixScore * 0.25 +
        volatilityScore * 0.2 +
        momentumScore * 0.25
    );

    // Build 14-Session Historical Fear & Greed Trajectory from daily Nifty 50 + India VIX bars
    const vixByDate = new Map<string, number>();
    for (const bar of vixBars) {
      vixByDate.set(new Date(bar.time * 1000).toISOString().slice(0, 10), bar.close);
    }

    const historyPoints: Array<{ date: string; score: number }> = [];
    const totalBars = niftyBars.length;
    const lookback = Math.min(14, Math.max(0, totalBars - 21));
    for (let offset = lookback; offset >= 1; offset--) {
      const idx = totalBars - offset;
      const sliceCloses = niftyCloses.slice(0, idx + 1);
      const dayDate = new Date(niftyBars[idx].time * 1000).toISOString().slice(0, 10);
      const dayClose = niftyBars[idx].close;
      const prevClose = niftyBars[idx - 1]?.close ?? dayClose;
      const dayRetPct = prevClose > 0 ? ((dayClose - prevClose) / prevClose) * 100 : 0;

      const daySma20 = computeSMA(sliceCloses, 20) ?? dayClose;
      const dayHv20 = computeAnnualizedVol(sliceCloses.slice(-21)) ?? hv20;
      const dayVix = vixByDate.get(dayDate) ?? currentVix;

      const dRetScore = clampScore(50 + dayRetPct * 18);
      const dTrendScore = clampScore(50 + ((dayClose - daySma20) / Math.max(1, daySma20)) * 1100);
      const dVixScore = clampScore(100 - ((dayVix - 10) / 18) * 90);
      const dHvScore = clampScore(100 - ((dayHv20 - 8) / 20) * 90);

      const dayComposite =
        offset === 1
          ? compositeScore
          : clampScore(dRetScore * 0.25 + dTrendScore * 0.3 + dVixScore * 0.25 + dHvScore * 0.2);

      historyPoints.push({ date: dayDate, score: dayComposite });
    }

    const prevDayScore =
      historyPoints.length >= 2 ? historyPoints[historyPoints.length - 2].score : compositeScore;
    const prevWeekScore =
      historyPoints.length >= 6 ? historyPoints[historyPoints.length - 6].score : prevDayScore;

    const payload = {
      score: compositeScore,
      classification: classifySentiment(compositeScore),
      previousDayScore: prevDayScore,
      previousWeekScore: prevWeekScore,
      metrics: {
        advancers,
        decliners,
        unchanged,
        totalTracked: quotes.length,
        avgMoverChange,
        indiaVix: Number(currentVix.toFixed(2)),
        vix3MoAvg,
        vixChangePercent: liveVixQuote?.changePercent ?? 0,
        niftyHv20: hv20,
        niftyHv60: hv60,
        niftyDistSma20Pct: distFromSma20Pct,
        upperHalf52WPct: upperHalfPct,
      },
      factors: [
        {
          id: 'breadth',
          label: 'NSE Market Breadth & Movers',
          weight: 30,
          score: breadthScore,
          signal: classifySentiment(breadthScore),
          valueText: `${advancers}↑ / ${decliners}↓ (${avgMoverChange >= 0 ? '+' : ''}${avgMoverChange.toFixed(2)}% avg)`,
          detail: 'Advance/decline balance and mean move across 44 liquid Nifty stocks',
        },
        {
          id: 'vix',
          label: 'India VIX Volatility',
          weight: 25,
          score: vixScore,
          signal: classifySentiment(vixScore),
          valueText: `${currentVix.toFixed(2)} (3M avg ${vix3MoAvg.toFixed(2)})`,
          detail: 'Implied options volatility vs 3-month NSE baseline',
        },
        {
          id: 'hv',
          label: 'Nifty 50 Historical Volatility',
          weight: 20,
          score: volatilityScore,
          signal: classifySentiment(volatilityScore),
          valueText: `${hv20.toFixed(1)}% 20D vs ${hv60.toFixed(1)}% 60D`,
          detail: 'Annualized realized log-return volatility compression or expansion',
        },
        {
          id: 'momentum',
          label: 'Nifty Trend & 52W Strength',
          weight: 25,
          score: momentumScore,
          signal: classifySentiment(momentumScore),
          valueText: `${distFromSma20Pct >= 0 ? '+' : ''}${distFromSma20Pct.toFixed(2)}% vs 20-SMA · ${upperHalfPct}% strong`,
          detail: 'Nifty 50 position vs 20/50-DMA and stocks in upper half of 52W range',
        },
      ],
      history: historyPoints,
      timestamp: Date.now(),
    };

    setCached(cacheKey, payload, 60000);
    res.json(payload);
  } catch {
    res.status(502).json({ error: 'Unable to compute live Indian market sentiment right now.' });
  }
});

// 5b. Real-Time Company Fundamentals, Key Ratios & Analyst Targets
app.get('/api/market/fundamentals/:symbol', async (req, res) => {
  try {
    const symbol = String(req.params.symbol || '').trim().toUpperCase();
    if (!SYMBOL_REGEX.test(symbol)) {
      res.status(400).json({ error: 'Invalid stock symbol format.' });
      return;
    }

    const cacheKey = `fundamentals:${symbol}`;
    const cached = getCached<any>(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }

    const json = await fetchYahooSummary(symbol);
    const result = json?.quoteSummary?.result?.[0];
    if (!result) {
      res.json({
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
        sector: SECTOR_MAP[symbol] || 'Indian Equity',
        industry: '',
        website: '',
        fullTimeEmployees: null,
        summary: '',
        timestamp: Date.now(),
      });
      return;
    }

    const sd = result.summaryDetail ?? {};
    const ks = result.defaultKeyStatistics ?? {};
    const fd = result.financialData ?? {};
    const ap = result.assetProfile ?? {};

    const num = (field: any): number | null =>
      typeof field?.raw === 'number' && Number.isFinite(field.raw) ? field.raw : null;

    const rawWebsite = typeof ap.website === 'string' ? ap.website.trim() : '';
    const safeWebsite =
      rawWebsite.startsWith('https://') || rawWebsite.startsWith('http://') ? rawWebsite : '';

    const payload = {
      symbol,
      available: true,
      marketCap: num(sd.marketCap),
      trailingPE: num(sd.trailingPE),
      forwardPE: num(sd.forwardPE) ?? num(ks.forwardPE),
      priceToBook: num(ks.priceToBook),
      trailingEps: num(ks.trailingEps),
      bookValue: num(ks.bookValue),
      dividendYield: num(sd.dividendYield),
      beta: num(sd.beta) ?? num(ks.beta),
      roe: num(fd.returnOnEquity),
      profitMargins: num(fd.profitMargins),
      debtToEquity: num(fd.debtToEquity),
      revenueGrowth: num(fd.revenueGrowth),
      recommendationKey: typeof fd.recommendationKey === 'string' ? fd.recommendationKey : null,
      targetMeanPrice: num(fd.targetMeanPrice),
      targetHighPrice: num(fd.targetHighPrice),
      targetLowPrice: num(fd.targetLowPrice),
      numberOfAnalystOpinions: num(fd.numberOfAnalystOpinions),
      sector: typeof ap.sector === 'string' ? ap.sector : SECTOR_MAP[symbol] || 'Indian Equity',
      industry: typeof ap.industry === 'string' ? ap.industry : '',
      website: safeWebsite,
      fullTimeEmployees: typeof ap.fullTimeEmployees === 'number' ? ap.fullTimeEmployees : null,
      summary: typeof ap.longBusinessSummary === 'string' ? ap.longBusinessSummary.slice(0, 900) : '',
      timestamp: Date.now(),
    };

    setCached(cacheKey, payload, 5 * 60 * 1000);
    res.json(payload);
  } catch {
    res.json({
      symbol: String(req.params.symbol || '').trim().toUpperCase(),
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
      sector: 'Indian Equity',
      industry: '',
      website: '',
      fullTimeEmployees: null,
      summary: '',
      timestamp: Date.now(),
    });
  }
});

// 6. Real-Time Indian Stock Market News (Economic Times Markets RSS)
app.get('/api/market/news', async (req, res) => {
  try {
    const filterTerm = String(req.query.q || '').trim().toLowerCase().slice(0, 40);
    const cacheKey = 'market:et-news';
    let articles = getCached<
      Array<{ title: string; link: string; pubDate: string; summary: string; source: string }>
    >(cacheKey);

    if (!articles) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      const response = await fetch(
        'https://economictimes.indiatimes.com/markets/stocks/rssfeeds/2146842.cms',
        {
          headers: { 'User-Agent': USER_AGENT },
          signal: controller.signal,
        }
      );
      clearTimeout(timeout);
      const xml = await response.text();
      const items = xml.match(/<item>[\s\S]*?<\/item>/g) || [];
      articles = items
        .slice(0, 40)
        .map((itemXml) => {
          const titleMatch = itemXml.match(/<title>([\s\S]*?)<\/title>/);
          const linkMatch = itemXml.match(/<link>([\s\S]*?)<\/link>/);
          const dateMatch = itemXml.match(/<pubDate>([\s\S]*?)<\/pubDate>/);
          const descMatch = itemXml.match(/<description>([\s\S]*?)<\/description>/);
          const rawLink = stripHtmlAndDecode(linkMatch?.[1] || '');
          const safeLink =
            rawLink.startsWith('https://') || rawLink.startsWith('http://') ? rawLink : '';
          return {
            title: stripHtmlAndDecode(titleMatch?.[1] || ''),
            link: safeLink,
            pubDate: stripHtmlAndDecode(dateMatch?.[1] || ''),
            summary: stripHtmlAndDecode(descMatch?.[1] || '').slice(0, 220),
            source: 'Economic Times Markets',
          };
        })
        .filter((a) => a.title.length > 0 && a.link.length > 0);
      setCached(cacheKey, articles, 120000);
    }

    let resultList = articles;
    if (filterTerm) {
      const cleanTerm = filterTerm.replace(/\.(ns|bo)$/i, '');
      const matching = articles.filter(
        (a) =>
          a.title.toLowerCase().includes(cleanTerm) ||
          a.summary.toLowerCase().includes(cleanTerm)
      );
      resultList = matching.length > 0 ? matching : articles.slice(0, 12);
    } else {
      resultList = articles.slice(0, 16);
    }

    res.json({ articles: resultList, timestamp: Date.now() });
  } catch {
    res.json({ articles: [], timestamp: Date.now() });
  }
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`StockerPro server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
