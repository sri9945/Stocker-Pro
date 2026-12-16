import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  ChevronRight,
  ExternalLink,
  Plus,
  Search,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import type {
  HoldingDoc,
  LiveQuote,
  MarketSentimentResponse,
  MarketStatus,
  NewsArticle,
  OrderSide,
  OrderType,
  SearchResultItem,
  SectorPerformance,
  UserAccountDoc,
  WatchlistDoc,
} from '../types/market';
import { searchIndianStocks } from '../services/marketApi';
import { searchLocalIndianStocks } from '../data/indianStocksDirectory';
import {
  formatINR,
  formatPercent,
  formatSignedINR,
  formatVolume,
  INITIAL_VIRTUAL_CAPITAL,
} from '../lib/formatters';
import { getSentimentTone } from './MarketSentiment';

type HomeBoardTab = 'gainers' | 'losers' | 'active' | 'watchlist' | 'holdings';

interface HomeViewProps {
  indices: LiveQuote[];
  marketStatus: MarketStatus | null;
  movers: {
    gainers: LiveQuote[];
    losers: LiveQuote[];
    mostActive: LiveQuote[];
    allQuotes: LiveQuote[];
    sectors: SectorPerformance[];
  };
  moversLoading: boolean;
  quotesMap: Record<string, LiveQuote>;
  watchlists: WatchlistDoc[];
  activeWatchlistId: string;
  onSelectWatchlist: (id: string) => void;
  onCreateWatchlist: (name: string) => Promise<void>;
  onDeleteWatchlist: (id: string) => Promise<void>;
  onToggleWatchlistSymbol: (symbol: string) => Promise<void>;
  holdings: HoldingDoc[];
  account: UserAccountDoc | null;
  liveNetWorth: number;
  sentiment: MarketSentimentResponse | null;
  news: NewsArticle[];
  isSignedIn: boolean;
  onSignIn: () => void;
  onSelectStock: (symbol: string, side?: OrderSide, orderType?: OrderType) => void;
  onNavigate: (tab: 'home' | 'terminal' | 'explore' | 'portfolio' | 'orders') => void;
  onOpenSentiment: () => void;
}

const POPULAR_QUICK_PICKS = [
  { symbol: 'HDFCBANK.NS', label: 'HDFCBANK' },
  { symbol: 'TCS.NS', label: 'TCS' },
  { symbol: 'INFY.NS', label: 'INFY' },
  { symbol: 'SBIN.NS', label: 'SBIN' },
  { symbol: 'ICICIBANK.NS', label: 'ICICIBANK' },
  { symbol: 'HAL.NS', label: 'HAL' },
  { symbol: 'TRENT.NS', label: 'TRENT' },
];

function IndexSparkline({ points, positive }: { points: number[]; positive: boolean }) {
  if (points.length < 2) {
    return <div className="w-16 h-7" />;
  }
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min || 1;
  const width = 68;
  const height = 28;
  const d = points
    .map((p, idx) => {
      const x = (idx / (points.length - 1)) * width;
      const y = height - ((p - min) / span) * (height - 4) - 2;
      return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  const stroke = positive ? '#00D09C' : '#EB5B6F';
  return (
    <svg width={width} height={height} className="shrink-0 overflow-visible" aria-hidden="true">
      <path
        d={d}
        fill="none"
        stroke={stroke}
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function DayRangeMiniBar({ low, high, price }: { low: number; high: number; price: number }) {
  if (high <= low || low <= 0) {
    return <span className="text-[11px] text-[#5B5570] font-mono-num">—</span>;
  }
  const pct = Math.max(0, Math.min(100, ((price - low) / (high - low)) * 100));
  return (
    <div className="w-24 flex flex-col gap-1">
      <div className="relative h-1 rounded-full bg-[#231F35]">
        <div
          className="absolute top-1/2 -translate-y-1/2 w-1.5 h-2.5 rounded-xs bg-[#8B6CF6]"
          style={{ left: `calc(${pct.toFixed(1)}% - 3px)` }}
        />
      </div>
      <div className="flex justify-between text-[10px] font-mono-num text-[#6B6582]">
        <span>{low.toFixed(0)}</span>
        <span>{high.toFixed(0)}</span>
      </div>
    </div>
  );
}

function tickTextClass(direction?: 'up' | 'down' | 'flat'): string {
  if (direction === 'up') return 'tick-up-text';
  if (direction === 'down') return 'tick-down-text';
  return 'text-[#F3F2F8]';
}

export function HomeView({
  indices,
  marketStatus,
  movers,
  moversLoading,
  quotesMap,
  watchlists,
  activeWatchlistId,
  onSelectWatchlist,
  onCreateWatchlist,
  onDeleteWatchlist,
  onToggleWatchlistSymbol,
  holdings,
  account,
  liveNetWorth,
  sentiment,
  news,
  isSignedIn,
  onSignIn,
  onSelectStock,
  onNavigate,
  onOpenSentiment,
}: HomeViewProps) {
  const [boardTab, setBoardTab] = useState<HomeBoardTab>('gainers');
  const [searchTerm, setSearchTerm] = useState('');
  const [searchResults, setSearchResults] = useState<SearchResultItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [creatingWatchlist, setCreatingWatchlist] = useState(false);
  const [newWatchlistName, setNewWatchlistName] = useState('');

  const activeWatchlist =
    watchlists.find((w) => w.id === activeWatchlistId) ?? watchlists[0];
  const activeWatchlistSet = useMemo(
    () => new Set(activeWatchlist?.symbols ?? []),
    [activeWatchlist]
  );

  useEffect(() => {
    const trimmed = searchTerm.trim();
    if (!trimmed) {
      setSearchResults([]);
      setSearching(false);
      return;
    }

    const instant = searchLocalIndianStocks(trimmed, 10);
    setSearchResults(instant);
    setSearching(true);

    let cancelled = false;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await searchIndianStocks(trimmed, controller.signal);
        if (!cancelled && res.length > 0) {
          setSearchResults(res.slice(0, 10));
        }
      } catch {
        // Keep instant local matches
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 110);

    return () => {
      cancelled = true;
      controller.abort();
      clearTimeout(timer);
    };
  }, [searchTerm]);

  // Overlay live ticking quotesMap onto movers lists so every row ticks in real time
  const liveMovers = useMemo(() => {
    const mergeLive = (list: LiveQuote[]) =>
      list.map((q) => quotesMap[q.symbol] ?? q);

    const allBase = movers.allQuotes.length > 0
      ? mergeLive(movers.allQuotes)
      : Object.values(quotesMap).filter((q) => q.symbol.endsWith('.NS') || q.symbol.endsWith('.BO'));

    const gainers =
      movers.gainers.length > 0
        ? mergeLive(movers.gainers)
        : [...allBase].sort((a, b) => b.changePercent - a.changePercent).slice(0, 10);

    const losers =
      movers.losers.length > 0
        ? mergeLive(movers.losers)
        : [...allBase].sort((a, b) => a.changePercent - b.changePercent).slice(0, 10);

    const active =
      movers.mostActive.length > 0
        ? mergeLive(movers.mostActive)
        : [...allBase].sort((a, b) => b.volume - a.volume).slice(0, 10);

    const currentWatchlistSymbols = activeWatchlist?.symbols ?? [];
    const watchlistQuotes = currentWatchlistSymbols
      .map((sym) => quotesMap[sym])
      .filter((q): q is LiveQuote => Boolean(q));

    const holdingQuotes = holdings
      .map((h) => quotesMap[h.symbol])
      .filter((q): q is LiveQuote => Boolean(q));

    return { gainers, losers, active, watchlistQuotes, holdingQuotes };
  }, [movers, quotesMap, activeWatchlist, holdings]);

  const activeRows = useMemo(() => {
    switch (boardTab) {
      case 'gainers':
        return liveMovers.gainers.slice(0, 10);
      case 'losers':
        return liveMovers.losers.slice(0, 10);
      case 'active':
        return liveMovers.active.slice(0, 10);
      case 'watchlist':
        return liveMovers.watchlistQuotes.slice(0, 20);
      case 'holdings':
        return liveMovers.holdingQuotes;
    }
  }, [boardTab, liveMovers]);

  const portfolioSnapshot = useMemo(() => {
    const cash = account?.cashBalance ?? INITIAL_VIRTUAL_CAPITAL;
    let invested = 0;
    let current = 0;
    let dayPnl = 0;
    for (const h of holdings) {
      const q = quotesMap[h.symbol];
      const ltp = q?.price ?? h.avgPrice;
      invested += h.investedValue;
      current += ltp * h.quantity;
      if (q) dayPnl += q.change * h.quantity;
    }
    const overallPnl = liveNetWorth - INITIAL_VIRTUAL_CAPITAL;
    const overallPct = (overallPnl / INITIAL_VIRTUAL_CAPITAL) * 100;
    return { cash, invested, current, dayPnl, overallPnl, overallPct };
  }, [account, holdings, quotesMap, liveNetWorth]);

  const sentimentTone = sentiment ? getSentimentTone(sentiment.classification) : null;
  const gaugeScore = sentiment ? Math.max(0, Math.min(100, sentiment.score)) : 50;
  const needleAngle = -90 + (gaugeScore / 100) * 180;

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-5 space-y-5">
      {/* Top Command Hero: Global Search + Account Snapshot */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Left: Market Command Search */}
        <div className="lg:col-span-7 terminal-pane rounded-lg p-5 flex flex-col justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h1 className="text-xl sm:text-2xl font-display font-bold text-[#F3F2F8] tracking-tight">
                Indian Markets Overview
              </h1>
              {marketStatus && (
                <span className="text-[11px] font-mono-num text-[#8B84A3]">
                  {marketStatus.session === 'OPEN'
                    ? 'NSE / BSE Live Session'
                    : marketStatus.session === 'PRE_OPEN'
                    ? 'NSE Pre-Open'
                    : 'Market Closed · Last Traded Prices'}{' '}
                  · {marketStatus.istTime}
                </span>
              )}
            </div>
            <p className="text-xs text-[#8B84A3] mt-1">
              Search 4,000+ NSE & BSE equities, inspect live index breadth, or launch any stock chart directly into the terminal.
            </p>
          </div>

          <div className="relative">
            <div className="relative flex items-center">
              <Search className="w-4 h-4 text-[#766F8E] absolute left-3.5 pointer-events-none" />
              <input
                id="home-stock-search"
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && searchResults.length > 0) {
                    e.preventDefault();
                    onSelectStock(searchResults[0].symbol);
                    setSearchTerm('');
                    setSearchResults([]);
                  } else if (e.key === 'Escape') {
                    setSearchTerm('');
                    setSearchResults([]);
                  }
                }}
                placeholder="Search any NSE / BSE stock (e.g. HDFCBANK, TCS, HAL, TRENT, IRCTC, ZOMATO)..."
                className="w-full pl-10 pr-9 py-2.5 rounded-md bg-[#0B0A12] border border-[#2A2440] text-xs sm:text-sm text-[#F3F2F8] placeholder:text-[#6B6582] focus:outline-none focus:border-[#8B6CF6]"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchTerm('');
                    setSearchResults([]);
                  }}
                  aria-label="Clear search"
                  className="absolute right-3 text-[#766F8E] hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {searchTerm.trim().length > 0 && (
              <div className="absolute left-0 right-0 top-[46px] z-30 glass-popover rounded-md max-h-72 overflow-y-auto divide-y divide-[#231F35]">
                {searchResults.length === 0 && searching ? (
                  <div className="p-3 text-xs text-[#9B95B2]">Searching NSE & BSE directory...</div>
                ) : searchResults.length === 0 ? (
                  <div className="p-3 text-xs text-[#9B95B2]">
                    No stocks matched "{searchTerm}".
                  </div>
                ) : (
                  searchResults.map((item) => {
                    const liveQ = quotesMap[item.symbol];
                    return (
                      <div
                        key={item.symbol}
                        className="flex items-center justify-between gap-3 px-3.5 py-2.5 hover:bg-white/[0.04] transition-colors"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onSelectStock(item.symbol);
                            setSearchTerm('');
                            setSearchResults([]);
                          }}
                          className="text-left min-w-0 flex-1 cursor-pointer"
                        >
                          <div className="text-xs font-semibold text-[#F3F2F8] flex items-center gap-2">
                            <span>{item.shortSymbol}</span>
                            <span className="text-[10px] font-normal text-[#766F8E]">
                              {item.exchange}
                              {item.sector ? ` · ${item.sector}` : ''}
                            </span>
                          </div>
                          <div className="text-[11px] text-[#8B84A3] truncate">{item.name}</div>
                        </button>
                        <div className="flex items-center gap-2 shrink-0">
                          {liveQ && (
                            <span className="text-xs font-mono-num text-[#F3F2F8]">
                              {formatINR(liveQ.price)}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              onSelectStock(item.symbol, 'BUY');
                              setSearchTerm('');
                              setSearchResults([]);
                            }}
                            className="px-2.5 py-1 rounded bg-[#00D09C]/15 hover:bg-[#00D09C] text-[#00D09C] hover:text-[#041A13] text-[11px] font-semibold cursor-pointer"
                          >
                            Trade
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-2.5 text-[11px] text-[#766F8E]">
              <span>Quick open:</span>
              {POPULAR_QUICK_PICKS.map((pick) => {
                const q = quotesMap[pick.symbol];
                const pos = (q?.change ?? 0) >= 0;
                return (
                  <button
                    key={pick.symbol}
                    type="button"
                    onClick={() => onSelectStock(pick.symbol)}
                    className="inline-flex items-center gap-1 text-[#C8C3DA] hover:text-[#00D09C] transition-colors cursor-pointer"
                  >
                    <span className="font-medium">{pick.label}</span>
                    {q && (
                      <span
                        className={`font-mono-num text-[10px] ${
                          pos ? 'text-[#00D09C]' : 'text-[#EB5B6F]'
                        }`}
                      >
                        {pos ? '+' : ''}
                        {q.changePercent.toFixed(1)}%
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right: Virtual Capital & Quick Actions */}
        <div className="lg:col-span-5 terminal-pane rounded-lg p-5 flex flex-col justify-between gap-4">
          {isSignedIn ? (
            <>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-[11px] text-[#766F8E]">Portfolio Net Worth</div>
                  <div className="text-2xl sm:text-3xl font-mono-num font-bold text-[#F3F2F8] mt-0.5">
                    {formatINR(liveNetWorth)}
                  </div>
                  <div
                    className={`text-xs font-mono-num mt-1 flex items-center gap-1 ${
                      portfolioSnapshot.overallPnl >= 0 ? 'text-[#00D09C]' : 'text-[#EB5B6F]'
                    }`}
                  >
                    {portfolioSnapshot.overallPnl >= 0 ? (
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    ) : (
                      <ArrowDownRight className="w-3.5 h-3.5" />
                    )}
                    <span>{formatSignedINR(portfolioSnapshot.overallPnl)}</span>
                    <span>({formatPercent(portfolioSnapshot.overallPct)})</span>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onNavigate('portfolio')}
                    className="px-3 py-1.5 rounded-md bg-[#171424] hover:bg-[#1E1A30] border border-[#2B2542] text-xs font-medium text-[#F3F2F8] transition-colors cursor-pointer"
                  >
                    Portfolio
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('terminal')}
                    className="px-3 py-1.5 rounded-md bg-[#8B6CF6] hover:bg-[#7A5AF0] text-xs font-semibold text-white transition-colors cursor-pointer"
                  >
                    Terminal
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3 pt-3 border-t border-[#231F35] text-xs font-mono-num">
                <div>
                  <div className="text-[11px] font-sans text-[#766F8E]">Available Cash</div>
                  <div className="text-[#C4B5FD] font-semibold mt-0.5">
                    {formatINR(portfolioSnapshot.cash, 0)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] font-sans text-[#766F8E]">
                    Holdings ({holdings.length})
                  </div>
                  <div className="text-[#F3F2F8] font-semibold mt-0.5">
                    {formatINR(portfolioSnapshot.current, 0)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] font-sans text-[#766F8E]">Day&apos;s P&amp;L</div>
                  <div
                    className={`font-semibold mt-0.5 ${
                      portfolioSnapshot.dayPnl >= 0 ? 'text-[#00D09C]' : 'text-[#EB5B6F]'
                    }`}
                  >
                    {formatSignedINR(portfolioSnapshot.dayPnl, 0)}
                  </div>
                </div>
              </div>
            </>
          ) : (
            <div className="flex flex-col justify-between h-full gap-4">
              <div>
                <div className="text-[11px] text-[#8B6CF6] font-semibold uppercase tracking-wider">
                  Virtual Paper Trading
                </div>
                <div className="text-2xl font-display font-bold text-[#F3F2F8] mt-1">
                  ₹5,00,000 Starting Capital
                </div>
                <p className="text-xs text-[#8B84A3] mt-1 leading-relaxed">
                  Practice NSE & BSE delivery, intraday, limit, and stop-loss orders on live Indian market ticks with zero setup.
                </p>
              </div>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={onSignIn}
                  className="px-4 py-2 rounded-md bg-[#00D09C] hover:bg-[#0AE0A9] text-[#041A13] text-xs font-bold transition-colors cursor-pointer"
                >
                  Start Instant ₹5L Account
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('terminal')}
                  className="px-3.5 py-2 rounded-md bg-[#171424] hover:bg-[#1E1A30] border border-[#2B2542] text-xs font-medium text-[#F3F2F8] transition-colors cursor-pointer"
                >
                  Open Chart Terminal
                </button>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Live Indian Benchmark Indices Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        {indices.length === 0
          ? Array.from({ length: 5 }).map((_, i) => (
              <div
                key={i}
                className="terminal-pane rounded-lg p-3.5 h-[106px] animate-pulse bg-[#110F1A]"
              />
            ))
          : indices.map((idx) => {
              const pos = idx.change >= 0;
              const rangeSpan = idx.dayHigh > idx.dayLow ? idx.dayHigh - idx.dayLow : 0;
              const rangePct =
                rangeSpan > 0
                  ? Math.max(0, Math.min(100, ((idx.price - idx.dayLow) / rangeSpan) * 100))
                  : 50;
              return (
                <div
                  key={idx.symbol}
                  className="terminal-pane rounded-lg p-3.5 flex flex-col justify-between gap-2.5 hover:border-[#342C52] transition-colors"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold text-[#9B95B2] truncate">
                        {idx.shortSymbol}
                      </div>
                      <div
                        className={`text-base font-mono-num font-bold mt-0.5 transition-colors duration-150 ${tickTextClass(
                          idx.lastTickDirection
                        )}`}
                      >
                        {idx.price.toLocaleString('en-IN', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                      </div>
                    </div>
                    <IndexSparkline points={idx.sparkline} positive={pos} />
                  </div>

                  <div className="space-y-1.5">
                    <div
                      className={`text-[11px] font-mono-num font-medium flex items-center justify-between ${
                        pos ? 'text-[#00D09C]' : 'text-[#EB5B6F]'
                      }`}
                    >
                      <span>
                        {pos ? '+' : ''}
                        {idx.change.toFixed(2)}
                      </span>
                      <span>
                        {pos ? '+' : ''}
                        {idx.changePercent.toFixed(2)}%
                      </span>
                    </div>
                    <div className="h-1 rounded-full bg-[#1C182B] overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          pos ? 'bg-[#00D09C]/75' : 'bg-[#EB5B6F]/75'
                        }`}
                        style={{ width: `${rangePct.toFixed(1)}%` }}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
      </section>

      {/* Main Split: Live Market Movers Board (8 cols) + Sentiment & Sectors (4 cols) */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left: Interactive Movers / Watchlist / Holdings Table */}
        <div className="xl:col-span-8 terminal-pane rounded-lg overflow-hidden">
          <div className="px-4 border-b border-[#231F35] bg-[#0D0B14] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-5 overflow-x-auto">
              {(
                [
                  { id: 'gainers', label: 'Top Gainers' },
                  { id: 'losers', label: 'Top Losers' },
                  { id: 'active', label: 'Most Active' },
                  {
                    id: 'watchlist',
                    label: `Watchlist (${activeWatchlist?.symbols.length ?? 0})`,
                  },
                  {
                    id: 'holdings',
                    label: holdings.length > 0 ? `Holdings (${holdings.length})` : 'Holdings',
                  },
                ] as Array<{ id: HomeBoardTab; label: string }>
              ).map((t) => {
                const active = boardTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setBoardTab(t.id)}
                    className={`relative py-3 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      active ? 'text-[#F3F2F8]' : 'text-[#766F8E] hover:text-[#C8C3DA]'
                    }`}
                  >
                    {t.label}
                    {active && (
                      <span className="absolute left-0 right-0 bottom-0 h-[2px] bg-[#00D09C]" />
                    )}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => onNavigate('explore')}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-[#A78BFA] hover:text-[#C4B5FD] py-2 cursor-pointer"
            >
              <span>Full Screener</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {boardTab === 'watchlist' && (
            <div className="px-4 py-2.5 border-b border-[#231F35] bg-[#100E19] space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {watchlists.map((wl) => {
                    const active = wl.id === activeWatchlist?.id;
                    return (
                      <button
                        key={wl.id}
                        type="button"
                        onClick={() => onSelectWatchlist(wl.id)}
                        className={`px-2.5 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer border ${
                          active
                            ? 'bg-[#8B6CF6]/20 border-[#8B6CF6]/55 text-[#E4DCFF]'
                            : 'bg-[#0B0A12] border-[#231F35] text-[#8B84A3] hover:text-[#F3F2F8]'
                        }`}
                      >
                        {wl.name} ({wl.symbols.length})
                      </button>
                    );
                  })}
                  {watchlists.length < 10 && (
                    <button
                      type="button"
                      onClick={() => setCreatingWatchlist((v) => !v)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#00D09C]/12 hover:bg-[#00D09C]/22 border border-[#00D09C]/35 text-[11px] font-semibold text-[#00D09C] cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      New Watchlist
                    </button>
                  )}
                </div>

                {watchlists.length > 1 && activeWatchlist && (
                  <button
                    type="button"
                    onClick={() => onDeleteWatchlist(activeWatchlist.id)}
                    className="inline-flex items-center gap-1 text-[11px] text-[#766F8E] hover:text-[#EB5B6F] cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    Delete {activeWatchlist.name}
                  </button>
                )}
              </div>

              {creatingWatchlist && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const clean = newWatchlistName.trim();
                    if (!clean) return;
                    await onCreateWatchlist(clean);
                    setNewWatchlistName('');
                    setCreatingWatchlist(false);
                  }}
                  className="flex flex-wrap items-center gap-2 pt-1"
                >
                  <input
                    type="text"
                    maxLength={40}
                    autoFocus
                    value={newWatchlistName}
                    onChange={(e) => setNewWatchlistName(e.target.value)}
                    placeholder="Enter new watchlist name (e.g. Banks, Defence)..."
                    className="flex-1 min-w-[200px] px-3 py-1.5 rounded bg-[#0B0A12] border border-[#2A2540] text-xs text-[#F3F2F8] focus:outline-none focus:border-[#8B6CF6]"
                  />
                  <button
                    type="submit"
                    className="px-3 py-1.5 rounded bg-[#8B6CF6] hover:bg-[#7A5AF0] text-white text-xs font-semibold cursor-pointer"
                  >
                    Create
                  </button>
                  <button
                    type="button"
                    onClick={() => setCreatingWatchlist(false)}
                    className="px-2.5 py-1.5 rounded text-xs text-[#8B84A3] hover:text-white cursor-pointer"
                  >
                    Cancel
                  </button>
                </form>
              )}
            </div>
          )}

          {moversLoading && activeRows.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#8B84A3]">
              Fetching live NSE & BSE movers...
            </div>
          ) : activeRows.length === 0 ? (
            <div className="p-10 text-center space-y-2.5">
              <div className="text-xs text-[#8B84A3]">
                {boardTab === 'holdings'
                  ? 'You have no open holdings yet. Pick any stock to place your first virtual order.'
                  : boardTab === 'watchlist'
                  ? `Watchlist "${activeWatchlist?.name ?? 'Watchlist'}" has no pinned stocks yet. Click ☆ on any stock row or pick below:`
                  : 'Waiting for live market ticks...'}
              </div>
              {boardTab === 'holdings' && (
                <button
                  type="button"
                  onClick={() => setBoardTab('gainers')}
                  className="px-3.5 py-1.5 rounded-md bg-[#8B6CF6] text-white text-xs font-semibold cursor-pointer"
                >
                  Browse Top Gainers
                </button>
              )}
              {boardTab === 'watchlist' && (
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  {POPULAR_QUICK_PICKS.slice(0, 5).map((p) => (
                    <button
                      key={p.symbol}
                      type="button"
                      onClick={() => onToggleWatchlistSymbol(p.symbol)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#1A162B] hover:bg-[#8B6CF6]/25 border border-[#2C2547] text-[11px] text-[#DDD6FE] cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      {p.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#231F35] text-[11px] text-[#6B6582] font-medium bg-[#0D0B14]">
                    <th className="py-2.5 px-4">Company</th>
                    <th className="py-2.5 px-4 text-right">LTP</th>
                    <th className="py-2.5 px-4 text-right">Change</th>
                    <th className="py-2.5 px-4 hidden md:table-cell">Day Range</th>
                    <th className="py-2.5 px-4 text-right hidden sm:table-cell">Volume</th>
                    <th className="py-2.5 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1A1727] text-xs">
                  {activeRows.map((q) => {
                    const pos = q.change >= 0;
                    return (
                      <tr
                        key={q.symbol}
                        onClick={() => onSelectStock(q.symbol)}
                        className="hover:bg-white/[0.025] transition-colors cursor-pointer"
                      >
                        <td className="py-2.5 px-4">
                          <div className="font-semibold text-[#F3F2F8]">{q.shortSymbol}</div>
                          <div className="text-[11px] text-[#766F8E] truncate max-w-[200px]">
                            {q.name}
                          </div>
                        </td>
                        <td
                          className={`py-2.5 px-4 text-right font-mono-num font-semibold transition-colors duration-150 ${tickTextClass(
                            q.lastTickDirection
                          )}`}
                        >
                          {formatINR(q.price)}
                        </td>
                        <td
                          className={`py-2.5 px-4 text-right font-mono-num ${
                            pos ? 'text-[#00D09C]' : 'text-[#EB5B6F]'
                          }`}
                        >
                          <div>
                            {pos ? '+' : ''}
                            {q.changePercent.toFixed(2)}%
                          </div>
                          <div className="text-[10px] opacity-80">
                            {pos ? '+' : ''}
                            {q.change.toFixed(2)}
                          </div>
                        </td>
                        <td className="py-2.5 px-4 hidden md:table-cell">
                          <DayRangeMiniBar low={q.dayLow} high={q.dayHigh} price={q.price} />
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono-num text-[#9B95B2] hidden sm:table-cell">
                          {q.volume > 0 ? formatVolume(q.volume) : '—'}
                        </td>
                        <td
                          className="py-2.5 px-4 text-right"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onToggleWatchlistSymbol(q.symbol)}
                              title={
                                activeWatchlistSet.has(q.symbol)
                                  ? `Remove from ${activeWatchlist?.name ?? 'Watchlist'}`
                                  : `Add to ${activeWatchlist?.name ?? 'Watchlist'}`
                              }
                              className="p-1.5 rounded hover:bg-white/[0.06] text-[#8B84A3] hover:text-[#F3F2F8] transition-colors cursor-pointer"
                            >
                              <Star
                                className={`w-3.5 h-3.5 ${
                                  activeWatchlistSet.has(q.symbol)
                                    ? 'fill-[#00D09C] text-[#00D09C]'
                                    : ''
                                }`}
                              />
                            </button>
                            <button
                              type="button"
                              onClick={() => onSelectStock(q.symbol, 'BUY', 'MARKET')}
                              className="px-2.5 py-1 rounded bg-[#00D09C]/15 hover:bg-[#00D09C] text-[#00D09C] hover:text-[#041A13] text-[11px] font-semibold cursor-pointer"
                            >
                              Buy
                            </button>
                            <button
                              type="button"
                              onClick={() => onSelectStock(q.symbol, 'SELL', 'MARKET')}
                              className="px-2.5 py-1 rounded bg-[#EB5B6F]/15 hover:bg-[#EB5B6F] text-[#EB5B6F] hover:text-white text-[11px] font-semibold cursor-pointer"
                            >
                              Sell
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Right Column: India Fear & Greed + Sector Performance */}
        <div className="xl:col-span-4 space-y-5">
          {/* Compact Fear & Greed Sentiment Card */}
          <div className="terminal-pane rounded-lg p-4">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#231F35]">
              <div>
                <h2 className="text-sm font-display font-semibold text-[#F3F2F8]">
                  India Market Sentiment
                </h2>
                <p className="text-[11px] text-[#766F8E]">
                  Nifty 50 breadth, momentum &amp; volatility
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenSentiment}
                className="text-[11px] font-medium text-[#A78BFA] hover:text-[#C4B5FD] cursor-pointer"
              >
                Details
              </button>
            </div>

            {sentiment ? (
              <div className="pt-4">
                <div className="flex items-center justify-between gap-4">
                  <svg viewBox="0 0 180 100" className="w-36 h-20 shrink-0" aria-hidden="true">
                    <path
                      d="M 18 88 A 72 72 0 0 1 162 88"
                      fill="none"
                      stroke="#231F35"
                      strokeWidth="12"
                      strokeLinecap="round"
                    />
                    <path
                      d="M 18 88 A 72 72 0 0 1 60 23"
                      fill="none"
                      stroke="#EB5B6F"
                      strokeWidth="12"
                      strokeLinecap="round"
                      opacity="0.85"
                    />
                    <path
                      d="M 66 20 A 72 72 0 0 1 114 20"
                      fill="none"
                      stroke="#F59E0B"
                      strokeWidth="12"
                      opacity="0.8"
                    />
                    <path
                      d="M 120 23 A 72 72 0 0 1 162 88"
                      fill="none"
                      stroke="#00D09C"
                      strokeWidth="12"
                      strokeLinecap="round"
                      opacity="0.9"
                    />
                    <g transform={`translate(90, 88) rotate(${needleAngle})`}>
                      <line
                        x1="0"
                        y1="0"
                        x2="0"
                        y2="-58"
                        stroke="#F3F2F8"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                      />
                      <circle cx="0" cy="0" r="4.5" fill="#F3F2F8" />
                    </g>
                  </svg>

                  <div className="text-right">
                    <div className="text-3xl font-mono-num font-bold text-[#F3F2F8]">
                      {sentiment.score}
                    </div>
                    <div
                      className={`text-xs font-semibold mt-0.5 ${
                        sentimentTone?.text ?? 'text-[#F3F2F8]'
                      }`}
                    >
                      {sentiment.classification}
                    </div>
                    <div className="text-[11px] font-mono-num text-[#766F8E] mt-1">
                      Adv {sentiment.metrics.advancers} · Dec{' '}
                      {sentiment.metrics.decliners}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 mt-4 pt-3 border-t border-[#231F35] text-[11px] font-mono-num">
                  <div>
                    <div className="font-sans text-[#6B6582]">India VIX</div>
                    <div className="text-[#F3F2F8] font-semibold mt-0.5">
                      {sentiment.metrics.indiaVix > 0
                        ? sentiment.metrics.indiaVix.toFixed(2)
                        : '—'}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="font-sans text-[#6B6582]">Realized Vol (20D)</div>
                    <div className="text-[#F3F2F8] font-semibold mt-0.5">
                      {sentiment.metrics.niftyHv20.toFixed(1)}%
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="py-8 text-center text-xs text-[#766F8E]">
                Calculating Fear &amp; Greed index...
              </div>
            )}
          </div>

          {/* Sector Pulse */}
          <div className="terminal-pane rounded-lg p-4">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#231F35]">
              <h2 className="text-sm font-display font-semibold text-[#F3F2F8]">
                Sector Performance
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('explore')}
                className="text-[11px] font-medium text-[#A78BFA] hover:text-[#C4B5FD] cursor-pointer"
              >
                Explore All
              </button>
            </div>

            {movers.sectors.length === 0 ? (
              <div className="py-6 text-center text-xs text-[#766F8E]">
                Loading Indian sector heat...
              </div>
            ) : (
              <div className="pt-3 space-y-2.5">
                {movers.sectors.slice(0, 7).map((sec) => {
                  const pos = sec.avgChangePercent >= 0;
                  const barWidth = Math.min(100, Math.max(8, Math.abs(sec.avgChangePercent) * 28));
                  return (
                    <button
                      key={sec.sector}
                      type="button"
                      onClick={() => onNavigate('explore')}
                      className="w-full text-left group cursor-pointer"
                    >
                      <div className="flex items-center justify-between text-xs mb-1">
                        <span className="text-[#C8C3DA] group-hover:text-white transition-colors">
                          {sec.sector}
                        </span>
                        <span
                          className={`font-mono-num font-semibold ${
                            pos ? 'text-[#00D09C]' : 'text-[#EB5B6F]'
                          }`}
                        >
                          {pos ? '+' : ''}
                          {sec.avgChangePercent.toFixed(2)}%
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-[#1A1629] overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            pos ? 'bg-[#00D09C]/80' : 'bg-[#EB5B6F]/80'
                          }`}
                          style={{ width: `${barWidth.toFixed(0)}%` }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Bottom Section: Latest Indian Market Headlines */}
      {news.length > 0 && (
        <section className="terminal-pane rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-[#231F35] bg-[#0D0B14] flex items-center justify-between">
            <h2 className="text-sm font-display font-semibold text-[#F3F2F8]">
              Indian Markets Headlines
            </h2>
            <span className="text-[11px] text-[#6B6582]">Economic Times &amp; NSE Feed</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-[#1E1A2E]">
            {news.slice(0, 6).map((item, idx) => (
              <a
                key={`${item.link}-${idx}`}
                href={item.link}
                target="_blank"
                rel="noreferrer"
                className="flex items-start justify-between gap-3 px-4 py-3 hover:bg-white/[0.025] transition-colors border-b border-[#1A1727]"
              >
                <div className="min-w-0">
                  <div className="text-xs font-medium text-[#E4E1F0] line-clamp-2 leading-snug">
                    {item.title}
                  </div>
                  <div className="text-[10px] text-[#766F8E] mt-1">
                    {item.source}
                    {item.pubDate ? ` · ${item.pubDate}` : ''}
                  </div>
                </div>
                <ExternalLink className="w-3.5 h-3.5 text-[#6B6582] shrink-0 mt-0.5" />
              </a>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
