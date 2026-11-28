import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  calculateIndianCharges,
  generateOrderId,
  INITIAL_VIRTUAL_CAPITAL,
  toSafeDocId,
} from '../lib/formatters';
import type {
  AlertCondition,
  HoldingDoc,
  OrderDoc,
  OrderSide,
  OrderType,
  ProductType,
  UserAccountDoc,
} from '../types/market';

export const DEFAULT_WATCHLISTS = [
  {
    id: 'wl_nifty_leaders',
    name: 'Nifty Leaders',
    sortOrder: 0,
    symbols: [
      'RELIANCE.NS',
      'TCS.NS',
      'HDFCBANK.NS',
      'ICICIBANK.NS',
      'INFY.NS',
      'SBIN.NS',
      'BHARTIARTL.NS',
      'ITC.NS',
      'LT.NS',
      'BAJFINANCE.NS',
    ],
  },
  {
    id: 'wl_high_momentum',
    name: 'Active & Defence',
    sortOrder: 1,
    symbols: [
      'TRENT.NS',
      'HAL.NS',
      'BEL.NS',
      'M&M.NS',
      'MARUTI.NS',
      'TATASTEEL.NS',
      'TATAPOWER.NS',
      'ADANIENT.NS',
      'SUNPHARMA.NS',
      'ETERNAL.NS',
    ],
  },
];

function safeDisplayName(user: User): string {
  const raw = (user.displayName || user.email?.split('@')[0] || 'StockerPro Trader').trim();
  return raw.slice(0, 60) || 'StockerPro Trader';
}

export async function initializeUserAccount(user: User): Promise<void> {
  const userPath = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);

  let snap;
  try {
    snap = await getDoc(userRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userPath);
  }

  if (!snap.exists()) {
    const displayName = safeDisplayName(user);
    const email = (user.email || '').slice(0, 120);
    const photoURL = (user.photoURL || '').slice(0, 500);

    try {
      await setDoc(userRef, {
        uid: user.uid,
        displayName,
        email,
        photoURL,
        cashBalance: INITIAL_VIRTUAL_CAPITAL,
        initialCapital: INITIAL_VIRTUAL_CAPITAL,
        realizedPnl: 0,
        totalTrades: 0,
        winningTrades: 0,
        brokerageEnabled: true,
        resetCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, userPath);
    }

    // Create default watchlists & public leaderboard entry now that parent user exists
    const batch = writeBatch(db);
    for (const wl of DEFAULT_WATCHLISTS) {
      const wlRef = doc(db, 'users', user.uid, 'watchlists', wl.id);
      batch.set(wlRef, {
        userId: user.uid,
        name: wl.name,
        symbols: wl.symbols,
        sortOrder: wl.sortOrder,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    const lbRef = doc(db, 'leaderboard', user.uid);
    batch.set(lbRef, {
      userId: user.uid,
      displayName,
      netWorth: INITIAL_VIRTUAL_CAPITAL,
      returnPercent: 0,
      totalTrades: 0,
      winRate: 0,
      isPublic: true,
      updatedAt: serverTimestamp(),
    });

    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `users/${user.uid}/watchlists`);
    }
  }
}

export interface PlaceOrderParams {
  account: UserAccountDoc;
  holdings: HoldingDoc[];
  symbol: string;
  name: string;
  exchange: 'NSE' | 'BSE';
  side: OrderSide;
  orderType: OrderType;
  productType: ProductType;
  quantity: number;
  marketPrice: number;
  limitPrice?: number;
  triggerPrice?: number;
  stopLossPrice?: number;
  isMarketOpen?: boolean;
  allowOffMarketFill?: boolean;
  note?: string;
}

export interface PlaceOrderResult {
  status: 'EXECUTED' | 'PENDING';
  orderId: string;
  stopLossOrderId?: string;
  executionPrice: number;
  charges: number;
  realizedPnl: number;
  message: string;
}

function assertWithinTenPercentBand(price: number, marketPrice: number, label: string): void {
  const minAllowed = Number((marketPrice * 0.9).toFixed(2));
  const maxAllowed = Number((marketPrice * 1.1).toFixed(2));
  // Small ₹0.05 cushion for NSE tick rounding
  if (price < minAllowed - 0.05 || price > maxAllowed + 0.05) {
    throw new Error(
      `${label} must be within -10% (₹${minAllowed.toLocaleString('en-IN')}) to +10% (₹${maxAllowed.toLocaleString('en-IN')}) of LTP.`
    );
  }
}

export async function placeSimulatedOrder(params: PlaceOrderParams): Promise<PlaceOrderResult> {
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

  // Determine whether this order executes immediately against real-time LTP or off-market custom price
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
    } else if (!isMarketOpen) {
      // Queue AMO / Pending Limit order at the chosen -10% to +10% custom price
      shouldExecuteNow = false;
    } else if (side === 'BUY' && cleanLimit >= marketPrice) {
      shouldExecuteNow = true;
      execPrice = marketPrice;
    } else if (side === 'SELL' && cleanLimit <= marketPrice) {
      shouldExecuteNow = true;
      execPrice = marketPrice;
    }
  } else if (orderType === 'SL' || orderType === 'SL_M') {
    if (isMarketOpen) {
      if (side === 'BUY' && marketPrice >= cleanTrigger) {
        if (orderType === 'SL_M' || marketPrice <= cleanLimit) {
          shouldExecuteNow = true;
          execPrice = marketPrice;
        }
      } else if (side === 'SELL' && marketPrice <= cleanTrigger) {
        if (orderType === 'SL_M' || marketPrice >= cleanLimit) {
          shouldExecuteNow = true;
          execPrice = marketPrice;
        }
      }
    }
  }

  const effectivePrice = Number(
    (shouldExecuteNow ? execPrice : orderType === 'SL_M' ? cleanTrigger : cleanLimit).toFixed(2)
  );

  if (cleanStopLoss > 0) {
    if (cleanStopLoss >= effectivePrice) {
      throw new Error(
        `Attached Stop-Loss (₹${cleanStopLoss.toLocaleString('en-IN')}) must be lower than your Buy price (₹${effectivePrice.toLocaleString('en-IN')}).`
      );
    }
  }

  const turnover = Number((effectivePrice * cleanQty).toFixed(2));
  const chargeInfo = calculateIndianCharges(
    turnover,
    side,
    productType,
    account.brokerageEnabled
  );

  // Validate funds / holdings
  if (side === 'BUY') {
    const requiredCash = Number((turnover + chargeInfo.total).toFixed(2));
    if (requiredCash > account.cashBalance) {
      throw new Error(
        `Insufficient virtual cash. Required ₹${requiredCash.toLocaleString('en-IN')}, available ₹${account.cashBalance.toLocaleString('en-IN')}.`
      );
    }
  } else {
    if (!existingHolding || existingHolding.quantity < cleanQty) {
      throw new Error(
        `Insufficient ${productType} shares of ${shortSymbol} to sell. Held: ${existingHolding?.quantity ?? 0}.`
      );
    }
  }

  const orderId = generateOrderId();
  const orderRef = doc(db, 'users', account.uid, 'orders', orderId);
  const rawNote = [offMarketTag, note.trim()].filter(Boolean).join(' ');
  const cleanNote = rawNote.slice(0, 200);
  const cleanName = name.trim().slice(0, 120) || symbol;

  if (!shouldExecuteNow) {
    try {
      await setDoc(orderRef, {
        userId: account.uid,
        symbol,
        name: cleanName,
        exchange,
        side,
        orderType,
        productType,
        quantity: cleanQty,
        price: effectivePrice,
        triggerPrice: cleanTrigger,
        stopLossPrice: cleanStopLoss,
        charges: chargeInfo.total,
        totalValue: turnover,
        realizedPnl: 0,
        status: 'PENDING',
        note: cleanNote,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `users/${account.uid}/orders/${orderId}`);
    }

    const slSuffix =
      cleanStopLoss > 0 ? ` with Auto SL @ ₹${cleanStopLoss.toLocaleString('en-IN')}` : '';

    return {
      status: 'PENDING',
      orderId,
      executionPrice: effectivePrice,
      charges: chargeInfo.total,
      realizedPnl: 0,
      message: `${side} ${orderType} order queued for ${cleanQty} ${shortSymbol} @ ₹${effectivePrice.toLocaleString('en-IN')}${slSuffix}.`,
    };
  }

  // Immediate execution via atomic Firestore batch
  const batch = writeBatch(db);
  const userRef = doc(db, 'users', account.uid);
  const holdingRef = doc(db, 'users', account.uid, 'holdings', holdingId);

  let nextCash = account.cashBalance;
  let nextRealizedPnl = account.realizedPnl;
  let nextWinningTrades = account.winningTrades;
  let tradeRealizedPnl = 0;

  if (side === 'BUY') {
    nextCash = Number(Math.max(0, account.cashBalance - (turnover + chargeInfo.total)).toFixed(2));
    if (existingHolding) {
      const nextQty = existingHolding.quantity + cleanQty;
      const nextInvested = Number((existingHolding.investedValue + turnover).toFixed(2));
      const nextAvg = Number((nextInvested / nextQty).toFixed(2));
      batch.update(holdingRef, {
        quantity: nextQty,
        avgPrice: nextAvg,
        investedValue: nextInvested,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(holdingRef, {
        userId: account.uid,
        symbol,
        name: cleanName,
        exchange,
        productType,
        quantity: cleanQty,
        avgPrice: effectivePrice,
        investedValue: turnover,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } else {
    // SELL
    const proceeds = Number(Math.max(0, turnover - chargeInfo.total).toFixed(2));
    nextCash = Number((account.cashBalance + proceeds).toFixed(2));
    const costBasis = Number(((existingHolding?.avgPrice ?? effectivePrice) * cleanQty).toFixed(2));
    tradeRealizedPnl = Number((turnover - costBasis - chargeInfo.total).toFixed(2));
    nextRealizedPnl = Number((account.realizedPnl + tradeRealizedPnl).toFixed(2));
    if (tradeRealizedPnl > 0) {
      nextWinningTrades += 1;
    }

    const remainingQty = (existingHolding?.quantity ?? cleanQty) - cleanQty;
    if (remainingQty <= 0) {
      batch.delete(holdingRef);
    } else {
      const remainingInvested = Number(
        ((existingHolding?.avgPrice ?? effectivePrice) * remainingQty).toFixed(2)
      );
      batch.update(holdingRef, {
        quantity: remainingQty,
        avgPrice: existingHolding?.avgPrice ?? effectivePrice,
        investedValue: remainingInvested,
        updatedAt: serverTimestamp(),
      });
    }
  }

  batch.update(userRef, {
    cashBalance: nextCash,
    realizedPnl: nextRealizedPnl,
    totalTrades: account.totalTrades + 1,
    winningTrades: nextWinningTrades,
    updatedAt: serverTimestamp(),
  });

  batch.set(orderRef, {
    userId: account.uid,
    symbol,
    name: cleanName,
    exchange,
    side,
    orderType,
    productType,
    quantity: cleanQty,
    price: effectivePrice,
    triggerPrice: cleanTrigger,
    stopLossPrice: cleanStopLoss,
    charges: chargeInfo.total,
    totalValue: turnover,
    realizedPnl: tradeRealizedPnl,
    status: 'EXECUTED',
    note: cleanNote,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // Atomically attach a protective PENDING SELL SL-M order when Stop-Loss is enabled on a BUY
  let stopLossOrderId: string | undefined;
  if (side === 'BUY' && cleanStopLoss > 0) {
    stopLossOrderId = generateOrderId();
    const slOrderRef = doc(db, 'users', account.uid, 'orders', stopLossOrderId);
    const slTurnover = Number((cleanStopLoss * cleanQty).toFixed(2));
    const slCharges = calculateIndianCharges(
      slTurnover,
      'SELL',
      productType,
      account.brokerageEnabled
    ).total;
    const slPct = (((cleanStopLoss - effectivePrice) / effectivePrice) * 100).toFixed(1);
    batch.set(slOrderRef, {
      userId: account.uid,
      symbol,
      name: cleanName,
      exchange,
      side: 'SELL',
      orderType: 'SL_M',
      productType,
      quantity: cleanQty,
      price: cleanStopLoss,
      triggerPrice: cleanStopLoss,
      stopLossPrice: 0,
      charges: slCharges,
      totalValue: slTurnover,
      realizedPnl: 0,
      status: 'PENDING',
      note: `Auto SL (${slPct}%) protecting ${shortSymbol} @ ₹${effectivePrice.toLocaleString('en-IN')}`.slice(0, 200),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${account.uid}/orders/${orderId}`);
  }

  const slMsg = stopLossOrderId
    ? ` · Protective SL armed @ ₹${cleanStopLoss.toLocaleString('en-IN')}`
    : '';

  return {
    status: 'EXECUTED',
    orderId,
    stopLossOrderId,
    executionPrice: effectivePrice,
    charges: chargeInfo.total,
    realizedPnl: tradeRealizedPnl,
    message: `${side} ${cleanQty} ${shortSymbol} executed at ₹${effectivePrice.toLocaleString('en-IN')}${slMsg}.`,
  };
}

export async function executeTriggeredPendingOrder(
  account: UserAccountDoc,
  holdings: HoldingDoc[],
  order: OrderDoc,
  livePrice: number
): Promise<boolean> {
  const holdingId = toSafeDocId(`${order.symbol}_${order.productType}`);
  const existingHolding = holdings.find((h) => h.id === holdingId);
  const execPrice = Number(livePrice.toFixed(2));
  const turnover = Number((execPrice * order.quantity).toFixed(2));
  const charges = calculateIndianCharges(
    turnover,
    order.side,
    order.productType,
    account.brokerageEnabled
  ).total;

  // Validate liquidity / shares before auto-executing
  if (order.side === 'BUY' && turnover + charges > account.cashBalance) {
    return false;
  }
  if (order.side === 'SELL' && (!existingHolding || existingHolding.quantity < order.quantity)) {
    return false;
  }

  const batch = writeBatch(db);
  const userRef = doc(db, 'users', account.uid);
  const orderRef = doc(db, 'users', account.uid, 'orders', order.id);
  const holdingRef = doc(db, 'users', account.uid, 'holdings', holdingId);

  let nextCash = account.cashBalance;
  let nextRealizedPnl = account.realizedPnl;
  let nextWinningTrades = account.winningTrades;
  let tradeRealizedPnl = 0;

  if (order.side === 'BUY') {
    nextCash = Number(Math.max(0, account.cashBalance - (turnover + charges)).toFixed(2));
    if (existingHolding) {
      const nextQty = existingHolding.quantity + order.quantity;
      const nextInvested = Number((existingHolding.investedValue + turnover).toFixed(2));
      batch.update(holdingRef, {
        quantity: nextQty,
        avgPrice: Number((nextInvested / nextQty).toFixed(2)),
        investedValue: nextInvested,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(holdingRef, {
        userId: account.uid,
        symbol: order.symbol,
        name: order.name,
        exchange: order.exchange,
        productType: order.productType,
        quantity: order.quantity,
        avgPrice: execPrice,
        investedValue: turnover,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } else {
    const proceeds = Number(Math.max(0, turnover - charges).toFixed(2));
    nextCash = Number((account.cashBalance + proceeds).toFixed(2));
    const costBasis = Number(((existingHolding?.avgPrice ?? execPrice) * order.quantity).toFixed(2));
    tradeRealizedPnl = Number((turnover - costBasis - charges).toFixed(2));
    nextRealizedPnl = Number((account.realizedPnl + tradeRealizedPnl).toFixed(2));
    if (tradeRealizedPnl > 0) nextWinningTrades += 1;

    const remainingQty = (existingHolding?.quantity ?? order.quantity) - order.quantity;
    if (remainingQty <= 0) {
      batch.delete(holdingRef);
    } else {
      batch.update(holdingRef, {
        quantity: remainingQty,
        avgPrice: existingHolding?.avgPrice ?? execPrice,
        investedValue: Number(((existingHolding?.avgPrice ?? execPrice) * remainingQty).toFixed(2)),
        updatedAt: serverTimestamp(),
      });
    }
  }

  batch.update(userRef, {
    cashBalance: nextCash,
    realizedPnl: nextRealizedPnl,
    totalTrades: account.totalTrades + 1,
    winningTrades: nextWinningTrades,
    updatedAt: serverTimestamp(),
  });

  batch.update(orderRef, {
    status: 'EXECUTED',
    price: execPrice,
    charges,
    totalValue: turnover,
    realizedPnl: tradeRealizedPnl,
    updatedAt: serverTimestamp(),
  });

  // If this triggered BUY order carried an attached Stop-Loss, arm the protective SELL SL-M atomically
  const attachedSL = order.stopLossPrice ?? 0;
  if (order.side === 'BUY' && attachedSL > 0 && attachedSL < execPrice) {
    const slOrderId = generateOrderId();
    const slOrderRef = doc(db, 'users', account.uid, 'orders', slOrderId);
    const slTurnover = Number((attachedSL * order.quantity).toFixed(2));
    const slCharges = calculateIndianCharges(
      slTurnover,
      'SELL',
      order.productType,
      account.brokerageEnabled
    ).total;
    const shortSym = order.symbol.replace(/\.(NS|BO)$/, '');
    const slPct = (((attachedSL - execPrice) / execPrice) * 100).toFixed(1);
    batch.set(slOrderRef, {
      userId: account.uid,
      symbol: order.symbol,
      name: order.name,
      exchange: order.exchange,
      side: 'SELL',
      orderType: 'SL_M',
      productType: order.productType,
      quantity: order.quantity,
      price: attachedSL,
      triggerPrice: attachedSL,
      stopLossPrice: 0,
      charges: slCharges,
      totalValue: slTurnover,
      realizedPnl: 0,
      status: 'PENDING',
      note: `Auto SL (${slPct}%) protecting ${shortSym} @ ₹${execPrice.toLocaleString('en-IN')}`.slice(0, 200),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${account.uid}/orders/${order.id}`);
  }
}

export async function cancelPendingOrder(uid: string, orderId: string): Promise<void> {
  const path = `users/${uid}/orders/${orderId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'orders', orderId), {
      status: 'CANCELLED',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function modifyPendingOrder(
  uid: string,
  order: OrderDoc,
  updates: {
    quantity: number;
    price: number;
    triggerPrice: number;
    stopLossPrice?: number;
    note: string;
  }
): Promise<void> {
  const cleanQty = Math.floor(updates.quantity);
  const cleanPrice = Number(updates.price.toFixed(2));
  const cleanTrigger = Number(Math.max(0, updates.triggerPrice).toFixed(2));
  const cleanSL = Number(Math.max(0, updates.stopLossPrice ?? order.stopLossPrice ?? 0).toFixed(2));
  if (!Number.isFinite(cleanQty) || cleanQty <= 0) {
    throw new Error('Quantity must be a positive whole number.');
  }
  if (!Number.isFinite(cleanPrice) || cleanPrice <= 0) {
    throw new Error('Price must be greater than zero.');
  }
  if (order.side === 'BUY' && cleanSL > 0 && cleanSL >= cleanPrice) {
    throw new Error('Attached Stop-Loss must be lower than the Buy order price.');
  }
  const totalValue = Number(
    (cleanQty * (order.orderType === 'SL_M' ? cleanTrigger || cleanPrice : cleanPrice)).toFixed(2)
  );
  const path = `users/${uid}/orders/${order.id}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'orders', order.id), {
      quantity: cleanQty,
      price: cleanPrice,
      triggerPrice: cleanTrigger,
      stopLossPrice: order.side === 'BUY' ? cleanSL : 0,
      totalValue,
      note: updates.note.trim().slice(0, 200),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function createPriceAlert(
  uid: string,
  symbol: string,
  name: string,
  condition: AlertCondition,
  targetPrice: number
): Promise<string> {
  const cleanPrice = Number(targetPrice.toFixed(2));
  if (!Number.isFinite(cleanPrice) || cleanPrice <= 0) {
    throw new Error('Enter a valid positive alert price.');
  }
  const alertId = `ALRT_${Date.now()}_${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  const path = `users/${uid}/alerts/${alertId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'alerts', alertId), {
      userId: uid,
      symbol,
      name: (name || symbol).trim().slice(0, 120),
      condition,
      targetPrice: cleanPrice,
      status: 'ACTIVE',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return alertId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function triggerPriceAlert(uid: string, alertId: string): Promise<void> {
  const path = `users/${uid}/alerts/${alertId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'alerts', alertId), {
      status: 'TRIGGERED',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deletePriceAlert(uid: string, alertId: string): Promise<void> {
  const path = `users/${uid}/alerts/${alertId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'alerts', alertId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function updateWatchlistSymbols(
  uid: string,
  watchlistId: string,
  symbols: string[]
): Promise<void> {
  const bounded = Array.from(new Set(symbols)).slice(0, 50);
  const path = `users/${uid}/watchlists/${watchlistId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'watchlists', watchlistId), {
      symbols: bounded,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function createWatchlist(
  uid: string,
  name: string,
  sortOrder: number
): Promise<string> {
  const cleanName = name.trim().slice(0, 40);
  if (!cleanName) throw new Error('Watchlist name cannot be empty.');
  const id = `wl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const path = `users/${uid}/watchlists/${id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'watchlists', id), {
      userId: uid,
      name: cleanName,
      symbols: ['RELIANCE.NS', 'TCS.NS', 'HDFCBANK.NS'],
      sortOrder: Math.min(100, Math.max(0, sortOrder)),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function removeWatchlist(uid: string, watchlistId: string): Promise<void> {
  const path = `users/${uid}/watchlists/${watchlistId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'watchlists', watchlistId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function toggleBrokeragePreference(uid: string, enabled: boolean): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      brokerageEnabled: enabled,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function resetVirtualAccount(account: UserAccountDoc): Promise<void> {
  const uid = account.uid;
  const holdingsPath = `users/${uid}/holdings`;
  const ordersPath = `users/${uid}/orders`;

  let holdingsSnap;
  let ordersSnap;
  try {
    holdingsSnap = await getDocs(
      query(collection(db, 'users', uid, 'holdings'), where('userId', '==', uid))
    );
    ordersSnap = await getDocs(
      query(collection(db, 'users', uid, 'orders'), where('userId', '==', uid))
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, holdingsPath);
  }

  const batch = writeBatch(db);
  holdingsSnap.forEach((docSnap) => batch.delete(docSnap.ref));
  ordersSnap.forEach((docSnap) => batch.delete(docSnap.ref));

  batch.update(doc(db, 'users', uid), {
    cashBalance: INITIAL_VIRTUAL_CAPITAL,
    realizedPnl: 0,
    totalTrades: 0,
    winningTrades: 0,
    resetCount: account.resetCount + 1,
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'leaderboard', uid), {
    userId: uid,
    displayName: account.displayName.slice(0, 60) || 'StockerPro Trader',
    netWorth: INITIAL_VIRTUAL_CAPITAL,
    returnPercent: 0,
    totalTrades: 0,
    winRate: 0,
    isPublic: true,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, ordersPath);
  }
}

export async function syncLeaderboardSnapshot(
  uid: string,
  displayName: string,
  netWorth: number,
  totalTrades: number,
  winningTrades: number
): Promise<void> {
  const safeNetWorth = Number(Math.max(0, netWorth).toFixed(2));
  const returnPercent = Number(
    (((safeNetWorth - INITIAL_VIRTUAL_CAPITAL) / INITIAL_VIRTUAL_CAPITAL) * 100).toFixed(2)
  );
  const winRate =
    totalTrades > 0
      ? Number(Math.min(100, Math.max(0, (winningTrades / totalTrades) * 100)).toFixed(1))
      : 0;

  const lbRef = doc(db, 'leaderboard', uid);
  const path = `leaderboard/${uid}`;
  try {
    const existing = await getDoc(lbRef);
    const payload = {
      userId: uid,
      displayName: displayName.slice(0, 60) || 'StockerPro Trader',
      netWorth: safeNetWorth,
      returnPercent,
      totalTrades,
      winRate,
      isPublic: true,
      updatedAt: serverTimestamp(),
    };
    if (existing.exists()) {
      await updateDoc(lbRef, {
        displayName: payload.displayName,
        netWorth: payload.netWorth,
        returnPercent: payload.returnPercent,
        totalTrades: payload.totalTrades,
        winRate: payload.winRate,
        isPublic: true,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(lbRef, payload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
