import { useMemo, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, ExternalLink, RefreshCw, Star } from 'lucide-react';
import type {
  LiveQuote,
  NewsArticle,
  OrderSide,
  SectorPerformance,
} from '../types/market';
import { formatINR, formatVolume } from '../lib/formatters';

interface ExploreViewProps {
  gainers: LiveQuote[];
  losers: LiveQuote[];
  mostActive: LiveQuote[];
  allQuotes: LiveQuote[];
  sectors: SectorPerformance[];
  news: NewsArticle[];
  loading: boolean;
  onRefresh: () => void;
  onSelectStock: (symbol: string, side?: OrderSide) => void;
  activeWatchlistSymbols?: string[];
  onToggleWatchlistSymbol?: (symbol: string) => Promise<void>;
}

type ScreenerFilter = 'ALL' | 'NEAR_52W_HIGH' | 'VALUE_DIP' | 'UNDER_1000' | 'HIGH_VOL';

export function ExploreView({
  gainers,
  losers,
  mostActive,
  allQuotes,
  sectors,
  news,
  loading,
  onRefresh,
  onSelectStock,
  activeWatchlistSymbols = [],
  onToggleWatchlistSymbol,
}: ExploreViewProps) {
  const [tab, setTab] = useState<'gainers' | 'losers' | 'active' | 'screener'>('gainers');
  const [selectedSector, setSelectedSector] = useState<string>('ALL');
  const [screenerPreset, setScreenerPreset] = useState<ScreenerFilter>('ALL');
  const watchlistSet = useMemo(() => new Set(activeWatchlistSymbols), [activeWatchlistSymbols]);

  const rows = useMemo(() => {
    if (tab === 'gainers') return gainers;
    if (tab === 'losers') return losers;
    if (tab === 'active') return mostActive;

    let list = [...allQuotes];
    if (selectedSector !== 'ALL') {
      list = list.filter((q) => q.sector === selectedSector);
    }
    if (screenerPreset === 'NEAR_52W_HIGH') {
      list = list
        .filter((q) => q.fiftyTwoWeekHigh > 0 && q.price >= q.fiftyTwoWeekHigh * 0.9)
        .sort((a, b) => b.price / b.fiftyTwoWeekHigh - a.price / a.fiftyTwoWeekHigh);
    } else if (screenerPreset === 'VALUE_DIP') {
      list = list
        .filter((q) => q.fiftyTwoWeekHigh > 0 && q.price <= q.fiftyTwoWeekHigh * 0.85)
        .sort((a, b) => a.price / a.fiftyTwoWeekHigh - b.price / b.fiftyTwoWeekHigh);
    } else if (screenerPreset === 'UNDER_1000') {
      list = list
        .filter((q) => q.price <= 1000)
        .sort((a, b) => b.changePercent - a.changePercent);
    } else if (screenerPreset === 'HIGH_VOL') {
      list = list.sort((a, b) => b.volume - a.volume);
    } else {
      list = list.sort((a, b) => b.changePercent - a.changePercent);
    }
    return list;
  }, [tab, gainers, losers, mostActive, allQuotes, selectedSector, screenerPreset]);

  const handleSectorClick = (sectorName: string) => {
    setSelectedSector((curr) => (curr === sectorName ? 'ALL' : sectorName));
    setTab('screener');
  };

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Clean Editorial Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-display font-bold text-[#F3F2F8] tracking-tight">
            Market Pulse & Screener
          </h1>
          <p className="text-xs sm:text-sm text-[#8B84A3] mt-0.5">
            Live NSE Nifty sector breadth, intraday movers, and Economic Times Markets wire
          </p>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-[#171424] hover:bg-[#1E1A30] border border-[#262138] text-xs font-medium text-[#F3F2F8] transition-colors whitespace-nowrap cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 text-[#8B6CF6] ${loading ? 'animate-spin' : ''}`} />
          Refresh Feed
        </button>
      </div>

      {/* Institutional Sector Heatmap Matrix */}
      {sectors.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          {sectors.slice(0, 12).map((sec) => {
            const pos = sec.avgChangePercent >= 0;
            const isSelected = tab === 'screener' && selectedSector === sec.sector;
            return (
              <button
                key={sec.sector}
                type="button"
                onClick={() => handleSectorClick(sec.sector)}
                className={`text-left p-3 rounded-md transition-colors cursor-pointer border ${
                  isSelected
                    ? 'bg-[#8B6CF6]/18 border-[#8B6CF6]'
                    : pos
                    ? 'bg-[#00D09C]/[0.05] hover:bg-[#00D09C]/[0.1] border-[#00D09C]/20'
                    : 'bg-[#EB5B6F]/[0.05] hover:bg-[#EB5B6F]/[0.1] border-[#EB5B6F]/20'
                }`}
              >
                <div className="text-xs font-semibold text-[#F3F2F8] truncate">
                  {sec.sector}
                </div>
                <div
                  className={`text-sm font-mono-num font-bold mt-1 ${
                    pos ? 'text-[#00D09C]' : 'text-[#EB5B6F]'
                  }`}
                >
                  {pos ? '+' : ''}
                  {sec.avgChangePercent.toFixed(2)}%
                </div>
                <div className="text-[11px] text-[#8B84A3] mt-1 truncate font-mono-num">
                  {sec.advancers}↑ {sec.decliners}↓ · {sec.topStockSymbol}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Main Split: Movers / Screener Table + Financial News Wire */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <div className="xl:col-span-8 terminal-pane rounded-lg overflow-hidden">
          <div className="px-4 border-b border-[#231F35]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-6 overflow-x-auto">
                {(
                  [
                    { id: 'gainers', label: 'Top Gainers', accent: 'bg-[#00D09C]' },
                    { id: 'losers', label: 'Top Losers', accent: 'bg-[#EB5B6F]' },
                    { id: 'active', label: 'Most Active', accent: 'bg-[#8B6CF6]' },
                    {
                      id: 'screener',
                      label: `Screener (${allQuotes.length})`,
                      accent: 'bg-[#8B6CF6]',
                    },
                  ] as const
                ).map((item) => {
                  const active = tab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setTab(item.id)}
                      className={`relative py-3.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                        active ? 'text-[#F3F2F8]' : 'text-[#766F8E] hover:text-[#C8C3DA]'
                      }`}
                    >
                      {item.label}
                      {active && (
                        <span className={`absolute left-0 right-0 bottom-0 h-[2px] ${item.accent}`} />
                      )}
                    </button>
                  );
                })}
              </div>
              <span className="text-[11px] text-[#6B6582] hidden sm:inline">
                Click any ticker to open chart
              </span>
            </div>

            {tab === 'screener' && (
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 pt-1 border-t border-[#1A1727]">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: 'ALL', label: 'All' },
                      { id: 'NEAR_52W_HIGH', label: 'Near 52W High' },
                      { id: 'VALUE_DIP', label: '15%+ Off High' },
                      { id: 'UNDER_1000', label: 'Under ₹1,000' },
                      { id: 'HIGH_VOL', label: 'Volume Leaders' },
                    ] as Array<{ id: ScreenerFilter; label: string }>
                  ).map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setScreenerPreset(preset.id)}
                      className={`px-2.5 py-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer border ${
                        screenerPreset === preset.id
                          ? 'bg-[#8B6CF6]/18 border-[#8B6CF6]/50 text-[#E4DCFF]'
                          : 'bg-[#0B0A12] border-[#231F35] text-[#8B84A3] hover:text-[#F3F2F8]'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
                {selectedSector !== 'ALL' && (
                  <button
                    type="button"
                    onClick={() => setSelectedSector('ALL')}
                    className="text-xs text-[#C4B5FD] hover:text-white cursor-pointer"
                  >
                    Sector: {selectedSector} ×
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#231F35] text-[11px] text-[#6B6582] font-medium bg-[#0D0B14]">
                  <th className="py-2.5 px-4">Company</th>
                  <th className="py-2.5 px-4 text-right">LTP (₹)</th>
                  <th className="py-2.5 px-4 text-right">Change</th>
                  <th className="py-2.5 px-4 text-right hidden md:table-cell">Day Range</th>
                  <th className="py-2.5 px-4 text-right hidden sm:table-cell">Volume</th>
                  <th className="py-2.5 px-4 text-right">Trade</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1A1727] text-xs sm:text-sm">
                {loading && rows.length === 0 ? (
                  Array.from({ length: 6 }).map((_, i) => (
                    <tr key={i} className="animate-pulse">
                      <td className="py-3 px-4">
                        <div className="h-3.5 w-28 bg-[#1E1A30] rounded" />
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="h-3.5 w-16 bg-[#1E1A30] rounded ml-auto" />
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="h-3.5 w-14 bg-[#1E1A30] rounded ml-auto" />
                      </td>
                      <td className="py-3 px-4 hidden md:table-cell" />
                      <td className="py-3 px-4 hidden sm:table-cell" />
                      <td className="py-3 px-4" />
                    </tr>
                  ))
                ) : rows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-xs text-[#766F8E]">
                      No live stocks match this screener filter.
                    </td>
                  </tr>
                ) : (
                  rows.map((stock) => {
                    const positive = stock.change >= 0;
                    return (
                      <tr
                        key={stock.symbol}
                        onClick={() => onSelectStock(stock.symbol)}
                        className="hover:bg-white/[0.025] transition-colors cursor-pointer"
                      >
                        <td className="py-2.5 px-4">
                          <div className="font-semibold text-[#F3F2F8] text-xs sm:text-sm">
                            {stock.shortSymbol}
                          </div>
                          <div className="text-[11px] text-[#766F8E] truncate max-w-[210px]">
                            {stock.sector} · {stock.name}
                          </div>
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono-num font-semibold text-[#F3F2F8]">
                          {formatINR(stock.price)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono-num">
                          <div
                            className={`inline-flex items-center justify-end gap-0.5 text-xs font-medium ${
                              positive ? 'text-[#00D09C]' : 'text-[#EB5B6F]'
                            }`}
                          >
                            {positive ? (
                              <ArrowUpRight className="w-3.5 h-3.5" />
                            ) : (
                              <ArrowDownRight className="w-3.5 h-3.5" />
                            )}
                            {positive ? '+' : ''}
                            {stock.changePercent.toFixed(2)}%
                          </div>
                          <div className="text-[11px] text-[#766F8E]">
                            {positive ? '+' : ''}
                            {stock.change.toFixed(2)}
                          </div>
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono-num text-xs text-[#8B84A3] hidden md:table-cell">
                          {formatINR(stock.dayLow, 1)} – {formatINR(stock.dayHigh, 1)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono-num text-xs text-[#8B84A3] hidden sm:table-cell">
                          {formatVolume(stock.volume)}
                        </td>
                        <td
                          className="py-2.5 px-4 text-right"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex items-center gap-1.5">
                            {onToggleWatchlistSymbol && (
                              <button
                                type="button"
                                onClick={() => onToggleWatchlistSymbol(stock.symbol)}
                                title={
                                  watchlistSet.has(stock.symbol)
                                    ? 'Remove from watchlist'
                                    : 'Add to watchlist'
                                }
                                className="p-1.5 rounded hover:bg-white/[0.06] text-[#8B84A3] hover:text-[#F3F2F8] transition-colors cursor-pointer"
                              >
                                <Star
                                  className={`w-3.5 h-3.5 ${
                                    watchlistSet.has(stock.symbol)
                                      ? 'fill-[#00D09C] text-[#00D09C]'
                                      : ''
                                  }`}
                                />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onSelectStock(stock.symbol, 'BUY')}
                              className="px-2.5 py-1 rounded bg-[#00D09C]/15 hover:bg-[#00D09C] text-[#00D09C] hover:text-[#041A13] text-xs font-semibold transition-colors cursor-pointer"
                            >
                              Buy
                            </button>
                            <button
                              type="button"
                              onClick={() => onSelectStock(stock.symbol, 'SELL')}
                              className="px-2.5 py-1 rounded bg-[#EB5B6F]/15 hover:bg-[#EB5B6F] text-[#EB5B6F] hover:text-white text-xs font-semibold transition-colors cursor-pointer"
                            >
                              Sell
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Live Indian Markets Wire */}
        <div className="xl:col-span-4 terminal-pane rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-[#231F35] bg-[#0D0B14]">
            <h2 className="text-sm font-display font-semibold text-[#F3F2F8]">
              Market News Wire
            </h2>
            <p className="text-[11px] text-[#6B6582]">Economic Times · Indian Equities</p>
          </div>

          <div className="divide-y divide-[#1A1727] max-h-[620px] overflow-y-auto px-4">
            {news.length === 0 ? (
              <div className="py-8 text-center text-xs text-[#766F8E]">
                Loading Indian market headlines...
              </div>
            ) : (
              news.map((item, idx) => (
                <a
                  key={`${item.link}-${idx}`}
                  href={item.link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block py-3 group"
                >
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-xs font-medium text-[#F3F2F8] group-hover:text-[#C4B5FD] transition-colors leading-snug">
                      {item.title}
                    </h3>
                    <ExternalLink className="w-3.5 h-3.5 text-[#6B6582] group-hover:text-[#C4B5FD] shrink-0 mt-0.5" />
                  </div>
                  {item.summary && (
                    <p className="text-[11px] text-[#8B84A3] mt-1 line-clamp-2 leading-relaxed">
                      {item.summary}
                    </p>
                  )}
                  <div className="text-[11px] text-[#6B6582] mt-1">
                    {item.source} · {item.pubDate.replace(/\s*\+0530$/, ' IST')}
                  </div>
                </a>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
