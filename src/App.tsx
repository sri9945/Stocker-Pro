import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { collection, doc, onSnapshot, query, where } from 'firebase/firestore';
import {
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  LogOut,
  Plus,
  Star,
  X,
} from 'lucide-react';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from './lib/firebase';
import {
  fetchLiveQuotes,
  fetchMarketIndices,
  fetchMarketMovers,
  fetchMarketNews,
  fetchMarketSentiment,
  fetchStockChart,
  fetchStockFundamentals,
} from './services/marketApi';
import {
  cancelPendingOrder,
  createPriceAlert,
  createWatchlist,
  DEFAULT_WATCHLISTS,
  deletePriceAlert,
  executeTriggeredPendingOrder,
  initializeUserAccount,
  modifyPendingOrder,
  placeSimulatedOrder,
  removeWatchlist,
  resetVirtualAccount,
  syncLeaderboardSnapshot,
  toggleBrokeragePreference,
  triggerPriceAlert,
  updateWatchlistSymbols,
} from './services/tradingService';
import { formatINR, INITIAL_VIRTUAL_CAPITAL } from './lib/formatters';
import type {
  AlertCondition,
  CandlePoint,
  HoldingDoc,
  LeaderboardEntryDoc,
  LiveQuote,
  MarketSentimentResponse,
  MarketStatus,
  NewsArticle,
  OrderDoc,
  OrderSide,
  OrderType,
  PriceAlertDoc,
  ProductType,
  SectorPerformance,
  StockChartResponse,
  StockFundamentals,
  UserAccountDoc,
  WatchlistDoc,
} from './types/market';
import { WatchlistDock } from './components/WatchlistDock';
import { StockChart } from './components/StockChart';
import { OrderPanel } from './components/OrderPanel';
import { TerminalDetailPanels, type DetailTabId } from './components/TerminalDetailPanels';
import { getSentimentTone } from './components/MarketSentiment';
import { ExploreView } from './components/ExploreView';
import { PortfolioView } from './components/PortfolioView';
import { LeaderboardView, OrdersView } from './components/OrdersAndLeaderboardViews';

type ActiveTab = 'terminal' | 'explore' | 'portfolio' | 'orders' | 'leaderboard';

interface ToastItem {
  id: number;
  message: string;
  tone: 'success' | 'info' | 'error';
}

const EMPTY_CANDLES: CandlePoint[] = [];

const GUEST_WATCHLISTS: WatchlistDoc[] = DEFAULT_WATCHLISTS.map((wl) => ({
  id: wl.id,
  userId: 'guest',
  name: wl.name,
  symbols: wl.symbols,
  sortOrder: wl.sortOrder,
}));

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('terminal');
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [accountInitialized, setAccountInitialized] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  // Firestore synced trader state
  const [account, setAccount] = useState<UserAccountDoc | null>(null);
  const [holdings, setHoldings] = useState<HoldingDoc[]>([]);
  const [orders, setOrders] = useState<OrderDoc[]>([]);
  const [alerts, setAlerts] = useState<PriceAlertDoc[]>([]);
  const [watchlists, setWatchlists] = useState<WatchlistDoc[]>(GUEST_WATCHLISTS);
  const [activeWatchlistId, setActiveWatchlistId] = useState<string>(GUEST_WATCHLISTS[0].id);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntryDoc[]>([]);

  // Live Indian Market state
  const [indices, setIndices] = useState<LiveQuote[]>([]);
  const [marketStatus, setMarketStatus] = useState<MarketStatus | null>(null);
  const [quotesMap, setQuotesMap] = useState<Record<string, LiveQuote>>({});
  const [selectedSymbol, setSelectedSymbol] = useState<string>('RELIANCE.NS');
  const [orderSideIntent, setOrderSideIntent] = useState<OrderSide>('BUY');
  const [orderTypeIntent, setOrderTypeIntent] = useState<OrderType | undefined>(undefined);
  const [intentVersion, setIntentVersion] = useState(0);
  const [chartRange, setChartRange] = useState<{ range: string; interval: string }>({
    range: '1d',
    interval: '5m',
  });
  const [chartData, setChartData] = useState<StockChartResponse | null>(null);
  const [chartLoading, setChartLoading] = useState(true);
  const [fundamentals, setFundamentals] = useState<StockFundamentals | null>(null);
  const [fundamentalsLoading, setFundamentalsLoading] = useState(false);

  const [movers, setMovers] = useState<{
    gainers: LiveQuote[];
    losers: LiveQuote[];
    mostActive: LiveQuote[];
    allQuotes: LiveQuote[];
    sectors: SectorPerformance[];
  }>({ gainers: [], losers: [], mostActive: [], allQuotes: [], sectors: [] });
  const [moversLoading, setMoversLoading] = useState(false);
  const [sentiment, setSentiment] = useState<MarketSentimentResponse | null>(null);
  const [sentimentLoading, setSentimentLoading] = useState(true);
  const [requestedDetailTab, setRequestedDetailTab] = useState<DetailTabId | null>(null);
  const [marketNews, setMarketNews] = useState<NewsArticle[]>([]);
  const [stockNews, setStockNews] = useState<NewsArticle[]>([]);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const executingOrdersRef = useRef<Set<string>>(new Set());
  const triggeringAlertsRef = useRef<Set<string>>(new Set());

  const pushToast = useCallback((message: string, tone: ToastItem['tone'] = 'success') => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  // 1. Firebase Authentication Observer (awaits account bootstrap before subcollection listeners)
  useEffect(() => {
    let active = true;
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      if (!active) return;
      setUser(nextUser);
      setAuthReady(true);

      if (nextUser) {
        setAccountInitialized(false);
        try {
          await initializeUserAccount(nextUser);
          if (active) setAccountInitialized(true);
        } catch (err) {
          console.error('Failed to initialize trader account:', err);
          if (active) {
            pushToast('Could not initialize account in Firestore.', 'error');
          }
        }
      } else {
        setAccountInitialized(false);
        setAccount(null);
        setHoldings([]);
        setOrders([]);
        setAlerts([]);
        setWatchlists(GUEST_WATCHLISTS);
        setActiveWatchlistId(GUEST_WATCHLISTS[0].id);
        setLeaderboard([]);
      }
    });
    return () => {
      active = false;
      unsub();
    };
  }, [pushToast]);

  // 2. Real-Time Firestore Listeners (Strictly after authReady, user, and account initialization)
  useEffect(() => {
    if (!authReady || !user || !accountInitialized) return;

    const safeSnapshotError = (error: unknown, op: OperationType, path: string) => {
      if (!auth.currentUser) return;
      handleFirestoreError(error, op, path);
    };

    const userPath = `users/${user.uid}`;
    const unsubUser = onSnapshot(
      doc(db, 'users', user.uid),
      (snap) => {
        if (snap.exists()) {
          setAccount(snap.data() as UserAccountDoc);
        }
      },
      (error) => safeSnapshotError(error, OperationType.GET, userPath)
    );

    const holdingsPath = `users/${user.uid}/holdings`;
    const unsubHoldings = onSnapshot(
      query(collection(db, 'users', user.uid, 'holdings'), where('userId', '==', user.uid)),
      (snap) => {
        const list: HoldingDoc[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<HoldingDoc, 'id'>),
        }));
        setHoldings(list);
      },
      (error) => safeSnapshotError(error, OperationType.LIST, holdingsPath)
    );

    const ordersPath = `users/${user.uid}/orders`;
    const unsubOrders = onSnapshot(
      query(collection(db, 'users', user.uid, 'orders'), where('userId', '==', user.uid)),
      (snap) => {
        const list: OrderDoc[] = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<OrderDoc, 'id'>),
          }))
          .sort((a, b) => (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0));
        setOrders(list);
      },
      (error) => safeSnapshotError(error, OperationType.LIST, ordersPath)
    );

    const watchlistsPath = `users/${user.uid}/watchlists`;
    const unsubWatchlists = onSnapshot(
      query(collection(db, 'users', user.uid, 'watchlists'), where('userId', '==', user.uid)),
      (snap) => {
        const list: WatchlistDoc[] = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<WatchlistDoc, 'id'>),
          }))
          .sort((a, b) => a.sortOrder - b.sortOrder);
        if (list.length > 0) {
          setWatchlists(list);
          setActiveWatchlistId((curr) =>
            list.some((w) => w.id === curr) ? curr : list[0].id
          );
        }
      },
      (error) => safeSnapshotError(error, OperationType.LIST, watchlistsPath)
    );

    const lbPath = 'leaderboard';
    const unsubLb = onSnapshot(
      query(collection(db, 'leaderboard'), where('isPublic', '==', true)),
      (snap) => {
        const list: LeaderboardEntryDoc[] = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<LeaderboardEntryDoc, 'id'>),
          }))
          .sort((a, b) => b.netWorth - a.netWorth);
        setLeaderboard(list);
      },
      (error) => safeSnapshotError(error, OperationType.LIST, lbPath)
    );

    const alertsPath = `users/${user.uid}/alerts`;
    const unsubAlerts = onSnapshot(
      query(collection(db, 'users', user.uid, 'alerts'), where('userId', '==', user.uid)),
      (snap) => {
        const list: PriceAlertDoc[] = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<PriceAlertDoc, 'id'>),
          }))
          .sort((a, b) => (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0));
        setAlerts(list);
      },
      (error) => safeSnapshotError(error, OperationType.LIST, alertsPath)
    );

    return () => {
      unsubUser();
      unsubHoldings();
      unsubOrders();
      unsubWatchlists();
      unsubLb();
      unsubAlerts();
    };
  }, [authReady, user, accountInitialized]);

  // 3. Live Indian Indices Polling (every 8s)
  useEffect(() => {
    let active = true;
    const loadIndices = async () => {
      try {
        const data = await fetchMarketIndices();
        if (!active) return;
        setIndices(data.indices);
        setMarketStatus(data.marketStatus);
      } catch {
        // Keep last known live values on transient hiccup
      }
    };
    void loadIndices();
    const timer = setInterval(loadIndices, 8000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  // 4. Live Batch Quotes Polling for Watchlists + Holdings + Pending Orders + Active Alerts + Active Stock (every 5s)
  const trackedSymbols = useMemo(() => {
    const activeWl = watchlists.find((w) => w.id === activeWatchlistId) ?? watchlists[0];
    const set = new Set<string>([selectedSymbol]);
    activeWl?.symbols.forEach((s) => set.add(s));
    holdings.forEach((h) => set.add(h.symbol));
    orders.filter((o) => o.status === 'PENDING').forEach((o) => set.add(o.symbol));
    alerts.filter((a) => a.status === 'ACTIVE').forEach((a) => set.add(a.symbol));
    return Array.from(set).slice(0, 50);
  }, [watchlists, activeWatchlistId, holdings, orders, alerts, selectedSymbol]);

  const trackedKey = trackedSymbols.join(',');

  useEffect(() => {
    if (!trackedKey) return;
    let active = true;
    const symbols = trackedKey.split(',');

    const loadQuotes = async () => {
      try {
        const liveList = await fetchLiveQuotes(symbols);
        if (!active) return;
        setQuotesMap((prev) => {
          const next = { ...prev };
          for (const q of liveList) {
            next[q.symbol] = q;
          }
          return next;
        });
      } catch {
        // Preserve latest cached ticks
      }
    };
    void loadQuotes();
    const timer = setInterval(loadQuotes, 5000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [trackedKey]);

  // 5. Real-Time OHLCV Chart & Technicals Polling for Selected Stock
  useEffect(() => {
    let active = true;
    setChartLoading(true);

    const loadChart = async () => {
      try {
        const data = await fetchStockChart(
          selectedSymbol,
          chartRange.range,
          chartRange.interval
        );
        if (!active) return;
        setChartData(data);
        setQuotesMap((prev) => ({ ...prev, [data.quote.symbol]: data.quote }));
      } catch (err) {
        if (active) {
          pushToast(
            err instanceof Error ? err.message : 'Unable to load chart.',
            'error'
          );
        }
      } finally {
        if (active) setChartLoading(false);
      }
    };
    void loadChart();
    const timer = setInterval(loadChart, chartRange.range === '1d' ? 8000 : 25000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [selectedSymbol, chartRange, pushToast]);

  // 6. Explore Movers & Live News
  const refreshMoversAndNews = useCallback(async () => {
    setMoversLoading(true);
    try {
      const [moverRes, newsRes] = await Promise.all([
        fetchMarketMovers(),
        fetchMarketNews(),
      ]);
      setMovers({
        gainers: moverRes.gainers,
        losers: moverRes.losers,
        mostActive: moverRes.mostActive,
        allQuotes: moverRes.allQuotes,
        sectors: moverRes.sectors,
      });
      setMarketNews(newsRes);
      setQuotesMap((prev) => {
        const next = { ...prev };
        for (const q of moverRes.allQuotes) {
          next[q.symbol] = q;
        }
        return next;
      });
    } catch {
      // ignore transient error
    } finally {
      setMoversLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshMoversAndNews();
  }, [refreshMoversAndNews]);

  // 6b. Live India Fear & Greed Index Polling (every 60s)
  const refreshSentiment = useCallback(async () => {
    setSentimentLoading(true);
    try {
      const data = await fetchMarketSentiment();
      setSentiment(data);
    } catch {
      // Preserve last known live sentiment reading
    } finally {
      setSentimentLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshSentiment();
    const timer = setInterval(() => {
      void refreshSentiment();
    }, 60000);
    return () => clearInterval(timer);
  }, [refreshSentiment]);

  const handleOpenMarketSentiment = useCallback(() => {
    setActiveTab('terminal');
    setRequestedDetailTab('sentiment');
    setTimeout(() => {
      document
        .getElementById('terminal-detail-panels')
        ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 60);
  }, []);

  useEffect(() => {
    let active = true;
    const cleanTicker = selectedSymbol.replace(/\.(NS|BO)$/i, '');
    fetchMarketNews(cleanTicker)
      .then((articles) => {
        if (active) setStockNews(articles);
      })
      .catch(() => {});

    setFundamentalsLoading(true);
    setFundamentals(null);
    fetchStockFundamentals(selectedSymbol)
      .then((data) => {
        if (active) setFundamentals(data);
      })
      .catch(() => {
        if (active) setFundamentals(null);
      })
      .finally(() => {
        if (active) setFundamentalsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [selectedSymbol]);

  // Keyboard shortcuts: '/' focuses global NSE/BSE search, 'B' switches Buy, 'S' switches Sell
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);
      if (isTyping) return;

      if (e.key === '/') {
        e.preventDefault();
        setActiveTab('terminal');
        setTimeout(() => {
          document.getElementById('global-stock-search')?.focus();
        }, 40);
      } else if (e.key.toLowerCase() === 'b' && activeTab === 'terminal') {
        setOrderSideIntent('BUY');
      } else if (e.key.toLowerCase() === 's' && activeTab === 'terminal') {
        setOrderSideIntent('SELL');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTab]);

  // 7b. Live Price Alert Auto-Trigger Engine
  useEffect(() => {
    if (!user) return;
    const activeAlertsList = alerts.filter((a) => a.status === 'ACTIVE');
    if (activeAlertsList.length === 0) return;

    for (const al of activeAlertsList) {
      if (triggeringAlertsRef.current.has(al.id)) continue;
      const q = quotesMap[al.symbol];
      if (!q || q.price <= 0) continue;

      const hit =
        (al.condition === 'ABOVE' && q.price >= al.targetPrice) ||
        (al.condition === 'BELOW' && q.price <= al.targetPrice);

      if (hit) {
        triggeringAlertsRef.current.add(al.id);
        triggerPriceAlert(user.uid, al.id)
          .then(() => {
            pushToast(
              `Alert hit: ${al.symbol.replace(/\.(NS|BO)$/, '')} ${
                al.condition === 'ABOVE' ? 'above' : 'below'
              } ${formatINR(al.targetPrice)} (LTP ${formatINR(q.price)})`,
              'info'
            );
          })
          .finally(() => {
            triggeringAlertsRef.current.delete(al.id);
          });
      }
    }
  }, [user, alerts, quotesMap, pushToast]);

  // 7. Automatic Live Pending Order Trigger Engine (LIMIT / SL / SL_M) — active only during live NSE/BSE hours
  useEffect(() => {
    if (!account) return;
    if (marketStatus && !marketStatus.isOpen) return;
    const pendingOrders = orders.filter((o) => o.status === 'PENDING');
    if (pendingOrders.length === 0) return;

    for (const ord of pendingOrders) {
      if (executingOrdersRef.current.has(ord.id)) continue;
      const liveQuote = quotesMap[ord.symbol];
      if (!liveQuote || liveQuote.price <= 0) continue;

      const ltp = liveQuote.price;
      let triggered = false;
      if (ord.orderType === 'LIMIT') {
        triggered =
          (ord.side === 'BUY' && ltp <= ord.price) ||
          (ord.side === 'SELL' && ltp >= ord.price);
      } else if (ord.orderType === 'SL' || ord.orderType === 'SL_M') {
        if (ord.side === 'BUY' && ltp >= ord.triggerPrice) {
          triggered = ord.orderType === 'SL_M' || ltp <= ord.price;
        } else if (ord.side === 'SELL' && ltp <= ord.triggerPrice) {
          triggered = ord.orderType === 'SL_M' || ltp >= ord.price;
        }
      }

      if (triggered) {
        executingOrdersRef.current.add(ord.id);
        executeTriggeredPendingOrder(account, holdings, ord, ltp)
          .then((ok) => {
            if (ok) {
              const slNote =
                ord.side === 'BUY' && (ord.stopLossPrice ?? 0) > 0
                  ? ` · Auto SL armed @ ${formatINR(ord.stopLossPrice!)}`
                  : '';
              pushToast(
                `Triggered: ${ord.side} ${ord.quantity} ${ord.symbol.replace(/\.(NS|BO)$/, '')} at ${formatINR(ltp)}${slNote}`,
                'success'
              );
            }
          })
          .finally(() => {
            executingOrdersRef.current.delete(ord.id);
          });
      }
    }
  }, [account, holdings, orders, quotesMap, marketStatus, pushToast]);

  // Compute live Net Worth for header & leaderboard sync
  const liveNetWorth = useMemo(() => {
    const cash = account?.cashBalance ?? INITIAL_VIRTUAL_CAPITAL;
    const holdingsVal = holdings.reduce((sum, h) => {
      const ltp = quotesMap[h.symbol]?.price ?? h.avgPrice;
      return sum + ltp * h.quantity;
    }, 0);
    return Number((cash + holdingsVal).toFixed(2));
  }, [account, holdings, quotesMap]);

  // Sync public leaderboard snapshot whenever trade count or net worth settles
  useEffect(() => {
    if (!account || !accountInitialized) return;
    const timer = setTimeout(() => {
      void syncLeaderboardSnapshot(
        account.uid,
        account.displayName,
        liveNetWorth,
        account.totalTrades,
        account.winningTrades
      ).catch(() => {});
    }, 2500);
    return () => clearTimeout(timer);
  }, [
    account?.uid,
    account?.displayName,
    account?.totalTrades,
    account?.winningTrades,
    accountInitialized,
    liveNetWorth,
  ]);

  // Auth Handlers
  const handleGoogleSignIn = async () => {
    setAuthLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
      pushToast('Signed in with Google. ₹5,00,000 virtual capital active.', 'success');
    } catch (err: any) {
      if (err?.code === 'auth/unauthorized-domain') {
        pushToast(
          `Authorize "${window.location.hostname}" in Firebase Console → Authentication → Settings → Authorized domains.`,
          'error'
        );
      } else if (err?.code !== 'auth/popup-closed-by-user') {
        pushToast('Google Sign-In failed. Please try again.', 'error');
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    setProfileOpen(false);
    await signOut(auth);
    pushToast('Signed out of StockerPro.', 'info');
  };

  // Stock Selection & Quick Trade Handlers
  const handleSelectStock = (symbol: string, side?: OrderSide, orderType?: OrderType) => {
    setSelectedSymbol(symbol);
    if (side) setOrderSideIntent(side);
    setOrderTypeIntent(orderType);
    setIntentVersion((v) => v + 1);
    setActiveTab('terminal');
  };

  // Watchlist Handlers
  const activeWatchlist =
    watchlists.find((w) => w.id === activeWatchlistId) ?? watchlists[0];
  const isInActiveWatchlist = activeWatchlist?.symbols.includes(selectedSymbol) ?? false;

  const handleAddSymbolToWatchlist = async (symbol: string) => {
    if (!activeWatchlist) return;
    const nextSymbols = Array.from(new Set([symbol, ...activeWatchlist.symbols])).slice(0, 50);
    if (!user) {
      setWatchlists((prev) =>
        prev.map((w) => (w.id === activeWatchlist.id ? { ...w, symbols: nextSymbols } : w))
      );
      pushToast(`${symbol.replace(/\.(NS|BO)$/, '')} pinned to ${activeWatchlist.name}.`, 'info');
      return;
    }
    await updateWatchlistSymbols(user.uid, activeWatchlist.id, nextSymbols);
    pushToast(`${symbol.replace(/\.(NS|BO)$/, '')} added to ${activeWatchlist.name}.`, 'success');
  };

  const handleRemoveSymbolFromWatchlist = async (symbol: string) => {
    if (!activeWatchlist) return;
    const nextSymbols = activeWatchlist.symbols.filter((s) => s !== symbol);
    if (!user) {
      setWatchlists((prev) =>
        prev.map((w) => (w.id === activeWatchlist.id ? { ...w, symbols: nextSymbols } : w))
      );
      return;
    }
    await updateWatchlistSymbols(user.uid, activeWatchlist.id, nextSymbols);
  };

  const handleCreateWatchlist = async (name: string) => {
    if (!user) return;
    const newId = await createWatchlist(user.uid, name, watchlists.length);
    setActiveWatchlistId(newId);
    pushToast(`Created watchlist "${name}".`, 'success');
  };

  const handleDeleteWatchlist = async (id: string) => {
    if (!user || watchlists.length <= 1) return;
    await removeWatchlist(user.uid, id);
    pushToast('Watchlist deleted.', 'info');
  };

  // Order Submission Handler
  const handleSubmitOrder = async (payload: {
    side: OrderSide;
    orderType: OrderType;
    productType: ProductType;
    quantity: number;
    limitPrice: number;
    triggerPrice: number;
    stopLossPrice: number;
    allowOffMarketFill: boolean;
    note: string;
  }) => {
    if (!account) {
      await handleGoogleSignIn();
      return;
    }
    const quote = chartData?.quote ?? quotesMap[selectedSymbol];
    if (!quote) throw new Error('Waiting for real-time NSE/BSE quote.');

    const res = await placeSimulatedOrder({
      account,
      holdings,
      symbol: quote.symbol,
      name: quote.name,
      exchange: quote.exchange === 'BSE' ? 'BSE' : 'NSE',
      side: payload.side,
      orderType: payload.orderType,
      productType: payload.productType,
      quantity: payload.quantity,
      marketPrice: quote.price,
      limitPrice: payload.limitPrice,
      triggerPrice: payload.triggerPrice,
      stopLossPrice: payload.stopLossPrice,
      isMarketOpen: marketStatus?.isOpen ?? true,
      allowOffMarketFill: payload.allowOffMarketFill,
      note: payload.note,
    });
    pushToast(res.message, res.status === 'EXECUTED' ? 'success' : 'info');
  };

  // Memoized props for StockChart so live quote ticks never recreate the chart instance
  const activeCandles = chartData?.candles ?? EMPTY_CANDLES;
  const activeAvgBuyPrice = useMemo(
    () => holdings.find((h) => h.symbol === selectedSymbol)?.avgPrice ?? null,
    [holdings, selectedSymbol]
  );
  const activePendingOrders = useMemo(
    () => orders.filter((o) => o.status === 'PENDING' && o.symbol === selectedSymbol),
    [orders, selectedSymbol]
  );
  const activeStockAlerts = useMemo(
    () => alerts.filter((a) => a.status === 'ACTIVE' && a.symbol === selectedSymbol),
    [alerts, selectedSymbol]
  );

  const activeQuote = chartData?.quote ?? quotesMap[selectedSymbol] ?? null;
  const activePositive = (activeQuote?.change ?? 0) >= 0;
  const pendingCount = orders.filter((o) => o.status === 'PENDING').length;

  return (
    <div className="min-h-screen bg-[#0A0910] text-[#F3F2F8] flex flex-col">
      {/* Top Bar Contract: Strictly 3 zones — Wordmark, 5 Single-Line Nav Links, 1 Primary Account Control */}
      <header className="sticky top-0 z-40 bg-[#0D0B14]/92 backdrop-blur-md border-b border-[#231F35]">
        <div className="px-4 sm:px-6 h-14 flex items-center justify-between gap-8">
          {/* Zone 1: Crisp Minimal Brand Wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('terminal')}
            className="flex items-center gap-2 text-lg font-display font-bold tracking-tight text-[#F3F2F8] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <svg width="24" height="24" viewBox="0 0 28 28" fill="none" aria-hidden="true">
              <rect
                x="1"
                y="1"
                width="26"
                height="26"
                rx="6"
                fill="#171426"
                stroke="#332B52"
                strokeWidth="1.2"
              />
              <path
                d="M7 18.5L11.8 13.5L15.2 16L21 9.5"
                stroke="#00D09C"
                strokeWidth="2.3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M17.8 9.5H21V12.7"
                stroke="#00D09C"
                strokeWidth="2.1"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span>
              Stocker<span className="text-[#00D09C]">Pro</span>
            </span>
          </button>

          {/* Zone 2: 5 Clean Single-Line Navigation Links */}
          <nav className="hidden md:flex items-center gap-7 text-[13px] font-medium h-full">
            {(
              [
                { id: 'terminal', label: 'Terminal' },
                { id: 'explore', label: 'Explore' },
                { id: 'portfolio', label: 'Portfolio' },
                {
                  id: 'orders',
                  label: pendingCount > 0 ? `Orders (${pendingCount})` : 'Orders',
                },
                { id: 'leaderboard', label: 'Leaderboard' },
              ] as Array<{ id: ActiveTab; label: string }>
            ).map((navItem) => {
              const isActive = activeTab === navItem.id;
              return (
                <button
                  key={navItem.id}
                  type="button"
                  onClick={() => setActiveTab(navItem.id)}
                  className={`relative h-full flex items-center whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    isActive
                      ? 'text-[#F3F2F8]'
                      : 'text-[#8B84A3] hover:text-[#F3F2F8]'
                  }`}
                >
                  {navItem.label}
                  {isActive && (
                    <span className="absolute left-0 right-0 bottom-0 h-[2px] bg-[#00D09C]" />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 Primary Action / Account Control */}
          <div className="relative shrink-0">
            {!user ? (
              <button
                type="button"
                disabled={authLoading}
                onClick={handleGoogleSignIn}
                className="px-3.5 py-1.5 rounded-md bg-[#00D09C] hover:bg-[#0AE0A9] text-[#041A13] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
              >
                {authLoading ? 'Signing in...' : 'Sign in with Google'}
              </button>
            ) : (
              <div>
                <button
                  type="button"
                  onClick={() => setProfileOpen((v) => !v)}
                  className="flex items-center gap-2.5 px-2.5 py-1 rounded-md bg-[#171424] hover:bg-[#1E1A30] border border-[#262138] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span className="hidden sm:inline text-xs font-mono-num font-semibold text-[#00D09C]">
                    {formatINR(account?.cashBalance ?? INITIAL_VIRTUAL_CAPITAL, 0)}
                  </span>
                  {user.photoURL ? (
                    <img
                      src={user.photoURL}
                      alt={user.displayName || 'Trader profile'}
                      referrerPolicy="no-referrer"
                      className="w-6 h-6 rounded-full object-cover border border-[#342C52]"
                    />
                  ) : (
                    <div className="w-6 h-6 rounded-full bg-[#8B6CF6] text-white text-[11px] font-bold flex items-center justify-center">
                      {(user.displayName || user.email || 'T').charAt(0).toUpperCase()}
                    </div>
                  )}
                </button>

                {profileOpen && (
                  <div className="absolute right-0 mt-2 w-64 glass-popover rounded-lg p-4 z-50">
                    <div className="pb-3 border-b border-[#231F35]">
                      <div className="text-sm font-semibold text-[#F3F2F8] truncate">
                        {account?.displayName || user.displayName || 'Trader'}
                      </div>
                      <div className="text-xs text-[#766F8E] truncate">{user.email}</div>
                    </div>
                    <div className="py-3 space-y-1.5 text-xs border-b border-[#231F35] font-mono-num">
                      <div className="flex justify-between">
                        <span className="text-[#8B84A3]">Net Worth</span>
                        <span className="text-[#F3F2F8]">{formatINR(liveNetWorth)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[#8B84A3]">Virtual Cash</span>
                        <span className="text-[#00D09C]">
                          {formatINR(account?.cashBalance ?? INITIAL_VIRTUAL_CAPITAL)}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleSignOut}
                      className="w-full mt-3 flex items-center justify-center gap-2 py-2 rounded-md bg-[#EB5B6F]/12 hover:bg-[#EB5B6F]/20 text-[#F59BA7] text-xs font-medium cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      Sign Out
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Mobile Secondary Navigation */}
      <div className="md:hidden border-b border-[#231F35] bg-[#0D0B14] px-3 py-1.5 flex items-center gap-1.5 overflow-x-auto">
        {(
          [
            { id: 'terminal', label: 'Terminal' },
            { id: 'explore', label: 'Explore' },
            { id: 'portfolio', label: 'Portfolio' },
            { id: 'orders', label: 'Orders' },
            { id: 'leaderboard', label: 'Leaderboard' },
          ] as Array<{ id: ActiveTab; label: string }>
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setActiveTab(item.id)}
            className={`px-3 py-1 rounded text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === item.id
                ? 'bg-[#8B6CF6] text-white'
                : 'text-[#8B84A3]'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Compact Institutional NSE/BSE Indices Ticker Bar */}
      <div className="border-b border-[#231F35] bg-[#0A0910]">
        <div className="px-4 sm:px-6 h-9 flex items-center justify-between gap-6 overflow-x-auto">
          <div className="flex items-center gap-6 shrink-0">
            {indices.length === 0 ? (
              <span className="text-[11px] text-[#6B6582]">
                Connecting to NSE & BSE index feed...
              </span>
            ) : (
              indices.map((idx) => {
                const pos = idx.change >= 0;
                return (
                  <div key={idx.symbol} className="flex items-center gap-2 text-[11px] shrink-0">
                    <span className="font-semibold text-[#9B95B2]">{idx.shortSymbol}</span>
                    <span className="font-mono-num font-semibold text-[#F3F2F8]">
                      {idx.price.toLocaleString('en-IN', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </span>
                    <span
                      className={`font-mono-num ${
                        pos ? 'text-[#00D09C]' : 'text-[#EB5B6F]'
                      }`}
                    >
                      {pos ? '+' : ''}
                      {idx.changePercent.toFixed(2)}%
                    </span>
                  </div>
                );
              })
            )}
          </div>

          <div className="flex items-center gap-5 shrink-0">
            {sentiment && (
              <button
                type="button"
                onClick={handleOpenMarketSentiment}
                title="Open India Fear & Greed Sentiment Breakdown"
                className="flex items-center gap-2 text-[11px] shrink-0 pl-4 border-l border-[#231F35] hover:opacity-85 transition-opacity cursor-pointer"
              >
                <span className="font-semibold text-[#9B95B2]">Fear & Greed</span>
                <span className="font-mono-num font-semibold text-[#F3F2F8]">
                  {sentiment.score}
                </span>
                <span aria-hidden="true" className="text-[#4B4563]">
                  ·
                </span>
                <span className={`font-medium ${getSentimentTone(sentiment.classification).text}`}>
                  {sentiment.classification}
                </span>
              </button>
            )}

            {marketStatus && (
              <div className="hidden xl:flex items-center gap-2 text-[11px] text-[#766F8E] shrink-0 font-mono-num pl-4 border-l border-[#231F35]">
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    marketStatus.isOpen ? 'bg-[#00D09C]' : 'bg-[#8B6CF6]'
                  }`}
                />
                <span>
                  {marketStatus.session === 'OPEN'
                    ? 'NSE/BSE Live'
                    : marketStatus.session === 'PRE_OPEN'
                    ? 'NSE Pre-Open'
                    : 'NSE Closed · Real LTP'}
                </span>
                <span aria-hidden="true">·</span>
                <span>{marketStatus.istTime}</span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Main Content Workspace */}
      <main className="flex-1 w-full">
        {activeTab === 'terminal' && (
          <div className="grid grid-cols-1 lg:grid-cols-[270px_minmax(0,1fr)_310px] xl:grid-cols-[290px_minmax(0,1fr)_330px] gap-4 lg:gap-0 p-3 sm:p-4 lg:p-0 items-stretch">
            {/* Left Split Pane: ANT MarketWatch Dock */}
            <div className="order-2 lg:order-1">
              <WatchlistDock
                watchlists={watchlists}
                activeWatchlistId={activeWatchlistId}
                onSelectWatchlist={setActiveWatchlistId}
                onCreateWatchlist={handleCreateWatchlist}
                onDeleteWatchlist={handleDeleteWatchlist}
                onAddSymbol={handleAddSymbolToWatchlist}
                onRemoveSymbol={handleRemoveSymbolFromWatchlist}
                quotesMap={quotesMap}
                selectedSymbol={selectedSymbol}
                onSelectStock={handleSelectStock}
                isAuthenticated={Boolean(user)}
              />
            </div>

            {/* Center Split Pane: Integrated Stock Header + TradingView Chart + Details */}
            <div className="order-1 lg:order-2 bg-[#110F1A] border border-[#231F35] lg:border-0 rounded-lg lg:rounded-none overflow-hidden flex flex-col">
              {/* Flush Instrument Summary Strip */}
              <div className="px-4 sm:px-5 py-3.5 border-b border-[#231F35] flex flex-wrap items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h1 className="text-lg sm:text-xl font-display font-bold text-[#F3F2F8] truncate">
                      {activeQuote?.shortSymbol ?? selectedSymbol.replace(/\.(NS|BO)$/, '')}
                    </h1>
                    <span className="text-[11px] font-mono-num text-[#766F8E]">
                      {activeQuote?.exchange ?? 'NSE'}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        isInActiveWatchlist
                          ? handleRemoveSymbolFromWatchlist(selectedSymbol)
                          : handleAddSymbolToWatchlist(selectedSymbol)
                      }
                      title={
                        isInActiveWatchlist ? 'Remove from watchlist' : 'Pin to watchlist'
                      }
                      className="p-1 rounded text-[#8B84A3] hover:text-[#F3F2F8] hover:bg-white/[0.05] transition-colors cursor-pointer"
                    >
                      {isInActiveWatchlist ? (
                        <Star className="w-3.5 h-3.5 fill-[#00D09C] text-[#00D09C]" />
                      ) : (
                        <Plus className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                  <div className="text-xs text-[#766F8E] mt-0.5 truncate max-w-[360px]">
                    {activeQuote?.name ?? 'Loading Indian equity quote...'} ·{' '}
                    {activeQuote?.sector ?? 'Equity'}
                  </div>
                </div>

                <div className="text-right font-mono-num shrink-0">
                  <div className="text-xl sm:text-2xl font-bold text-[#F3F2F8]">
                    {activeQuote ? formatINR(activeQuote.price) : '—'}
                  </div>
                  {activeQuote && (
                    <div
                      className={`inline-flex items-center justify-end gap-0.5 text-xs font-medium ${
                        activePositive ? 'text-[#00D09C]' : 'text-[#EB5B6F]'
                      }`}
                    >
                      {activePositive ? (
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      ) : (
                        <ArrowDownRight className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {activePositive ? '+' : ''}
                        {activeQuote.change.toFixed(2)} ({activePositive ? '+' : ''}
                        {activeQuote.changePercent.toFixed(2)}%)
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* Interactive TradingView Candlestick / Area Chart */}
              <StockChart
                candles={activeCandles}
                symbol={selectedSymbol}
                range={chartRange.range}
                onRangeChange={(range, interval) => setChartRange({ range, interval })}
                isLoading={chartLoading}
                positive={activePositive}
                avgBuyPrice={activeAvgBuyPrice}
                pendingOrders={activePendingOrders}
                activeAlerts={activeStockAlerts}
              />

              {/* Lower Terminal Tabs: Overview, Fundamentals, Depth, Market Sentiment, Alerts, News */}
              <TerminalDetailPanels
                quote={activeQuote}
                technicals={chartData?.technicals ?? null}
                fundamentals={fundamentals}
                fundamentalsLoading={fundamentalsLoading}
                depth={chartData?.depth ?? null}
                sentiment={sentiment}
                sentimentLoading={sentimentLoading}
                onRefreshSentiment={refreshSentiment}
                requestedTab={requestedDetailTab}
                onRequestedTabHandled={() => setRequestedDetailTab(null)}
                news={stockNews}
                alerts={alerts}
                isAuthenticated={Boolean(user)}
                onSignIn={handleGoogleSignIn}
                onCreateAlert={async (condition: AlertCondition, targetPrice: number) => {
                  if (!user || !activeQuote) return;
                  await createPriceAlert(
                    user.uid,
                    activeQuote.symbol,
                    activeQuote.name,
                    condition,
                    targetPrice
                  );
                  pushToast(
                    `Alert set: ${activeQuote.shortSymbol} ${condition.toLowerCase()} ${formatINR(targetPrice)}`,
                    'success'
                  );
                }}
                onDeleteAlert={async (alertId: string) => {
                  if (!user) return;
                  await deletePriceAlert(user.uid, alertId);
                  pushToast('Price alert removed.', 'info');
                }}
              />
            </div>

            {/* Right Split Pane: Groww Order Execution Ticket */}
            <div className="order-3">
              <OrderPanel
                quote={activeQuote}
                account={account}
                holdings={holdings}
                marketStatus={marketStatus}
                initialSide={orderSideIntent}
                initialOrderType={orderTypeIntent}
                intentVersion={intentVersion}
                isAuthenticated={Boolean(user)}
                onSignIn={handleGoogleSignIn}
                onSubmitOrder={handleSubmitOrder}
              />
            </div>
          </div>
        )}

        {activeTab === 'explore' && (
          <ExploreView
            gainers={movers.gainers}
            losers={movers.losers}
            mostActive={movers.mostActive}
            allQuotes={movers.allQuotes}
            sectors={movers.sectors}
            news={marketNews}
            loading={moversLoading}
            onRefresh={refreshMoversAndNews}
            onSelectStock={handleSelectStock}
          />
        )}

        {activeTab === 'portfolio' && (
          <PortfolioView
            account={account}
            holdings={holdings}
            orders={orders}
            quotesMap={quotesMap}
            isAuthenticated={Boolean(user)}
            onSignIn={handleGoogleSignIn}
            onSelectStock={handleSelectStock}
            onToggleBrokerage={async (enabled) => {
              if (!user) return;
              await toggleBrokeragePreference(user.uid, enabled);
              pushToast(
                `Indian brokerage & STT simulation ${enabled ? 'enabled' : 'disabled'}.`,
                'info'
              );
            }}
            onResetAccount={async () => {
              if (!account) return;
              await resetVirtualAccount(account);
              pushToast('Account reset to ₹5,00,000 virtual capital.', 'success');
            }}
          />
        )}

        {activeTab === 'orders' && (
          <OrdersView
            orders={orders}
            isAuthenticated={Boolean(user)}
            onSignIn={handleGoogleSignIn}
            onCancelOrder={async (orderId) => {
              if (!user) return;
              await cancelPendingOrder(user.uid, orderId);
              pushToast('Pending order cancelled.', 'info');
            }}
            onModifyOrder={async (order, updates) => {
              if (!user) return;
              await modifyPendingOrder(user.uid, order, updates);
              pushToast(
                `Updated pending order for ${order.symbol.replace(/\.(NS|BO)$/, '')}.`,
                'success'
              );
            }}
            onSelectStock={(sym) => handleSelectStock(sym)}
          />
        )}

        {activeTab === 'leaderboard' && (
          <LeaderboardView
            entries={leaderboard}
            currentUid={user?.uid}
            isAuthenticated={Boolean(user)}
            onSignIn={handleGoogleSignIn}
          />
        )}
      </main>

      {/* Clean Minimal Footer */}
      <footer className="border-t border-[#231F35] bg-[#0A0910]">
        <div className="px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3 text-[11px] text-[#6B6582]">
          <span>StockerPro · Virtual Indian Equity Simulator (NSE & BSE)</span>
          <span>Educational paper trading only · Live exchange market quotes</span>
        </div>
      </footer>

      {/* Frosted Glass Toast Notifications */}
      {toasts.length > 0 && (
        <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm">
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className={`glass-popover rounded-md px-3.5 py-2.5 text-xs flex items-center justify-between gap-3 ${
                toast.tone === 'error'
                  ? 'border-[#EB5B6F]/45 text-[#F59BA7]'
                  : toast.tone === 'success'
                  ? 'border-[#00D09C]/40 text-[#F3F2F8]'
                  : 'border-[#8B6CF6]/40 text-[#F3F2F8]'
              }`}
            >
              <div className="flex items-center gap-2">
                <CheckCircle2
                  className={`w-3.5 h-3.5 shrink-0 ${
                    toast.tone === 'error'
                      ? 'text-[#EB5B6F]'
                      : toast.tone === 'success'
                      ? 'text-[#00D09C]'
                      : 'text-[#8B6CF6]'
                  }`}
                />
                <span>{toast.message}</span>
              </div>
              <button
                type="button"
                onClick={() => setToasts((prev) => prev.filter((t) => t.id !== toast.id))}
                className="text-[#766F8E] hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
