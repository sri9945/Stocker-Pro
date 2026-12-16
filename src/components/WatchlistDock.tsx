import { useEffect, useState } from 'react';
import { Plus, Search, Trash2, X } from 'lucide-react';
import type { LiveQuote, OrderSide, SearchResultItem, WatchlistDoc } from '../types/market';
import { searchIndianStocks } from '../services/marketApi';
import { searchLocalIndianStocks } from '../data/indianStocksDirectory';
import { formatINR } from '../lib/formatters';

interface WatchlistDockProps {
  watchlists: WatchlistDoc[];
  activeWatchlistId: string;
  onSelectWatchlist: (id: string) => void;
  onCreateWatchlist: (name: string) => Promise<void>;
  onDeleteWatchlist: (id: string) => Promise<void>;
  onAddSymbol: (symbol: string) => Promise<void>;
  onRemoveSymbol: (symbol: string) => Promise<void>;
  quotesMap: Record<string, LiveQuote>;
  selectedSymbol: string;
  onSelectStock: (symbol: string, side?: OrderSide) => void;
  isAuthenticated: boolean;
}

function MiniSparkline({ points, positive }: { points: number[]; positive: boolean }) {
  if (points.length < 2) return null;
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min || 1;
  const width = 40;
  const height = 16;
  const d = points
    .map((p, idx) => {
      const x = (idx / (points.length - 1)) * width;
      const y = height - ((p - min) / span) * (height - 4) - 2;
      return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  return (
    <svg width={width} height={height} className="shrink-0 overflow-visible" aria-hidden="true">
      <path
        d={d}
        fill="none"
        stroke={positive ? '#00D09C' : '#EB5B6F'}
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function WatchlistDock({
  watchlists,
  activeWatchlistId,
  onSelectWatchlist,
  onCreateWatchlist,
  onDeleteWatchlist,
  onAddSymbol,
  onRemoveSymbol,
  quotesMap,
  selectedSymbol,
  onSelectStock,
  isAuthenticated,
}: WatchlistDockProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [searchResults, setSearchResults] = useState<SearchResultItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [creatingList, setCreatingList] = useState(false);
  const [newListName, setNewListName] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);

  const activeWatchlist =
    watchlists.find((w) => w.id === activeWatchlistId) ?? watchlists[0];
  const symbols = activeWatchlist?.symbols ?? [];

  useEffect(() => {
    const trimmed = searchTerm.trim();
    if (!trimmed) {
      setSearchResults([]);
      setSearching(false);
      return;
    }

    // 0ms instant local directory results — zero spinner wait for 165+ major NSE/BSE stocks
    const instant = searchLocalIndianStocks(trimmed, 12);
    setSearchResults(instant);
    setSearching(true);

    let cancelled = false;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await searchIndianStocks(trimmed, controller.signal);
        if (!cancelled && res.length > 0) {
          setSearchResults(res);
        }
      } catch {
        // Keep instant local matches on abort or transient network error
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 120);

    return () => {
      cancelled = true;
      controller.abort();
      clearTimeout(timer);
    };
  }, [searchTerm]);

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newListName.trim();
    if (!clean) {
      setCreateError('Enter a watchlist name.');
      return;
    }
    if (watchlists.some((w) => w.name.toLowerCase() === clean.toLowerCase())) {
      setCreateError('A watchlist with that name already exists.');
      return;
    }
    setCreateError(null);
    await onCreateWatchlist(clean);
    setNewListName('');
    setCreatingList(false);
  };

  return (
    <aside className="bg-[#110F1A] border border-[#231F35] lg:border-0 lg:border-r lg:border-[#231F35] rounded-lg lg:rounded-none flex flex-col h-full min-h-[540px] lg:min-h-[calc(100vh-100px)] overflow-hidden">
      {/* Global NSE & BSE Stock Search */}
      <div className="p-3 border-b border-[#231F35] relative">
        <div className="relative flex items-center">
          <Search className="w-3.5 h-3.5 text-[#6B6582] absolute left-3 pointer-events-none" />
          <input
            id="global-stock-search"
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
            placeholder="Search NSE / BSE to add (press /)"
            aria-label="Search NSE and BSE stocks"
            className="w-full pl-8 pr-7 py-2 rounded-md bg-[#0B0A12] border border-[#262138] text-xs text-[#F3F2F8] placeholder:text-[#6B6582] focus:outline-none focus:border-[#8B6CF6]"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => {
                setSearchTerm('');
                setSearchResults([]);
              }}
              aria-label="Clear search"
              className="absolute right-2.5 text-[#6B6582] hover:text-[#F3F2F8] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Frosted Glass Floating Search Popover */}
        {searchTerm.trim().length > 0 && (
          <div className="absolute left-3 right-3 top-[52px] z-30 glass-popover rounded-md max-h-72 overflow-y-auto divide-y divide-[#231F35]">
            {searchResults.length === 0 && searching ? (
              <div className="p-3 text-xs text-[#9B95B2]">Searching all NSE & BSE listings...</div>
            ) : searchResults.length === 0 ? (
              <div className="p-3 text-xs text-[#9B95B2]">
                No matches for "{searchTerm}". Try RELIANCE, TCS, HAL, IRCTC, HDFCBANK.
              </div>
            ) : (
              <>
                {searchResults.map((item) => {
                  const alreadyAdded = symbols.includes(item.symbol);
                  return (
                    <div
                      key={item.symbol}
                      className="flex items-center justify-between gap-2 px-3 py-2 hover:bg-white/[0.04] transition-colors"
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
                        <div className="text-xs font-semibold text-[#F3F2F8] truncate">
                          {item.shortSymbol}
                        </div>
                        <div className="text-[11px] text-[#8B84A3] truncate">
                          {item.exchange} · {item.name}
                        </div>
                      </button>
                      <button
                        type="button"
                        disabled={alreadyAdded}
                        onClick={async () => {
                          await onAddSymbol(item.symbol);
                          onSelectStock(item.symbol);
                        }}
                        className={`px-2 py-1 rounded text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                          alreadyAdded
                            ? 'text-[#00D09C] bg-[#00D09C]/10 cursor-default'
                            : 'bg-[#8B6CF6]/20 hover:bg-[#8B6CF6] text-[#C4B5FD] hover:text-white'
                        }`}
                      >
                        {alreadyAdded ? 'Pinned' : '+ Add'}
                      </button>
                    </div>
                  );
                })}
                {searching && (
                  <div className="px-3 py-1.5 text-[10px] text-[#766F8E]">
                    Checking additional NSE/BSE listings...
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {/* Flat Underline Multi-Watchlist Switcher + Create Button */}
      <div className="px-3 border-b border-[#231F35] flex items-center justify-between gap-2">
        <div className="flex items-center gap-3.5 overflow-x-auto min-w-0">
          {watchlists.map((wl) => {
            const active = wl.id === activeWatchlist?.id;
            return (
              <button
                key={wl.id}
                type="button"
                onClick={() => onSelectWatchlist(wl.id)}
                className={`relative py-2.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active ? 'text-[#F3F2F8]' : 'text-[#766F8E] hover:text-[#C8C3DA]'
                }`}
              >
                {wl.name}
                {active && (
                  <span className="absolute left-0 right-0 bottom-0 h-[2px] bg-[#8B6CF6]" />
                )}
              </button>
            );
          })}
        </div>
        {watchlists.length < 10 && (
          <button
            type="button"
            onClick={() => {
              setCreatingList((v) => !v);
              setCreateError(null);
            }}
            title="Create new watchlist"
            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#1A162B] hover:bg-[#241E3B] border border-[#2D2647] text-[11px] font-medium text-[#C4B5FD] hover:text-white shrink-0 cursor-pointer transition-colors"
          >
            <Plus className="w-3 h-3" />
            <span>New</span>
          </button>
        )}
      </div>

      {creatingList && (
        <form
          onSubmit={handleCreateSubmit}
          className="px-3 py-2.5 border-b border-[#231F35] space-y-1.5 bg-[#0D0B14]"
        >
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              maxLength={40}
              autoFocus
              value={newListName}
              onChange={(e) => {
                setNewListName(e.target.value);
                if (createError) setCreateError(null);
              }}
              placeholder="Watchlist name (e.g. Defence)..."
              className="flex-1 min-w-0 px-2.5 py-1.5 rounded bg-[#151222] border border-[#2A2540] text-xs text-[#F3F2F8] focus:outline-none focus:border-[#8B6CF6]"
            />
            <button
              type="submit"
              className="px-2.5 py-1.5 rounded bg-[#8B6CF6] hover:bg-[#7A5AF0] text-white text-xs font-medium whitespace-nowrap cursor-pointer"
            >
              Save
            </button>
            <button
              type="button"
              onClick={() => {
                setCreatingList(false);
                setCreateError(null);
              }}
              className="p-1.5 rounded text-[#766F8E] hover:text-white cursor-pointer"
              aria-label="Cancel creating watchlist"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          {createError && <div className="text-[11px] text-[#EB5B6F]">{createError}</div>}
        </form>
      )}

      {/* High-Density MarketWatch Ticker Rows */}
      <div className="flex-1 overflow-y-auto divide-y divide-[#1A1727]">
        {symbols.length === 0 ? (
          <div className="p-6 text-center space-y-2">
            <div className="text-xs text-[#8B84A3]">
              Watchlist &ldquo;{activeWatchlist?.name}&rdquo; is empty. Search above or click ☆ on any stock to pin it here.
            </div>
          </div>
        ) : (
          symbols.map((sym) => {
            const quote = quotesMap[sym];
            const isSelected = sym === selectedSymbol;
            const positive = (quote?.change ?? 0) >= 0;
            const short = sym.replace(/\.(NS|BO)$/i, '');

            return (
              <div
                key={sym}
                onClick={() => onSelectStock(sym)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') onSelectStock(sym);
                }}
                className={`group relative flex items-center justify-between gap-2 px-3 py-2.5 transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-[#191529]'
                    : 'hover:bg-white/[0.025]'
                }`}
              >
                {isSelected && (
                  <span className="absolute left-0 top-0 bottom-0 w-[2px] bg-[#8B6CF6]" />
                )}

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-semibold text-[#F3F2F8] truncate">
                      {short}
                    </span>
                    <span className="text-[10px] text-[#6B6582]">
                      {sym.endsWith('.BO') ? 'BSE' : 'NSE'}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#766F8E] truncate">
                    {quote?.name ?? 'Loading...'}
                  </div>
                </div>

                {/* Inline Sparkline */}
                <div className="hidden sm:block group-hover:hidden">
                  {quote && <MiniSparkline points={quote.sparkline} positive={positive} />}
                </div>

                {/* ANT-Style Quick Buy / Sell / Remove Hover Strip */}
                <div
                  className="hidden group-hover:flex items-center gap-1 shrink-0"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={() => onSelectStock(sym, 'BUY')}
                    className="w-6 h-6 rounded bg-[#00D09C] hover:bg-[#0AE0A9] text-[#041A13] text-[11px] font-bold cursor-pointer"
                    title={`Buy ${short}`}
                  >
                    B
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectStock(sym, 'SELL')}
                    className="w-6 h-6 rounded bg-[#EB5B6F] hover:bg-[#F36D80] text-white text-[11px] font-bold cursor-pointer"
                    title={`Sell ${short}`}
                  >
                    S
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemoveSymbol(sym)}
                    className="w-6 h-6 rounded bg-[#1E1A30] text-[#8B84A3] hover:text-[#EB5B6F] flex items-center justify-center cursor-pointer"
                    title="Remove from watchlist"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>

                {/* Monospace LTP & % Change */}
                <div className="text-right font-mono-num shrink-0 min-w-[74px]">
                  <div
                    className={`text-xs font-semibold transition-colors duration-150 ${
                      quote?.lastTickDirection === 'up'
                        ? 'tick-up-text'
                        : quote?.lastTickDirection === 'down'
                        ? 'tick-down-text'
                        : 'text-[#F3F2F8]'
                    }`}
                  >
                    {quote ? formatINR(quote.price) : '—'}
                  </div>
                  <div
                    className={`text-[11px] ${
                      positive ? 'text-[#00D09C]' : 'text-[#EB5B6F]'
                    }`}
                  >
                    {quote
                      ? `${positive ? '+' : ''}${quote.changePercent.toFixed(2)}%`
                      : '...'}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Footer Strip */}
      <div className="px-3 py-2 border-t border-[#231F35] flex items-center justify-between text-[11px] text-[#6B6582] bg-[#0D0B14]">
        <span className="font-mono-num">
          {symbols.length} / 50 {!isAuthenticated ? '· Saved locally' : ''}
        </span>
        {watchlists.length > 1 && activeWatchlist && (
          <button
            type="button"
            onClick={() => onDeleteWatchlist(activeWatchlist.id)}
            className="inline-flex items-center gap-1 text-[#766F8E] hover:text-[#EB5B6F] transition-colors cursor-pointer"
          >
            <Trash2 className="w-3 h-3" />
            Delete list
          </button>
        )}
      </div>
    </aside>
  );
}
