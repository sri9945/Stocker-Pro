import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Download,
  RotateCcw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import type {
  HoldingDoc,
  LeaderboardEntryDoc,
  LiveQuote,
  OrderDoc,
  OrderSide,
  OrderType,
  UserAccountDoc,
} from '../types/market';
import { INDIAN_STOCKS_DIRECTORY } from '../data/indianStocksDirectory';
import {
  formatINR,
  formatPercent,
  formatSignedINR,
  INITIAL_VIRTUAL_CAPITAL,
} from '../lib/formatters';

export type PortfolioLedgerTab = 'holdings' | 'closed' | 'risk' | 'leaderboard';

interface PortfolioViewProps {
  account: UserAccountDoc | null;
  holdings: HoldingDoc[];
  orders: OrderDoc[];
  quotesMap: Record<string, LiveQuote>;
  leaderboardEntries?: LeaderboardEntryDoc[];
  currentUid?: string;
  requestedLedgerTab?: PortfolioLedgerTab | null;
  onRequestedLedgerTabHandled?: () => void;
  isAuthenticated: boolean;
  onSignIn: () => void;
  onSelectStock: (symbol: string, side?: OrderSide, orderType?: OrderType) => void;
  onToggleBrokerage: (enabled: boolean) => Promise<void>;
  onResetAccount: () => Promise<void>;
  onNavigateHome?: () => void;
}

type LedgerTab = PortfolioLedgerTab;
type HoldingFilter = 'ALL' | 'CNC' | 'MIS' | 'GAINERS' | 'LOSERS';
type HoldingSort = 'value' | 'pnl' | 'pnlPct' | 'dayPnl' | 'name';
type ChartMode = 'equity' | 'pnlBars';
type AllocationMode = 'stock' | 'sector';

const SLICE_COLORS = [
  '#8B6CF6',
  '#00D09C',
  '#38BDF8',
  '#F59E0B',
  '#EB5B6F',
  '#2DD4BF',
  '#C084FC',
  '#FB7185',
];

const DIRECTORY_SECTOR_MAP = new Map<string, string>(
  INDIAN_STOCKS_DIRECTORY.map((item) => [item.symbol, item.sector ?? 'Other'])
);

function tickTextClass(direction?: 'up' | 'down' | 'flat'): string {
  if (direction === 'up') return 'tick-up-text';
  if (direction === 'down') return 'tick-down-text';
  return 'text-[#F3F2F8]';
}

function formatOrderDate(seconds?: number): string {
  if (!seconds) return 'Just now';
  return new Date(seconds * 1000).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function PortfolioView({
  account,
  holdings,
  orders,
  quotesMap,
  leaderboardEntries = [],
  currentUid,
  requestedLedgerTab = null,
  onRequestedLedgerTabHandled,
  isAuthenticated,
  onSignIn,
  onSelectStock,
  onToggleBrokerage,
  onResetAccount,
  onNavigateHome,
}: PortfolioViewProps) {
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [ledgerTab, setLedgerTab] = useState<LedgerTab>('holdings');
  const [holdingSearch, setHoldingSearch] = useState('');
  const [holdingFilter, setHoldingFilter] = useState<HoldingFilter>('ALL');
  const [holdingSort, setHoldingSort] = useState<HoldingSort>('value');
  const [chartMode, setChartMode] = useState<ChartMode>('equity');
  const [allocationMode, setAllocationMode] = useState<AllocationMode>('stock');
  const [hoveredSlice, setHoveredSlice] = useState<string | null>(null);

  useEffect(() => {
    if (requestedLedgerTab) {
      setLedgerTab(requestedLedgerTab);
      onRequestedLedgerTabHandled?.();
    }
  }, [requestedLedgerTab, onRequestedLedgerTabHandled]);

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

    const enrichedRaw = holdings.map((h) => {
      const q = quotesMap[h.symbol];
      const ltp = q?.price ?? h.avgPrice;
      const value = Number((ltp * h.quantity).toFixed(2));
      const pnl = Number((value - h.investedValue).toFixed(2));
      const pnlPct = h.investedValue > 0 ? (pnl / h.investedValue) * 100 : 0;
      const holdingDayPnl = q ? Number((q.change * h.quantity).toFixed(2)) : 0;
      const dayPct = q?.changePercent ?? 0;
      const activeSl = activeSlByHolding.get(`${h.symbol}_${h.productType}`) ?? null;
      const sector = q?.sector ?? DIRECTORY_SECTOR_MAP.get(h.symbol) ?? 'Equity';

      invested += h.investedValue;
      currentValue += value;
      dayPnl += holdingDayPnl;

      return {
        ...h,
        shortSymbol: h.symbol.replace(/\.(NS|BO)$/, ''),
        ltp,
        tickDirection: q?.lastTickDirection,
        value,
        pnl,
        pnlPct,
        holdingDayPnl,
        dayPct,
        activeSl,
        sector,
      };
    });

    const cash = account?.cashBalance ?? INITIAL_VIRTUAL_CAPITAL;
    const netWorth = Number((cash + currentValue).toFixed(2));
    const enriched = enrichedRaw.map((item) => ({
      ...item,
      weightPct: netWorth > 0 ? (item.value / netWorth) * 100 : 0,
      equityWeightPct: currentValue > 0 ? (item.value / currentValue) * 100 : 0,
    }));

    const unrealizedPnl = Number((currentValue - invested).toFixed(2));
    const unrealizedPct = invested > 0 ? (unrealizedPnl / invested) * 100 : 0;
    const dayPnlPct = currentValue > 0 ? (dayPnl / currentValue) * 100 : 0;
    const totalPnl = Number((netWorth - INITIAL_VIRTUAL_CAPITAL).toFixed(2));
    const totalReturnPct = ((netWorth - INITIAL_VIRTUAL_CAPITAL) / INITIAL_VIRTUAL_CAPITAL) * 100;
    const deployedPct = netWorth > 0 ? Math.min(100, (currentValue / netWorth) * 100) : 0;
    const cashPct = Math.max(0, 100 - deployedPct);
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
    let totalChargesPaid = 0;
    const closedTrades: OrderDoc[] = [];
    const equityPoints: Array<{ label: string; value: number }> = [
      { label: 'Start', value: INITIAL_VIRTUAL_CAPITAL },
    ];

    for (const ord of executed) {
      totalChargesPaid += ord.charges ?? 0;
      if (ord.side === 'SELL') {
        closedTrades.push(ord);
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

    const protectedCount = enriched.filter((h) => h.activeSl !== null).length;
    const topHolding = [...enriched].sort((a, b) => b.value - a.value)[0] ?? null;

    return {
      enriched,
      closedTrades: closedTrades.reverse(),
      invested,
      currentValue,
      dayPnl,
      dayPnlPct,
      cash,
      netWorth,
      unrealizedPnl,
      unrealizedPct,
      totalPnl,
      totalReturnPct,
      deployedPct,
      cashPct,
      winRate,
      equityPoints,
      bestTrade,
      worstTrade,
      totalChargesPaid: Number(totalChargesPaid.toFixed(2)),
      protectedCount,
      topHolding,
    };
  }, [account, holdings, orders, quotesMap]);

  const filteredHoldings = useMemo(() => {
    const q = holdingSearch.trim().toUpperCase();
    return metrics.enriched
      .filter((h) => {
        if (q && !h.shortSymbol.includes(q) && !h.name.toUpperCase().includes(q) && !h.sector.toUpperCase().includes(q)) {
          return false;
        }
        if (holdingFilter === 'CNC' && h.productType !== 'CNC') return false;
        if (holdingFilter === 'MIS' && h.productType !== 'MIS') return false;
        if (holdingFilter === 'GAINERS' && h.pnl < 0) return false;
        if (holdingFilter === 'LOSERS' && h.pnl >= 0) return false;
        return true;
      })
      .sort((a, b) => {
        switch (holdingSort) {
          case 'pnl':
            return b.pnl - a.pnl;
          case 'pnlPct':
            return b.pnlPct - a.pnlPct;
          case 'dayPnl':
            return b.holdingDayPnl - a.holdingDayPnl;
          case 'name':
            return a.shortSymbol.localeCompare(b.shortSymbol);
          case 'value':
          default:
            return b.value - a.value;
        }
      });
  }, [metrics.enriched, holdingSearch, holdingFilter, holdingSort]);

  const allocationSlices = useMemo(() => {
    let items: Array<{ label: string; value: number }> = [];
    if (allocationMode === 'stock') {
      items = [
        { label: 'Available Cash', value: metrics.cash },
        ...[...metrics.enriched]
          .sort((a, b) => b.value - a.value)
          .slice(0, 7)
          .map((h) => ({ label: h.shortSymbol, value: h.value })),
      ].filter((s) => s.value > 0);
    } else {
      const sectorMap = new Map<string, number>();
      if (metrics.cash > 0) sectorMap.set('Liquid Cash', metrics.cash);
      for (const h of metrics.enriched) {
        sectorMap.set(h.sector, (sectorMap.get(h.sector) ?? 0) + h.value);
      }
      items = Array.from(sectorMap.entries())
        .map(([label, value]) => ({ label, value }))
        .sort((a, b) => b.value - a.value);
    }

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
  }, [metrics, allocationMode]);

  const equityPath = useMemo(() => {
    const pts = metrics.equityPoints;
    const width = 560;
    const height = 152;
    const vals = pts.map((p) => p.value);
    const min = Math.min(...vals, INITIAL_VIRTUAL_CAPITAL * 0.995);
    const max = Math.max(...vals, INITIAL_VIRTUAL_CAPITAL * 1.005);
    const span = Math.max(1, max - min);

    const coords = pts.map((p, idx) => {
      const x = pts.length === 1 ? width / 2 : (idx / (pts.length - 1)) * width;
      const y = height - ((p.value - min) / span) * (height - 28) - 14;
      return { x, y, label: p.label, value: p.value };
    });

    const line = coords
      .map((c, idx) => `${idx === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`)
      .join(' ');
    const area = `${line} L${width},${height} L0,${height} Z`;
    const baselineY = height - ((INITIAL_VIRTUAL_CAPITAL - min) / span) * (height - 28) - 14;

    return { line, area, coords, baselineY, width, height };
  }, [metrics.equityPoints]);

  const handleExportCsv = () => {
    const rows: string[] = [
      'Section,Symbol,Exchange,Product,Quantity,Avg/Fill Price,LTP,Current Value,P&L,Charges',
    ];
    for (const h of metrics.enriched) {
      rows.push(
        `HOLDING,${h.shortSymbol},${h.exchange},${h.productType},${h.quantity},${h.avgPrice.toFixed(2)},${h.ltp.toFixed(2)},${h.value.toFixed(2)},${h.pnl.toFixed(2)},0`
      );
    }
    for (const ord of metrics.closedTrades) {
      rows.push(
        `CLOSED_TRADE,${ord.symbol.replace(/\.(NS|BO)$/, '')},${ord.exchange},${ord.productType},${ord.quantity},${ord.price.toFixed(2)},,${ord.totalValue.toFixed(2)},${ord.realizedPnl.toFixed(2)},${(ord.charges ?? 0).toFixed(2)}`
      );
    }
    const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `stockerpro-portfolio-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!isAuthenticated) {
    return (
      <div className="max-w-lg mx-auto my-12 px-4">
        <div className="terminal-pane rounded-lg p-8 text-center">
          <h2 className="text-xl font-display font-bold text-[#F3F2F8] mb-2">
            Activate Your ₹5,00,000 Virtual Portfolio
          </h2>
          <p className="text-xs sm:text-sm text-[#8B84A3] leading-relaxed mb-6">
            Start an Instant ₹5,00,000 Account or sign in with Google to track live NSE/BSE holdings, mark-to-market P&amp;L, stop-loss protection, and equity curve analytics.
          </p>
          <button
            type="button"
            onClick={onSignIn}
            className="px-5 py-2.5 rounded-md bg-[#00D09C] hover:bg-[#0AE0A9] text-[#041A13] text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
          >
            Start Virtual Portfolio · ₹5L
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

  const activeSliceInfo =
    allocationSlices.find((s) => s.label === hoveredSlice) ?? allocationSlices[0] ?? null;

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-5 space-y-5">
      {/* Top Valuation Hero & Account Controls */}
      <section className="terminal-pane rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="text-[11px] font-medium text-[#8B84A3]">
              Total Portfolio Net Worth · Starting Capital ₹5,00,000
            </div>
            <div className="flex flex-wrap items-baseline gap-3 mt-1">
              <h1 className="text-2xl sm:text-3xl font-mono-num font-bold text-[#F3F2F8] tracking-tight">
                {formatINR(metrics.netWorth)}
              </h1>
              <span
                className={`inline-flex items-center gap-0.5 text-xs sm:text-sm font-mono-num font-semibold ${
                  metrics.totalPnl >= 0 ? 'text-[#00D09C]' : 'text-[#EB5B6F]'
                }`}
              >
                {metrics.totalPnl >= 0 ? (
                  <ArrowUpRight className="w-4 h-4" />
                ) : (
                  <ArrowDownRight className="w-4 h-4" />
                )}
                {formatSignedINR(metrics.totalPnl)} ({formatPercent(metrics.totalReturnPct)})
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onToggleBrokerage(!(account?.brokerageEnabled ?? true))}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#171424] hover:bg-[#1E1A30] border border-[#262138] text-xs font-medium text-[#F3F2F8] transition-colors cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#8B6CF6]" />
              <span>
                Brokerage &amp; STT:{' '}
                <strong className={account?.brokerageEnabled ? 'text-[#00D09C]' : 'text-[#8B84A3]'}>
                  {account?.brokerageEnabled ? 'On' : 'Off'}
                </strong>
              </span>
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#171424] hover:bg-[#1E1A30] border border-[#262138] text-xs font-medium text-[#C8C3DA] transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[#8B84A3]" />
              Export CSV
            </button>

            {!confirmReset ? (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#EB5B6F]/10 hover:bg-[#EB5B6F]/18 border border-[#EB5B6F]/25 text-xs font-medium text-[#F59BA7] transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset
              </button>
            ) : (
              <div className="flex items-center gap-2 px-3 py-1 rounded-md bg-[#EB5B6F]/12 border border-[#EB5B6F]/35 text-xs">
                <span className="text-[#F59BA7]">Reset to ₹5L?</span>
                <button
                  type="button"
                  disabled={resetting}
                  onClick={handleConfirmReset}
                  className="px-2 py-0.5 rounded bg-[#EB5B6F] text-white font-semibold cursor-pointer"
                >
                  {resetting ? '...' : 'Confirm'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="text-[#9B95B2] hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Capital Deployment Progress Bar */}
        <div className="space-y-1.5 pt-2 border-t border-[#231F35]">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono-num">
            <span className="text-[#C8C3DA]">
              Equities Deployed:{' '}
              <strong className="text-[#F3F2F8]">{formatINR(metrics.currentValue)}</strong>{' '}
              <span className="text-[#766F8E]">({metrics.deployedPct.toFixed(1)}%)</span>
            </span>
            <span className="text-[#C8C3DA]">
              Available Cash:{' '}
              <strong className="text-[#C4B5FD]">{formatINR(metrics.cash)}</strong>{' '}
              <span className="text-[#766F8E]">({metrics.cashPct.toFixed(1)}%)</span>
            </span>
          </div>
          <div className="h-2 rounded-full bg-[#1C182D] overflow-hidden flex">
            <div
              className="h-full bg-[#00D09C] transition-all duration-300"
              style={{ width: `${metrics.deployedPct.toFixed(1)}%` }}
            />
            <div
              className="h-full bg-[#8B6CF6]/60 transition-all duration-300"
              style={{ width: `${metrics.cashPct.toFixed(1)}%` }}
            />
          </div>
        </div>
      </section>

      {/* Flush 4-Column Institutional KPI Bar */}
      <section className="terminal-pane rounded-lg grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#231F35]">
        <div className="p-4">
          <div className="text-[11px] text-[#766F8E]">Unrealized P&amp;L</div>
          <div
            className={`text-xl font-mono-num font-bold mt-1 ${
              metrics.unrealizedPnl >= 0 ? 'text-[#00D09C]' : 'text-[#EB5B6F]'
            }`}
          >
            {formatSignedINR(metrics.unrealizedPnl)}
          </div>
          <div className="text-[11px] font-mono-num text-[#766F8E] mt-1">
            Invested {formatINR(metrics.invested, 0)} · {formatPercent(metrics.unrealizedPct)}
          </div>
        </div>

        <div className="p-4">
          <div className="text-[11px] text-[#766F8E]">Day&apos;s Mark-to-Market</div>
          <div
            className={`text-xl font-mono-num font-bold mt-1 ${
              metrics.dayPnl >= 0 ? 'text-[#00D09C]' : 'text-[#EB5B6F]'
            }`}
          >
            {formatSignedINR(metrics.dayPnl)}
          </div>
          <div className="text-[11px] font-mono-num text-[#766F8E] mt-1">
            {metrics.enriched.length} active position{metrics.enriched.length === 1 ? '' : 's'} ·{' '}
            {formatPercent(metrics.dayPnlPct)} today
          </div>
        </div>

        <div className="p-4">
          <div className="text-[11px] text-[#766F8E]">Realized P&amp;L &amp; Win Rate</div>
          <div
            className={`text-xl font-mono-num font-bold mt-1 ${
              (account?.realizedPnl ?? 0) >= 0 ? 'text-[#00D09C]' : 'text-[#EB5B6F]'
            }`}
          >
            {formatSignedINR(account?.realizedPnl ?? 0)}
          </div>
          <div className="text-[11px] font-mono-num text-[#766F8E] mt-1">
            {account?.winningTrades ?? 0}/{account?.totalTrades ?? 0} wins (
            {metrics.winRate.toFixed(1)}%)
          </div>
        </div>

        <div className="p-4">
          <div className="text-[11px] text-[#766F8E]">Risk &amp; Stop-Loss Coverage</div>
          <div className="text-xl font-mono-num font-bold text-[#F3F2F8] mt-1">
            {metrics.protectedCount} / {metrics.enriched.length}
          </div>
          <div className="text-[11px] font-mono-num text-[#766F8E] mt-1">
            Charges paid {formatINR(metrics.totalChargesPaid)}
          </div>
        </div>
      </section>

      {/* Main Analytics + Holdings Ledger (8 cols) & Allocation Donut (4 cols) */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <div className="xl:col-span-8 space-y-5">
          {/* Interactive Chart Card: Equity Progression vs Position P&L Bars */}
          <div className="terminal-pane rounded-lg p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5 border-b border-[#231F35]">
              <div className="flex items-center gap-4">
                <button
                  type="button"
                  onClick={() => setChartMode('equity')}
                  className={`text-xs sm:text-sm font-display font-semibold transition-colors cursor-pointer ${
                    chartMode === 'equity'
                      ? 'text-[#F3F2F8]'
                      : 'text-[#6B6582] hover:text-[#C8C3DA]'
                  }`}
                >
                  Equity Curve
                </button>
                <button
                  type="button"
                  onClick={() => setChartMode('pnlBars')}
                  className={`text-xs sm:text-sm font-display font-semibold transition-colors cursor-pointer ${
                    chartMode === 'pnlBars'
                      ? 'text-[#F3F2F8]'
                      : 'text-[#6B6582] hover:text-[#C8C3DA]'
                  }`}
                >
                  Holdings P&amp;L Contribution
                </button>
              </div>

              <div className="flex items-center gap-4 text-[11px] font-mono-num">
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

            {chartMode === 'equity' ? (
              <div className="pt-4">
                <svg
                  viewBox={`0 0 ${equityPath.width} ${equityPath.height}`}
                  className="w-full h-36 overflow-visible"
                  preserveAspectRatio="none"
                >
                  <defs>
                    <linearGradient id="portfolio_eq_fill" x1="0" y1="0" x2="0" y2="1">
                      <stop
                        offset="0%"
                        stopColor={metrics.totalPnl >= 0 ? '#00D09C' : '#EB5B6F'}
                        stopOpacity="0.22"
                      />
                      <stop offset="100%" stopColor="#110F1A" stopOpacity="0" />
                    </linearGradient>
                  </defs>
                  <line
                    x1="0"
                    y1={equityPath.baselineY}
                    x2={equityPath.width}
                    y2={equityPath.baselineY}
                    stroke="rgba(139, 108, 246, 0.3)"
                    strokeDasharray="4 4"
                    strokeWidth="1"
                  />
                  <path d={equityPath.area} fill="url(#portfolio_eq_fill)" />
                  <path
                    d={equityPath.line}
                    fill="none"
                    stroke={metrics.totalPnl >= 0 ? '#00D09C' : '#EB5B6F'}
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  {equityPath.coords.length <= 24 &&
                    equityPath.coords.map((pt, i) => (
                      <circle
                        key={`${pt.label}-${i}`}
                        cx={pt.x}
                        cy={pt.y}
                        r={i === equityPath.coords.length - 1 ? 3.5 : 2.2}
                        fill={metrics.totalPnl >= 0 ? '#00D09C' : '#EB5B6F'}
                      />
                    ))}
                </svg>
                <div className="flex items-center justify-between text-[10px] font-mono-num text-[#6B6582] mt-2">
                  <span>Baseline ₹5,00,000</span>
                  <span>Current {formatINR(metrics.netWorth)}</span>
                </div>
              </div>
            ) : (
              <div className="pt-4 space-y-2.5">
                {metrics.enriched.length === 0 ? (
                  <div className="py-8 text-center text-xs text-[#766F8E]">
                    Buy stocks in the Terminal to compare individual position P&amp;L bars here.
                  </div>
                ) : (
                  (() => {
                    const maxAbs = Math.max(
                      1,
                      ...metrics.enriched.map((h) => Math.abs(h.pnl))
                    );
                    return [...metrics.enriched]
                      .sort((a, b) => b.pnl - a.pnl)
                      .map((h) => {
                        const pos = h.pnl >= 0;
                        const barPct = Math.max(4, (Math.abs(h.pnl) / maxAbs) * 100);
                        return (
                          <button
                            key={h.id}
                            type="button"
                            onClick={() => onSelectStock(h.symbol)}
                            className="w-full text-left group cursor-pointer"
                          >
                            <div className="flex items-center justify-between text-xs mb-1">
                              <span className="font-semibold text-[#F3F2F8] group-hover:text-[#A78BFA] transition-colors">
                                {h.shortSymbol}{' '}
                                <span className="text-[10px] font-normal text-[#6B6582]">
                                  {h.quantity} qty · {h.productType}
                                </span>
                              </span>
                              <span
                                className={`font-mono-num font-semibold ${
                                  pos ? 'text-[#00D09C]' : 'text-[#EB5B6F]'
                                }`}
                              >
                                {formatSignedINR(h.pnl)} ({formatPercent(h.pnlPct)})
                              </span>
                            </div>
                            <div className="h-2 rounded-full bg-[#1A1629] overflow-hidden">
                              <div
                                className={`h-full rounded-full ${
                                  pos ? 'bg-[#00D09C]' : 'bg-[#EB5B6F]'
                                }`}
                                style={{ width: `${barPct.toFixed(1)}%` }}
                              />
                            </div>
                          </button>
                        );
                      });
                  })()
                )}
              </div>
            )}
          </div>

          {/* Tabbed Ledger: Active Holdings | Closed Trades | Risk & Charges | Leaderboard */}
          <div className="terminal-pane rounded-lg overflow-hidden">
            <div className="px-4 border-b border-[#231F35] bg-[#0D0B14] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-5 overflow-x-auto">
                {(
                  [
                    { id: 'holdings', label: `Active Holdings (${metrics.enriched.length})` },
                    { id: 'closed', label: `Closed Trades (${metrics.closedTrades.length})` },
                    { id: 'risk', label: 'Risk & Charges' },
                    { id: 'leaderboard', label: 'Leaderboard' },
                  ] as Array<{ id: LedgerTab; label: string }>
                ).map((tab) => {
                  const active = ledgerTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setLedgerTab(tab.id)}
                      className={`relative py-3 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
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
            </div>

            {ledgerTab === 'holdings' && (
              <>
                {metrics.enriched.length > 0 && (
                  <div className="px-4 py-2.5 border-b border-[#1E1A2E] bg-[#100E19] flex flex-wrap items-center justify-between gap-2.5">
                    <div className="relative flex items-center w-full sm:w-56">
                      <Search className="w-3.5 h-3.5 text-[#6B6582] absolute left-2.5 pointer-events-none" />
                      <input
                        type="text"
                        value={holdingSearch}
                        onChange={(e) => setHoldingSearch(e.target.value)}
                        placeholder="Filter symbol or sector..."
                        className="w-full pl-8 pr-3 py-1.5 rounded bg-[#0B0A12] border border-[#262138] text-xs text-[#F3F2F8] placeholder:text-[#6B6582] focus:outline-none focus:border-[#8B6CF6]"
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {(['ALL', 'CNC', 'MIS', 'GAINERS', 'LOSERS'] as HoldingFilter[]).map((f) => (
                        <button
                          key={f}
                          type="button"
                          onClick={() => setHoldingFilter(f)}
                          className={`px-2 py-1 rounded text-[11px] font-medium cursor-pointer transition-colors ${
                            holdingFilter === f
                              ? 'bg-[#8B6CF6]/25 text-[#DDD6FE]'
                              : 'text-[#766F8E] hover:text-[#F3F2F8]'
                          }`}
                        >
                          {f === 'ALL' ? 'All' : f === 'GAINERS' ? 'Gainers' : f === 'LOSERS' ? 'Losers' : f}
                        </button>
                      ))}

                      <select
                        value={holdingSort}
                        onChange={(e) => setHoldingSort(e.target.value as HoldingSort)}
                        aria-label="Sort holdings"
                        className="ml-1 px-2 py-1 rounded bg-[#161324] border border-[#262138] text-[11px] text-[#C8C3DA] focus:outline-none focus:border-[#8B6CF6] cursor-pointer"
                      >
                        <option value="value">Sort: Value</option>
                        <option value="pnl">Sort: P&amp;L ₹</option>
                        <option value="pnlPct">Sort: Return %</option>
                        <option value="dayPnl">Sort: Day P&amp;L</option>
                        <option value="name">Sort: Symbol</option>
                      </select>
                    </div>
                  </div>
                )}

                {metrics.enriched.length === 0 ? (
                  <div className="p-10 text-center space-y-3">
                    <p className="text-xs sm:text-sm text-[#8B84A3]">
                      No open positions yet. Pick a stock from Indian Markets Home or Terminal to build your portfolio.
                    </p>
                    <div className="flex items-center justify-center gap-2.5">
                      {onNavigateHome && (
                        <button
                          type="button"
                          onClick={onNavigateHome}
                          className="px-4 py-2 rounded-md bg-[#00D09C] hover:bg-[#0AE0A9] text-[#041A13] text-xs font-semibold cursor-pointer"
                        >
                          Explore Indian Markets
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onSelectStock('HDFCBANK.NS', 'BUY')}
                        className="px-4 py-2 rounded-md bg-[#8B6CF6] hover:bg-[#7A5AF0] text-white text-xs font-semibold cursor-pointer"
                      >
                        Open Terminal
                      </button>
                    </div>
                  </div>
                ) : filteredHoldings.length === 0 ? (
                  <div className="p-8 text-center text-xs text-[#766F8E]">
                    No holdings match your current filter.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-[#231F35] text-[11px] text-[#6B6582] font-medium bg-[#0D0B14]">
                          <th className="py-2.5 px-4">Instrument</th>
                          <th className="py-2.5 px-3 text-right">Qty / Avg</th>
                          <th className="py-2.5 px-3 text-right">LTP</th>
                          <th className="py-2.5 px-3 text-right">Current / Wt</th>
                          <th className="py-2.5 px-3 text-right">Day P&amp;L</th>
                          <th className="py-2.5 px-3 text-right">Total P&amp;L</th>
                          <th className="py-2.5 px-4 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1A1727] text-xs">
                        {filteredHoldings.map((h) => {
                          const pos = h.pnl >= 0;
                          const dayPos = h.holdingDayPnl >= 0;
                          return (
                            <tr
                              key={h.id}
                              onClick={() => onSelectStock(h.symbol)}
                              className="hover:bg-white/[0.025] transition-colors cursor-pointer"
                            >
                              <td className="py-2.5 px-4">
                                <div className="font-semibold text-[#F3F2F8]">{h.shortSymbol}</div>
                                <div className="text-[11px] text-[#6B6582]">
                                  {h.sector} · {h.productType}
                                  {h.activeSl ? (
                                    <span className="ml-1.5 font-mono-num text-[#F97316]">
                                      · SL {formatINR(h.activeSl)}
                                    </span>
                                  ) : null}
                                </div>
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono-num">
                                <div className="text-[#F3F2F8] font-medium">{h.quantity}</div>
                                <div className="text-[11px] text-[#766F8E]">
                                  {formatINR(h.avgPrice)}
                                </div>
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono-num">
                                <div
                                  className={`font-semibold transition-colors duration-150 ${tickTextClass(
                                    h.tickDirection
                                  )}`}
                                >
                                  {formatINR(h.ltp)}
                                </div>
                                <div
                                  className={`text-[10px] ${
                                    h.dayPct >= 0 ? 'text-[#00D09C]' : 'text-[#EB5B6F]'
                                  }`}
                                >
                                  {h.dayPct >= 0 ? '+' : ''}
                                  {h.dayPct.toFixed(2)}%
                                </div>
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono-num">
                                <div className="text-[#F3F2F8]">{formatINR(h.value)}</div>
                                <div className="text-[10px] text-[#766F8E]">
                                  {h.weightPct.toFixed(1)}% wt
                                </div>
                              </td>
                              <td
                                className={`py-2.5 px-3 text-right font-mono-num ${
                                  dayPos ? 'text-[#00D09C]' : 'text-[#EB5B6F]'
                                }`}
                              >
                                {formatSignedINR(h.holdingDayPnl, 0)}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono-num">
                                <div className={pos ? 'text-[#00D09C]' : 'text-[#EB5B6F]'}>
                                  {formatSignedINR(h.pnl)}
                                </div>
                                <div className="text-[10px] text-[#766F8E]">
                                  {formatPercent(h.pnlPct)}
                                </div>
                              </td>
                              <td
                                className="py-2.5 px-4 text-right"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => onSelectStock(h.symbol, 'BUY', 'MARKET')}
                                    className="px-2 py-1 rounded bg-[#00D09C]/15 hover:bg-[#00D09C] text-[#00D09C] hover:text-[#041A13] text-[11px] font-semibold cursor-pointer"
                                  >
                                    Add
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onSelectStock(h.symbol, 'SELL', 'SL_M')}
                                    title="Set Stop-Loss order"
                                    className="px-2 py-1 rounded bg-[#F97316]/15 hover:bg-[#F97316] text-[#F97316] hover:text-[#041A13] text-[11px] font-semibold cursor-pointer"
                                  >
                                    SL
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onSelectStock(h.symbol, 'SELL', 'MARKET')}
                                    className="px-2 py-1 rounded bg-[#EB5B6F]/15 hover:bg-[#EB5B6F] text-[#EB5B6F] hover:text-white text-[11px] font-semibold cursor-pointer"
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
              </>
            )}

            {ledgerTab === 'closed' && (
              <div>
                {metrics.closedTrades.length === 0 ? (
                  <div className="p-10 text-center text-xs text-[#8B84A3]">
                    No closed sell trades yet. When you book profits or exit a position, realized P&amp;L and charges will appear here.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-[#231F35] text-[11px] text-[#6B6582] font-medium bg-[#0D0B14]">
                          <th className="py-2.5 px-4">Stock</th>
                          <th className="py-2.5 px-4 text-right">Qty</th>
                          <th className="py-2.5 px-4 text-right">Sell Price</th>
                          <th className="py-2.5 px-4 text-right">Charges</th>
                          <th className="py-2.5 px-4 text-right">Realized P&amp;L</th>
                          <th className="py-2.5 px-4 text-right">Time</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1A1727] text-xs font-mono-num">
                        {metrics.closedTrades.map((ord) => {
                          const pos = ord.realizedPnl >= 0;
                          return (
                            <tr
                              key={ord.id}
                              onClick={() => onSelectStock(ord.symbol)}
                              className="hover:bg-white/[0.025] cursor-pointer"
                            >
                              <td className="py-2.5 px-4 font-sans">
                                <div className="font-semibold text-[#F3F2F8]">
                                  {ord.symbol.replace(/\.(NS|BO)$/, '')}
                                </div>
                                <div className="text-[11px] text-[#6B6582]">
                                  {ord.productType} · {ord.orderType}
                                </div>
                              </td>
                              <td className="py-2.5 px-4 text-right text-[#F3F2F8]">
                                {ord.quantity}
                              </td>
                              <td className="py-2.5 px-4 text-right text-[#C8C3DA]">
                                {formatINR(ord.price)}
                              </td>
                              <td className="py-2.5 px-4 text-right text-[#766F8E]">
                                {formatINR(ord.charges ?? 0)}
                              </td>
                              <td
                                className={`py-2.5 px-4 text-right font-semibold ${
                                  pos ? 'text-[#00D09C]' : 'text-[#EB5B6F]'
                                }`}
                              >
                                {formatSignedINR(ord.realizedPnl)}
                              </td>
                              <td className="py-2.5 px-4 text-right text-[11px] text-[#766F8E] font-sans">
                                {formatOrderDate(ord.createdAt?.seconds)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {ledgerTab === 'risk' && (
              <div className="p-5 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                  <div className="p-3.5 rounded-md bg-[#0E0C17] border border-[#231F35]">
                    <div className="text-[#766F8E]">Total Brokerage &amp; STT Paid</div>
                    <div className="text-lg font-mono-num font-bold text-[#F3F2F8] mt-1">
                      {formatINR(metrics.totalChargesPaid)}
                    </div>
                    <div className="text-[11px] text-[#6B6582] mt-1">
                      Simulated NSE delivery &amp; intraday statutory charges
                    </div>
                  </div>
                  <div className="p-3.5 rounded-md bg-[#0E0C17] border border-[#231F35]">
                    <div className="text-[#766F8E]">Largest Single Exposure</div>
                    <div className="text-lg font-mono-num font-bold text-[#F3F2F8] mt-1">
                      {metrics.topHolding
                        ? `${metrics.topHolding.shortSymbol} (${metrics.topHolding.equityWeightPct.toFixed(0)}%)`
                        : 'None'}
                    </div>
                    <div className="text-[11px] text-[#6B6582] mt-1">
                      {metrics.topHolding && metrics.topHolding.equityWeightPct > 35
                        ? 'High single-stock concentration (>35%)'
                        : 'Healthy equity diversification'}
                    </div>
                  </div>
                  <div className="p-3.5 rounded-md bg-[#0E0C17] border border-[#231F35]">
                    <div className="text-[#766F8E]">Stop-Loss Protection</div>
                    <div className="text-lg font-mono-num font-bold text-[#F3F2F8] mt-1">
                      {metrics.protectedCount} of {metrics.enriched.length} Covered
                    </div>
                    <div className="text-[11px] text-[#6B6582] mt-1">
                      Pending SELL SL / SL-M orders armed
                    </div>
                  </div>
                </div>

                {metrics.enriched.some((h) => h.activeSl === null) ? (
                  <div className="p-3.5 rounded-md bg-[#161224] border border-[#342C52] space-y-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-[#F59E0B]">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      <span>Holdings Without Active Stop-Loss</span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {metrics.enriched
                        .filter((h) => h.activeSl === null)
                        .map((h) => (
                          <button
                            key={h.id}
                            type="button"
                            onClick={() => onSelectStock(h.symbol, 'SELL', 'SL_M')}
                            className="px-2.5 py-1 rounded bg-[#F97316]/15 hover:bg-[#F97316] text-[#F97316] hover:text-[#041A13] text-[11px] font-semibold cursor-pointer"
                          >
                            Arm SL · {h.shortSymbol}
                          </button>
                        ))}
                    </div>
                  </div>
                ) : metrics.enriched.length > 0 ? (
                  <div className="flex items-center gap-2 text-xs text-[#00D09C]">
                    <ShieldCheck className="w-4 h-4" />
                    <span>All open holdings currently have an active Stop-Loss order armed.</span>
                  </div>
                ) : null}
              </div>
            )}

            {ledgerTab === 'leaderboard' && (
              <div>
                {leaderboardEntries.length === 0 ? (
                  <div className="p-10 text-center text-xs text-[#8B84A3]">
                    Place your first trade to rank on the StockerPro leaderboard.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-[#231F35] text-[11px] text-[#6B6582] font-medium bg-[#0D0B14]">
                          <th className="py-2.5 px-4">Rank</th>
                          <th className="py-2.5 px-4">Trader</th>
                          <th className="py-2.5 px-4 text-right">Net Worth</th>
                          <th className="py-2.5 px-4 text-right">Return</th>
                          <th className="py-2.5 px-4 text-right">Trades</th>
                          <th className="py-2.5 px-4 text-right">Win Rate</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1A1727] text-xs font-mono-num">
                        {leaderboardEntries.map((entry, idx) => {
                          const isMe = entry.userId === currentUid;
                          const pos = entry.returnPercent >= 0;
                          return (
                            <tr
                              key={entry.id}
                              className={
                                isMe
                                  ? 'bg-[#8B6CF6]/12'
                                  : 'hover:bg-white/[0.025] transition-colors'
                              }
                            >
                              <td className="py-2.5 px-4 font-semibold text-[#C4B5FD]">#{idx + 1}</td>
                              <td className="py-2.5 px-4 font-sans">
                                <span className="font-semibold text-[#F3F2F8]">
                                  {entry.displayName}
                                </span>
                                {isMe && (
                                  <span className="ml-2 text-[11px] text-[#00D09C]">(You)</span>
                                )}
                              </td>
                              <td className="py-2.5 px-4 text-right font-semibold text-[#F3F2F8]">
                                {formatINR(entry.netWorth)}
                              </td>
                              <td
                                className={`py-2.5 px-4 text-right font-semibold ${
                                  pos ? 'text-[#00D09C]' : 'text-[#EB5B6F]'
                                }`}
                              >
                                {formatPercent(entry.returnPercent)}
                              </td>
                              <td className="py-2.5 px-4 text-right text-[#8B84A3]">
                                {entry.totalTrades}
                              </td>
                              <td className="py-2.5 px-4 text-right text-[#8B84A3]">
                                {entry.winRate.toFixed(1)}%
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Interactive Stock / Sector Allocation Donut */}
        <div className="xl:col-span-4 terminal-pane rounded-lg p-5">
          <div className="flex items-center justify-between gap-2 mb-1">
            <h2 className="text-sm font-display font-semibold text-[#F3F2F8]">
              Capital Allocation
            </h2>
            <div className="inline-flex rounded bg-[#0D0B14] border border-[#231F35] p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setAllocationMode('stock')}
                className={`px-2 py-0.5 rounded cursor-pointer ${
                  allocationMode === 'stock'
                    ? 'bg-[#8B6CF6] text-white font-medium'
                    : 'text-[#8B84A3] hover:text-white'
                }`}
              >
                Stock
              </button>
              <button
                type="button"
                onClick={() => setAllocationMode('sector')}
                className={`px-2 py-0.5 rounded cursor-pointer ${
                  allocationMode === 'sector'
                    ? 'bg-[#8B6CF6] text-white font-medium'
                    : 'text-[#8B84A3] hover:text-white'
                }`}
              >
                Sector
              </button>
            </div>
          </div>
          <p className="text-[11px] text-[#6B6582] mb-5">
            Hover any slice or row to inspect exact capital weight
          </p>

          <div className="flex flex-col items-center">
            <div className="relative w-44 h-44 flex items-center justify-center">
              <svg viewBox="0 0 180 180" className="w-44 h-44 -rotate-90">
                {allocationSlices.map((slice) => {
                  const r = 68;
                  const circumference = 2 * Math.PI * r;
                  const strokeDasharray = `${slice.fraction * circumference} ${circumference}`;
                  const strokeDashoffset = -slice.start * circumference;
                  const isHovered = hoveredSlice === slice.label;
                  return (
                    <circle
                      key={slice.label}
                      cx="90"
                      cy="90"
                      r={r}
                      fill="transparent"
                      stroke={slice.color}
                      strokeWidth={isHovered ? '24' : '19'}
                      strokeDasharray={strokeDasharray}
                      strokeDashoffset={strokeDashoffset}
                      onMouseEnter={() => setHoveredSlice(slice.label)}
                      onMouseLeave={() => setHoveredSlice(null)}
                      className="transition-all duration-150 cursor-pointer"
                    />
                  );
                })}
              </svg>
              {activeSliceInfo && (
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-6">
                  <span className="text-[10px] text-[#8B84A3] truncate max-w-[96px]">
                    {activeSliceInfo.label}
                  </span>
                  <span className="text-base font-mono-num font-bold text-[#F3F2F8]">
                    {activeSliceInfo.percent.toFixed(1)}%
                  </span>
                  <span className="text-[10px] font-mono-num text-[#766F8E]">
                    {formatINR(activeSliceInfo.value, 0)}
                  </span>
                </div>
              )}
            </div>

            <div className="w-full mt-5 space-y-2">
              {allocationSlices.map((slice) => (
                <div
                  key={slice.label}
                  onMouseEnter={() => setHoveredSlice(slice.label)}
                  onMouseLeave={() => setHoveredSlice(null)}
                  className={`flex items-center justify-between text-xs px-2 py-1 rounded transition-colors ${
                    hoveredSlice === slice.label ? 'bg-white/[0.04]' : ''
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-xs shrink-0"
                      style={{ backgroundColor: slice.color }}
                    />
                    <span className="text-[#F3F2F8] truncate">{slice.label}</span>
                  </div>
                  <div className="font-mono-num text-[#9B95B2] shrink-0">
                    {slice.percent.toFixed(1)}% · {formatINR(slice.value, 0)}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
