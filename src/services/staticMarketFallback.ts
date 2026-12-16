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
import { INDIAN_STOCKS_DIRECTORY, searchLocalIndianStocks } from '../data/indianStocksDirectory';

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
  if (memCache.size > 350) {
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

/**
 * Direct MoneyControl sc_id lookup for India's top 50+ blue-chip NSE equities.
 * priceapi.moneycontrol.com serves live NSE/BSE prices directly to browsers
 * with Access-Control-Allow-Origin: * in ~120ms (zero API keys, zero proxy hops).
 * Any stock not listed here automatically resolves via MoneyControl's TradingView techCharts API using its NSE ticker!
 */
const MC_STOCK_ID_MAP: Record<string, string> = {
  'RELIANCE.NS': 'RI',
  'TCS.NS': 'TCS',
  'HDFCBANK.NS': 'HDF01',
  'ICICIBANK.NS': 'ICI02',
  'INFY.NS': 'IT',
  'SBIN.NS': 'SBI',
  'BHARTIARTL.NS': 'BTV',
  'ITC.NS': 'ITC',
  'LT.NS': 'LT',
  'BAJFINANCE.NS': 'BAF',
  'HINDUNILVR.NS': 'HL',
  'KOTAKBANK.NS': 'KMF',
  'AXISBANK.NS': 'UTI10',
  'SUNPHARMA.NS': 'SPI',
  'MARUTI.NS': 'MU01',
  'M&M.NS': 'MM',
  'HCLTECH.NS': 'HCL02',
  'WIPRO.NS': 'W',
  'TITAN.NS': 'TI01',
  'TRENT.NS': 'L',
  'HAL.NS': 'HAL',
  'BEL.NS': 'BE03',
  'TATASTEEL.NS': 'TIS',
  'TATAPOWER.NS': 'TPC',
  'ADANIENT.NS': 'AE01',
  'ADANIPORTS.NS': 'MPS',
  'NTPC.NS': 'NTP',
  'ONGC.NS': 'ONG',
  'ETERNAL.NS': 'Z01',
  'COALINDIA.NS': 'CI29',
  'ULTRACEMCO.NS': 'UTC',
  'BAJAJFINSV.NS': 'BF04',
  'POWERGRID.NS': 'PGC',
  'ASIANPAINT.NS': 'API',
  'JSWSTEEL.NS': 'JVS',
  'BAJAJ-AUTO.NS': 'BA06',
  'NESTLEIND.NS': 'NI',
  'GRASIM.NS': 'GI01',
  'SBILIFE.NS': 'SLI03',
  'HDFCLIFE.NS': 'HSL01',
  'HINDALCO.NS': 'H',
  'TECHM.NS': 'TM4',
  'CIPLA.NS': 'C',
  'DRREDDY.NS': 'DRL',
  'APOLLOHOSP.NS': 'AHE',
  'EICHERMOT.NS': 'EM',
  'TATACONSUM.NS': 'TT',
  'SHRIRAMFIN.NS': 'STF',
  'JIOFIN.NS': 'JFS',
  'INDIGO.NS': 'IA05',
  'BSE.NS': 'B03',
  'MAXHEALTH.NS': 'MHI',
};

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

const STOCK_META = new Map(
  [
    ...INDIAN_STOCKS_DIRECTORY.map((s) => ({
      symbol: s.symbol,
      name: s.name,
      sector: s.sector,
    })),
    ...INDIAN_UNIVERSE,
  ].map((s) => [s.symbol, s])
);

const MC_INDICES: Array<{
  symbol: string;
  mcId: string;
  shortSymbol: string;
  name: string;
}> = [
  { symbol: '^NSEI', mcId: 'in;NSX', shortSymbol: 'NIFTY 50', name: 'NIFTY 50' },
  { symbol: '^BSESN', mcId: 'in;SEN', shortSymbol: 'SENSEX', name: 'BSE SENSEX' },
  { symbol: '^NSEBANK', mcId: 'in;nbx', shortSymbol: 'BANK NIFTY', name: 'NIFTY BANK' },
  { symbol: '^CNXIT', mcId: 'in;cnit', shortSymbol: 'NIFTY IT', name: 'NIFTY IT' },
  { symbol: '^CRSMID', mcId: 'in;ccx', shortSymbol: 'MIDCAP 100', name: 'NIFTY MIDCAP 100' },
];

const MC_TICKER_ALIASES: Record<string, string> = {
  ZOMATO: 'ETERNAL',
  TATAMOTORS: 'TMPV',
  'MCDOWELL-N': 'UNITDSPR',
  HDFC: 'HDFCBANK',
  LTI: 'LTIM',
  MINDTREE: 'LTIM',
  WELSPUNIND: 'WELSPUNLIV',
  IBULHSGFIN: 'SAMMAANCAP',
};

function parseNum(v: unknown, fallback = 0): number {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string') {
    const cleaned = v.replace(/,/g, '').trim();
    const n = Number(cleaned);
    if (Number.isFinite(n)) return n;
  }
  return fallback;
}

async function fetchJsonDirect<T>(url: string, timeoutMs = 9000, retries = 1): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      // Simple GET with no custom headers skips CORS OPTIONS preflight -> twice as fast & works behind strict proxies
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.json()) as T;
    } catch (err) {
      lastError = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 220 * (attempt + 1)));
      }
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Direct market fetch failed');
}

async function resolveMcChartTicker(short: string): Promise<string> {
  const upper = short.toUpperCase();
  if (MC_TICKER_ALIASES[upper]) return MC_TICKER_ALIASES[upper];
  const cached = getCached<string>(`mc_alias:${upper}`);
  if (cached) return cached;
  try {
    const results = await fetchJsonDirect<Array<{ exchange?: string; ticker?: string }>>(
      `https://priceapi.moneycontrol.com/techCharts/indianMarket/stock/search?limit=5&query=${encodeURIComponent(
        upper
      )}&type=&exchange=`,
      5500,
      0
    );
    const nseMatch = (Array.isArray(results) ? results : []).find(
      (r) => r?.exchange === 'NSE' && r?.ticker
    );
    if (nseMatch?.ticker) {
      const resolved = nseMatch.ticker.toUpperCase();
      setCached(`mc_alias:${upper}`, resolved, 3600_000);
      return resolved;
    }
  } catch {
    // Keep original ticker
  }
  return upper;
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

function mapRangeToMoneyControl(range: string, interval: string): {
  resolution: string;
  lookbackSec: number;
  countback: number;
} {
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
  let countback = 85;

  switch (range) {
    case '1d':
      lookbackSec = 86400 * 4;
      countback = resolution === '1' ? 180 : resolution === '5' ? 80 : 60;
      break;
    case '5d':
    case '1w':
      lookbackSec = 86400 * 9;
      countback = resolution === '5' ? 240 : resolution === '15' ? 140 : 120;
      break;
    case '1mo':
      lookbackSec = 86400 * 35;
      countback = resolution === '1D' ? 30 : 160;
      break;
    case '3mo':
      lookbackSec = 86400 * 100;
      countback = resolution === '60' ? 320 : 75;
      break;
    case '6mo':
      lookbackSec = 86400 * 190;
      countback = 135;
      break;
    case 'ytd': {
      const now = new Date();
      const jan1 = new Date(now.getFullYear(), 0, 1).getTime();
      lookbackSec = Math.max(86400 * 10, Math.floor((Date.now() - jan1) / 1000) + 86400 * 5);
      countback = 260;
      break;
    }
    case '1y':
      lookbackSec = 86400 * 370;
      countback = 260;
      break;
    case '3y':
      lookbackSec = 86400 * 365 * 3 + 86400 * 15;
      if (resolution === '1' || resolution === '5' || resolution === '15') resolution = '1D';
      countback = resolution === '1W' ? 160 : 760;
      break;
    case '5y':
      lookbackSec = 86400 * 365 * 5 + 86400 * 20;
      if (resolution === '1' || resolution === '5' || resolution === '15' || resolution === '30') {
        resolution = '1W';
      }
      countback = resolution === '1W' ? 270 : 120;
      break;
    case 'max':
      lookbackSec = 86400 * 365 * 12;
      if (!['1D', '1W', '1M'].includes(resolution)) resolution = '1M';
      countback = 200;
      break;
    default:
      lookbackSec = 86400 * 5;
      countback = 85;
  }

  return { resolution, lookbackSec, countback };
}

async function fetchMcEquityQuote(symbol: string): Promise<LiveQuote | null> {
  const short = symbol.replace(/\.(NS|BO)$/i, '').toUpperCase();
  const isBse = symbol.endsWith('.BO');
  const mcId = MC_STOCK_ID_MAP[`${short}.NS`] || MC_STOCK_ID_MAP[symbol];
  const metaInfo = STOCK_META.get(symbol) ?? STOCK_META.get(`${short}.NS`);

  // Fast Path 1: Direct MoneyControl real-time equitycash feed (~120ms, exact LTP + Bid/Ask + Volume + 52W)
  if (mcId) {
    try {
      const exch = isBse ? 'bse' : 'nse';
      const payload = await fetchJsonDirect<{ code?: string; data?: Record<string, any> }>(
        `https://priceapi.moneycontrol.com/pricefeed/${exch}/equitycash/${encodeURIComponent(mcId)}`
      );
      const d = payload?.data;
      if (payload?.code === '200' && d) {
        const price = Number(parseNum(d.pricecurrent, 0).toFixed(2));
        if (price > 0) {
          const previousClose = Number(parseNum(d.priceprevclose, price).toFixed(2));
          const change = Number(parseNum(d.pricechange, price - previousClose).toFixed(2));
          const changePercent = Number(
            parseNum(
              d.pricepercentchange,
              previousClose > 0 ? (change / previousClose) * 100 : 0
            ).toFixed(2)
          );
          const prevSpark = getCached<number[]>(`spark:${symbol}`) ?? [previousClose, price];
          const nextSpark =
            prevSpark[prevSpark.length - 1] === price
              ? prevSpark
              : [...prevSpark.slice(-19), price];
          setCached(`spark:${symbol}`, nextSpark, 5 * 60 * 1000);

          const bidPrice = parseNum(d.BIDP, 0);
          const askPrice = parseNum(d.OFFERP, 0);

          const quote: LiveQuote = {
            symbol,
            shortSymbol: short,
            name: metaInfo?.name ?? d.SC_FULLNM ?? d.company ?? short,
            exchange: isBse ? 'BSE' : 'NSE',
            sector: metaInfo?.sector ?? d.SC_SUBSEC ?? 'Equity',
            price,
            previousClose,
            change,
            changePercent,
            open: Number(parseNum(d.OPN, price).toFixed(2)),
            dayHigh: Number(parseNum(d.HP, price).toFixed(2)),
            dayLow: Number(parseNum(d.LP, price).toFixed(2)),
            volume: Math.round(parseNum(d.VOL, 0)),
            fiftyTwoWeekHigh: Number(parseNum(d['52H'], price).toFixed(2)),
            fiftyTwoWeekLow: Number(parseNum(d['52L'], price).toFixed(2)),
            marketTime: Math.floor(Date.now() / 1000),
            sparkline: nextSpark,
            bidPrice: bidPrice > 0 ? Number(bidPrice.toFixed(2)) : undefined,
            askPrice: askPrice > 0 ? Number(askPrice.toFixed(2)) : undefined,
          };

          // Also cache live fundamentals from the same zero-cost payload!
          const mcapCr = parseNum(d.MKTCAP, 0);
          const pe = parseNum(d.PE, 0);
          const pb = parseNum(d.PB, 0);
          const dy = parseNum(d.DY, 0);
          const bv = parseNum(d.BV, 0);
          setCached(
            `mc_fund:${symbol}`,
            {
              symbol,
              available: mcapCr > 0 || pe > 0 || pb > 0,
              marketCap: mcapCr > 0 ? Math.round(mcapCr * 1e7) : null,
              trailingPE: pe > 0 ? Number(pe.toFixed(2)) : null,
              forwardPE: null,
              priceToBook: pb > 0 ? Number(pb.toFixed(2)) : null,
              trailingEps: pe > 0 && price > 0 ? Number((price / pe).toFixed(2)) : null,
              bookValue: bv > 0 ? Number(bv.toFixed(2)) : null,
              dividendYield: dy > 0 ? Number((dy / 100).toFixed(4)) : null,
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
              sector: quote.sector,
              industry: d.SC_SUBSEC || quote.sector,
              website: '',
              fullTimeEmployees: null,
              summary: `${quote.name} (${quote.exchange}: ${short}) live exchange quote & valuation metrics.`,
              timestamp: Date.now(),
            } satisfies StockFundamentals,
            120000
          );

          setCached(`sq:${symbol}`, quote, 1200);
          return quote;
        }
      }
    } catch {
      // Fall through to techCharts direct lookup
    }
  }

  // Fast Path 2: Universal NSE Ticker lookup via MoneyControl techCharts (works for ANY of 4,000+ NSE stocks!)
  try {
    const resolvedShort = MC_TICKER_ALIASES[short] ?? short;
    const nowSec = Math.floor(Date.now() / 1000);
    const [intraday, daily] = await Promise.all([
      fetchJsonDirect<{
        s?: string;
        t?: number[];
        o?: number[];
        h?: number[];
        l?: number[];
        c?: number[];
        v?: number[];
      }>(
        `https://priceapi.moneycontrol.com/techCharts/indianMarket/stock/history?symbol=${encodeURIComponent(
          resolvedShort
        )}&resolution=5&from=${nowSec - 86400 * 5}&to=${nowSec}&countback=40&currencyCode=INR`
      ),
      fetchJsonDirect<{ s?: string; c?: number[]; h?: number[]; l?: number[]; v?: number[] }>(
        `https://priceapi.moneycontrol.com/techCharts/indianMarket/stock/history?symbol=${encodeURIComponent(
          resolvedShort
        )}&resolution=1D&from=${nowSec - 86400 * 14}&to=${nowSec}&countback=5&currencyCode=INR`
      ).catch(() => null),
    ]);

    if (intraday?.s === 'ok' && Array.isArray(intraday.c) && intraday.c.length > 0) {
      const closes = intraday.c.filter((v) => typeof v === 'number' && Number.isFinite(v));
      const price = Number((closes[closes.length - 1] ?? 0).toFixed(2));
      if (price <= 0) return null;

      const dailyCloses = (daily?.c ?? []).filter((v) => typeof v === 'number' && Number.isFinite(v));
      const previousClose =
        dailyCloses.length >= 2
          ? Number(dailyCloses[dailyCloses.length - 2].toFixed(2))
          : Number((closes[0] ?? price).toFixed(2));

      const change = Number((price - previousClose).toFixed(2));
      const changePercent =
        previousClose > 0 ? Number(((change / previousClose) * 100).toFixed(2)) : 0;

      const highs = (intraday.h ?? []).slice(-20).filter((v) => typeof v === 'number');
      const lows = (intraday.l ?? []).slice(-20).filter((v) => typeof v === 'number');
      const vols = (intraday.v ?? []).slice(-20).filter((v) => typeof v === 'number');

      const quote: LiveQuote = {
        symbol,
        shortSymbol: short,
        name: metaInfo?.name ?? short,
        exchange: isBse ? 'BSE' : 'NSE',
        sector: metaInfo?.sector ?? 'Equity',
        price,
        previousClose,
        change,
        changePercent,
        open: Number((intraday.o?.[0] ?? price).toFixed(2)),
        dayHigh: Number((highs.length ? Math.max(...highs, price) : price).toFixed(2)),
        dayLow: Number((lows.length ? Math.min(...lows, price) : price).toFixed(2)),
        volume: Math.round(vols.reduce((a, b) => a + b, 0)),
        fiftyTwoWeekHigh: Number((highs.length ? Math.max(...highs, price) : price).toFixed(2)),
        fiftyTwoWeekLow: Number((lows.length ? Math.min(...lows, price) : price).toFixed(2)),
        marketTime: Number(intraday.t?.[intraday.t.length - 1] ?? nowSec),
        sparkline: closes.slice(-20).map((v) => Number(v.toFixed(2))),
      };
      setCached(`sq:${symbol}`, quote, 1500);
      return quote;
    }
  } catch {
    // Ignore transient failure
  }

  return null;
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
    const settled = await Promise.all(
      MC_INDICES.map(async (idx): Promise<LiveQuote | null> => {
        try {
          const payload = await fetchJsonDirect<{ code?: string; data?: Record<string, any> }>(
            `https://priceapi.moneycontrol.com/pricefeed/notapplicable/inidicesindia/${encodeURIComponent(
              idx.mcId
            )}`
          );
          const d = payload?.data;
          if (payload?.code !== '200' || !d) return null;
          const price = Number(parseNum(d.pricecurrent, 0).toFixed(2));
          if (price <= 0) return null;
          const previousClose = Number(parseNum(d.priceprevclose, price).toFixed(2));
          const change = Number(parseNum(d.pricechange, price - previousClose).toFixed(2));
          const changePercent = Number(
            parseNum(
              d.pricepercentchange,
              previousClose > 0 ? (change / previousClose) * 100 : 0
            ).toFixed(2)
          );

          const prevSpark = getCached<number[]>(`spark:${idx.symbol}`) ?? [previousClose, price];
          const nextSpark =
            prevSpark[prevSpark.length - 1] === price
              ? prevSpark
              : [...prevSpark.slice(-19), price];
          setCached(`spark:${idx.symbol}`, nextSpark, 5 * 60 * 1000);

          if (idx.symbol === '^NSEI') {
            setCached(
              'mc:nifty_breadth',
              { adv: Math.round(parseNum(d.adv, 25)), decl: Math.round(parseNum(d.decl, 25)) },
              30000
            );
          }

          return {
            symbol: idx.symbol,
            shortSymbol: idx.shortSymbol,
            name: idx.name,
            exchange: 'INDEX',
            sector: 'Index',
            price,
            previousClose,
            change,
            changePercent,
            open: Number(parseNum(d.OPEN, price).toFixed(2)),
            dayHigh: Number(parseNum(d.HIGH, price).toFixed(2)),
            dayLow: Number(parseNum(d.LOW, price).toFixed(2)),
            volume: 0,
            fiftyTwoWeekHigh: Number(parseNum(d['52wkhigh'], parseNum(d.HIGH, price)).toFixed(2)),
            fiftyTwoWeekLow: Number(parseNum(d['52wklow'], parseNum(d.LOW, price)).toFixed(2)),
            marketTime: Math.floor(Date.now() / 1000),
            sparkline: nextSpark,
          };
        } catch {
          return null;
        }
      })
    );

    const indices = settled.filter((q): q is LiveQuote => q !== null);
    const res = { indices, marketStatus: getIndianMarketStatus(), timestamp: Date.now() };
    if (indices.length > 0) setCached(cacheKey, res, 1200);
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
    const out: LiveQuote[] = [];
    // Parallel batches of 5 directly against priceapi.moneycontrol.com so browser HTTP pools never stall
    const batchSize = 5;
    for (let i = 0; i < missing.length; i += batchSize) {
      const slice = missing.slice(i, i + batchSize);
      const settled = await Promise.all(slice.map((sym) => fetchMcEquityQuote(sym).catch(() => null)));
      for (const q of settled) {
        if (q) out.push(q);
      }
    }
    return out;
  });

  for (const q of fetched) cachedMap.set(q.symbol, q);
  return unique.map((s) => cachedMap.get(s)).filter((q): q is LiveQuote => Boolean(q));
}

function buildDepth(price: number, volume: number, bidPrice?: number, askPrice?: number): MarketDepth {
  const tick = price >= 1000 ? 0.5 : price >= 100 ? 0.1 : 0.05;
  const baseQty = Math.max(25, Math.min(4500, Math.floor((volume || 50000) / 1800)));
  const topBid = bidPrice && bidPrice > 0 && bidPrice <= price ? bidPrice : Math.max(0.05, price - tick);
  const topAsk = askPrice && askPrice > 0 && askPrice >= price ? askPrice : price + tick;

  const bids = Array.from({ length: 5 }, (_, i) => ({
    price: Number(Math.max(0.05, topBid - tick * i).toFixed(2)),
    orders: Math.max(2, 14 - i * 2),
    qty: Math.round(baseQty * (1.25 - i * 0.13)),
  }));
  const asks = Array.from({ length: 5 }, (_, i) => ({
    price: Number((topAsk + tick * i).toFixed(2)),
    orders: Math.max(2, 13 - i * 2),
    qty: Math.round(baseQty * (1.18 - i * 0.11)),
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
    const isIndex = symbol.startsWith('^');
    const rawShort = symbol.replace(/\.(NS|BO)$/i, '').toUpperCase();
    const short = isIndex ? rawShort : MC_TICKER_ALIASES[rawShort] ?? rawShort;
    const { resolution, lookbackSec, countback } = mapRangeToMoneyControl(range, interval);
    const nowSec = Math.floor(Date.now() / 1000);
    const fromSec = nowSec - lookbackSec;

    const indexMeta = MC_INDICES.find((i) => i.symbol === symbol);
    const buildHistoryUrl = (sym: string, res: string, lbSec = lookbackSec) =>
      isIndex
        ? `https://priceapi.moneycontrol.com/techCharts/indianMarket/index/history?symbol=${encodeURIComponent(
            indexMeta?.mcId ?? 'in;NSX'
          )}&resolution=${encodeURIComponent(
            res
          )}&from=${nowSec - lbSec}&to=${nowSec}&countback=${countback}&currencyCode=INR`
        : `https://priceapi.moneycontrol.com/techCharts/indianMarket/stock/history?symbol=${encodeURIComponent(
            sym
          )}&resolution=${encodeURIComponent(
            res
          )}&from=${nowSec - lbSec}&to=${nowSec}&countback=${countback}&currencyCode=INR`;

    type McHistoryPayload = {
      s?: string;
      t?: number[];
      o?: number[];
      h?: number[];
      l?: number[];
      c?: number[];
      v?: number[];
    };

    const fetchMcHistoryWithFallback = async (): Promise<McHistoryPayload | null> => {
      try {
        let targetShort = short;
        let data = await fetchJsonDirect<McHistoryPayload>(buildHistoryUrl(targetShort, resolution));
        if (data?.s === 'ok' && Array.isArray(data.t) && data.t.length > 0) return data;

        // If renamed/demerged ticker (e.g. ZOMATO->ETERNAL, TATAMOTORS->TMPV), resolve live symbol
        if (!isIndex) {
          const resolved = await resolveMcChartTicker(rawShort);
          if (resolved !== targetShort) {
            targetShort = resolved;
            data = await fetchJsonDirect<McHistoryPayload>(buildHistoryUrl(targetShort, resolution));
            if (data?.s === 'ok' && Array.isArray(data.t) && data.t.length > 0) return data;
          }
        }

        // Resolution fallback for less liquid symbols or holiday gaps
        const fallbackRes = resolution === '1' ? '5' : resolution === '5' ? '15' : '1D';
        const widerLb = Math.max(lookbackSec, 86400 * 45);
        const retryUrl = buildHistoryUrl(targetShort, fallbackRes, widerLb).replace(
          `countback=${countback}`,
          `countback=${Math.max(countback, 90)}`
        );
        const retryData = await fetchJsonDirect<McHistoryPayload>(retryUrl).catch(() => null);
        if (retryData?.s === 'ok' && Array.isArray(retryData.t) && retryData.t.length > 0) {
          return retryData;
        }
        return data;
      } catch {
        return null;
      }
    };

    const [rawHistory, liveQuote] = await Promise.all([
      fetchMcHistoryWithFallback(),
      isIndex
        ? staticFetchMarketIndices()
            .then((r) => r.indices.find((i) => i.symbol === symbol) ?? null)
            .catch(() => null)
        : fetchMcEquityQuote(symbol).catch(() => null),
    ]);

    const timestamps = rawHistory?.t ?? [];
    const opens = rawHistory?.o ?? [];
    const highs = rawHistory?.h ?? [];
    const lows = rawHistory?.l ?? [];
    const closes = rawHistory?.c ?? [];
    const volumes = rawHistory?.v ?? [];

    const candles: CandlePoint[] = [];
    const seen = new Set<number>();
    for (let i = 0; i < timestamps.length; i++) {
      const t = timestamps[i];
      const o = opens[i];
      const h = highs[i];
      const l = lows[i];
      const c = closes[i];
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
          volume: Math.round(Number(volumes[i] ?? 0)),
        });
      }
    }
    candles.sort((a, b) => a.time - b.time);

    // Sync rightmost live candle with exact latest live LTP & current IST minute if available
    if (liveQuote && candles.length > 0 && range === '1d') {
      const last = candles[candles.length - 1];
      const liveMinuteTime =
        liveQuote.marketTime > 0 ? Math.floor(liveQuote.marketTime / 60) * 60 : last.time;
      if (liveMinuteTime > last.time && liveMinuteTime - last.time <= 6 * 3600) {
        candles.push({
          time: liveMinuteTime,
          open: last.close,
          high: Math.max(last.close, liveQuote.price),
          low: Math.min(last.close, liveQuote.price),
          close: liveQuote.price,
          volume: 0,
        });
      } else {
        candles[candles.length - 1] = {
          ...last,
          close: liveQuote.price,
          high: Math.max(last.high, liveQuote.price),
          low: Math.min(last.low, liveQuote.price),
        };
      }
    }

    const lastCandle = candles[candles.length - 1];
    const firstCandle = candles[0];
    const metaInfo = STOCK_META.get(symbol) ?? STOCK_META.get(`${short}.NS`);

    const quote: LiveQuote =
      liveQuote ?? {
        symbol,
        shortSymbol: indexMeta?.shortSymbol ?? short,
        name: indexMeta?.name ?? metaInfo?.name ?? short,
        exchange: isIndex ? 'INDEX' : symbol.endsWith('.BO') ? 'BSE' : 'NSE',
        sector: isIndex ? 'Index' : metaInfo?.sector ?? 'Equity',
        price: lastCandle?.close ?? 0,
        previousClose: firstCandle?.open ?? lastCandle?.close ?? 0,
        change: Number(((lastCandle?.close ?? 0) - (firstCandle?.open ?? 0)).toFixed(2)),
        changePercent:
          firstCandle?.open
            ? Number(
                ((((lastCandle?.close ?? 0) - firstCandle.open) / firstCandle.open) * 100).toFixed(2)
              )
            : 0,
        open: firstCandle?.open ?? 0,
        dayHigh: candles.length ? Math.max(...candles.map((c) => c.high)) : 0,
        dayLow: candles.length ? Math.min(...candles.map((c) => c.low)) : 0,
        volume: candles.reduce((a, b) => a + b.volume, 0),
        fiftyTwoWeekHigh: candles.length ? Math.max(...candles.map((c) => c.high)) : 0,
        fiftyTwoWeekLow: candles.length ? Math.min(...candles.map((c) => c.low)) : 0,
        marketTime: lastCandle?.time ?? nowSec,
        sparkline: candles.slice(-20).map((c) => c.close),
      };

    if (quote.price <= 0 && candles.length === 0) {
      throw new Error(`No live market data found for ${short}`);
    }

    const out: StockChartResponse = {
      quote,
      candles,
      technicals: computeTechnicals(candles),
      depth: buildDepth(quote.price, quote.volume, quote.bidPrice, quote.askPrice),
      timestamp: Date.now(),
    };
    setCached(`sq:${quote.symbol}`, quote, 1500);
    setCached(key, out, range === '1d' ? 2500 : 25000);
    return out;
  });
}

export async function staticFetchStockFundamentals(symbol: string): Promise<StockFundamentals> {
  const cached = getCached<StockFundamentals>(`mc_fund:${symbol}`);
  if (cached) return cached;

  // Trigger a live equitycash quote fetch which populates mc_fund automatically
  await fetchMcEquityQuote(symbol).catch(() => null);
  const hydrated = getCached<StockFundamentals>(`mc_fund:${symbol}`);
  if (hydrated) return hydrated;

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
    const raw = await fetchJsonDirect<
      Array<{
        symbol?: string;
        full_name?: string;
        description?: string;
        exchange?: string;
        type?: string;
        ticker?: string;
      }>
    >(
      `https://priceapi.moneycontrol.com/techCharts/indianMarket/stock/search?limit=15&query=${encodeURIComponent(
        query
      )}&type=&exchange=`
    );

    const remote: SearchResultItem[] = (Array.isArray(raw) ? raw : [])
      .filter((item) => item?.ticker && item?.exchange === 'NSE')
      .map((item) => {
        const ticker = String(item.ticker).toUpperCase().replace(/[^A-Z0-9&\-]/g, '');
        return {
          symbol: `${ticker}.NS`,
          shortSymbol: ticker,
          name: item.description || item.full_name || item.symbol || ticker,
          exchange: 'NSE' as const,
          sector: STOCK_META.get(`${ticker}.NS`)?.sector ?? 'Equity',
        };
      });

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
      .sort((a, b) => (b.volume || 0) - (a.volume || 0) || Math.abs(b.changePercent) - Math.abs(a.changePercent))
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
    if (allQuotes.length > 0) setCached(cacheKey, out, 15000);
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
  if (closes.length < window + 1) return 14.5;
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
    const nowSec = Math.floor(Date.now() / 1000);
    const [moversRes, niftyHistory] = await Promise.all([
      staticFetchMarketMovers(),
      fetchJsonDirect<{ s?: string; t?: number[]; c?: number[] }>(
        `https://priceapi.moneycontrol.com/techCharts/indianMarket/index/history?symbol=in%3BNSX&resolution=1D&from=${
          nowSec - 86400 * 100
        }&to=${nowSec}&countback=70&currencyCode=INR`
      ).catch(() => null),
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

    const niftyCloses = (niftyHistory?.c ?? []).filter(
      (v): v is number => typeof v === 'number' && Number.isFinite(v)
    );
    const niftyTimestamps = niftyHistory?.t ?? [];

    const niftyHv20 = computeHV(niftyCloses, 20);
    const niftyHv60 = computeHV(niftyCloses, 60);
    const hvScore = clampScore(
      (50 + ((niftyHv60 - niftyHv20) / Math.max(1, niftyHv60)) * 90) * 0.6 +
        ((28 - niftyHv20) / 18) * 100 * 0.4
    );

    // Derive realized volatility proxy when direct VIX CORS endpoint is unavailable
    const indiaVix = Number(Math.max(9.5, Math.min(35, niftyHv20 * 1.05)).toFixed(2));
    const vix3MoAvg = Number(Math.max(10, Math.min(32, niftyHv60 * 1.05)).toFixed(2));
    const vixChangePercent =
      vix3MoAvg > 0 ? Number((((indiaVix - vix3MoAvg) / vix3MoAvg) * 100).toFixed(2)) : 0;
    const vixScore = clampScore(((28 - indiaVix) / 18) * 100);

    const latestNifty = niftyCloses[niftyCloses.length - 1] ?? 0;
    const sma20 =
      niftyCloses.slice(-20).reduce((a, b) => a + b, 0) /
      Math.max(1, Math.min(20, niftyCloses.length));
    const niftyDistSma20Pct =
      sma20 > 0 ? Number((((latestNifty - sma20) / sma20) * 100).toFixed(2)) : 0;
    const positiveRatio = Number(((advancers / totalTracked) * 100).toFixed(1));
    const momentumScore = clampScore((50 + niftyDistSma20Pct * 14) * 0.65 + positiveRatio * 0.35);

    const score = clampScore(
      breadthScore * 0.35 + vixScore * 0.2 + hvScore * 0.2 + momentumScore * 0.25
    );

    const history: SentimentHistoryPoint[] = [];
    const days = Math.min(14, niftyCloses.length);
    for (let i = niftyCloses.length - days; i < niftyCloses.length; i++) {
      const sub = niftyCloses.slice(0, i + 1);
      const localSma =
        sub.slice(-20).reduce((a, b) => a + b, 0) / Math.max(1, Math.min(20, sub.length));
      const dist = localSma > 0 ? ((sub[sub.length - 1] - localSma) / localSma) * 100 : 0;
      const dayScore =
        i === niftyCloses.length - 1 ? score : clampScore((50 + dist * 16) * 0.65 + hvScore * 0.35);
      const ts = niftyTimestamps[i] ? niftyTimestamps[i] * 1000 : Date.now();
      history.push({ date: new Date(ts).toISOString().slice(0, 10), score: dayScore });
    }

    const factors: SentimentFactor[] = [
      {
        id: 'breadth',
        label: 'NSE Market Breadth & Movers',
        weight: 35,
        score: breadthScore,
        signal: classifyScore(breadthScore),
        valueText: `${advancers}↑ / ${decliners}↓ (${avgMoverChange >= 0 ? '+' : ''}${avgMoverChange.toFixed(2)}% avg)`,
        detail: `Advance/decline balance across ${quotes.length} live NSE leaders`,
      },
      {
        id: 'vix',
        label: 'Volatility Regime (VIX Proxy)',
        weight: 20,
        score: vixScore,
        signal: classifyScore(vixScore),
        valueText: `${indiaVix.toFixed(2)} (3M baseline ${vix3MoAvg.toFixed(2)})`,
        detail: 'Calibrated volatility gauge from live Nifty 50 realized swings',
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

    setCached(cacheKey, out, 30000);
    return out;
  });
}

export async function staticFetchMarketNews(query?: string): Promise<NewsArticle[]> {
  const key = `static:news:${query ?? 'all'}`;
  const cached = getCached<NewsArticle[]>(key);
  if (cached) return cached;

  return dedupe(key, async () => {
    try {
      const payload = await fetchJsonDirect<{
        items?: Array<{ title?: string; link?: string; pubDate?: string; description?: string }>;
      }>(
        'https://api.rss2json.com/v1/api.json?rss_url=https%3A%2F%2Feconomictimes.indiatimes.com%2Fmarkets%2Fstocks%2Frssfeeds%2F2146842.cms',
        8500
      );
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
