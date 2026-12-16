import {
  calculateIndianCharges,
  generateOrderId,
  INITIAL_VIRTUAL_CAPITAL,
  toSafeDocId,
} from '../lib/formatters';
import type {
  AlertCondition,
  HoldingDoc,
  LeaderboardEntryDoc,
  OrderDoc,
  OrderSide,
  OrderType,
  PriceAlertDoc,
  ProductType,
  UserAccountDoc,
  WatchlistDoc,
} from '../types/market';
import { DEFAULT_WATCHLISTS, type PlaceOrderParams, type PlaceOrderResult } from './tradingService';

const STORAGE_KEY = 'stockerpro_local_trader_v1';

export interface LocalTraderState {
  account: UserAccountDoc;
  holdings: HoldingDoc[];
  orders: OrderDoc[];
  watchlists: WatchlistDoc[];
  alerts: PriceAlertDoc[];
}

function nowStamp(): { seconds: number; nanoseconds: number } {
  const ms = Date.now();
  return { seconds: Math.floor(ms / 1000), nanoseconds: (ms % 1000) * 1_000_000 };
}

export function loadLocalTraderState(): LocalTraderState | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LocalTraderState;
    if (!parsed?.account?.uid || !Array.isArray(parsed.watchlists)) return null;
    return {
      account: parsed.account,
      holdings: Array.isArray(parsed.holdings) ? parsed.holdings : [],
      orders: Array.isArray(parsed.orders) ? parsed.orders : [],
      watchlists:
        parsed.watchlists.length > 0
          ? parsed.watchlists
          : DEFAULT_WATCHLISTS.map((wl) => ({
              id: wl.id,
              userId: parsed.account.uid,
              name: wl.name,
              symbols: [...wl.symbols],
              sortOrder: wl.sortOrder,
            })),
      alerts: Array.isArray(parsed.alerts) ? parsed.alerts : [],
    };
  } catch {
    return null;
  }
}

export function saveLocalTraderState(state: LocalTraderState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore quota errors in private browsing
  }
}

export function clearLocalTraderState(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function createLocalTraderState(
  displayName: string,
  initialWatchlists?: WatchlistDoc[]
): LocalTraderState {
  const cleanName = displayName.trim().slice(0, 60) || 'StockerPro Trader';
  const uid = `local_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const ts = nowStamp();

  const seedWatchlists =
    initialWatchlists && initialWatchlists.length > 0
      ? initialWatchlists.map((wl, idx) => ({
          id: wl.id,
          userId: uid,
          name: wl.name,
          symbols: [...wl.symbols],
          sortOrder: idx,
          createdAt: ts,
          updatedAt: ts,
        }))
      : DEFAULT_WATCHLISTS.map((wl) => ({
          id: wl.id,
          userId: uid,
          name: wl.name,
          symbols: [...wl.symbols],
          sortOrder: wl.sortOrder,
          createdAt: ts,
          updatedAt: ts,
        }));

  const state: LocalTraderState = {
    account: {
      uid,
      displayName: cleanName,
      email: 'Local Browser Account · No Cloud Sync',
      photoURL: '',
      cashBalance: INITIAL_VIRTUAL_CAPITAL,
      initialCapital: INITIAL_VIRTUAL_CAPITAL,
      realizedPnl: 0,
      totalTrades: 0,
      winningTrades: 0,
      brokerageEnabled: true,
      resetCount: 0,
      createdAt: ts,
      updatedAt: ts,
    },
    holdings: [],
    orders: [],
    watchlists: seedWatchlists,
    alerts: [],
  };

  saveLocalTraderState(state);
  return state;
}

export function buildLocalLeaderboard(
  account: UserAccountDoc,
  liveNetWorth: number
): LeaderboardEntryDoc[] {
  const returnPercent = Number(
    (((liveNetWorth - INITIAL_VIRTUAL_CAPITAL) / INITIAL_VIRTUAL_CAPITAL) * 100).toFixed(2)
  );
  const winRate =
    account.totalTrades > 0
      ? Number(((account.winningTrades / account.totalTrades) * 100).toFixed(1))
      : 0;
  return [
    {
      id: account.uid,
      userId: account.uid,
      displayName: account.displayName,
      netWorth: Number(liveNetWorth.toFixed(2)),
      returnPercent,
      totalTrades: account.totalTrades,
      winRate,
      isPublic: true,
      updatedAt: nowStamp(),
    },
  ];
}

function assertWithinTenPercentBand(price: number, marketPrice: number, label: string): void {
  const minAllowed = Number((marketPrice * 0.9).toFixed(2));
  const maxAllowed = Number((marketPrice * 1.1).toFixed(2));
  if (price < minAllowed - 0.05 || price > maxAllowed + 0.05) {
    throw new Error(
      `${label} must be within -10% (₹${minAllowed.toLocaleString('en-IN')}) to +10% (₹${maxAllowed.toLocaleString('en-IN')}) of LTP.`
    );
  }
}

export function localPlaceOrder(
  state: LocalTraderState,
  params: PlaceOrderParams
): { nextState: LocalTraderState; result: PlaceOrderResult } {
  const {
    account,
    holdings,
    symbol,
    name,
    exchange,
    side,
    orderType,
    productType,
    quantity,
    marketPrice,
    limitPrice = marketPrice,
    triggerPrice = 0,
    stopLossPrice = 0,
    isMarketOpen = true,
    allowOffMarketFill = false,
    note = '',
  } = params;

  const cleanQty = Math.floor(quantity);
  if (!Number.isFinite(cleanQty) || cleanQty <= 0) {
    throw new Error('Quantity must be a positive whole number.');
  }
  if (!Number.isFinite(marketPrice) || marketPrice <= 0) {
    throw new Error('Live market price is unavailable for this stock.');
  }

  const cleanLimit = Number(limitPrice.toFixed(2));
  const cleanTrigger = Number(Math.max(0, triggerPrice).toFixed(2));
  const cleanStopLoss =
    side === 'BUY' && Number.isFinite(stopLossPrice) && stopLossPrice > 0
      ? Number(stopLossPrice.toFixed(2))
      : 0;

  if (orderType === 'LIMIT' || orderType === 'SL') {
    if (!Number.isFinite(cleanLimit) || cleanLimit <= 0) {
      throw new Error('Enter a valid Limit price.');
    }
    assertWithinTenPercentBand(cleanLimit, marketPrice, 'Limit price');
  }
  if (orderType === 'SL' || orderType === 'SL_M') {
    if (!Number.isFinite(cleanTrigger) || cleanTrigger <= 0) {
      throw new Error('Enter a valid Stop-Loss trigger price.');
    }
    assertWithinTenPercentBand(cleanTrigger, marketPrice, 'Stop-Loss trigger');
  }

  const holdingId = toSafeDocId(`${symbol}_${productType}`);
  const existingHolding = holdings.find((h) => h.id === holdingId);
  const shortSymbol = symbol.replace(/\.(NS|BO)$/, '');

  let shouldExecuteNow = false;
  let execPrice = marketPrice;
  let offMarketTag = '';

  if (orderType === 'MARKET') {
    shouldExecuteNow = true;
    execPrice = marketPrice;
  } else if (orderType === 'LIMIT') {
    if (!isMarketOpen && allowOffMarketFill) {
      shouldExecuteNow = true;
      execPrice = cleanLimit;
      const pctDiff = ((cleanLimit - marketPrice) / marketPrice) * 100;
      const signed = `${pctDiff >= 0 ? '+' : ''}${pctDiff.toFixed(2)}%`;
      offMarketTag = `[Off-Market ${signed}]`;
    } else if (side === 'BUY' && cleanLimit >= marketPrice) {
      shouldExecuteNow = true;
      execPrice = marketPrice;
    } else if (side === 'SELL' && cleanLimit <= marketPrice) {
      shouldExecuteNow = true;
      execPrice = marketPrice;
    }
  } else if (orderType === 'SL' || orderType === 'SL_M') {
    if (side === 'BUY' && marketPrice >= cleanTrigger) {
      if (orderType === 'SL_M' || cleanLimit >= marketPrice) {
        shouldExecuteNow = true;
        execPrice = marketPrice;
      }
    } else if (side === 'SELL' && marketPrice <= cleanTrigger) {
      if (orderType === 'SL_M' || cleanLimit <= marketPrice) {
        shouldExecuteNow = true;
        execPrice = marketPrice;
      }
    }
  }

  if (cleanStopLoss > 0) {
    const referenceEntry = shouldExecuteNow ? execPrice : cleanLimit > 0 ? cleanLimit : marketPrice;
    if (cleanStopLoss >= referenceEntry) {
      throw new Error(
        `Attached Stop-Loss (₹${cleanStopLoss.toLocaleString('en-IN')}) must be below entry price (₹${referenceEntry.toLocaleString('en-IN')}).`
      );
    }
    assertWithinTenPercentBand(cleanStopLoss, referenceEntry, 'Attached Stop-Loss');
  }

  const orderId = generateOrderId();
  const cleanNote = [offMarketTag, note.trim()].filter(Boolean).join(' ').slice(0, 160);
  const ts = nowStamp();

  // PENDING order
  if (!shouldExecuteNow) {
    if (side === 'SELL') {
      if (!existingHolding || existingHolding.quantity < cleanQty) {
        throw new Error(
          `Insufficient ${productType} holdings. Available: ${existingHolding?.quantity ?? 0} shares.`
        );
      }
    } else {
      const estRef = orderType === 'SL_M' ? cleanTrigger : cleanLimit;
      const estTotal = estRef * cleanQty;
      if (estTotal > account.cashBalance) {
        throw new Error(
          `Insufficient virtual cash for pending order. Need ₹${estTotal.toLocaleString('en-IN')}.`
        );
      }
    }

    const pendingPrice = orderType === 'SL_M' ? cleanTrigger : cleanLimit;
    const pendingDoc: OrderDoc = {
      id: orderId,
      userId: account.uid,
      symbol,
      name: name.slice(0, 120),
      exchange,
      side,
      orderType,
      productType,
      quantity: cleanQty,
      price: pendingPrice,
      triggerPrice: cleanTrigger,
      stopLossPrice: cleanStopLoss,
      charges: 0,
      totalValue: Number((pendingPrice * cleanQty).toFixed(2)),
      realizedPnl: 0,
      status: 'PENDING',
      note: cleanNote,
      createdAt: ts,
      updatedAt: ts,
    };

    const nextState: LocalTraderState = {
      ...state,
      orders: [pendingDoc, ...state.orders],
    };
    saveLocalTraderState(nextState);

    const slSuffix =
      cleanStopLoss > 0 ? ` · Auto SL armed @ ₹${cleanStopLoss.toLocaleString('en-IN')}` : '';

    return {
      nextState,
      result: {
        status: 'PENDING',
        orderId,
        executionPrice: pendingDoc.price,
        charges: 0,
        realizedPnl: 0,
        message: `${orderType} ${side} queued for ${cleanQty} ${shortSymbol} @ ₹${pendingDoc.price.toLocaleString('en-IN')}${slSuffix}`,
      },
    };
  }

  // IMMEDIATE execution
  const tradeValue = Number((execPrice * cleanQty).toFixed(2));
  const chargeBreakdown = calculateIndianCharges(
    tradeValue,
    side,
    productType,
    account.brokerageEnabled
  );
  const charges = chargeBreakdown.total;

  let nextCash = account.cashBalance;
  let nextRealizedPnl = account.realizedPnl;
  let nextTotalTrades = account.totalTrades;
  let nextWinningTrades = account.winningTrades;
  let orderRealizedPnl = 0;
  let nextHoldings = [...state.holdings];

  if (side === 'BUY') {
    const totalDebit = Number((tradeValue + charges).toFixed(2));
    if (totalDebit > account.cashBalance) {
      throw new Error(
        `Insufficient virtual funds. Required ₹${totalDebit.toLocaleString('en-IN')}, Available ₹${account.cashBalance.toLocaleString('en-IN')}.`
      );
    }
    nextCash = Number((account.cashBalance - totalDebit).toFixed(2));

    const prevQty = existingHolding?.quantity ?? 0;
    const prevInvested = existingHolding?.investedValue ?? 0;
    const newQty = prevQty + cleanQty;
    const newInvested = Number((prevInvested + totalDebit).toFixed(2));
    const newAvg = Number((newInvested / newQty).toFixed(2));

    const updatedHolding: HoldingDoc = {
      id: holdingId,
      userId: account.uid,
      symbol,
      name: name.slice(0, 120),
      exchange,
      productType,
      quantity: newQty,
      avgPrice: newAvg,
      investedValue: newInvested,
      updatedAt: ts,
    };

    const idx = nextHoldings.findIndex((h) => h.id === holdingId);
    if (idx >= 0) nextHoldings[idx] = updatedHolding;
    else nextHoldings.push(updatedHolding);
  } else {
    if (!existingHolding || existingHolding.quantity < cleanQty) {
      throw new Error(
        `You only hold ${existingHolding?.quantity ?? 0} ${productType} shares of ${shortSymbol}.`
      );
    }
    const netCredit = Number((tradeValue - charges).toFixed(2));
    nextCash = Number((account.cashBalance + netCredit).toFixed(2));

    const costBasis = Number((existingHolding.avgPrice * cleanQty).toFixed(2));
    orderRealizedPnl = Number((netCredit - costBasis).toFixed(2));
    nextRealizedPnl = Number((account.realizedPnl + orderRealizedPnl).toFixed(2));
    nextTotalTrades = account.totalTrades + 1;
    if (orderRealizedPnl > 0) nextWinningTrades = account.winningTrades + 1;

    const remainingQty = existingHolding.quantity - cleanQty;
    if (remainingQty <= 0) {
      nextHoldings = nextHoldings.filter((h) => h.id !== holdingId);
    } else {
      const remainingInvested = Number((existingHolding.avgPrice * remainingQty).toFixed(2));
      nextHoldings = nextHoldings.map((h) =>
        h.id === holdingId
          ? { ...h, quantity: remainingQty, investedValue: remainingInvested, updatedAt: ts }
          : h
      );
    }
  }

  const executedOrder: OrderDoc = {
    id: orderId,
    userId: account.uid,
    symbol,
    name: name.slice(0, 120),
    exchange,
    side,
    orderType,
    productType,
    quantity: cleanQty,
    price: execPrice,
    triggerPrice: cleanTrigger,
    stopLossPrice: cleanStopLoss,
    charges,
    totalValue: tradeValue,
    realizedPnl: orderRealizedPnl,
    status: 'EXECUTED',
    note: cleanNote,
    createdAt: ts,
    updatedAt: ts,
  };

  const nextOrders = [executedOrder, ...state.orders];
  let stopLossOrderId: string | undefined;

  if (side === 'BUY' && cleanStopLoss > 0) {
    stopLossOrderId = generateOrderId();
    const slOrder: OrderDoc = {
      id: stopLossOrderId,
      userId: account.uid,
      symbol,
      name: name.slice(0, 120),
      exchange,
      side: 'SELL',
      orderType: 'SL_M',
      productType,
      quantity: cleanQty,
      price: cleanStopLoss,
      triggerPrice: cleanStopLoss,
      stopLossPrice: 0,
      charges: 0,
      totalValue: Number((cleanStopLoss * cleanQty).toFixed(2)),
      realizedPnl: 0,
      status: 'PENDING',
      note: `Auto SL for ${orderId}`,
      createdAt: ts,
      updatedAt: ts,
    };
    nextOrders.unshift(slOrder);
  }

  const nextState: LocalTraderState = {
    ...state,
    account: {
      ...account,
      cashBalance: nextCash,
      realizedPnl: nextRealizedPnl,
      totalTrades: nextTotalTrades,
      winningTrades: nextWinningTrades,
      updatedAt: ts,
    },
    holdings: nextHoldings,
    orders: nextOrders,
  };
  saveLocalTraderState(nextState);

  const slSuffix =
    cleanStopLoss > 0 ? ` · SL armed @ ₹${cleanStopLoss.toLocaleString('en-IN')}` : '';
  const modeSuffix = offMarketTag ? ` ${offMarketTag}` : '';

  return {
    nextState,
    result: {
      status: 'EXECUTED',
      orderId,
      stopLossOrderId,
      executionPrice: execPrice,
      charges,
      realizedPnl: orderRealizedPnl,
      message: `${side} ${cleanQty} ${shortSymbol} filled @ ₹${execPrice.toLocaleString('en-IN')}${modeSuffix}${slSuffix}`,
    },
  };
}

export function localExecutePendingOrder(
  state: LocalTraderState,
  order: OrderDoc,
  triggerLtp: number
): { nextState: LocalTraderState; executed: boolean } {
  const holdingId = toSafeDocId(`${order.symbol}_${order.productType}`);
  const existingHolding = state.holdings.find((h) => h.id === holdingId);
  const tradeValue = Number((triggerLtp * order.quantity).toFixed(2));
  const charges = calculateIndianCharges(
    tradeValue,
    order.side,
    order.productType,
    state.account.brokerageEnabled
  ).total;
  const ts = nowStamp();

  let nextCash = state.account.cashBalance;
  let nextRealizedPnl = state.account.realizedPnl;
  let nextTotalTrades = state.account.totalTrades;
  let nextWinningTrades = state.account.winningTrades;
  let orderRealizedPnl = 0;
  let nextHoldings = [...state.holdings];

  if (order.side === 'BUY') {
    const totalDebit = Number((tradeValue + charges).toFixed(2));
    if (totalDebit > state.account.cashBalance) {
      const nextOrders = state.orders.map((o) =>
        o.id === order.id ? { ...o, status: 'CANCELLED' as const, updatedAt: ts } : o
      );
      const nextState = { ...state, orders: nextOrders };
      saveLocalTraderState(nextState);
      return { nextState, executed: false };
    }
    nextCash = Number((state.account.cashBalance - totalDebit).toFixed(2));
    const newQty = (existingHolding?.quantity ?? 0) + order.quantity;
    const newInvested = Number(((existingHolding?.investedValue ?? 0) + totalDebit).toFixed(2));
    const newAvg = Number((newInvested / newQty).toFixed(2));
    const updated: HoldingDoc = {
      id: holdingId,
      userId: state.account.uid,
      symbol: order.symbol,
      name: order.name,
      exchange: order.exchange,
      productType: order.productType,
      quantity: newQty,
      avgPrice: newAvg,
      investedValue: newInvested,
      updatedAt: ts,
    };
    const idx = nextHoldings.findIndex((h) => h.id === holdingId);
    if (idx >= 0) nextHoldings[idx] = updated;
    else nextHoldings.push(updated);
  } else {
    if (!existingHolding || existingHolding.quantity < order.quantity) {
      const nextOrders = state.orders.map((o) =>
        o.id === order.id ? { ...o, status: 'CANCELLED' as const, updatedAt: ts } : o
      );
      const nextState = { ...state, orders: nextOrders };
      saveLocalTraderState(nextState);
      return { nextState, executed: false };
    }
    const netCredit = Number((tradeValue - charges).toFixed(2));
    nextCash = Number((state.account.cashBalance + netCredit).toFixed(2));
    orderRealizedPnl = Number((netCredit - existingHolding.avgPrice * order.quantity).toFixed(2));
    nextRealizedPnl = Number((state.account.realizedPnl + orderRealizedPnl).toFixed(2));
    nextTotalTrades = state.account.totalTrades + 1;
    if (orderRealizedPnl > 0) nextWinningTrades = state.account.winningTrades + 1;

    const remQty = existingHolding.quantity - order.quantity;
    if (remQty <= 0) {
      nextHoldings = nextHoldings.filter((h) => h.id !== holdingId);
    } else {
      nextHoldings = nextHoldings.map((h) =>
        h.id === holdingId
          ? {
              ...h,
              quantity: remQty,
              investedValue: Number((existingHolding.avgPrice * remQty).toFixed(2)),
              updatedAt: ts,
            }
          : h
      );
    }
  }

  const nextOrders = state.orders.map((o) =>
    o.id === order.id
      ? {
          ...o,
          status: 'EXECUTED' as const,
          price: triggerLtp,
          charges,
          totalValue: tradeValue,
          realizedPnl: orderRealizedPnl,
          updatedAt: ts,
        }
      : o
  );

  const attachedSl =
    order.side === 'BUY' && typeof order.stopLossPrice === 'number' && order.stopLossPrice > 0
      ? Number(order.stopLossPrice.toFixed(2))
      : 0;
  if (attachedSl > 0 && attachedSl < triggerLtp) {
    nextOrders.unshift({
      id: generateOrderId(),
      userId: state.account.uid,
      symbol: order.symbol,
      name: order.name,
      exchange: order.exchange,
      side: 'SELL',
      orderType: 'SL_M',
      productType: order.productType,
      quantity: order.quantity,
      price: attachedSl,
      triggerPrice: attachedSl,
      stopLossPrice: 0,
      charges: 0,
      totalValue: Number((attachedSl * order.quantity).toFixed(2)),
      realizedPnl: 0,
      status: 'PENDING',
      note: `Auto SL for ${order.id}`,
      createdAt: ts,
      updatedAt: ts,
    });
  }

  const nextState: LocalTraderState = {
    ...state,
    account: {
      ...state.account,
      cashBalance: nextCash,
      realizedPnl: nextRealizedPnl,
      totalTrades: nextTotalTrades,
      winningTrades: nextWinningTrades,
      updatedAt: ts,
    },
    holdings: nextHoldings,
    orders: nextOrders,
  };
  saveLocalTraderState(nextState);
  return { nextState, executed: true };
}

export function localCancelPendingOrder(
  state: LocalTraderState,
  orderId: string
): LocalTraderState {
  const ts = nowStamp();
  const nextState: LocalTraderState = {
    ...state,
    orders: state.orders.map((o) =>
      o.id === orderId ? { ...o, status: 'CANCELLED', updatedAt: ts } : o
    ),
  };
  saveLocalTraderState(nextState);
  return nextState;
}

export function localModifyPendingOrder(
  state: LocalTraderState,
  order: OrderDoc,
  updates: { quantity: number; price: number; triggerPrice: number }
): LocalTraderState {
  const cleanQty = Math.floor(updates.quantity);
  const cleanPrice = Number(updates.price.toFixed(2));
  const cleanTrigger = Number(Math.max(0, updates.triggerPrice).toFixed(2));
  if (!Number.isFinite(cleanQty) || cleanQty <= 0) {
    throw new Error('Quantity must be a positive whole number.');
  }
  if (!Number.isFinite(cleanPrice) || cleanPrice <= 0) {
    throw new Error('Enter a valid order price.');
  }
  const ts = nowStamp();
  const nextState: LocalTraderState = {
    ...state,
    orders: state.orders.map((o) =>
      o.id === order.id
        ? {
            ...o,
            quantity: cleanQty,
            price: order.orderType === 'SL_M' ? cleanTrigger : cleanPrice,
            triggerPrice: cleanTrigger,
            updatedAt: ts,
          }
        : o
    ),
  };
  saveLocalTraderState(nextState);
  return nextState;
}

export function localCreateAlert(
  state: LocalTraderState,
  symbol: string,
  name: string,
  condition: AlertCondition,
  targetPrice: number
): LocalTraderState {
  const cleanTarget = Number(targetPrice.toFixed(2));
  if (!Number.isFinite(cleanTarget) || cleanTarget <= 0) {
    throw new Error('Enter a valid alert price.');
  }
  const ts = nowStamp();
  const alert: PriceAlertDoc = {
    id: `ALT-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
    userId: state.account.uid,
    symbol,
    name: name.slice(0, 120),
    condition,
    targetPrice: cleanTarget,
    status: 'ACTIVE',
    createdAt: ts,
    updatedAt: ts,
  };
  const nextState: LocalTraderState = {
    ...state,
    alerts: [alert, ...state.alerts],
  };
  saveLocalTraderState(nextState);
  return nextState;
}

export function localDeleteAlert(state: LocalTraderState, alertId: string): LocalTraderState {
  const nextState: LocalTraderState = {
    ...state,
    alerts: state.alerts.filter((a) => a.id !== alertId),
  };
  saveLocalTraderState(nextState);
  return nextState;
}

export function localTriggerAlert(state: LocalTraderState, alertId: string): LocalTraderState {
  const ts = nowStamp();
  const nextState: LocalTraderState = {
    ...state,
    alerts: state.alerts.map((a) =>
      a.id === alertId ? { ...a, status: 'TRIGGERED', updatedAt: ts } : a
    ),
  };
  saveLocalTraderState(nextState);
  return nextState;
}

export function localUpdateWatchlistSymbols(
  state: LocalTraderState,
  watchlistId: string,
  symbols: string[]
): LocalTraderState {
  const unique = Array.from(new Set(symbols)).slice(0, 50);
  const ts = nowStamp();
  const nextState: LocalTraderState = {
    ...state,
    watchlists: state.watchlists.map((w) =>
      w.id === watchlistId ? { ...w, symbols: unique, updatedAt: ts } : w
    ),
  };
  saveLocalTraderState(nextState);
  return nextState;
}

export function localCreateWatchlist(
  state: LocalTraderState,
  name: string
): { nextState: LocalTraderState; newId: string } {
  const cleanName = name.trim().slice(0, 40);
  if (!cleanName) throw new Error('Watchlist name cannot be empty.');
  const newId = `wl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
  const ts = nowStamp();
  const nextState: LocalTraderState = {
    ...state,
    watchlists: [
      ...state.watchlists,
      {
        id: newId,
        userId: state.account.uid,
        name: cleanName,
        symbols: [],
        sortOrder: state.watchlists.length,
        createdAt: ts,
        updatedAt: ts,
      },
    ],
  };
  saveLocalTraderState(nextState);
  return { nextState, newId };
}

export function localRemoveWatchlist(
  state: LocalTraderState,
  watchlistId: string
): LocalTraderState {
  const nextState: LocalTraderState = {
    ...state,
    watchlists: state.watchlists.filter((w) => w.id !== watchlistId),
  };
  saveLocalTraderState(nextState);
  return nextState;
}

export function localToggleBrokerage(
  state: LocalTraderState,
  enabled: boolean
): LocalTraderState {
  const ts = nowStamp();
  const nextState: LocalTraderState = {
    ...state,
    account: {
      ...state.account,
      brokerageEnabled: enabled,
      updatedAt: ts,
    },
  };
  saveLocalTraderState(nextState);
  return nextState;
}

export function localResetAccount(state: LocalTraderState): LocalTraderState {
  const ts = nowStamp();
  const nextState: LocalTraderState = {
    ...state,
    account: {
      ...state.account,
      cashBalance: INITIAL_VIRTUAL_CAPITAL,
      initialCapital: INITIAL_VIRTUAL_CAPITAL,
      realizedPnl: 0,
      totalTrades: 0,
      winningTrades: 0,
      resetCount: (state.account.resetCount ?? 0) + 1,
      updatedAt: ts,
    },
    holdings: [],
    orders: [],
    alerts: [],
  };
  saveLocalTraderState(nextState);
  return nextState;
}
