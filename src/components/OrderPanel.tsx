import { useEffect, useMemo, useState } from 'react';
import { Info, ShieldAlert } from 'lucide-react';
import type {
  HoldingDoc,
  LiveQuote,
  MarketStatus,
  OrderSide,
  OrderType,
  ProductType,
  UserAccountDoc,
} from '../types/market';
import {
  calculateIndianCharges,
  formatINR,
  formatSignedINR,
  toSafeDocId,
} from '../lib/formatters';

interface OrderPanelProps {
  quote: LiveQuote | null;
  account: UserAccountDoc | null;
  holdings: HoldingDoc[];
  marketStatus: MarketStatus | null;
  initialSide?: OrderSide;
  initialOrderType?: OrderType;
  intentVersion?: number;
  isAuthenticated: boolean;
  onSignIn: () => void;
  onSubmitOrder: (payload: {
    side: OrderSide;
    orderType: OrderType;
    productType: ProductType;
    quantity: number;
    limitPrice: number;
    triggerPrice: number;
    stopLossPrice: number;
    allowOffMarketFill: boolean;
    note: string;
  }) => Promise<void>;
}

const ORDER_TYPES: Array<{ id: OrderType; label: string }> = [
  { id: 'MARKET', label: 'Market' },
  { id: 'LIMIT', label: 'Limit' },
  { id: 'SL', label: 'SL' },
  { id: 'SL_M', label: 'SL-M' },
];

const VARIABLE_PCT_PRESETS = [-10, -5, -2, 0, 2, 5, 10];
const ATTACHED_SL_PRESETS = [-1, -2, -3, -5, -10];

function roundToTick(price: number): number {
  return Number((Math.round(price * 20) / 20).toFixed(2));
}

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

export function OrderPanel({
  quote,
  account,
  holdings,
  marketStatus,
  initialSide = 'BUY',
  initialOrderType,
  intentVersion = 0,
  isAuthenticated,
  onSignIn,
  onSubmitOrder,
}: OrderPanelProps) {
  const [side, setSide] = useState<OrderSide>(initialSide);
  const [productType, setProductType] = useState<ProductType>('CNC');
  const [orderType, setOrderType] = useState<OrderType>(initialOrderType ?? 'MARKET');
  const [quantityStr, setQuantityStr] = useState('10');
  const [limitPriceStr, setLimitPriceStr] = useState('');
  const [triggerPriceStr, setTriggerPriceStr] = useState('');
  const [attachStopLoss, setAttachStopLoss] = useState(false);
  const [attachedSlPct, setAttachedSlPct] = useState(-3);
  const [attachedSlPriceStr, setAttachedSlPriceStr] = useState('');
  const [offMarketFill, setOffMarketFill] = useState(false);
  const [note, setNote] = useState('');
  const [showChargeDetails, setShowChargeDetails] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isMarketClosed = marketStatus ? !marketStatus.isOpen : false;

  useEffect(() => {
    setSide(initialSide);
    if (initialOrderType) {
      setOrderType(initialOrderType);
    }
  }, [initialSide, initialOrderType, intentVersion]);

  useEffect(() => {
    if (quote?.price) {
      const ltp = quote.price;
      const defaultTrigger = roundToTick(side === 'BUY' ? ltp * 1.02 : ltp * 0.98);
      const defaultSlLimit = roundToTick(
        side === 'BUY'
          ? Math.min(ltp * 1.1, defaultTrigger * 1.0025)
          : Math.max(ltp * 0.9, defaultTrigger * 0.9975)
      );
      setLimitPriceStr(
        orderType === 'SL' ? defaultSlLimit.toFixed(2) : roundToTick(ltp).toFixed(2)
      );
      setTriggerPriceStr(defaultTrigger.toFixed(2));
      setAttachedSlPriceStr(roundToTick(ltp * (1 + attachedSlPct / 100)).toFixed(2));
      setErrorMsg(null);
    }
  }, [quote?.symbol, side]);

  const currentHolding = useMemo(() => {
    if (!quote) return null;
    const targetId = toSafeDocId(`${quote.symbol}_${productType}`);
    return holdings.find((h) => h.id === targetId) ?? null;
  }, [holdings, quote, productType]);

  const qty = Math.max(0, Math.floor(Number(quantityStr) || 0));
  const livePrice = quote?.price ?? 0;
  const bandMin = livePrice > 0 ? roundToTick(livePrice * 0.9) : 0;
  const bandMax = livePrice > 0 ? roundToTick(livePrice * 1.1) : 0;

  const parsedLimitVal = Number(limitPriceStr) || livePrice;
  const parsedTriggerVal = Number(triggerPriceStr) || livePrice;

  const effectivePrice =
    orderType === 'MARKET'
      ? livePrice
      : orderType === 'SL_M'
      ? parsedTriggerVal
      : parsedLimitVal;

  // Keep attached SL price synchronized when entry price or attachedSlPct changes
  useEffect(() => {
    if (effectivePrice > 0) {
      const nextSl = roundToTick(effectivePrice * (1 + attachedSlPct / 100));
      setAttachedSlPriceStr(nextSl.toFixed(2));
    }
  }, [effectivePrice, attachedSlPct]);

  // Active variable offset % (-10% to +10%) for Limit / SL / SL-M
  const activeVariablePrice = orderType === 'LIMIT' ? parsedLimitVal : parsedTriggerVal;
  const variableOffsetPct =
    livePrice > 0
      ? Number((((activeVariablePrice - livePrice) / livePrice) * 100).toFixed(2))
      : 0;
  const clampedSliderPct = clamp(variableOffsetPct, -10, 10);

  const applyVariableOffset = (pct: number) => {
    if (livePrice <= 0) return;
    const boundedPct = clamp(pct, -10, 10);
    const nextPrice = clamp(roundToTick(livePrice * (1 + boundedPct / 100)), bandMin, bandMax);

    if (orderType === 'LIMIT') {
      setLimitPriceStr(nextPrice.toFixed(2));
    } else if (orderType === 'SL_M') {
      setTriggerPriceStr(nextPrice.toFixed(2));
    } else if (orderType === 'SL') {
      setTriggerPriceStr(nextPrice.toFixed(2));
      const bufferedLimit = clamp(
        roundToTick(side === 'BUY' ? nextPrice * 1.0025 : nextPrice * 0.9975),
        bandMin,
        bandMax
      );
      setLimitPriceStr(bufferedLimit.toFixed(2));
    }
    setErrorMsg(null);
  };

  const handleAttachedSlPriceInput = (raw: string) => {
    setAttachedSlPriceStr(raw);
    const num = Number(raw);
    if (effectivePrice > 0 && Number.isFinite(num) && num > 0) {
      const pct = Number((((num - effectivePrice) / effectivePrice) * 100).toFixed(2));
      setAttachedSlPct(clamp(pct, -10, -0.5));
    }
  };

  const parsedAttachedSl = Number(attachedSlPriceStr) || 0;
  const attachedSlMaxLoss =
    side === 'BUY' && attachStopLoss && effectivePrice > 0 && parsedAttachedSl > 0 && qty > 0
      ? Number(((parsedAttachedSl - effectivePrice) * qty).toFixed(2))
      : null;

  const sellSlEstPnl =
    side === 'SELL' &&
    (orderType === 'SL' || orderType === 'SL_M') &&
    currentHolding &&
    parsedTriggerVal > 0 &&
    qty > 0
      ? Number(((parsedTriggerVal - currentHolding.avgPrice) * qty).toFixed(2))
      : null;

  const orderValue = Number((qty * effectivePrice).toFixed(2));
  const charges = useMemo(
    () =>
      calculateIndianCharges(
        orderValue,
        side,
        productType,
        account?.brokerageEnabled ?? true
      ),
    [orderValue, side, productType, account?.brokerageEnabled]
  );

  const requiredFunds = side === 'BUY' ? orderValue + charges.total : 0;
  const availableCash = account?.cashBalance ?? 500000;
  const maxBuyQty =
    effectivePrice > 0
      ? Math.max(0, Math.floor((availableCash * 0.997) / effectivePrice))
      : 0;
  const maxSellQty = currentHolding?.quantity ?? 0;

  const applyPercentQty = (pct: number) => {
    const cap = side === 'BUY' ? maxBuyQty : maxSellQty;
    const computed = Math.max(1, Math.floor(cap * pct));
    setQuantityStr(String(cap > 0 ? computed : 0));
    setErrorMsg(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAuthenticated) {
      onSignIn();
      return;
    }
    if (!quote || livePrice <= 0) {
      setErrorMsg('Waiting for live exchange price.');
      return;
    }
    if (qty <= 0) {
      setErrorMsg('Enter at least 1 share.');
      return;
    }

    const parsedLimit = Number(limitPriceStr) || livePrice;
    const parsedTrigger =
      orderType === 'SL' || orderType === 'SL_M' ? Number(triggerPriceStr) || 0 : 0;

    if (orderType === 'LIMIT' || orderType === 'SL') {
      if (parsedLimit <= 0) {
        setErrorMsg('Enter a valid limit price.');
        return;
      }
      if (parsedLimit < bandMin - 0.05 || parsedLimit > bandMax + 0.05) {
        setErrorMsg(
          `Non-market limit price must be within -10% (${formatINR(bandMin)}) to +10% (${formatINR(bandMax)}).`
        );
        return;
      }
    }
    if (orderType === 'SL' || orderType === 'SL_M') {
      if (parsedTrigger <= 0) {
        setErrorMsg('Enter a valid stop-loss trigger price.');
        return;
      }
      if (parsedTrigger < bandMin - 0.05 || parsedTrigger > bandMax + 0.05) {
        setErrorMsg(
          `Stop-loss trigger must be within -10% (${formatINR(bandMin)}) to +10% (${formatINR(bandMax)}).`
        );
        return;
      }
    }

    const activeStopLoss =
      side === 'BUY' && (orderType === 'MARKET' || orderType === 'LIMIT') && attachStopLoss
        ? Number(attachedSlPriceStr) || 0
        : 0;

    if (activeStopLoss > 0) {
      if (activeStopLoss >= effectivePrice) {
        setErrorMsg(
          `Stop-loss (${formatINR(activeStopLoss)}) must be below your Buy price (${formatINR(effectivePrice)}).`
        );
        return;
      }
      const slMin = roundToTick(effectivePrice * 0.9);
      if (activeStopLoss < slMin - 0.05) {
        setErrorMsg(`Attached stop-loss cannot be more than -10% below entry (${formatINR(slMin)}).`);
        return;
      }
    }

    setErrorMsg(null);
    setSubmitting(true);
    try {
      await onSubmitOrder({
        side,
        orderType,
        productType,
        quantity: qty,
        limitPrice: parsedLimit,
        triggerPrice: parsedTrigger,
        stopLossPrice: activeStopLoss,
        allowOffMarketFill: orderType === 'LIMIT' && isMarketClosed && offMarketFill,
        note,
      });
      setNote('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Order could not be placed.');
    } finally {
      setSubmitting(false);
    }
  };

  const isBuy = side === 'BUY';

  return (
    <form
      onSubmit={handleSubmit}
      className="bg-[#110F1A] border border-[#231F35] lg:border-0 lg:border-l lg:border-[#231F35] rounded-lg lg:rounded-none flex flex-col h-full lg:min-h-[calc(100vh-100px)]"
    >
      {/* Groww-Style Flush BUY / SELL Underline Header */}
      <div className="grid grid-cols-2 border-b border-[#231F35]">
        <button
          type="button"
          onClick={() => {
            setSide('BUY');
            setErrorMsg(null);
          }}
          className={`relative py-3.5 text-xs font-semibold tracking-wide uppercase transition-colors cursor-pointer ${
            isBuy
              ? 'text-[#00D09C]'
              : 'text-[#766F8E] hover:text-[#C8C3DA]'
          }`}
        >
          Buy {quote ? quote.shortSymbol : ''}
          {isBuy && (
            <span className="absolute left-0 right-0 bottom-0 h-[2px] bg-[#00D09C]" />
          )}
        </button>
        <button
          type="button"
          onClick={() => {
            setSide('SELL');
            setErrorMsg(null);
          }}
          className={`relative py-3.5 text-xs font-semibold tracking-wide uppercase transition-colors cursor-pointer ${
            !isBuy
              ? 'text-[#EB5B6F]'
              : 'text-[#766F8E] hover:text-[#C8C3DA]'
          }`}
        >
          Sell {quote ? quote.shortSymbol : ''}
          {!isBuy && (
            <span className="absolute left-0 right-0 bottom-0 h-[2px] bg-[#EB5B6F]" />
          )}
        </button>
      </div>

      <div className="p-4 flex flex-col gap-3.5 flex-1">
        {/* Product Mode: Delivery vs Intraday */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setProductType('CNC')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                productType === 'CNC'
                  ? 'bg-[#8B6CF6]/15 border-[#8B6CF6]/50 text-[#E4DCFF]'
                  : 'bg-transparent border-[#231F35] text-[#8B84A3] hover:text-[#F3F2F8]'
              }`}
            >
              Delivery
            </button>
            <button
              type="button"
              onClick={() => setProductType('MIS')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                productType === 'MIS'
                  ? 'bg-[#8B6CF6]/15 border-[#8B6CF6]/50 text-[#E4DCFF]'
                  : 'bg-transparent border-[#231F35] text-[#8B84A3] hover:text-[#F3F2F8]'
              }`}
            >
              Intraday
            </button>
          </div>
          <span className="text-[11px] font-mono-num text-[#6B6582]">
            {quote?.exchange ?? 'NSE'} · {productType}
          </span>
        </div>

        {/* Order Type Flat Strip */}
        <div className="grid grid-cols-4 border border-[#231F35] rounded-md overflow-hidden divide-x divide-[#231F35] bg-[#0B0A12]">
          {ORDER_TYPES.map((ot) => (
            <button
              key={ot.id}
              type="button"
              onClick={() => {
                setOrderType(ot.id);
                setErrorMsg(null);
              }}
              className={`py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                orderType === ot.id
                  ? 'bg-[#1D192E] text-[#F3F2F8]'
                  : 'text-[#766F8E] hover:text-[#C8C3DA]'
              }`}
            >
              {ot.label}
            </button>
          ))}
        </div>

        {/* Quantity Field */}
        <div>
          <div className="flex items-center justify-between text-xs mb-1.5">
            <label htmlFor="order-qty" className="text-[#9B95B2]">
              Qty
            </label>
            <span className="font-mono-num text-[11px] text-[#766F8E]">
              {isBuy ? `Max ${maxBuyQty}` : `Held ${maxSellQty}`}
            </span>
          </div>
          <input
            id="order-qty"
            type="number"
            min={1}
            max={10000000}
            step={1}
            value={quantityStr}
            onChange={(e) => setQuantityStr(e.target.value)}
            className="w-full px-3 py-2 rounded-md bg-[#0B0A12] border border-[#262138] text-[#F3F2F8] font-mono-num text-sm focus:outline-none focus:border-[#8B6CF6]"
          />
          <div className="grid grid-cols-4 gap-1.5 mt-2">
            {[
              { pct: 0.25, label: '25%' },
              { pct: 0.5, label: '50%' },
              { pct: 0.75, label: '75%' },
              { pct: 1, label: 'Max' },
            ].map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() => applyPercentQty(item.pct)}
                className="py-1 text-[11px] font-mono-num text-[#8B84A3] hover:text-[#F3F2F8] bg-[#171424] hover:bg-[#211C33] border border-[#231F35] rounded transition-colors cursor-pointer"
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        {/* Price Field: Current Market vs Non-Current Market (-10% to +10% Variable Price) */}
        {orderType === 'MARKET' ? (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between py-2.5 px-3 rounded-md bg-[#0D0B14] border border-[#231F35] text-xs">
              <span className="text-[#8B84A3]">Price Market</span>
              <span className="font-mono-num font-semibold text-[#F3F2F8]">
                {quote ? formatINR(quote.price) : '—'}
              </span>
            </div>
            {isMarketClosed && (
              <div className="flex items-center justify-between text-[11px] text-[#766F8E]">
                <span>Market closed · Want a ±10% custom price?</span>
                <button
                  type="button"
                  onClick={() => setOrderType('LIMIT')}
                  className="text-[#C4B5FD] hover:text-white font-medium cursor-pointer"
                >
                  Use Limit
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3 pt-1">
            {/* -10% to +10% Non-Current Market Variable Price Control */}
            <div className="space-y-2 p-3 rounded-md bg-[#0D0B14] border border-[#231F35]">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-[#9B95B2] font-medium">
                  {orderType === 'LIMIT' ? 'Variable Price (-10% to +10%)' : 'SL Trigger (-10% to +10%)'}
                </span>
                <span
                  className={`font-mono-num font-semibold ${
                    variableOffsetPct > 0
                      ? 'text-[#00D09C]'
                      : variableOffsetPct < 0
                      ? 'text-[#EB5B6F]'
                      : 'text-[#9B95B2]'
                  }`}
                >
                  {variableOffsetPct > 0 ? `+${variableOffsetPct.toFixed(2)}%` : `${variableOffsetPct.toFixed(2)}%`}
                </span>
              </div>

              <input
                type="range"
                aria-label="Variable price offset percentage from -10% to +10%"
                min={-10}
                max={10}
                step={0.25}
                value={clampedSliderPct}
                onChange={(e) => applyVariableOffset(Number(e.target.value))}
                className="w-full h-1.5 rounded-lg appearance-none bg-[#231F35] accent-[#8B6CF6] cursor-pointer"
              />

              <div className="grid grid-cols-7 gap-1">
                {VARIABLE_PCT_PRESETS.map((pct) => {
                  const isSelected = Math.abs(variableOffsetPct - pct) < 0.15;
                  return (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => applyVariableOffset(pct)}
                      className={`py-1 text-[10px] font-mono-num rounded border transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[#8B6CF6]/20 border-[#8B6CF6]/60 text-[#E4DCFF] font-semibold'
                          : 'bg-[#141120] border-[#231F35] text-[#8B84A3] hover:text-[#F3F2F8]'
                      }`}
                    >
                      {pct === 0 ? 'LTP' : pct > 0 ? `+${pct}%` : `${pct}%`}
                    </button>
                  );
                })}
              </div>

              {livePrice > 0 && (
                <div className="flex items-center justify-between text-[10px] font-mono-num text-[#6B6582]">
                  <span>-10% {formatINR(bandMin)}</span>
                  <span>LTP {formatINR(livePrice)}</span>
                  <span>+10% {formatINR(bandMax)}</span>
                </div>
              )}
            </div>

            {(orderType === 'SL' || orderType === 'SL_M') && (
              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <label htmlFor="trigger-price" className="text-[#9B95B2]">
                    Stop-Loss Trigger (₹)
                  </label>
                  <span className="text-[11px] font-mono-num text-[#6B6582]">
                    {isBuy ? 'Triggers LTP ≥' : 'Triggers LTP ≤'}
                  </span>
                </div>
                <input
                  id="trigger-price"
                  type="number"
                  step="0.05"
                  min={bandMin || 0.05}
                  max={bandMax || undefined}
                  value={triggerPriceStr}
                  onChange={(e) => setTriggerPriceStr(e.target.value)}
                  className="w-full px-3 py-2 rounded-md bg-[#0B0A12] border border-[#262138] text-[#F3F2F8] font-mono-num text-sm focus:outline-none focus:border-[#8B6CF6]"
                />
                {sellSlEstPnl !== null && (
                  <div className="flex items-center justify-between text-[11px] font-mono-num mt-1">
                    <span className="text-[#766F8E]">Est. P&L at SL Trigger</span>
                    <span className={sellSlEstPnl >= 0 ? 'text-[#00D09C]' : 'text-[#EB5B6F]'}>
                      {formatSignedINR(sellSlEstPnl)}
                    </span>
                  </div>
                )}
              </div>
            )}

            {(orderType === 'LIMIT' || orderType === 'SL') && (
              <div>
                <label htmlFor="limit-price" className="block text-xs text-[#9B95B2] mb-1">
                  {orderType === 'SL' ? 'SL Limit Price (₹)' : 'Custom Limit Price (₹)'}
                </label>
                <input
                  id="limit-price"
                  type="number"
                  step="0.05"
                  min={bandMin || 0.05}
                  max={bandMax || undefined}
                  value={limitPriceStr}
                  onChange={(e) => setLimitPriceStr(e.target.value)}
                  className="w-full px-3 py-2 rounded-md bg-[#0B0A12] border border-[#262138] text-[#F3F2F8] font-mono-num text-sm focus:outline-none focus:border-[#8B6CF6]"
                />
              </div>
            )}

            {/* Off-Market Execution Mode when NSE/BSE is Closed */}
            {orderType === 'LIMIT' && isMarketClosed && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[#766F8E]">Off-Market Mode (NSE Closed)</span>
                  <span className="font-mono-num text-[#8B6CF6]">AMO / Sim</span>
                </div>
                <div className="grid grid-cols-2 border border-[#231F35] rounded-md overflow-hidden divide-x divide-[#231F35] bg-[#0B0A12]">
                  <button
                    type="button"
                    onClick={() => setOffMarketFill(false)}
                    className={`py-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
                      !offMarketFill
                        ? 'bg-[#1D192E] text-[#F3F2F8]'
                        : 'text-[#766F8E] hover:text-[#C8C3DA]'
                    }`}
                  >
                    Queue Pending
                  </button>
                  <button
                    type="button"
                    onClick={() => setOffMarketFill(true)}
                    className={`py-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
                      offMarketFill
                        ? 'bg-[#8B6CF6]/20 text-[#E4DCFF]'
                        : 'text-[#766F8E] hover:text-[#C8C3DA]'
                    }`}
                  >
                    Fill Now (±10%)
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Attached Protective Stop-Loss Toggle for BUY Orders (Market & Limit) */}
        {isBuy && (orderType === 'MARKET' || orderType === 'LIMIT') && (
          <div className="pt-2.5 border-t border-[#1D192B] space-y-2.5">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => {
                  setAttachStopLoss((v) => !v);
                  setErrorMsg(null);
                }}
                className="inline-flex items-center gap-2 text-xs text-[#C8C3DA] hover:text-[#F3F2F8] cursor-pointer"
              >
                <ShieldAlert
                  className={`w-3.5 h-3.5 ${
                    attachStopLoss ? 'text-[#EB5B6F]' : 'text-[#6B6582]'
                  }`}
                />
                <span className="font-medium">Add Stop Loss</span>
              </button>
              <button
                type="button"
                role="switch"
                aria-checked={attachStopLoss}
                aria-label="Toggle automatic Stop Loss protection"
                onClick={() => {
                  setAttachStopLoss((v) => !v);
                  setErrorMsg(null);
                }}
                className={`relative inline-flex h-4.5 w-8 items-center rounded-full transition-colors cursor-pointer ${
                  attachStopLoss ? 'bg-[#EB5B6F]' : 'bg-[#262138]'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                    attachStopLoss ? 'translate-x-4' : 'translate-x-0.5'
                  }`}
                />
              </button>
            </div>

            {attachStopLoss && (
              <div className="space-y-2 p-3 rounded-md bg-[#0D0B14] border border-[#231F35]">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[#9B95B2]">Auto Sell SL-M Trigger</span>
                  <span className="font-mono-num font-semibold text-[#EB5B6F]">
                    {attachedSlPct.toFixed(2)}%
                  </span>
                </div>

                <input
                  type="range"
                  aria-label="Stop-loss percentage below entry price"
                  min={-10}
                  max={-0.5}
                  step={0.25}
                  value={attachedSlPct}
                  onChange={(e) => setAttachedSlPct(Number(e.target.value))}
                  className="w-full h-1.5 rounded-lg appearance-none bg-[#231F35] accent-[#EB5B6F] cursor-pointer"
                />

                <div className="grid grid-cols-5 gap-1">
                  {ATTACHED_SL_PRESETS.map((pct) => {
                    const active = Math.abs(attachedSlPct - pct) < 0.15;
                    return (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => setAttachedSlPct(pct)}
                        className={`py-1 text-[10px] font-mono-num rounded border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#EB5B6F]/15 border-[#EB5B6F]/50 text-[#F59BA7] font-semibold'
                            : 'bg-[#141120] border-[#231F35] text-[#8B84A3] hover:text-[#F3F2F8]'
                        }`}
                      >
                        {pct}%
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-2">
                  <input
                    id="attached-sl-price"
                    type="number"
                    step="0.05"
                    min="0.05"
                    value={attachedSlPriceStr}
                    onChange={(e) => handleAttachedSlPriceInput(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded bg-[#0B0A12] border border-[#262138] text-[#F3F2F8] font-mono-num text-xs focus:outline-none focus:border-[#EB5B6F]"
                  />
                </div>

                {attachedSlMaxLoss !== null && (
                  <div className="flex items-center justify-between text-[11px] font-mono-num">
                    <span className="text-[#766F8E]">Est. Max Risk</span>
                    <span className="text-[#EB5B6F] font-semibold">
                      {formatSignedINR(attachedSlMaxLoss)}
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Trade Note */}
        <div>
          <label htmlFor="order-note" className="block text-xs text-[#9B95B2] mb-1.5">
            Journal Note (Optional)
          </label>
          <input
            id="order-note"
            type="text"
            maxLength={200}
            placeholder="Setup or thesis..."
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="w-full px-3 py-2 rounded-md bg-[#0B0A12] border border-[#262138] text-[#F3F2F8] text-xs placeholder:text-[#5B5570] focus:outline-none focus:border-[#8B6CF6]"
          />
        </div>

        {/* Margin & Statutory Charges Breakdown */}
        <div className="pt-3 border-t border-[#231F35] space-y-2 text-xs mt-auto">
          <div className="flex items-center justify-between">
            <span className="text-[#8B84A3]">Order Value</span>
            <span className="font-mono-num text-[#F3F2F8]">{formatINR(orderValue)}</span>
          </div>
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => setShowChargeDetails((v) => !v)}
              className="inline-flex items-center gap-1 text-[#8B84A3] hover:text-[#F3F2F8] cursor-pointer"
            >
              <span>Charges & STT</span>
              <Info className="w-3 h-3" />
            </button>
            <span className="font-mono-num text-[#9B95B2]">{formatINR(charges.total)}</span>
          </div>

          {showChargeDetails && (
            <div className="p-2.5 rounded-md bg-[#0B0A12] border border-[#231F35] space-y-1 text-[11px] text-[#8B84A3] font-mono-num">
              <div className="flex justify-between">
                <span>Brokerage</span>
                <span>{formatINR(charges.brokerage)}</span>
              </div>
              <div className="flex justify-between">
                <span>STT ({productType})</span>
                <span>{formatINR(charges.stt)}</span>
              </div>
              <div className="flex justify-between">
                <span>NSE + SEBI + Stamp</span>
                <span>
                  {formatINR(charges.exchangeTxn + charges.sebiCharges + charges.stampDuty)}
                </span>
              </div>
              <div className="flex justify-between">
                <span>GST (18%)</span>
                <span>{formatINR(charges.gst)}</span>
              </div>
            </div>
          )}

          <div className="flex items-center justify-between pt-2 border-t border-[#231F35]">
            <span className="text-[#9B95B2]">
              {isBuy ? 'Approx. Required' : 'Est. Credit'}
            </span>
            <span className="font-mono-num font-semibold text-[#F3F2F8]">
              {formatINR(isBuy ? requiredFunds : Math.max(0, orderValue - charges.total))}
            </span>
          </div>
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-[#6B6582]">Balance Available</span>
            <span className="font-mono-num text-[#C4B5FD]">{formatINR(availableCash)}</span>
          </div>
        </div>

        {errorMsg && (
          <div className="p-2.5 rounded-md bg-[#EB5B6F]/10 border border-[#EB5B6F]/30 text-xs text-[#F59BA7]">
            {errorMsg}
          </div>
        )}

        {/* Primary Order Execution Button */}
        <button
          type="submit"
          disabled={submitting || !quote}
          className={`w-full py-2.5 px-4 rounded-md text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50 ${
            !isAuthenticated
              ? 'bg-[#8B6CF6] hover:bg-[#7A5AF0] text-white'
              : isBuy
              ? 'bg-[#00D09C] hover:bg-[#0AE0A9] text-[#041A13]'
              : 'bg-[#EB5B6F] hover:bg-[#F36D80] text-white'
          }`}
        >
          {!isAuthenticated
            ? 'Sign in with Google to Trade'
            : submitting
            ? 'Placing Order...'
            : `${isBuy ? 'Buy' : 'Sell'} ${quote?.shortSymbol ?? ''}${
                isBuy && attachStopLoss && (orderType === 'MARKET' || orderType === 'LIMIT')
                  ? ' + SL'
                  : orderType === 'SL' || orderType === 'SL_M'
                  ? ` (${orderType.replace('_', '-')})`
                  : ''
              }`}
        </button>

        <div className="text-center text-[11px] text-[#6B6582]">
          {orderType === 'LIMIT' && isMarketClosed && offMarketFill
            ? `Off-market simulated fill (${variableOffsetPct >= 0 ? '+' : ''}${variableOffsetPct.toFixed(2)}% vs LTP)`
            : `Virtual paper order · Live ${quote?.exchange ?? 'NSE'} feed`}
        </div>
      </div>
    </form>
  );
}
