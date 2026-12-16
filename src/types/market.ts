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
  bidPrice?: number;
  askPrice?: number;
  lastTickDirection?: 'up' | 'down' | 'flat';
}

export interface CandlePoint {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface DepthLevel {
  price: number;
  orders: number;
  qty: number;
}

export interface MarketDepth {
  bids: DepthLevel[];
  asks: DepthLevel[];
  totalBidQty: number;
  totalAskQty: number;
  isSimulated: boolean;
}

export interface TechnicalSummary {
  rsi14: number | null;
  sma20: number | null;
  ema50: number | null;
  vwap: number | null;
  signal: 'Bullish' | 'Bearish' | 'Overbought' | 'Oversold';
}

export interface StockChartResponse {
  quote: LiveQuote;
  candles: CandlePoint[];
  technicals: TechnicalSummary;
  depth: MarketDepth;
  timestamp: number;
}

export interface SearchResultItem {
  symbol: string;
  shortSymbol: string;
  name: string;
  exchange: 'NSE' | 'BSE';
  sector: string;
}

export interface MarketStatus {
  isOpen: boolean;
  session: 'OPEN' | 'PRE_OPEN' | 'CLOSED';
  istTime: string;
}

export interface NewsArticle {
  title: string;
  link: string;
  pubDate: string;
  summary: string;
  source: string;
}

export type OrderSide = 'BUY' | 'SELL';
export type OrderType = 'MARKET' | 'LIMIT' | 'SL' | 'SL_M';
export type ProductType = 'CNC' | 'MIS';
export type OrderStatus = 'PENDING' | 'EXECUTED' | 'CANCELLED';

export interface UserAccountDoc {
  uid: string;
  displayName: string;
  email: string;
  photoURL: string;
  cashBalance: number;
  initialCapital: number;
  realizedPnl: number;
  totalTrades: number;
  winningTrades: number;
  brokerageEnabled: boolean;
  resetCount: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface HoldingDoc {
  id: string;
  userId: string;
  symbol: string;
  name: string;
  exchange: 'NSE' | 'BSE';
  productType: ProductType;
  quantity: number;
  avgPrice: number;
  investedValue: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface OrderDoc {
  id: string;
  userId: string;
  symbol: string;
  name: string;
  exchange: 'NSE' | 'BSE';
  side: OrderSide;
  orderType: OrderType;
  productType: ProductType;
  quantity: number;
  price: number;
  triggerPrice: number;
  stopLossPrice?: number;
  charges: number;
  totalValue: number;
  realizedPnl: number;
  status: OrderStatus;
  note: string;
  createdAt?: { seconds?: number; toDate?: () => Date } | null;
  updatedAt?: { seconds?: number; toDate?: () => Date } | null;
}

export interface WatchlistDoc {
  id: string;
  userId: string;
  name: string;
  symbols: string[];
  sortOrder: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface LeaderboardEntryDoc {
  id: string;
  userId: string;
  displayName: string;
  netWorth: number;
  returnPercent: number;
  totalTrades: number;
  winRate: number;
  isPublic: boolean;
  updatedAt?: unknown;
}

export interface StockFundamentals {
  symbol: string;
  available?: boolean;
  marketCap: number | null;
  trailingPE: number | null;
  forwardPE: number | null;
  priceToBook: number | null;
  trailingEps: number | null;
  bookValue: number | null;
  dividendYield: number | null;
  beta: number | null;
  roe: number | null;
  profitMargins: number | null;
  debtToEquity: number | null;
  revenueGrowth: number | null;
  recommendationKey: string | null;
  targetMeanPrice: number | null;
  targetHighPrice: number | null;
  targetLowPrice: number | null;
  numberOfAnalystOpinions: number | null;
  sector: string;
  industry: string;
  website: string;
  fullTimeEmployees: number | null;
  summary: string;
  timestamp: number;
}

export interface SectorPerformance {
  sector: string;
  avgChangePercent: number;
  advancers: number;
  decliners: number;
  stockCount: number;
  topStockSymbol: string;
  topStockChange: number;
}

export type AlertCondition = 'ABOVE' | 'BELOW';
export type AlertStatus = 'ACTIVE' | 'TRIGGERED' | 'CANCELLED';

export interface PriceAlertDoc {
  id: string;
  userId: string;
  symbol: string;
  name: string;
  condition: AlertCondition;
  targetPrice: number;
  status: AlertStatus;
  createdAt?: { seconds?: number; toDate?: () => Date } | null;
  updatedAt?: { seconds?: number; toDate?: () => Date } | null;
}

export type SentimentClassification =
  | 'Extreme Fear'
  | 'Fear'
  | 'Neutral'
  | 'Greed'
  | 'Extreme Greed';

export interface SentimentFactor {
  id: string;
  label: string;
  weight: number;
  score: number;
  signal: SentimentClassification;
  valueText: string;
  detail: string;
}

export interface SentimentHistoryPoint {
  date: string;
  score: number;
}

export interface MarketSentimentResponse {
  score: number;
  classification: SentimentClassification;
  previousDayScore: number;
  previousWeekScore: number;
  metrics: {
    advancers: number;
    decliners: number;
    unchanged: number;
    totalTracked: number;
    avgMoverChange: number;
    indiaVix: number;
    vix3MoAvg: number;
    vixChangePercent: number;
    niftyHv20: number;
    niftyHv60: number;
    niftyDistSma20Pct: number;
    upperHalf52WPct: number;
  };
  factors: SentimentFactor[];
  history: SentimentHistoryPoint[];
  timestamp: number;
}

