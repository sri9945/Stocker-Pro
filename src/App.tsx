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
import {
  auth,
  checkGoogleDomainAuthorized,
  db,
  FIREBASE_PROJECT_ID,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from './lib/firebase';
import {
  fetchLiveQuotes,
  fetchMarketIndices,
  fetchMarketMovers,
  fetchMarketNews,
  fetchMarketSentiment,
  fetchStockChart,
  fetchStockFundamentals,
  getCachedStockChart,
  isStaticHostMode,
  loadCachedMarketSnapshot,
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
import {
  buildLocalLeaderboard,
  clearLocalTraderState,
  createLocalTraderState,
  loadLocalTraderState,
  localCancelPendingOrder,
  localCreateAlert,
  localCreateWatchlist,
  localDeleteAlert,
  localExecutePendingOrder,
  localModifyPendingOrder,
  localPlaceOrder,
  localRemoveWatchlist,
  localResetAccount,
  localToggleBrokerage,
  localTriggerAlert,
  localUpdateWatchlistSymbols,
  type LocalTraderState,
} from './services/localTradingService';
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
import { HomeView } from './components/HomeView';
import { ExploreView } from './components/ExploreView';
import { PortfolioView, type PortfolioLedgerTab } from './components/PortfolioView';
import { OrdersView } from './components/OrdersAndLeaderboardViews';

type ActiveTab = 'home' | 'terminal' | 'explore' | 'portfolio' | 'orders';

interface ToastItem {
  id: number;
  message: string;
  tone: 'success' | 'info' | 'error';
}

const EMPTY_CANDLES: CandlePoint[] = [];
const GUEST_WATCHLISTS_STORAGE_KEY = 'stockerpro_guest_watchlists_v1';

const GUEST_WATCHLISTS: WatchlistDoc[] = DEFAULT_WATCHLISTS.map((wl) => ({
  id: wl.id,
  userId: 'guest',
  name: wl.name,
  symbols: [...wl.symbols],
  sortOrder: wl.sortOrder,
}));

function loadGuestWatchlists(): WatchlistDoc[] {
  if (typeof window === 'undefined') return GUEST_WATCHLISTS;
  try {
    const raw = window.localStorage.getItem(GUEST_WATCHLISTS_STORAGE_KEY);
    if (!raw) return GUEST_WATCHLISTS;
    const parsed = JSON.parse(raw) as WatchlistDoc[];
    if (Array.isArray(parsed) && parsed.length > 0 && parsed[0]?.id && Array.isArray(parsed[0]?.symbols)) {
      return parsed;
    }
  } catch {
    // Fallback to defaults
  }
  return GUEST_WATCHLISTS;
}

function saveGuestWatchlists(lists: WatchlistDoc[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(GUEST_WATCHLISTS_STORAGE_KEY, JSON.stringify(lists));
  } catch {
    // Ignore quota errors
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('home');
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [accountInitialized, setAccountInitialized] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [signInModalOpen, setSignInModalOpen] = useState(false);
  const [googleDomainAuthorized, setGoogleDomainAuthorized] = useState<boolean | null>(null);
  const [googleAuthNotice, setGoogleAuthNotice] = useState<string | null>(null);
  const [localTraderName, setLocalTraderName] = useState('StockerPro Trader');
  const [localState, setLocalState] = useState<LocalTraderState | null>(() =>
    loadLocalTraderState()
  );
  const localStateRef = useRef<LocalTraderState | null>(localState);
  localStateRef.current = localState;

  // Firestore or local browser synced trader state
  const [account, setAccount] = useState<UserAccountDoc | null>(() => localState?.account ?? null);
  const [holdings, setHoldings] = useState<HoldingDoc[]>(() => localState?.holdings ?? []);
  const [orders, setOrders] = useState<OrderDoc[]>(() => localState?.orders ?? []);
  const [alerts, setAlerts] = useState<PriceAlertDoc[]>(() => localState?.alerts ?? []);
  const [watchlists, setWatchlists] = useState<WatchlistDoc[]>(
    () => localState?.watchlists ?? loadGuestWatchlists()
  );
  const [activeWatchlistId, setActiveWatchlistId] = useState<string>(
    () => (localState?.watchlists ?? loadGuestWatchlists())[0]?.id ?? GUEST_WATCHLISTS[0].id
  );
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntryDoc[]>([]);
  const [requestedPortfolioTab, setRequestedPortfolioTab] =
    useState<PortfolioLedgerTab | null>(null);

  const isLocalMode = !user && Boolean(localState);
  const isSignedIn = Boolean(user || localState);
  const activeUid = user?.uid ?? localState?.account.uid ?? null;

  const applyLocalState = useCallback((next: LocalTraderState | null) => {
    localStateRef.current = next;
    setLocalState(next);
    if (next) {
      setAccount(next.account);
      setHoldings(next.holdings);
      setOrders(next.orders);
      setAlerts(next.alerts);
      setWatchlists(next.watchlists);
      setActiveWatchlistId((prev) =>
        next.watchlists.some((w) => w.id === prev) ? prev : next.watchlists[0]?.id ?? prev
      );
    } else {
      const guestLists = loadGuestWatchlists();
      setAccount(null);
      setHoldings([]);
      setOrders([]);
      setAlerts([]);
      setWatchlists(guestLists);
      setActiveWatchlistId((prev) =>
        guestLists.some((w) => w.id === prev) ? prev : guestLists[0]?.id ?? GUEST_WATCHLISTS[0].id
      );
      setLeaderboard([]);
    }
  }, []);

  // Hydrate instant stale-while-revalidate snapshot so prices paint in <10ms on load while fresh live data streams in
  const initialSnapshot = useMemo(() => loadCachedMarketSnapshot(), []);

  // Live Indian Market state
  const [indices, setIndices] = useState<LiveQuote[]>(() => initialSnapshot?.indices ?? []);
  const [marketStatus, setMarketStatus] = useState<MarketStatus | null>(null);
  const [quotesMap, setQuotesMap] = useState<Record<string, LiveQuote>>(
    () => initialSnapshot?.quotesMap ?? {}
  );
  // Authoritative real exchange quotes (orders & triggers always execute on exact exchange LTP)
  const realQuotesRef = useRef<Record<string, LiveQuote>>(initialSnapshot?.quotesMap ?? {});
  const realIndicesRef = useRef<LiveQuote[]>(initialSnapshot?.indices ?? []);
  const [selectedSymbol, setSelectedSymbol] = useState<string>('HDFCBANK.NS');
  const [orderSideIntent, setOrderSideIntent] = useState<OrderSide>('BUY');
  const [orderTypeIntent, setOrderTypeIntent] = useState<OrderType | undefined>(undefined);
  const [intentVersion, setIntentVersion] = useState(0);
  const [chartRange, setChartRange] = useState<{ range: string; interval: string }>({
    range: '1d',
    interval: '5m',
  });
  const [chartData, setChartData] = useState<StockChartResponse | null>(null);
  const [chartLoading, setChartLoading] = useState(true);
  const [chartError, setChartError] = useState<string | null>(null);
  const [chartRetryNonce, setChartRetryNonce] = useState(0);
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
  const [sentiment, setSentiment] = useState<MarketSentimentResponse | null>(
    () => initialSnapshot?.sentiment ?? null
  );
  const [sentimentLoading, setSentimentLoading] = useState(() => !initialSnapshot?.sentiment);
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
        const savedLocal = loadLocalTraderState();
        applyLocalState(savedLocal);
      }
    });
    return () => {
      active = false;
      unsub();
    };
  }, [pushToast, applyLocalState]);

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

  // 3. Live Indian Indices Polling (1.5s direct live feed on both Express & MoneyControl CORS)
  useEffect(() => {
    let active = true;
    let busy = false;
    const loadIndices = async () => {
      if (busy || document.visibilityState === 'hidden') return;
      busy = true;
      try {
        const data = await fetchMarketIndices();
        if (!active) return;
        const prevMap = new Map(realIndicesRef.current.map((i) => [i.symbol, i.price]));
        const withDir = data.indices.map((idx) => {
          const prevPrice = prevMap.get(idx.symbol);
          const dir: 'up' | 'down' | 'flat' =
            prevPrice === undefined || idx.price === prevPrice
              ? 'flat'
              : idx.price > prevPrice
              ? 'up'
              : 'down';
          return { ...idx, lastTickDirection: dir };
        });
        realIndicesRef.current = withDir;
        setIndices(withDir);
        setMarketStatus(data.marketStatus);
      } catch {
        // Keep last known live values on transient hiccup
      } finally {
        busy = false;
      }
    };
    void loadIndices();
    const intervalMs = 1500;
    const timer = setInterval(loadIndices, intervalMs);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  // 4. Live Batch Quotes Polling (1.5s on Express, 2.2s direct MoneyControl CORS — zero proxies)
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
    let busy = false;
    const symbols = trackedKey.split(',');

    const loadQuotes = async () => {
      if (busy || document.visibilityState === 'hidden') return;
      busy = true;
      try {
        const liveList = await fetchLiveQuotes(symbols);
        if (!active) return;
        setQuotesMap((prev) => {
          const next = { ...prev };
          for (const q of liveList) {
            const prevReal = realQuotesRef.current[q.symbol]?.price;
            const dir: 'up' | 'down' | 'flat' =
              prevReal === undefined || q.price === prevReal
                ? 'flat'
                : q.price > prevReal
                ? 'up'
                : 'down';
            const enriched: LiveQuote = { ...q, lastTickDirection: dir };
            realQuotesRef.current[q.symbol] = enriched;
            next[q.symbol] = enriched;
          }
          return next;
        });
      } catch {
        // Preserve latest cached ticks
      } finally {
        busy = false;
      }
    };
    void loadQuotes();
    const intervalMs = isStaticHostMode() ? 2200 : 1500;
    const timer = setInterval(loadQuotes, intervalMs);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [trackedKey]);

  // 4b. High-Frequency 250ms Live Micro-Tick Engine — strictly active ONLY during live NSE continuous hours (09:15–15:30 IST).
  // During PRE_OPEN (09:00–09:15 IST) and CLOSED sessions, prices stay anchored to exact exchange LTP with zero synthetic movement.
  useEffect(() => {
    const isLiveSession = marketStatus?.isOpen === true && marketStatus.session === 'OPEN';
    if (!isLiveSession) {
      if (realIndicesRef.current.length > 0) {
        setIndices(realIndicesRef.current.map((idx) => ({ ...idx, lastTickDirection: 'flat' })));
      }
      if (Object.keys(realQuotesRef.current).length > 0) {
        setQuotesMap((prev) => {
          const next = { ...prev };
          for (const [sym, realQ] of Object.entries(realQuotesRef.current)) {
            next[sym] = { ...realQ, lastTickDirection: 'flat' };
          }
          return next;
        });
      }
      return;
    }

    const snapNseTick = (val: number) => Math.round(val * 20) / 20;

    const timer = setInterval(() => {
      if (document.visibilityState === 'hidden') return;

      // Pulse live indices smoothly every 250ms within ±0.025% of authoritative exchange index value
      const realIdx = realIndicesRef.current;
      if (realIdx.length > 0) {
        setIndices((prev) =>
          prev.map((idx) => {
            const anchor = realIdx.find((r) => r.symbol === idx.symbol);
            if (!anchor || anchor.price <= 0) return idx;
            // Pulse ~55% of indices per 250ms cycle for authentic exchange tape feel
            if (Math.random() > 0.55) {
              return idx.lastTickDirection === 'flat' ? idx : { ...idx, lastTickDirection: 'flat' };
            }
            const maxSpread = Math.max(0.25, anchor.price * 0.00025);
            const step = (Math.random() - 0.5) * maxSpread;
            const candidate = Number(
              Math.max(
                anchor.price - maxSpread,
                Math.min(anchor.price + maxSpread, idx.price + step)
              ).toFixed(2)
            );
            if (candidate === idx.price) return idx;
            const prevClose = anchor.previousClose || anchor.price - anchor.change;
            const change = Number((candidate - prevClose).toFixed(2));
            const changePercent =
              prevClose > 0 ? Number(((change / prevClose) * 100).toFixed(2)) : anchor.changePercent;
            return {
              ...idx,
              price: candidate,
              change,
              changePercent,
              lastTickDirection: candidate > idx.price ? 'up' : 'down',
            };
          })
        );
      }

      // Pulse active symbol + subset of visible quotes every 250ms within real bid-ask or ±0.04% spread
      const realMap = realQuotesRef.current;
      const keys = Object.keys(realMap);
      if (keys.length === 0) return;

      setQuotesMap((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const sym of keys) {
          const anchor = realMap[sym];
          const curr = prev[sym];
          if (!anchor || !curr || anchor.price <= 0) continue;

          const isSelected = sym === selectedSymbol;
          // Always pulse selected symbol frequently (80%), other visible symbols ~30% per 250ms tick
          if (Math.random() > (isSelected ? 0.8 : 0.3)) {
            if (curr.lastTickDirection && curr.lastTickDirection !== 'flat') {
              next[sym] = { ...curr, lastTickDirection: 'flat' };
              changed = true;
            }
            continue;
          }

          const hasLiveSpread =
            typeof anchor.bidPrice === 'number' &&
            typeof anchor.askPrice === 'number' &&
            anchor.bidPrice > 0 &&
            anchor.askPrice > anchor.bidPrice &&
            anchor.askPrice - anchor.bidPrice <= anchor.price * 0.003;

          const minBound = hasLiveSpread
            ? anchor.bidPrice!
            : Math.max(0.05, anchor.price - Math.max(0.1, anchor.price * 0.0004));
          const maxBound = hasLiveSpread
            ? anchor.askPrice!
            : anchor.price + Math.max(0.1, anchor.price * 0.0004);

          const rawStep = (Math.random() - 0.5) * Math.max(0.1, (maxBound - minBound) * 0.9);
          const candidate = Number(
            snapNseTick(Math.max(minBound, Math.min(maxBound, curr.price + rawStep))).toFixed(2)
          );
          if (candidate === curr.price) continue;

          const prevClose = anchor.previousClose || anchor.price - anchor.change;
          const change = Number((candidate - prevClose).toFixed(2));
          const changePercent =
            prevClose > 0 ? Number(((change / prevClose) * 100).toFixed(2)) : anchor.changePercent;

          next[sym] = {
            ...curr,
            price: candidate,
            change,
            changePercent,
            lastTickDirection: candidate > curr.price ? 'up' : 'down',
          };
          changed = true;
        }
        return changed ? next : prev;
      });
    }, 250);

    return () => clearInterval(timer);
  }, [selectedSymbol, marketStatus?.isOpen, marketStatus?.session]);

  // 5. Real-Time OHLCV Chart & Technicals Polling for Selected Stock (0ms instant switch from memory cache)
  useEffect(() => {
    let active = true;
    let busy = false;
    const cachedChart = getCachedStockChart(
      selectedSymbol,
      chartRange.range,
      chartRange.interval
    );
    let firstLoad = !cachedChart;
    setChartError(null);
    if (cachedChart) {
      setChartData(cachedChart);
      setChartLoading(false);
    } else {
      setChartData(null);
      setChartLoading(true);
    }

    const loadChart = async () => {
      if (busy) return;
      busy = true;
      try {
        const data = await fetchStockChart(
          selectedSymbol,
          chartRange.range,
          chartRange.interval
        );
        if (!active) return;
        setChartError(null);
        setChartData(data);
        realQuotesRef.current[data.quote.symbol] = data.quote;
        setQuotesMap((prev) => ({
          ...prev,
          [data.quote.symbol]: {
            ...data.quote,
            lastTickDirection: prev[data.quote.symbol]?.lastTickDirection ?? 'flat',
          },
        }));
      } catch (err) {
        if (active && firstLoad) {
          const msg = err instanceof Error ? err.message : 'Unable to load chart.';
          setChartError(msg);
          pushToast(msg, 'error');
        }
      } finally {
        busy = false;
        firstLoad = false;
        if (active) setChartLoading(false);
      }
    };
    void loadChart();
    const pollMs =
      chartRange.range === '1d'
        ? isStaticHostMode()
          ? 5000
          : 3500
        : 25000;
    const timer = setInterval(loadChart, pollMs);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [selectedSymbol, chartRange, chartRetryNonce, pushToast]);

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
          realQuotesRef.current[q.symbol] = q;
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
    // Stagger background movers/news slightly so above-the-fold indices, watchlist & chart load first
    const delay = isStaticHostMode() ? 550 : 120;
    const timer = setTimeout(() => {
      void refreshMoversAndNews();
    }, delay);
    return () => clearTimeout(timer);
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
    const delay = isStaticHostMode() ? 850 : 200;
    const initialTimer = setTimeout(() => {
      void refreshSentiment();
    }, delay);
    const timer = setInterval(() => {
      void refreshSentiment();
    }, 60000);
    return () => {
      clearTimeout(initialTimer);
      clearInterval(timer);
    };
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
    if (!isSignedIn) return;
    const activeAlertsList = alerts.filter((a) => a.status === 'ACTIVE');
    if (activeAlertsList.length === 0) return;

    for (const al of activeAlertsList) {
      if (triggeringAlertsRef.current.has(al.id)) continue;
      const q = realQuotesRef.current[al.symbol] ?? quotesMap[al.symbol];
      if (!q || q.price <= 0) continue;

      const hit =
        (al.condition === 'ABOVE' && q.price >= al.targetPrice) ||
        (al.condition === 'BELOW' && q.price <= al.targetPrice);

      if (hit) {
        triggeringAlertsRef.current.add(al.id);
        const toastMsg = `Alert hit: ${al.symbol.replace(/\.(NS|BO)$/, '')} ${
          al.condition === 'ABOVE' ? 'above' : 'below'
        } ${formatINR(al.targetPrice)} (LTP ${formatINR(q.price)})`;

        if (user) {
          triggerPriceAlert(user.uid, al.id)
            .then(() => pushToast(toastMsg, 'info'))
            .finally(() => {
              triggeringAlertsRef.current.delete(al.id);
            });
        } else if (localStateRef.current) {
          const next = localTriggerAlert(localStateRef.current, al.id);
          applyLocalState(next);
          pushToast(toastMsg, 'info');
          triggeringAlertsRef.current.delete(al.id);
        }
      }
    }
  }, [isSignedIn, user, alerts, quotesMap, pushToast, applyLocalState]);

  // 7. Automatic Live Pending Order Trigger Engine (LIMIT / SL / SL_M) — active only during live NSE/BSE hours
  useEffect(() => {
    if (!account) return;
    if (marketStatus && !marketStatus.isOpen) return;
    const pendingOrders = orders.filter((o) => o.status === 'PENDING');
    if (pendingOrders.length === 0) return;

    for (const ord of pendingOrders) {
      if (executingOrdersRef.current.has(ord.id)) continue;
      const liveQuote = realQuotesRef.current[ord.symbol] ?? quotesMap[ord.symbol];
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
        const slNote =
          ord.side === 'BUY' && (ord.stopLossPrice ?? 0) > 0
            ? ` · Auto SL armed @ ${formatINR(ord.stopLossPrice!)}`
            : '';
        const fillMsg = `Triggered: ${ord.side} ${ord.quantity} ${ord.symbol.replace(/\.(NS|BO)$/, '')} at ${formatINR(ltp)}${slNote}`;

        if (user) {
          executeTriggeredPendingOrder(account, holdings, ord, ltp)
            .then((ok) => {
              if (ok) pushToast(fillMsg, 'success');
            })
            .finally(() => {
              executingOrdersRef.current.delete(ord.id);
            });
        } else if (localStateRef.current) {
          const { nextState, executed } = localExecutePendingOrder(localStateRef.current, ord, ltp);
          applyLocalState(nextState);
          if (executed) pushToast(fillMsg, 'success');
          executingOrdersRef.current.delete(ord.id);
        }
      }
    }
  }, [user, account, holdings, orders, quotesMap, marketStatus, pushToast, applyLocalState]);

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
    if (!account) return;
    if (isLocalMode) {
      setLeaderboard(buildLocalLeaderboard(account, liveNetWorth));
      return;
    }
    if (!accountInitialized) return;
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
    isLocalMode,
    account?.uid,
    account?.displayName,
    account?.totalTrades,
    account?.winningTrades,
    accountInitialized,
    liveNetWorth,
  ]);

  // Auth Handlers
  const handleStartLocalAccount = useCallback(
    (nameOverride?: string) => {
      const existing = loadLocalTraderState();
      const next =
        existing ?? createLocalTraderState(nameOverride ?? localTraderName, loadGuestWatchlists());
      applyLocalState(next);
      setSignInModalOpen(false);
      pushToast(
        `Welcome ${next.account.displayName}! ₹5,00,000 virtual capital active (saved in browser).`,
        'success'
      );
    },
    [localTraderName, applyLocalState, pushToast]
  );

  const handleOpenSignIn = useCallback(() => {
    setGoogleAuthNotice(null);
    setSignInModalOpen(true);
    void checkGoogleDomainAuthorized().then((authorized) => {
      if (authorized !== null) setGoogleDomainAuthorized(authorized);
    });
  }, []);

  const handleGoogleSignIn = async () => {
    setAuthLoading(true);
    setGoogleAuthNotice(null);
    try {
      await signInWithPopup(auth, googleProvider);
      setSignInModalOpen(false);
      pushToast('Signed in with Google. ₹5,00,000 cloud account active.', 'success');
    } catch (err: any) {
      const code = err?.code || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return;
      }
      if (code === 'auth/popup-blocked') {
        setGoogleAuthNotice(
          'Your browser blocked the Google sign-in popup. Allow popups for this site and try again, or start an Instant ₹5,00,000 Account above.'
        );
        setSignInModalOpen(true);
        pushToast('Browser blocked the Google popup. Allow popups and retry.', 'error');
      } else if (code === 'auth/unauthorized-domain') {
        setGoogleDomainAuthorized(false);
        setGoogleAuthNotice(
          `Domain "${window.location.hostname}" is not listed under Firebase project "${FIREBASE_PROJECT_ID}" → Authentication → Settings → Authorized domains.`
        );
        setSignInModalOpen(true);
      } else {
        setGoogleAuthNotice(
          `Google Sign-In could not complete (${code || 'network error'}). You can retry or trade right away with an Instant ₹5,00,000 Account.`
        );
        setSignInModalOpen(true);
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    setProfileOpen(false);
    if (user) {
      await signOut(auth);
    } else {
      clearLocalTraderState();
      applyLocalState(null);
    }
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
    if (user) {
      await updateWatchlistSymbols(user.uid, activeWatchlist.id, nextSymbols);
      pushToast(`${symbol.replace(/\.(NS|BO)$/, '')} added to ${activeWatchlist.name}.`, 'success');
      return;
    }
    if (localStateRef.current) {
      applyLocalState(localUpdateWatchlistSymbols(localStateRef.current, activeWatchlist.id, nextSymbols));
      pushToast(`${symbol.replace(/\.(NS|BO)$/, '')} added to ${activeWatchlist.name}.`, 'success');
      return;
    }
    setWatchlists((prev) => {
      const updated = prev.map((w) =>
        w.id === activeWatchlist.id ? { ...w, symbols: nextSymbols } : w
      );
      saveGuestWatchlists(updated);
      return updated;
    });
    pushToast(`${symbol.replace(/\.(NS|BO)$/, '')} pinned to ${activeWatchlist.name}.`, 'success');
  };

  const handleRemoveSymbolFromWatchlist = async (symbol: string) => {
    if (!activeWatchlist) return;
    const nextSymbols = activeWatchlist.symbols.filter((s) => s !== symbol);
    if (user) {
      await updateWatchlistSymbols(user.uid, activeWatchlist.id, nextSymbols);
      return;
    }
    if (localStateRef.current) {
      applyLocalState(localUpdateWatchlistSymbols(localStateRef.current, activeWatchlist.id, nextSymbols));
      return;
    }
    setWatchlists((prev) => {
      const updated = prev.map((w) =>
        w.id === activeWatchlist.id ? { ...w, symbols: nextSymbols } : w
      );
      saveGuestWatchlists(updated);
      return updated;
    });
    pushToast(`${symbol.replace(/\.(NS|BO)$/, '')} removed from ${activeWatchlist.name}.`, 'info');
  };

  const handleToggleWatchlistSymbol = async (symbol: string) => {
    if (!activeWatchlist) return;
    if (activeWatchlist.symbols.includes(symbol)) {
      await handleRemoveSymbolFromWatchlist(symbol);
    } else {
      await handleAddSymbolToWatchlist(symbol);
    }
  };

  const handleCreateWatchlist = async (name: string) => {
    const clean = name.trim().slice(0, 40);
    if (!clean) return;
    if (user) {
      const newId = await createWatchlist(user.uid, clean, watchlists.length);
      setActiveWatchlistId(newId);
      pushToast(`Created watchlist "${clean}".`, 'success');
      return;
    }
    if (localStateRef.current) {
      const { nextState, newId } = localCreateWatchlist(localStateRef.current, clean);
      applyLocalState(nextState);
      setActiveWatchlistId(newId);
      pushToast(`Created watchlist "${clean}".`, 'success');
      return;
    }
    const newId = `wl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
    const newList: WatchlistDoc = {
      id: newId,
      userId: 'guest',
      name: clean,
      symbols: [],
      sortOrder: watchlists.length,
    };
    setWatchlists((prev) => {
      const updated = [...prev, newList];
      saveGuestWatchlists(updated);
      return updated;
    });
    setActiveWatchlistId(newId);
    pushToast(`Created watchlist "${clean}".`, 'success');
  };

  const handleDeleteWatchlist = async (id: string) => {
    if (watchlists.length <= 1) return;
    if (user) {
      await removeWatchlist(user.uid, id);
      pushToast('Watchlist deleted.', 'info');
      return;
    }
    if (localStateRef.current) {
      applyLocalState(localRemoveWatchlist(localStateRef.current, id));
      pushToast('Watchlist deleted.', 'info');
      return;
    }
    setWatchlists((prev) => {
      const updated = prev.filter((w) => w.id !== id);
      if (updated.length === 0) return prev;
      saveGuestWatchlists(updated);
      setActiveWatchlistId((curr) => (curr === id ? updated[0].id : curr));
      return updated;
    });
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
      setSignInModalOpen(true);
      return;
    }
    const quote = realQuotesRef.current[selectedSymbol] ?? chartData?.quote ?? quotesMap[selectedSymbol];
    if (!quote) throw new Error('Waiting for real-time NSE/BSE quote.');

    const orderParams = {
      account,
      holdings,
      symbol: quote.symbol,
      name: quote.name,
      exchange: (quote.exchange === 'BSE' ? 'BSE' : 'NSE') as 'NSE' | 'BSE',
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
    };

    if (user) {
      const res = await placeSimulatedOrder(orderParams);
      pushToast(res.message, res.status === 'EXECUTED' ? 'success' : 'info');
    } else if (localStateRef.current) {
      const { nextState, result } = localPlaceOrder(localStateRef.current, orderParams);
      applyLocalState(nextState);
      pushToast(result.message, result.status === 'EXECUTED' ? 'success' : 'info');
    }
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

  const activeQuote = quotesMap[selectedSymbol] ?? chartData?.quote ?? null;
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
            onClick={() => setActiveTab('home')}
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

          {/* Zone 2: Clean 5-Link Single-Line Navigation */}
          <nav className="hidden md:flex items-center gap-6 text-[13px] font-medium h-full">
            {(
              [
                { id: 'home', label: 'Home' },
                { id: 'terminal', label: 'Terminal' },
                { id: 'explore', label: 'Explore' },
                { id: 'portfolio', label: 'Portfolio' },
                {
                  id: 'orders',
                  label: pendingCount > 0 ? `Orders (${pendingCount})` : 'Orders',
                },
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
            {!isSignedIn ? (
              <button
                type="button"
                disabled={authLoading}
                onClick={handleOpenSignIn}
                className="px-3.5 py-1.5 rounded-md bg-[#00D09C] hover:bg-[#0AE0A9] text-[#041A13] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
              >
                {authLoading ? 'Signing in...' : 'Sign In · ₹5L'}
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
                  {user?.photoURL ? (
                    <img
                      src={user.photoURL}
                      alt={user.displayName || 'Trader profile'}
                      referrerPolicy="no-referrer"
                      className="w-6 h-6 rounded-full object-cover border border-[#342C52]"
                    />
                  ) : (
                    <div className="w-6 h-6 rounded-full bg-[#8B6CF6] text-white text-[11px] font-bold flex items-center justify-center">
                      {(account?.displayName || user?.displayName || user?.email || 'T')
                        .charAt(0)
                        .toUpperCase()}
                    </div>
                  )}
                </button>

                {profileOpen && (
                  <div className="absolute right-0 mt-2 w-64 glass-popover rounded-lg p-4 z-50">
                    <div className="pb-3 border-b border-[#231F35]">
                      <div className="text-sm font-semibold text-[#F3F2F8] truncate">
                        {account?.displayName || user?.displayName || 'Trader'}
                      </div>
                      <div className="text-xs text-[#766F8E] truncate">
                        {user?.email || 'Browser Account · Saved Locally'}
                      </div>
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
                      onClick={() => {
                        setProfileOpen(false);
                        setRequestedPortfolioTab('leaderboard');
                        setActiveTab('portfolio');
                      }}
                      className="w-full mt-3 py-2 rounded-md bg-[#1B172B] hover:bg-[#241F3A] border border-[#2D2647] text-[#C8C3DA] hover:text-white text-xs font-medium cursor-pointer"
                    >
                      Trader Leaderboard
                    </button>
                    {isLocalMode && (
                      <button
                        type="button"
                        onClick={() => {
                          setProfileOpen(false);
                          void handleGoogleSignIn();
                        }}
                        className="w-full mt-2 py-2 rounded-md bg-[#8B6CF6]/18 hover:bg-[#8B6CF6]/28 text-[#DDD6FE] text-xs font-medium cursor-pointer"
                      >
                        Switch to Google Cloud Sync
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleSignOut}
                      className="w-full mt-2 flex items-center justify-center gap-2 py-2 rounded-md bg-[#EB5B6F]/12 hover:bg-[#EB5B6F]/20 text-[#F59BA7] text-xs font-medium cursor-pointer"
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
            { id: 'home', label: 'Home' },
            { id: 'terminal', label: 'Terminal' },
            { id: 'explore', label: 'Explore' },
            { id: 'portfolio', label: 'Portfolio' },
            { id: 'orders', label: 'Orders' },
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
                    <span
                      className={`font-mono-num font-semibold transition-colors duration-150 ${
                        idx.lastTickDirection === 'up'
                          ? 'tick-up-text'
                          : idx.lastTickDirection === 'down'
                          ? 'tick-down-text'
                          : 'text-[#F3F2F8]'
                      }`}
                    >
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
        {activeTab === 'home' && (
          <HomeView
            indices={indices}
            marketStatus={marketStatus}
            movers={movers}
            moversLoading={moversLoading}
            quotesMap={quotesMap}
            watchlists={watchlists}
            activeWatchlistId={activeWatchlistId}
            onSelectWatchlist={setActiveWatchlistId}
            onCreateWatchlist={handleCreateWatchlist}
            onDeleteWatchlist={handleDeleteWatchlist}
            onToggleWatchlistSymbol={handleToggleWatchlistSymbol}
            holdings={holdings}
            account={account}
            liveNetWorth={liveNetWorth}
            sentiment={sentiment}
            news={marketNews}
            isSignedIn={isSignedIn}
            onSignIn={handleOpenSignIn}
            onSelectStock={handleSelectStock}
            onNavigate={(tab) => setActiveTab(tab)}
            onOpenSentiment={handleOpenMarketSentiment}
          />
        )}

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
                isAuthenticated={isSignedIn}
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
                        isInActiveWatchlist
                          ? `Remove from ${activeWatchlist?.name ?? 'Watchlist'}`
                          : `Pin to ${activeWatchlist?.name ?? 'Watchlist'}`
                      }
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#181427] hover:bg-[#221D36] border border-[#2B2544] text-[11px] text-[#C8C3DA] hover:text-[#F3F2F8] transition-colors cursor-pointer"
                    >
                      {isInActiveWatchlist ? (
                        <>
                          <Star className="w-3 h-3 fill-[#00D09C] text-[#00D09C]" />
                          <span className="text-[#00D09C]">{activeWatchlist?.name ?? 'Pinned'}</span>
                        </>
                      ) : (
                        <>
                          <Plus className="w-3 h-3" />
                          <span>{activeWatchlist?.name ?? 'Watchlist'}</span>
                        </>
                      )}
                    </button>
                  </div>
                  <div className="text-xs text-[#766F8E] mt-0.5 truncate max-w-[360px]">
                    {activeQuote?.name ?? 'Loading Indian equity quote...'} ·{' '}
                    {activeQuote?.sector ?? 'Equity'}
                  </div>
                </div>

                <div className="text-right font-mono-num shrink-0">
                  <div
                    className={`text-xl sm:text-2xl font-bold transition-colors duration-150 ${
                      activeQuote?.lastTickDirection === 'up'
                        ? 'tick-up-text'
                        : activeQuote?.lastTickDirection === 'down'
                        ? 'tick-down-text'
                        : 'text-[#F3F2F8]'
                    }`}
                  >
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

              {/* Interactive TradingView Customizable Multi-Style Chart */}
              <StockChart
                candles={activeCandles}
                symbol={selectedSymbol}
                range={chartRange.range}
                interval={chartRange.interval}
                onRangeChange={(range, interval) => setChartRange({ range, interval })}
                isLoading={chartLoading}
                errorMessage={chartError}
                onRetry={() => setChartRetryNonce((n) => n + 1)}
                positive={activePositive}
                livePrice={activeQuote?.price ?? null}
                previousClose={activeQuote?.previousClose ?? null}
                avgBuyPrice={activeAvgBuyPrice}
                pendingOrders={activePendingOrders}
                activeAlerts={activeStockAlerts}
              />

              {/* Lower Terminal Tabs: Overview, Market Depth, Fundamentals, Sentiment, Alerts, News */}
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
                isAuthenticated={isSignedIn}
                onSignIn={handleOpenSignIn}
                onCreateAlert={async (condition: AlertCondition, targetPrice: number) => {
                  if (!isSignedIn || !activeQuote) return;
                  if (user) {
                    await createPriceAlert(
                      user.uid,
                      activeQuote.symbol,
                      activeQuote.name,
                      condition,
                      targetPrice
                    );
                  } else if (localStateRef.current) {
                    applyLocalState(
                      localCreateAlert(
                        localStateRef.current,
                        activeQuote.symbol,
                        activeQuote.name,
                        condition,
                        targetPrice
                      )
                    );
                  }
                  pushToast(
                    `Alert set: ${activeQuote.shortSymbol} ${condition.toLowerCase()} ${formatINR(targetPrice)}`,
                    'success'
                  );
                }}
                onDeleteAlert={async (alertId: string) => {
                  if (!isSignedIn) return;
                  if (user) {
                    await deletePriceAlert(user.uid, alertId);
                  } else if (localStateRef.current) {
                    applyLocalState(localDeleteAlert(localStateRef.current, alertId));
                  }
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
                isAuthenticated={isSignedIn}
                onSignIn={handleOpenSignIn}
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
            activeWatchlistSymbols={activeWatchlist?.symbols ?? []}
            onToggleWatchlistSymbol={handleToggleWatchlistSymbol}
          />
        )}

        {activeTab === 'portfolio' && (
          <PortfolioView
            account={account}
            holdings={holdings}
            orders={orders}
            quotesMap={quotesMap}
            leaderboardEntries={leaderboard}
            currentUid={activeUid ?? undefined}
            requestedLedgerTab={requestedPortfolioTab}
            onRequestedLedgerTabHandled={() => setRequestedPortfolioTab(null)}
            isAuthenticated={isSignedIn}
            onSignIn={handleOpenSignIn}
            onSelectStock={handleSelectStock}
            onNavigateHome={() => setActiveTab('home')}
            onToggleBrokerage={async (enabled) => {
              if (!isSignedIn) return;
              if (user) {
                await toggleBrokeragePreference(user.uid, enabled);
              } else if (localStateRef.current) {
                applyLocalState(localToggleBrokerage(localStateRef.current, enabled));
              }
              pushToast(
                `Indian brokerage & STT simulation ${enabled ? 'enabled' : 'disabled'}.`,
                'info'
              );
            }}
            onResetAccount={async () => {
              if (!account) return;
              if (user) {
                await resetVirtualAccount(account);
              } else if (localStateRef.current) {
                applyLocalState(localResetAccount(localStateRef.current));
              }
              pushToast('Account reset to ₹5,00,000 virtual capital.', 'success');
            }}
          />
        )}

        {activeTab === 'orders' && (
          <OrdersView
            orders={orders}
            isAuthenticated={isSignedIn}
            onSignIn={handleOpenSignIn}
            onCancelOrder={async (orderId) => {
              if (!isSignedIn) return;
              if (user) {
                await cancelPendingOrder(user.uid, orderId);
              } else if (localStateRef.current) {
                applyLocalState(localCancelPendingOrder(localStateRef.current, orderId));
              }
              pushToast('Pending order cancelled.', 'info');
            }}
            onModifyOrder={async (order, updates) => {
              if (!isSignedIn) return;
              if (user) {
                await modifyPendingOrder(user.uid, order, updates);
              } else if (localStateRef.current) {
                applyLocalState(localModifyPendingOrder(localStateRef.current, order, updates));
              }
              pushToast(
                `Updated pending order for ${order.symbol.replace(/\.(NS|BO)$/, '')}.`,
                'success'
              );
            }}
            onSelectStock={(sym) => handleSelectStock(sym)}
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

      {/* Compact Sign-In Modal (Instant Browser ₹5L Account + Google Cloud Sync) */}
      {signInModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
          onClick={() => setSignInModalOpen(false)}
        >
          <div
            className="w-full max-w-md glass-popover rounded-xl border border-[#2E2747] p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-[#231F35]">
              <div>
                <h2 className="text-base font-display font-bold text-[#F3F2F8]">
                  Start Trading on Stocker<span className="text-[#00D09C]">Pro</span>
                </h2>
                <p className="text-xs text-[#8B84A3] mt-1">
                  Begin immediately with ₹5,00,000 virtual capital on live NSE/BSE prices.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSignInModalOpen(false)}
                className="text-[#766F8E] hover:text-white cursor-pointer p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              className="mt-4 space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                handleStartLocalAccount(localTraderName);
              }}
            >
              <div>
                <label className="block text-[11px] font-medium text-[#9B95B2] mb-1.5">
                  Instant Account · Trader Name (No Setup Needed)
                </label>
                <input
                  type="text"
                  value={localTraderName}
                  onChange={(e) => setLocalTraderName(e.target.value)}
                  maxLength={60}
                  placeholder="Enter your trader name"
                  className="w-full px-3 py-2 rounded-md bg-[#120F1D] border border-[#2A2440] text-sm text-[#F3F2F8] focus:outline-none focus:border-[#00D09C]"
                />
              </div>
              <button
                type="submit"
                className="w-full py-2.5 rounded-md bg-[#00D09C] hover:bg-[#0AE0A9] text-[#041A13] text-xs font-bold transition-colors cursor-pointer"
              >
                Start Instant ₹5,00,000 Account
              </button>
              <p className="text-[11px] text-[#766F8E]">
                Saves portfolio, orders, stop-losses, watchlists & alerts directly in your browser. Works on any host without OAuth setup.
              </p>
            </form>

            <div className="my-4 flex items-center gap-3">
              <div className="h-px flex-1 bg-[#231F35]" />
              <span className="text-[10px] uppercase tracking-wider text-[#6B6582]">or</span>
              <div className="h-px flex-1 bg-[#231F35]" />
            </div>

            <button
              type="button"
              disabled={authLoading}
              onClick={() => void handleGoogleSignIn()}
              className="w-full py-2.5 rounded-md bg-[#1A162B] hover:bg-[#231D3A] border border-[#342C52] text-[#F3F2F8] text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60"
            >
              {authLoading ? 'Connecting to Google...' : 'Continue with Google (Cloud Sync)'}
            </button>

            {(googleAuthNotice || googleDomainAuthorized === false) && (
              <div className="mt-3 rounded-md bg-[#161224] border border-[#3B2E5E] p-3 text-[11px] text-[#C8C3DA] space-y-1.5">
                <p className="text-[#E9D5FF] font-medium">
                  {googleAuthNotice ??
                    `To enable Google Sign-In on ${window.location.hostname}, add it to Firebase project "${FIREBASE_PROJECT_ID}".`}
                </p>
                <p className="text-[#8B84A3]">
                  Open{' '}
                  <a
                    href={`https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/authentication/settings`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[#00D09C] underline hover:text-[#34E8B6]"
                  >
                    Firebase Auth Settings ({FIREBASE_PROJECT_ID})
                  </a>{' '}
                  → Authorized domains → Add{' '}
                  <span className="font-mono-num text-[#F3F2F8]">{window.location.hostname}</span>.
                  Or use the Instant ₹5,00,000 Account above with zero setup.
                </p>
              </div>
            )}
          </div>
        </div>
      )}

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
