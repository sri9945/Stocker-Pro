import { useEffect, useMemo, useState } from 'react';
import { Bell, ExternalLink, Trash2 } from 'lucide-react';
import type {
  AlertCondition,
  LiveQuote,
  MarketDepth,
  MarketSentimentResponse,
  NewsArticle,
  PriceAlertDoc,
  StockFundamentals,
  TechnicalSummary,
} from '../types/market';
import { formatCompactINR, formatINR, formatVolume } from '../lib/formatters';
import { MarketSentiment } from './MarketSentiment';

export type DetailTabId =
  | 'overview'
  | 'fundamentals'
  | 'depth'
  | 'sentiment'
  | 'alerts'
  | 'news';

interface TerminalDetailPanelsProps {
  quote: LiveQuote | null;
  technicals: TechnicalSummary | null;
  fundamentals: StockFundamentals | null;
  fundamentalsLoading: boolean;
  depth: MarketDepth | null;
  sentiment: MarketSentimentResponse | null;
  sentimentLoading: boolean;
  onRefreshSentiment: () => void;
  requestedTab?: DetailTabId | null;
  onRequestedTabHandled?: () => void;
  news: NewsArticle[];
  alerts: PriceAlertDoc[];
  isAuthenticated: boolean;
  onSignIn: () => void;
  onCreateAlert: (condition: AlertCondition, targetPrice: number) => Promise<void>;
  onDeleteAlert: (alertId: string) => Promise<void>;
}

function RangeBar({
  label,
  low,
  high,
  current,
}: {
  label: string;
  low: number;
  high: number;
  current: number;
}) {
  const span = Math.max(0.01, high - low);
  const pct = Math.min(100, Math.max(0, ((current - low) / span) * 100));
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-xs">
        <span className="text-[#766F8E]">{label}</span>
        <span className="font-mono-num text-[11px] text-[#9B95B2]">
          {formatINR(low)} — {formatINR(high)}
        </span>
      </div>
      <div className="relative h-1 rounded-full bg-[#231F35]">
        <div
          className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full bg-[#00D09C] border-2 border-[#110F1A]"
          style={{ left: `${pct}%` }}
        />
      </div>
    </div>
  );
}

function formatRatio(val: number | null, suffix = ''): string {
  if (val === null || !Number.isFinite(val)) return '—';
  return `${val.toFixed(2)}${suffix}`;
}

function formatPctRatio(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return '—';
  return `${(val * 100).toFixed(2)}%`;
}

function formatRecommendation(key: string | null): { label: string; color: string } {
  switch ((key || '').toLowerCase()) {
    case 'strong_buy':
      return { label: 'Strong Buy', color: 'text-[#00D09C]' };
    case 'buy':
      return { label: 'Buy', color: 'text-[#00D09C]' };
    case 'hold':
      return { label: 'Hold', color: 'text-amber-300' };
    case 'underperform':
    case 'sell':
      return { label: 'Sell', color: 'text-[#EB5B6F]' };
    default:
      return { label: 'No Rating', color: 'text-[#9B95B2]' };
  }
}

export function TerminalDetailPanels({
  quote,
  technicals,
  fundamentals,
  fundamentalsLoading,
  depth,
  sentiment,
  sentimentLoading,
  onRefreshSentiment,
  requestedTab,
  onRequestedTabHandled,
  news,
  alerts,
  isAuthenticated,
  onSignIn,
  onCreateAlert,
  onDeleteAlert,
}: TerminalDetailPanelsProps) {
  const [activeTab, setActiveTab] = useState<DetailTabId>('overview');
  const [alertCondition, setAlertCondition] = useState<AlertCondition>('ABOVE');
  const [alertPriceStr, setAlertPriceStr] = useState('');
  const [creatingAlert, setCreatingAlert] = useState(false);

  useEffect(() => {
    if (requestedTab) {
      setActiveTab(requestedTab);
      onRequestedTabHandled?.();
    }
  }, [requestedTab, onRequestedTabHandled]);

  useEffect(() => {
    if (quote?.price) {
      setAlertPriceStr(
        (alertCondition === 'ABOVE' ? quote.price * 1.02 : quote.price * 0.98).toFixed(2)
      );
    }
  }, [quote?.symbol, alertCondition]);

  const effectiveDepth = useMemo<MarketDepth | null>(() => {
    if (depth && depth.bids.length > 0 && depth.asks.length > 0) {
      return depth;
    }
    if (!quote || quote.price <= 0) return null;
    const price = quote.price;
    const tick = price >= 1000 ? 0.5 : price >= 100 ? 0.1 : 0.05;
    const baseQty = Math.max(25, Math.min(4500, Math.floor((quote.volume || 50000) / 1800)));
    const topBid =
      quote.bidPrice && quote.bidPrice > 0 && quote.bidPrice <= price
        ? quote.bidPrice
        : Math.max(0.05, price - tick);
    const topAsk =
      quote.askPrice && quote.askPrice > 0 && quote.askPrice >= price
        ? quote.askPrice
        : price + tick;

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
  }, [depth, quote]);

  if (!quote && activeTab !== 'sentiment' && activeTab !== 'depth') return null;

  const bidRatio =
    effectiveDepth && effectiveDepth.totalBidQty + effectiveDepth.totalAskQty > 0
      ? (effectiveDepth.totalBidQty / (effectiveDepth.totalBidQty + effectiveDepth.totalAskQty)) * 100
      : 50;

  const maxDepthQty = effectiveDepth
    ? Math.max(
        1,
        ...effectiveDepth.bids.map((b) => b.qty),
        ...effectiveDepth.asks.map((a) => a.qty)
      )
    : 1;

  const stockAlerts = quote ? alerts.filter((a) => a.symbol === quote.symbol) : [];
  const activeStockAlertCount = stockAlerts.filter((a) => a.status === 'ACTIVE').length;

  const handleAlertSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAuthenticated) {
      onSignIn();
      return;
    }
    const target = Number(alertPriceStr);
    if (!Number.isFinite(target) || target <= 0) return;
    setCreatingAlert(true);
    try {
      await onCreateAlert(alertCondition, target);
    } finally {
      setCreatingAlert(false);
    }
  };

  const hasFundamentals = Boolean(
    fundamentals && fundamentals.available !== false &&
      (fundamentals.marketCap || fundamentals.trailingPE || fundamentals.summary)
  );
  const rec = formatRecommendation(fundamentals?.recommendationKey ?? null);
  const upsidePct =
    fundamentals?.targetMeanPrice && quote && quote.price > 0
      ? ((fundamentals.targetMeanPrice - quote.price) / quote.price) * 100
      : null;

  return (
    <div id="terminal-detail-panels" className="bg-[#110F1A]">
      {/* Groww-Style Flush Underline Tab Bar */}
      <div className="px-4 border-b border-[#231F35] flex items-center justify-between gap-4 overflow-x-auto">
        <div className="flex items-center gap-6 shrink-0">
          {(
            [
              { id: 'overview', label: 'Overview' },
              { id: 'depth', label: 'Market Depth' },
              { id: 'fundamentals', label: 'Fundamentals' },
              { id: 'sentiment', label: 'Sentiment' },
              {
                id: 'alerts',
                label: activeStockAlertCount > 0 ? `Alerts (${activeStockAlertCount})` : 'Alerts',
              },
              { id: 'news', label: 'News' },
            ] as const
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`relative py-3 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  active ? 'text-[#F3F2F8]' : 'text-[#766F8E] hover:text-[#C8C3DA]'
                }`}
              >
                {tab.label}
                {active && (
                  <span className="absolute left-0 right-0 bottom-0 h-[2px] bg-[#8B6CF6]" />
                )}
              </button>
            );
          })}
        </div>

        {quote && (
          <span className="hidden sm:inline text-[11px] text-[#6B6582] shrink-0">
            {quote.exchange} · {fundamentals?.industry || quote.sector}
          </span>
        )}
      </div>

      <div className="p-4 sm:p-5">
        {/* Tab 1: Overview & Technicals */}
        {activeTab === 'overview' && quote && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <RangeBar
                label="Today's Low / High"
                low={quote.dayLow}
                high={quote.dayHigh}
                current={quote.price}
              />
              <RangeBar
                label="52-Week Low / High"
                low={quote.fiftyTwoWeekLow}
                high={quote.fiftyTwoWeekHigh}
                current={quote.price}
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 border-t border-[#1D192B]">
              <div>
                <div className="text-[11px] text-[#766F8E]">Open</div>
                <div className="text-sm font-mono-num font-semibold text-[#F3F2F8] mt-0.5">
                  {formatINR(quote.open)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[#766F8E]">Prev. Close</div>
                <div className="text-sm font-mono-num font-semibold text-[#F3F2F8] mt-0.5">
                  {formatINR(quote.previousClose)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[#766F8E]">Volume</div>
                <div className="text-sm font-mono-num font-semibold text-[#F3F2F8] mt-0.5">
                  {formatVolume(quote.volume)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[#766F8E]">Technical Bias</div>
                <div
                  className={`text-sm font-semibold mt-0.5 ${
                    technicals?.signal === 'Bullish' || technicals?.signal === 'Oversold'
                      ? 'text-[#00D09C]'
                      : 'text-[#EB5B6F]'
                  }`}
                >
                  {technicals?.signal ?? 'Neutral'}
                </div>
              </div>
            </div>

            {technicals && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 border-t border-[#1D192B]">
                <div>
                  <div className="text-[11px] text-[#766F8E]">RSI (14)</div>
                  <div className="text-sm font-mono-num text-[#F3F2F8] mt-0.5">
                    {technicals.rsi14 !== null ? technicals.rsi14.toFixed(2) : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#766F8E]">SMA (20)</div>
                  <div className="text-sm font-mono-num text-[#C4B5FD] mt-0.5">
                    {technicals.sma20 !== null ? formatINR(technicals.sma20) : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#766F8E]">EMA (50)</div>
                  <div className="text-sm font-mono-num text-amber-300 mt-0.5">
                    {technicals.ema50 !== null ? formatINR(technicals.ema50) : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#766F8E]">Session VWAP</div>
                  <div className="text-sm font-mono-num text-[#00D09C] mt-0.5">
                    {technicals.vwap !== null ? formatINR(technicals.vwap) : '—'}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Tab 2: Live Fundamentals & Analyst Consensus */}
        {activeTab === 'fundamentals' && quote && (
          <div className="space-y-5">
            {fundamentalsLoading && !fundamentals ? (
              <div className="py-6 text-center text-xs text-[#8B84A3]">
                Loading live financial ratios and analyst consensus...
              </div>
            ) : !hasFundamentals || !fundamentals ? (
              <div className="py-6 text-center text-xs text-[#8B84A3]">
                Detailed financial ratios are unavailable for this instrument.
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                  <div>
                    <div className="text-[11px] text-[#766F8E]">Market Cap</div>
                    <div className="text-sm font-mono-num font-semibold text-[#F3F2F8] mt-0.5">
                      {fundamentals.marketCap ? formatCompactINR(fundamentals.marketCap) : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[#766F8E]">P/E Ratio (TTM)</div>
                    <div className="text-sm font-mono-num font-semibold text-[#F3F2F8] mt-0.5">
                      {formatRatio(fundamentals.trailingPE)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[#766F8E]">P/B Ratio</div>
                    <div className="text-sm font-mono-num font-semibold text-[#F3F2F8] mt-0.5">
                      {formatRatio(fundamentals.priceToBook)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[#766F8E]">ROE</div>
                    <div className="text-sm font-mono-num font-semibold text-[#00D09C] mt-0.5">
                      {formatPctRatio(fundamentals.roe)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[#766F8E]">EPS (TTM)</div>
                    <div className="text-sm font-mono-num text-[#F3F2F8] mt-0.5">
                      {fundamentals.trailingEps !== null
                        ? formatINR(fundamentals.trailingEps)
                        : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[#766F8E]">Dividend Yield</div>
                    <div className="text-sm font-mono-num text-[#F3F2F8] mt-0.5">
                      {formatPctRatio(fundamentals.dividendYield)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[#766F8E]">Debt / Equity</div>
                    <div className="text-sm font-mono-num text-[#F3F2F8] mt-0.5">
                      {formatRatio(fundamentals.debtToEquity, '%')}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[#766F8E]">Profit Margin</div>
                    <div className="text-sm font-mono-num text-[#F3F2F8] mt-0.5">
                      {formatPctRatio(fundamentals.profitMargins)}
                    </div>
                  </div>
                </div>

                {(fundamentals.targetMeanPrice || fundamentals.recommendationKey) && (
                  <div className="pt-4 border-t border-[#1D192B] grid grid-cols-1 md:grid-cols-2 gap-5 items-center">
                    <div>
                      <div className="text-[11px] text-[#766F8E]">
                        Analyst Consensus
                        {fundamentals.numberOfAnalystOpinions
                          ? ` (${fundamentals.numberOfAnalystOpinions} analysts)`
                          : ''}
                      </div>
                      <div className="flex items-baseline gap-3 mt-1">
                        <span className={`text-base font-display font-bold ${rec.color}`}>
                          {rec.label}
                        </span>
                        {fundamentals.targetMeanPrice && (
                          <span className="text-xs font-mono-num text-[#9B95B2]">
                            Target {formatINR(fundamentals.targetMeanPrice)}
                            {upsidePct !== null && (
                              <span
                                className={`ml-1.5 ${
                                  upsidePct >= 0 ? 'text-[#00D09C]' : 'text-[#EB5B6F]'
                                }`}
                              >
                                ({upsidePct >= 0 ? '+' : ''}
                                {upsidePct.toFixed(1)}%)
                              </span>
                            )}
                          </span>
                        )}
                      </div>
                    </div>

                    {fundamentals.targetLowPrice && fundamentals.targetHighPrice && (
                      <RangeBar
                        label="Analyst Target Range"
                        low={fundamentals.targetLowPrice}
                        high={fundamentals.targetHighPrice}
                        current={quote.price}
                      />
                    )}
                  </div>
                )}

                {fundamentals.summary && (
                  <div className="pt-4 border-t border-[#1D192B]">
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-xs font-medium text-[#F3F2F8]">Company Profile</span>
                      {fundamentals.website && (
                        <a
                          href={fundamentals.website}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] text-[#C4B5FD] hover:text-white"
                        >
                          Website
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                    <p className="text-xs text-[#9B95B2] leading-relaxed">
                      {fundamentals.summary}
                    </p>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* Tab 2: 5-Level Market Depth Ladder */}
        {activeTab === 'depth' && (
          effectiveDepth && quote ? (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs font-mono-num">
                  <span className="text-[#00D09C]">
                    Bids {bidRatio.toFixed(1)}% · {effectiveDepth.totalBidQty.toLocaleString('en-IN')}
                  </span>
                  <span className="text-[#EB5B6F]">
                    Asks {(100 - bidRatio).toFixed(1)}% · {effectiveDepth.totalAskQty.toLocaleString('en-IN')}
                  </span>
                </div>
                <div className="h-1.5 rounded-full overflow-hidden flex bg-[#1C182B]">
                  <div className="bg-[#00D09C]" style={{ width: `${bidRatio}%` }} />
                  <div className="bg-[#EB5B6F]" style={{ width: `${100 - bidRatio}%` }} />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 font-mono-num text-xs">
                <div>
                  <div className="grid grid-cols-3 text-[11px] text-[#6B6582] pb-2 border-b border-[#231F35]">
                    <span>Bid</span>
                    <span className="text-center">Orders</span>
                    <span className="text-right">Qty</span>
                  </div>
                  <div className="divide-y divide-[#1A1727]">
                    {effectiveDepth.bids.map((b, i) => {
                      const widthPct = Math.round((b.qty / maxDepthQty) * 100);
                      return (
                        <div key={i} className="relative grid grid-cols-3 py-1.5 px-1 text-[#00D09C]">
                          <div
                            className="absolute inset-y-0 right-0 bg-[#00D09C]/[0.07] pointer-events-none"
                            style={{ width: `${widthPct}%` }}
                          />
                          <span className="relative">{formatINR(b.price)}</span>
                          <span className="relative text-center text-[#8B84A3]">{b.orders}</span>
                          <span className="relative text-right">{b.qty.toLocaleString('en-IN')}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <div className="grid grid-cols-3 text-[11px] text-[#6B6582] pb-2 border-b border-[#231F35]">
                    <span>Ask</span>
                    <span className="text-center">Orders</span>
                    <span className="text-right">Qty</span>
                  </div>
                  <div className="divide-y divide-[#1A1727]">
                    {effectiveDepth.asks.map((a, i) => {
                      const widthPct = Math.round((a.qty / maxDepthQty) * 100);
                      return (
                        <div key={i} className="relative grid grid-cols-3 py-1.5 px-1 text-[#EB5B6F]">
                          <div
                            className="absolute inset-y-0 left-0 bg-[#EB5B6F]/[0.07] pointer-events-none"
                            style={{ width: `${widthPct}%` }}
                          />
                          <span className="relative">{formatINR(a.price)}</span>
                          <span className="relative text-center text-[#8B84A3]">{a.orders}</span>
                          <span className="relative text-right">{a.qty.toLocaleString('en-IN')}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              <p className="text-[11px] text-[#6B6582]">
                Simulated 5-level order book anchored around live {quote.exchange} LTP ({formatINR(quote.price)}) and volume.
              </p>
            </div>
          ) : (
            <div className="py-8 text-center text-xs text-[#8B84A3]">
              Loading live 5-level NSE/BSE Market Depth...
            </div>
          )
        )}

        {/* Tab 4: Live India Market Sentiment (Fear & Greed Index) */}
        {activeTab === 'sentiment' && (
          <MarketSentiment
            sentiment={sentiment}
            loading={sentimentLoading}
            onRefresh={onRefreshSentiment}
          />
        )}

        {/* Tab 5: Live Price Alerts */}
        {activeTab === 'alerts' && quote && (
          <div className="space-y-4">
            <form onSubmit={handleAlertSubmit} className="flex flex-wrap items-end gap-3">
              <div>
                <label className="block text-[11px] text-[#766F8E] mb-1">Condition</label>
                <div className="flex items-center border border-[#231F35] rounded-md overflow-hidden bg-[#0B0A12]">
                  <button
                    type="button"
                    onClick={() => setAlertCondition('ABOVE')}
                    className={`px-3 py-1.5 text-xs font-medium cursor-pointer ${
                      alertCondition === 'ABOVE'
                        ? 'bg-[#00D09C] text-[#041A13] font-semibold'
                        : 'text-[#8B84A3]'
                    }`}
                  >
                    Above
                  </button>
                  <button
                    type="button"
                    onClick={() => setAlertCondition('BELOW')}
                    className={`px-3 py-1.5 text-xs font-medium cursor-pointer ${
                      alertCondition === 'BELOW'
                        ? 'bg-[#EB5B6F] text-white font-semibold'
                        : 'text-[#8B84A3]'
                    }`}
                  >
                    Below
                  </button>
                </div>
              </div>

              <div className="flex-1 min-w-[140px]">
                <label htmlFor="alert-price" className="block text-[11px] text-[#766F8E] mb-1">
                  Target Price (₹)
                </label>
                <input
                  id="alert-price"
                  type="number"
                  step="0.05"
                  min="0.05"
                  value={alertPriceStr}
                  onChange={(e) => setAlertPriceStr(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-md bg-[#0B0A12] border border-[#262138] text-xs font-mono-num text-[#F3F2F8] focus:outline-none focus:border-[#8B6CF6]"
                />
              </div>

              <button
                type="submit"
                disabled={creatingAlert}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#8B6CF6] hover:bg-[#7A5AF0] text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <Bell className="w-3.5 h-3.5" />
                {!isAuthenticated ? 'Sign in' : creatingAlert ? 'Saving...' : 'Set Alert'}
              </button>
            </form>

            <div className="divide-y divide-[#1D192B] border-t border-[#1D192B]">
              {stockAlerts.length === 0 ? (
                <div className="py-5 text-xs text-[#766F8E]">
                  No price alerts set for {quote.shortSymbol}. Active alerts draw directly on the chart.
                </div>
              ) : (
                stockAlerts.map((al) => (
                  <div
                    key={al.id}
                    className="py-2.5 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="flex items-center gap-2 font-mono-num">
                      <span
                        className={
                          al.condition === 'ABOVE' ? 'text-[#00D09C]' : 'text-[#EB5B6F]'
                        }
                      >
                        {al.condition === 'ABOVE' ? '▲ Above' : '▼ Below'}
                      </span>
                      <span className="text-[#F3F2F8] font-semibold">
                        {formatINR(al.targetPrice)}
                      </span>
                      <span className="text-[#6B6582]">·</span>
                      <span
                        className={
                          al.status === 'ACTIVE'
                            ? 'text-amber-300'
                            : al.status === 'TRIGGERED'
                            ? 'text-[#00D09C]'
                            : 'text-[#766F8E]'
                        }
                      >
                        {al.status}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeleteAlert(al.id)}
                      className="p-1.5 rounded text-[#766F8E] hover:text-[#EB5B6F] hover:bg-white/[0.04] cursor-pointer"
                      title="Delete alert"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* Tab 5: Live Indian Equity News */}
        {activeTab === 'news' && (
          <div className="divide-y divide-[#1D192B] max-h-80 overflow-y-auto">
            {news.length === 0 ? (
              <div className="py-6 text-center text-xs text-[#766F8E]">
                Loading Economic Times Markets headlines...
              </div>
            ) : (
              news.slice(0, 8).map((item, idx) => (
                <a
                  key={`${item.link}-${idx}`}
                  href={item.link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-start justify-between gap-3 py-3 group"
                >
                  <div className="min-w-0">
                    <div className="text-xs sm:text-sm font-medium text-[#F3F2F8] group-hover:text-[#C4B5FD] transition-colors leading-snug">
                      {item.title}
                    </div>
                    <div className="text-[11px] text-[#6B6582] mt-1">
                      {item.source} · {item.pubDate.replace(/\s*\+0530$/, ' IST')}
                    </div>
                  </div>
                  <ExternalLink className="w-3.5 h-3.5 text-[#6B6582] group-hover:text-[#C4B5FD] shrink-0 mt-0.5" />
                </a>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}
