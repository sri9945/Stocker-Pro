import { useMemo, useState } from 'react';
import { Check, Download, Pencil, Trophy, X, XCircle } from 'lucide-react';
import type { LeaderboardEntryDoc, OrderDoc, OrderStatus } from '../types/market';
import {
  formatINR,
  formatPercent,
  formatRelativeTime,
  formatSignedINR,
} from '../lib/formatters';

interface OrdersViewProps {
  orders: OrderDoc[];
  isAuthenticated: boolean;
  onSignIn: () => void;
  onCancelOrder: (orderId: string) => Promise<void>;
  onModifyOrder: (
    order: OrderDoc,
    updates: {
      quantity: number;
      price: number;
      triggerPrice: number;
      stopLossPrice?: number;
      note: string;
    }
  ) => Promise<void>;
  onSelectStock: (symbol: string) => void;
}

export function OrdersView({
  orders,
  isAuthenticated,
  onSignIn,
  onCancelOrder,
  onModifyOrder,
  onSelectStock,
}: OrdersViewProps) {
  const [filter, setFilter] = useState<'ALL' | OrderStatus>('ALL');
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [editingOrder, setEditingOrder] = useState<OrderDoc | null>(null);
  const [editQty, setEditQty] = useState('');
  const [editPrice, setEditPrice] = useState('');
  const [editTrigger, setEditTrigger] = useState('');
  const [editStopLoss, setEditStopLoss] = useState('');
  const [editNote, setEditNote] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const filtered = useMemo(() => {
    if (filter === 'ALL') return orders;
    return orders.filter((o) => o.status === filter);
  }, [orders, filter]);

  const startEdit = (ord: OrderDoc) => {
    setEditingOrder(ord);
    setEditQty(String(ord.quantity));
    setEditPrice(String(ord.price));
    setEditTrigger(String(ord.triggerPrice));
    setEditStopLoss(ord.stopLossPrice ? String(ord.stopLossPrice) : '');
    setEditNote(ord.note || '');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingOrder) return;
    setSavingEdit(true);
    try {
      await onModifyOrder(editingOrder, {
        quantity: Number(editQty),
        price: Number(editPrice),
        triggerPrice: Number(editTrigger) || 0,
        stopLossPrice: editingOrder.side === 'BUY' ? Number(editStopLoss) || 0 : 0,
        note: editNote,
      });
      setEditingOrder(null);
    } finally {
      setSavingEdit(false);
    }
  };

  const exportCsv = () => {
    const header = [
      'Order ID',
      'Symbol',
      'Exchange',
      'Side',
      'Type',
      'Product',
      'Qty',
      'Price (INR)',
      'Charges (INR)',
      'Realized P&L (INR)',
      'Status',
      'Note',
    ];
    const lines = filtered.map((o) =>
      [
        o.id,
        o.symbol,
        o.exchange,
        o.side,
        o.orderType,
        o.productType,
        o.quantity,
        o.price,
        o.charges,
        o.realizedPnl,
        o.status,
        `"${(o.note || '').replace(/"/g, '""')}"`,
      ].join(',')
    );
    const blob = new Blob([[header.join(','), ...lines].join('\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `stockerpro-orders-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  if (!isAuthenticated) {
    return (
      <div className="max-w-lg mx-auto my-12 px-4">
        <div className="terminal-pane rounded-lg p-8 text-center">
          <h2 className="text-xl font-display font-bold text-[#F3F2F8] mb-2">
            Order Book & Trade Journal
          </h2>
          <p className="text-xs sm:text-sm text-[#8B84A3] mb-6">
            Sign in with Google to manage pending Limit & Stop-Loss triggers, review executed orders, and export your CSV trade log.
          </p>
          <button
            type="button"
            onClick={onSignIn}
            className="px-5 py-2.5 rounded-md bg-[#00D09C] hover:bg-[#0AE0A9] text-[#041A13] text-xs sm:text-sm font-semibold cursor-pointer"
          >
            Sign in with Google
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-display font-bold text-[#F3F2F8] tracking-tight">
            Order Book
          </h1>
          <p className="text-xs sm:text-sm text-[#8B84A3] mt-0.5">
            Pending Limit & Stop-Loss orders trigger automatically on live NSE/BSE prices
          </p>
        </div>

        {filtered.length > 0 && (
          <button
            type="button"
            onClick={exportCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-[#171424] hover:bg-[#1E1A30] border border-[#262138] text-xs font-medium text-[#F3F2F8] cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-[#8B6CF6]" />
            Export CSV
          </button>
        )}
      </div>

      {/* Frosted Glass Inline Order Modifier */}
      {editingOrder && (
        <form
          onSubmit={handleSaveEdit}
          className="glass-popover rounded-lg p-4 space-y-3"
        >
          <div className="flex items-center justify-between">
            <div className="text-xs sm:text-sm font-display font-semibold text-[#F3F2F8]">
              Modify Pending Order · {editingOrder.symbol.replace(/\.(NS|BO)$/, '')} ({editingOrder.side} {editingOrder.orderType})
            </div>
            <button
              type="button"
              onClick={() => setEditingOrder(null)}
              className="text-[#8B84A3] hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] text-[#766F8E] mb-1">Qty</label>
              <input
                type="number"
                min={1}
                step={1}
                value={editQty}
                onChange={(e) => setEditQty(e.target.value)}
                className="w-full px-3 py-1.5 rounded-md bg-[#0B0A12] border border-[#262138] text-xs font-mono-num text-[#F3F2F8]"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[#766F8E] mb-1">Limit Price (₹)</label>
              <input
                type="number"
                step="0.05"
                min="0.05"
                value={editPrice}
                onChange={(e) => setEditPrice(e.target.value)}
                className="w-full px-3 py-1.5 rounded-md bg-[#0B0A12] border border-[#262138] text-xs font-mono-num text-[#F3F2F8]"
              />
            </div>
            {(editingOrder.orderType === 'SL' || editingOrder.orderType === 'SL_M') && (
              <div>
                <label className="block text-[11px] text-[#766F8E] mb-1">Trigger Price (₹)</label>
                <input
                  type="number"
                  step="0.05"
                  min="0.05"
                  value={editTrigger}
                  onChange={(e) => setEditTrigger(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-md bg-[#0B0A12] border border-[#262138] text-xs font-mono-num text-[#F3F2F8]"
                />
              </div>
            )}
            {editingOrder.side === 'BUY' && editingOrder.orderType === 'LIMIT' && (
              <div>
                <label className="block text-[11px] text-[#766F8E] mb-1">
                  Auto Stop-Loss (₹, 0 = off)
                </label>
                <input
                  type="number"
                  step="0.05"
                  min="0"
                  value={editStopLoss}
                  onChange={(e) => setEditStopLoss(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-md bg-[#0B0A12] border border-[#262138] text-xs font-mono-num text-[#F3F2F8]"
                />
              </div>
            )}
            <div>
              <label className="block text-[11px] text-[#766F8E] mb-1">Journal Note</label>
              <input
                type="text"
                maxLength={200}
                value={editNote}
                onChange={(e) => setEditNote(e.target.value)}
                className="w-full px-3 py-1.5 rounded-md bg-[#0B0A12] border border-[#262138] text-xs text-[#F3F2F8]"
              />
            </div>
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditingOrder(null)}
              className="px-3 py-1.5 rounded-md text-xs text-[#8B84A3] hover:text-white cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingEdit}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-[#00D09C] hover:bg-[#0AE0A9] text-[#041A13] text-xs font-semibold cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              {savingEdit ? 'Saving...' : 'Save Order'}
            </button>
          </div>
        </form>
      )}

      <div className="terminal-pane rounded-lg overflow-hidden">
        {/* Flat Underline Status Filter */}
        <div className="px-4 border-b border-[#231F35] flex items-center gap-6 overflow-x-auto bg-[#0D0B14]">
          {(['ALL', 'PENDING', 'EXECUTED', 'CANCELLED'] as const).map((status) => {
            const active = filter === status;
            return (
              <button
                key={status}
                type="button"
                onClick={() => setFilter(status)}
                className={`relative py-3 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  active ? 'text-[#F3F2F8]' : 'text-[#766F8E] hover:text-[#C8C3DA]'
                }`}
              >
                {status === 'ALL'
                  ? `All (${orders.length})`
                  : status.charAt(0) + status.slice(1).toLowerCase()}
                {active && (
                  <span className="absolute left-0 right-0 bottom-0 h-[2px] bg-[#8B6CF6]" />
                )}
              </button>
            );
          })}
        </div>

        {filtered.length === 0 ? (
          <div className="p-10 text-center text-xs sm:text-sm text-[#8B84A3]">
            No orders in this filter yet. Place a Market, Limit, or Stop-Loss order from the Terminal.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#231F35] text-[11px] text-[#6B6582] font-medium bg-[#0D0B14]">
                  <th className="py-2.5 px-4">Time & Instrument</th>
                  <th className="py-2.5 px-4">Side · Type</th>
                  <th className="py-2.5 px-4 text-right">Qty</th>
                  <th className="py-2.5 px-4 text-right">Price</th>
                  <th className="py-2.5 px-4 text-right">Charges</th>
                  <th className="py-2.5 px-4 text-right">Realized P&L</th>
                  <th className="py-2.5 px-4 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1A1727] text-xs sm:text-sm">
                {filtered.map((ord) => (
                  <tr
                    key={ord.id}
                    onClick={() => onSelectStock(ord.symbol)}
                    className="hover:bg-white/[0.025] transition-colors cursor-pointer"
                  >
                    <td className="py-2.5 px-4">
                      <div className="font-semibold text-[#F3F2F8]">
                        {ord.symbol.replace(/\.(NS|BO)$/, '')}
                      </div>
                      <div className="text-[11px] text-[#6B6582]">
                        {formatRelativeTime(ord.createdAt)} · {ord.exchange} · {ord.productType}
                        {ord.note ? ` · ${ord.note}` : ''}
                      </div>
                    </td>
                    <td className="py-2.5 px-4">
                      <span
                        className={`font-semibold ${
                          ord.side === 'BUY' ? 'text-[#00D09C]' : 'text-[#EB5B6F]'
                        }`}
                      >
                        {ord.side}
                      </span>
                      <span className="text-[#766F8E]"> · {ord.orderType.replace('_', '-')}</span>
                      {ord.triggerPrice > 0 && (
                        <div className="text-[11px] font-mono-num text-[#F97316]">
                          SL Trigger {formatINR(ord.triggerPrice)}
                        </div>
                      )}
                      {(ord.stopLossPrice ?? 0) > 0 && (
                        <div className="text-[11px] font-mono-num text-[#F97316]">
                          Auto SL {formatINR(ord.stopLossPrice!)}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono-num text-[#F3F2F8]">
                      {ord.quantity}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono-num text-[#F3F2F8]">
                      {formatINR(ord.price)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono-num text-[#8B84A3]">
                      {formatINR(ord.charges)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono-num">
                      {ord.side === 'SELL' && ord.status === 'EXECUTED' ? (
                        <span
                          className={
                            ord.realizedPnl >= 0 ? 'text-[#00D09C]' : 'text-[#EB5B6F]'
                          }
                        >
                          {formatSignedINR(ord.realizedPnl)}
                        </span>
                      ) : (
                        <span className="text-[#6B6582]">—</span>
                      )}
                    </td>
                    <td
                      className="py-2.5 px-4 text-right"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center gap-1.5 justify-end">
                        <span
                          className={`text-xs font-medium ${
                            ord.status === 'EXECUTED'
                              ? 'text-[#00D09C]'
                              : ord.status === 'PENDING'
                              ? 'text-amber-300'
                              : 'text-[#6B6582]'
                          }`}
                        >
                          {ord.status}
                        </span>
                        {ord.status === 'PENDING' && (
                          <>
                            <button
                              type="button"
                              onClick={() => startEdit(ord)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#1E1A30] hover:bg-[#2A2444] text-[#C4B5FD] text-[11px] font-medium cursor-pointer"
                            >
                              <Pencil className="w-3 h-3" />
                              Edit
                            </button>
                            <button
                              type="button"
                              disabled={cancellingId === ord.id}
                              onClick={async () => {
                                setCancellingId(ord.id);
                                try {
                                  await onCancelOrder(ord.id);
                                } finally {
                                  setCancellingId(null);
                                }
                              }}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#EB5B6F]/15 hover:bg-[#EB5B6F]/25 text-[#F59BA7] text-[11px] font-medium cursor-pointer"
                            >
                              <XCircle className="w-3 h-3" />
                              Cancel
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

interface LeaderboardViewProps {
  entries: LeaderboardEntryDoc[];
  currentUid?: string;
  isAuthenticated: boolean;
  onSignIn: () => void;
}

export function LeaderboardView({
  entries,
  currentUid,
  isAuthenticated,
  onSignIn,
}: LeaderboardViewProps) {
  if (!isAuthenticated) {
    return (
      <div className="max-w-lg mx-auto my-12 px-4">
        <div className="terminal-pane rounded-lg p-8 text-center">
          <Trophy className="w-8 h-8 text-[#8B6CF6] mx-auto mb-3" />
          <h2 className="text-xl font-display font-bold text-[#F3F2F8] mb-2">
            StockerPro Trader Rankings
          </h2>
          <p className="text-xs sm:text-sm text-[#8B84A3] mb-6">
            Sign in with Google to compare your ₹5,00,000 paper-trading return against active traders.
          </p>
          <button
            type="button"
            onClick={onSignIn}
            className="px-5 py-2.5 rounded-md bg-[#00D09C] hover:bg-[#0AE0A9] text-[#041A13] text-xs sm:text-sm font-semibold cursor-pointer"
          >
            Sign in with Google
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-6 space-y-5">
      <div>
        <h1 className="text-xl sm:text-2xl font-display font-bold text-[#F3F2F8] tracking-tight">
          Trader Leaderboard
        </h1>
        <p className="text-xs sm:text-sm text-[#8B84A3] mt-0.5">
          Ranked by live net worth and return from ₹5,00,000 virtual capital
        </p>
      </div>

      <div className="terminal-pane rounded-lg overflow-hidden">
        {entries.length === 0 ? (
          <div className="p-10 text-center text-xs sm:text-sm text-[#8B84A3]">
            Place your first trade to appear on the StockerPro leaderboard.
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
              <tbody className="divide-y divide-[#1A1727] text-xs sm:text-sm">
                {entries.map((entry, idx) => {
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
                      <td className="py-3 px-4 font-mono-num font-semibold text-[#C4B5FD]">
                        #{idx + 1}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-[#F3F2F8]">
                          {entry.displayName}
                          {isMe && (
                            <span className="ml-2 text-xs font-normal text-[#00D09C]">
                              (You)
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono-num font-semibold text-[#F3F2F8]">
                        {formatINR(entry.netWorth)}
                      </td>
                      <td
                        className={`py-3 px-4 text-right font-mono-num font-semibold ${
                          pos ? 'text-[#00D09C]' : 'text-[#EB5B6F]'
                        }`}
                      >
                        {formatPercent(entry.returnPercent)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-num text-[#8B84A3]">
                        {entry.totalTrades}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-num text-[#8B84A3]">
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
    </div>
  );
}
