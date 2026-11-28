import { useMemo, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, RotateCcw, SlidersHorizontal } from 'lucide-react';
import type {
  HoldingDoc,
  LiveQuote,
  OrderDoc,
  OrderSide,
  OrderType,
  UserAccountDoc,
} from '../types/market';
import {
  formatINR,
  formatPercent,
  formatSignedINR,
  INITIAL_VIRTUAL_CAPITAL,
} from '../lib/formatters';

interface PortfolioViewProps {
  account: UserAccountDoc | null;
  holdings: HoldingDoc[];
  orders: OrderDoc[];
  quotesMap: Record<string, LiveQuote>;
  isAuthenticated: boolean;
  onSignIn: () => void;
  onSelectStock: (symbol: string, side?: OrderSide, orderType?: OrderType) => void;
  onToggleBrokerage: (enabled: boolean) => Promise<void>;
  onResetAccount: () => Promise<void>;
}

const SLICE_COLORS = [
  '#8B6CF6',
  '#00D09C',
  '#A78BFA',
  '#38BDF8',
  '#F59E0B',
  '#EB5B6F',
  '#2DD4BF',
];

export function PortfolioView({
  account,
  holdings,
  orders,
  quotesMap,
  isAuthenticated,
  onSignIn,
  onSelectStock,
  onToggleBrokerage,
  onResetAccount,
}: PortfolioViewProps) {
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetting, setResetting] = useState(false);

  const metrics = useMemo(() => {
    let invested = 0;
    let currentValue = 0;
    let dayPnl = 0;

    const activeSlByHolding = new Map<string, number>();
    for (const ord of orders) {
      if (
        ord.status === 'PENDING' &&
        ord.side === 'SELL' &&
        (ord.orderType === 'SL' || ord.orderType === 'SL_M') &&
        ord.triggerPrice > 0
      ) {
        const key = `${ord.symbol}_${ord.productType}`;
        const prev = activeSlByHolding.get(key) ?? 0;
        if (ord.triggerPrice > prev) {
          activeSlByHolding.set(key, ord.triggerPrice);
        }
      }
    }

    const enriched = holdings.map((h) => {
      const q = quotesMap[h.symbol];
      const ltp = q?.price ?? h.avgPrice;
      const value = Number((ltp * h.quantity).toFixed(2));
      const pnl = Number((value - h.investedValue).toFixed(2));
      const pnlPct = h.investedValue > 0 ? (pnl / h.investedValue) * 100 : 0;
      const holdingDayPnl = q ? Number((q.change * h.quantity).toFixed(2)) : 0;
      const activeSl = activeSlByHolding.get(`${h.symbol}_${h.productType}`) ?? null;

      invested += h.investedValue;
      currentValue += value;
      dayPnl += holdingDayPnl;

      return { ...h, ltp, value, pnl, pnlPct, holdingDayPnl, activeSl };
    });

    const cash = account?.cashBalance ?? INITIAL_VIRTUAL_CAPITAL;
    const netWorth = Number((cash + currentValue).toFixed(2));
    const unrealizedPnl = Number((currentValue - invested).toFixed(2));
    const totalPnl = Number((netWorth - INITIAL_VIRTUAL_CAPITAL).toFixed(2));
    const totalReturnPct = ((netWorth - INITIAL_VIRTUAL_CAPITAL) / INITIAL_VIRTUAL_CAPITAL) * 100;
    const winRate =
      account && account.totalTrades > 0
        ? (account.winningTrades / account.totalTrades) * 100
        : 0;

    const executed = [...orders]
      .filter((o) => o.status === 'EXECUTED')
      .sort((a, b) => (a.createdAt?.seconds ?? 0) - (b.createdAt?.seconds ?? 0));

    let runningEquity = INITIAL_VIRTUAL_CAPITAL;
    let bestTrade: { symbol: string; pnl: number } | null = null;
    let worstTrade: { symbol: string; pnl: number } | null = null;
    const equityPoints: Array<{ label: string; value: number }> = [
      { label: 'Start', value: INITIAL_VIRTUAL_CAPITAL },
    ];

    for (const ord of executed) {
      if (ord.side === 'SELL') {
        runningEquity = Number((runningEquity + ord.realizedPnl).toFixed(2));
        const short = ord.symbol.replace(/\.(NS|BO)$/, '');
        if (!bestTrade || ord.realizedPnl > bestTrade.pnl) {
          bestTrade = { symbol: short, pnl: ord.realizedPnl };
        }
        if (!worstTrade || ord.realizedPnl < worstTrade.pnl) {
          worstTrade = { symbol: short, pnl: ord.realizedPnl };
        }
        equityPoints.push({ label: short, value: runningEquity });
      }
    }
    equityPoints.push({ label: 'Now', value: netWorth });

    return {
      enriched,
      invested,
      currentValue,
      dayPnl,
      cash,
      netWorth,
      unrealizedPnl,
      totalPnl,
      totalReturnPct,
      winRate,
      equityPoints,
      bestTrade,
      worstTrade,
    };
  }, [account, holdings, orders, quotesMap]);

  const allocationSlices = useMemo(() => {
    const items = [
      { label: 'Available Cash', value: metrics.cash },
      ...[...metrics.enriched]
        .sort((a, b) => b.value - a.value)
        .slice(0, 6)
        .map((h) => ({ label: h.symbol.replace(/\.(NS|BO)$/, ''), value: h.value })),
    ].filter((s) => s.value > 0);

    const total = items.reduce((acc, s) => acc + s.value, 0) || 1;
    let cumulative = 0;
    return items.map((item, idx) => {
      const fraction = item.value / total;
      const start = cumulative;
      cumulative += fraction;
      return {
        ...item,
        percent: fraction * 100,
        start,
        fraction,
        color: SLICE_COLORS[idx % SLICE_COLORS.length],
      };
    });
  }, [metrics]);

  const equityPath = useMemo(() => {
    const pts = metrics.equityPoints;
    const width = 560;
    const height = 136;
    const vals = pts.map((p) => p.value);
    const min = Math.min(...vals, INITIAL_VIRTUAL_CAPITAL * 0.995);
    const max = Math.max(...vals, INITIAL_VIRTUAL_CAPITAL * 1.005);
    const span = Math.max(1, max - min);

    const coords = pts.map((p, idx) => {
      const x = pts.length === 1 ? width / 2 : (idx / (pts.length - 1)) * width;
      const y = height - ((p.value - min) / span) * (height - 24) - 12;
      return { x, y };
    });

    const line = coords
      .map((c, idx) => `${idx === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`)
      .join(' ');
    const area = `${line} L${width},${height} L0,${height} Z`;
    const baselineY = height - ((INITIAL_VIRTUAL_CAPITAL - min) / span) * (height - 24) - 12;

    return { line, area, baselineY, width, height };
  }, [metrics.equityPoints]);

  if (!isAuthenticated) {
    return (
      <div className="max-w-lg mx-auto my-12 px-4">
        <div className="terminal-pane rounded-lg p-8 text-center">
          <h2 className="text-xl font-display font-bold text-[#F3F2F8] mb-2">
            Activate Your ₹5,00,000 Virtual Portfolio
          </h2>
          <p className="text-xs sm:text-sm text-[#8B84A3] leading-relaxed mb-6">
            Sign in with Google to track live NSE/BSE holdings, mark-to-market P&L, equity curve analytics, and Firestore-synced positions.
          </p>
          <button
            type="button"
            onClick={onSignIn}
            className="px-5 py-2.5 rounded-md bg-[#00D09C] hover:bg-[#0AE0A9] text-[#041A13] text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
          >
            Sign in with Google
          </button>
        </div>
      </div>
    );
  }

  const handleConfirmReset = async () => {
    setResetting(true);
    try {
      await onResetAccount();
      setConfirmReset(false);
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Header + Controls */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-display font-bold text-[#F3F2F8] tracking-tight">
            Portfolio & Analytics
          </h1>
          <p className="text-xs sm:text-sm text-[#8B84A3] mt-0.5">
            Live mark-to-market NSE/BSE holdings · Starting capital ₹5,00,000
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => onToggleBrokerage(!(account?.brokerageEnabled ?? true))}
            className="inline-flex items-center gap-2 px-3 py-2 rounded-md bg-[#171424] hover:bg-[#1E1A30] border border-[#262138] text-xs font-medium text-[#F3F2F8] transition-colors cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#8B6CF6]" />
            <span>
              Brokerage & STT:{' '}
              <strong className={account?.brokerageEnabled ? 'text-[#00D09C]' : 'text-[#8B84A3]'}>
                {account?.brokerageEnabled ? 'On' : 'Off'}
              </strong>
            </span>
          </button>

          {!confirmReset ? (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md bg-[#EB5B6F]/10 hover:bg-[#EB5B6F]/18 border border-[#EB5B6F]/25 text-xs font-medium text-[#F59BA7] transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Account
            </button>
          ) : (
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-md bg-[#EB5B6F]/12 border border-[#EB5B6F]/35 text-xs">
              <span className="text-[#F59BA7]">Reset to ₹5,00,000?</span>
              <button
                type="button"
                disabled={resetting}
                onClick={handleConfirmReset}
                className="px-2.5 py-1 rounded bg-[#EB5B6F] text-white font-semibold cursor-pointer"
              >
                {resetting ? 'Resetting...' : 'Confirm'}
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="px-1.5 py-1 text-[#9B95B2] hover:text-white cursor-pointer"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Unified Groww-Style 4-Column Summary Bar */}
      <div className="terminal-pane rounded-lg grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#231F35]">
        <div className="p-4 sm:p-5">
          <div className="text-[11px] text-[#766F8E]">Total Net Worth</div>
          <div className="text-xl sm:text-2xl font-mono-num font-bold text-[#F3F2F8] mt-1">
            {formatINR(metrics.netWorth)}
          </div>
          <div
            className={`text-xs font-mono-num mt-1 flex items-center gap-1 ${
              metrics.totalPnl >= 0 ? 'text-[#00D09C]' : 'text-[#EB5B6F]'
            }`}
          >
            {metrics.totalPnl >= 0 ? (
              <ArrowUpRight className="w-3.5 h-3.5" />
            ) : (
              <ArrowDownRight className="w-3.5 h-3.5" />
            )}
            <span>{formatSignedINR(metrics.totalPnl)}</span>
            <span>({formatPercent(metrics.totalReturnPct)})</span>
          </div>
        </div>

        <div className="p-4 sm:p-5">
          <div className="text-[11px] text-[#766F8E]">Available Cash</div>
          <div className="text-xl sm:text-2xl font-mono-num font-bold text-[#C4B5FD] mt-1">
            {formatINR(metrics.cash)}
          </div>
          <div className="text-[11px] text-[#6B6582] mt-1">
            Buying power for NSE/BSE orders
          </div>
        </div>

        <div className="p-4 sm:p-5">
          <div className="text-[11px] text-[#766F8E]">Current Holdings</div>
          <div className="text-xl sm:text-2xl font-mono-num font-bold text-[#F3F2F8] mt-1">
            {formatINR(metrics.currentValue)}
          </div>
          <div className="text-[11px] font-mono-num text-[#6B6582] mt-1">
            Invested {formatINR(metrics.invested)}
          </div>
        </div>

        <div className="p-4 sm:p-5">
          <div className="text-[11px] text-[#766F8E]">Unrealized / Realized P&L</div>
          <div
            className={`text-xl sm:text-2xl font-mono-num font-bold mt-1 ${
              metrics.unrealizedPnl >= 0 ? 'text-[#00D09C]' : 'text-[#EB5B6F]'
            }`}
          >
            {formatSignedINR(metrics.unrealizedPnl)}
          </div>
          <div className="text-[11px] font-mono-num text-[#8B84A3] mt-1">
            Realized {formatSignedINR(account?.realizedPnl ?? 0)} · Day {formatSignedINR(metrics.dayPnl)}
          </div>
        </div>
      </div>

      {/* Equity Curve + Holdings + Capital Allocation */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <div className="xl:col-span-8 space-y-5">
          <div className="terminal-pane rounded-lg p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3.5 border-b border-[#231F35]">
              <div>
                <h2 className="text-sm font-display font-semibold text-[#F3F2F8]">
                  Equity Progression Curve
                </h2>
                <p className="text-[11px] text-[#6B6582]">
                  Closed P&L and live mark-to-market trajectory from ₹5,00,000 baseline
                </p>
              </div>
              <div className="flex items-center gap-4 text-xs font-mono-num">
                {metrics.bestTrade && (
                  <span className="text-[#8B84A3]">
                    Best{' '}
                    <strong className="text-[#00D09C]">
                      {metrics.bestTrade.symbol} {formatSignedINR(metrics.bestTrade.pnl, 0)}
                    </strong>
                  </span>
                )}
                {metrics.worstTrade && (
                  <span className="text-[#8B84A3]">
                    Worst{' '}
                    <strong className="text-[#EB5B6F]">
                      {metrics.worstTrade.symbol} {formatSignedINR(metrics.worstTrade.pnl, 0)}
                    </strong>
                  </span>
                )}
              </div>
            </div>

            <div className="pt-4">
              <svg
                viewBox={`0 0 ${equityPath.width} ${equityPath.height}`}
                className="w-full h-32 overflow-visible"
                preserveAspectRatio="none"
              >
                <defs>
                  <linearGradient id="eq_fill" x1="0" y1="0" x2="0" y2="1">
                    <stop
                      offset="0%"
                      stopColor={metrics.totalPnl >= 0 ? '#00D09C' : '#EB5B6F'}
                      stopOpacity="0.2"
                    />
                    <stop offset="100%" stopColor="#110F1A" stopOpacity="0" />
                  </linearGradient>
                </defs>
                <line
                  x1="0"
                  y1={equityPath.baselineY}
                  x2={equityPath.width}
                  y2={equityPath.baselineY}
                  stroke="rgba(139, 108, 246, 0.25)"
                  strokeDasharray="4 4"
                  strokeWidth="1"
                />
                <path d={equityPath.area} fill="url(#eq_fill)" />
                <path
                  d={equityPath.line}
                  fill="none"
                  stroke={metrics.totalPnl >= 0 ? '#00D09C' : '#EB5B6F'}
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
          </div>

          <div className="terminal-pane rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-[#231F35] flex items-center justify-between bg-[#0D0B14]">
              <h2 className="text-sm font-display font-semibold text-[#F3F2F8]">
                Active Holdings ({metrics.enriched.length})
              </h2>
              <span className="text-[11px] font-mono-num text-[#766F8E]">
                Trades {account?.totalTrades ?? 0} · Win Rate {metrics.winRate.toFixed(1)}%
              </span>
            </div>

            {metrics.enriched.length === 0 ? (
              <div className="p-10 text-center">
                <p className="text-xs sm:text-sm text-[#8B84A3] mb-4">
                  No open positions yet. Execute your first virtual trade from the Terminal.
                </p>
                <button
                  type="button"
                  onClick={() => onSelectStock('RELIANCE.NS', 'BUY')}
                  className="px-4 py-2 rounded-md bg-[#8B6CF6] hover:bg-[#7A5AF0] text-white text-xs font-semibold transition-colors cursor-pointer"
                >
                  Open Terminal
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#231F35] text-[11px] text-[#6B6582] font-medium bg-[#0D0B14]">
                      <th className="py-2.5 px-4">Stock</th>
                      <th className="py-2.5 px-4 text-right">Qty</th>
                      <th className="py-2.5 px-4 text-right">Avg</th>
                      <th className="py-2.5 px-4 text-right">LTP</th>
                      <th className="py-2.5 px-4 text-right">Current</th>
                      <th className="py-2.5 px-4 text-right">P&L</th>
                      <th className="py-2.5 px-4 text-right">Trade</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1A1727] text-xs sm:text-sm">
                    {metrics.enriched.map((h) => {
                      const pos = h.pnl >= 0;
                      return (
                        <tr
                          key={h.id}
                          onClick={() => onSelectStock(h.symbol)}
                          className="hover:bg-white/[0.025] transition-colors cursor-pointer"
                        >
                          <td className="py-2.5 px-4">
                            <div className="font-semibold text-[#F3F2F8]">
                              {h.symbol.replace(/\.(NS|BO)$/, '')}
                            </div>
                            <div className="text-[11px] text-[#6B6582]">
                              {h.exchange} · {h.productType}
                              {h.activeSl ? (
                                <span className="ml-1.5 font-mono-num text-[#F97316]">
                                  · SL {formatINR(h.activeSl)}
                                </span>
                              ) : null}
                            </div>
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono-num text-[#F3F2F8]">
                            {h.quantity}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono-num text-[#8B84A3]">
                            {formatINR(h.avgPrice)}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono-num text-[#F3F2F8]">
                            {formatINR(h.ltp)}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono-num text-[#F3F2F8]">
                            {formatINR(h.value)}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono-num">
                            <div className={pos ? 'text-[#00D09C]' : 'text-[#EB5B6F]'}>
                              {formatSignedINR(h.pnl)}
                            </div>
                            <div className="text-[11px] text-[#766F8E]">
                              {formatPercent(h.pnlPct)}
                            </div>
                          </td>
                          <td
                            className="py-2.5 px-4 text-right"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => onSelectStock(h.symbol, 'BUY', 'MARKET')}
                                className="px-2.5 py-1 rounded bg-[#00D09C]/15 hover:bg-[#00D09C] text-[#00D09C] hover:text-[#041A13] text-xs font-semibold cursor-pointer"
                              >
                                Add
                              </button>
                              <button
                                type="button"
                                onClick={() => onSelectStock(h.symbol, 'SELL', 'SL_M')}
                                title="Set Stop-Loss order for this holding"
                                className="px-2.5 py-1 rounded bg-[#F97316]/15 hover:bg-[#F97316] text-[#F97316] hover:text-[#041A13] text-xs font-semibold cursor-pointer"
                              >
                                SL
                              </button>
                              <button
                                type="button"
                                onClick={() => onSelectStock(h.symbol, 'SELL', 'MARKET')}
                                className="px-2.5 py-1 rounded bg-[#EB5B6F]/15 hover:bg-[#EB5B6F] text-[#EB5B6F] hover:text-white text-xs font-semibold cursor-pointer"
                              >
                                Exit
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
        </div>

        {/* Capital Allocation Donut */}
        <div className="xl:col-span-4 terminal-pane rounded-lg p-5">
          <h2 className="text-sm font-display font-semibold text-[#F3F2F8] mb-0.5">
            Capital Allocation
          </h2>
          <p className="text-[11px] text-[#6B6582] mb-5">
            Cash vs. open Indian equity exposure
          </p>

          <div className="flex flex-col items-center">
            <svg viewBox="0 0 180 180" className="w-40 h-40 -rotate-90">
              {allocationSlices.map((slice) => {
                const r = 68;
                const circumference = 2 * Math.PI * r;
                const strokeDasharray = `${slice.fraction * circumference} ${circumference}`;
                const strokeDashoffset = -slice.start * circumference;
                return (
                  <circle
                    key={slice.label}
                    cx="90"
                    cy="90"
                    r={r}
                    fill="transparent"
                    stroke={slice.color}
                    strokeWidth="20"
                    strokeDasharray={strokeDasharray}
                    strokeDashoffset={strokeDashoffset}
                  />
                );
              })}
            </svg>

            <div className="w-full mt-5 space-y-2">
              {allocationSlices.map((slice) => (
                <div
                  key={slice.label}
                  className="flex items-center justify-between text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2 h-2 rounded-xs shrink-0"
                      style={{ backgroundColor: slice.color }}
                    />
                    <span className="text-[#F3F2F8] truncate">{slice.label}</span>
                  </div>
                  <div className="font-mono-num text-[#8B84A3] shrink-0">
                    {slice.percent.toFixed(1)}% · {formatINR(slice.value, 0)}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
