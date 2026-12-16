import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AreaSeries,
  BarSeries,
  BaselineSeries,
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  PriceScaleMode,
  TickMarkType,
  createChart,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts';
import {
  Activity,
  BarChart2,
  CandlestickChart,
  ChevronDown,
  Grid3X3,
  Maximize2,
  Minimize2,
  RotateCcw,
  TrendingUp,
} from 'lucide-react';
import type { CandlePoint, OrderDoc, PriceAlertDoc } from '../types/market';
import { formatINR, formatVolume } from '../lib/formatters';

export type ChartViewMode =
  | 'candle'
  | 'hollow'
  | 'heikin'
  | 'bar'
  | 'line'
  | 'area'
  | 'baseline';

export type ScaleMode = 'normal' | 'log' | 'percent';

interface StockChartProps {
  candles: CandlePoint[];
  symbol: string;
  range: string;
  interval: string;
  onRangeChange: (range: string, interval: string) => void;
  isLoading: boolean;
  errorMessage?: string | null;
  onRetry?: () => void;
  positive: boolean;
  livePrice?: number | null;
  previousClose?: number | null;
  avgBuyPrice?: number | null;
  pendingOrders?: OrderDoc[];
  activeAlerts?: PriceAlertDoc[];
}

const TIMEFRAMES: Array<{
  label: string;
  range: string;
  defaultInterval: string;
  allowedIntervals: string[];
}> = [
  { label: '1D', range: '1d', defaultInterval: '5m', allowedIntervals: ['1m', '5m', '15m', '30m'] },
  { label: '5D', range: '5d', defaultInterval: '15m', allowedIntervals: ['5m', '15m', '30m', '60m'] },
  { label: '1M', range: '1mo', defaultInterval: '60m', allowedIntervals: ['15m', '30m', '60m', '1d'] },
  { label: '3M', range: '3mo', defaultInterval: '1d', allowedIntervals: ['60m', '1d', '1wk'] },
  { label: '6M', range: '6mo', defaultInterval: '1d', allowedIntervals: ['1d', '1wk'] },
  { label: 'YTD', range: 'ytd', defaultInterval: '1d', allowedIntervals: ['1d', '1wk'] },
  { label: '1Y', range: '1y', defaultInterval: '1d', allowedIntervals: ['1d', '1wk', '1mo'] },
  { label: '3Y', range: '3y', defaultInterval: '1wk', allowedIntervals: ['1d', '1wk', '1mo'] },
  { label: '5Y', range: '5y', defaultInterval: '1wk', allowedIntervals: ['1wk', '1mo'] },
  { label: 'MAX', range: 'max', defaultInterval: '1mo', allowedIntervals: ['1wk', '1mo'] },
];

const INTERVAL_LABELS: Record<string, string> = {
  '1m': '1m',
  '5m': '5m',
  '15m': '15m',
  '30m': '30m',
  '60m': '1H',
  '1d': '1D',
  '1wk': '1W',
  '1mo': '1M',
};

const CHART_VIEW_OPTIONS: Array<{
  id: ChartViewMode;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  { id: 'candle', label: 'Candles', shortLabel: 'Candles', description: 'Solid OHLC Japanese candlesticks' },
  { id: 'hollow', label: 'Hollow Candles', shortLabel: 'Hollow', description: 'Hollow green up bars, solid red down bars' },
  { id: 'heikin', label: 'Heikin Ashi', shortLabel: 'Heikin', description: 'Smoothed trend-averaged candlesticks' },
  { id: 'bar', label: 'OHLC Bars', shortLabel: 'Bars', description: 'Classic institutional open-high-low-close bars' },
  { id: 'line', label: 'Line View', shortLabel: 'Line', description: 'Clean single-line closing price curve' },
  { id: 'area', label: 'Area View', shortLabel: 'Area', description: 'Gradient-filled Groww-style price curve' },
  { id: 'baseline', label: 'Baseline', shortLabel: 'Baseline', description: 'Green above / red below reference close' },
];

const IST_ZONE = 'Asia/Kolkata';

const istTimeHm = new Intl.DateTimeFormat('en-IN', {
  timeZone: IST_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const istTimeHms = new Intl.DateTimeFormat('en-IN', {
  timeZone: IST_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

const istDayMonth = new Intl.DateTimeFormat('en-IN', {
  timeZone: IST_ZONE,
  day: '2-digit',
  month: 'short',
});

const istMonthYear = new Intl.DateTimeFormat('en-IN', {
  timeZone: IST_ZONE,
  month: 'short',
  year: '2-digit',
});

const istYearOnly = new Intl.DateTimeFormat('en-IN', {
  timeZone: IST_ZONE,
  year: 'numeric',
});

const istFullDate = new Intl.DateTimeFormat('en-IN', {
  timeZone: IST_ZONE,
  day: '2-digit',
  month: 'short',
  year: 'numeric',
});

function chartTimeToDate(time: Time | unknown): Date | null {
  if (typeof time === 'number' && Number.isFinite(time)) {
    return new Date(time * 1000);
  }
  if (
    typeof time === 'object' &&
    time !== null &&
    'year' in time &&
    'month' in time &&
    'day' in time
  ) {
    const bd = time as { year: number; month: number; day: number };
    return new Date(Date.UTC(bd.year, bd.month - 1, bd.day));
  }
  if (typeof time === 'string') {
    const parsed = new Date(time);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  return null;
}

function formatIstTickMark(time: Time, tickMarkType: TickMarkType): string | null {
  const d = chartTimeToDate(time);
  if (!d) return null;
  switch (tickMarkType) {
    case TickMarkType.Year:
      return istYearOnly.format(d);
    case TickMarkType.Month:
      return istMonthYear.format(d);
    case TickMarkType.DayOfMonth:
      return istDayMonth.format(d);
    case TickMarkType.TimeWithSeconds:
      return istTimeHms.format(d);
    case TickMarkType.Time:
    default:
      return istTimeHm.format(d);
  }
}

function formatIstCrosshairTime(time: Time, isIntraday: boolean): string {
  const d = chartTimeToDate(time);
  if (!d) return '';
  if (isIntraday) {
    return `${istDayMonth.format(d)}, ${istTimeHm.format(d)} IST`;
  }
  return `${istFullDate.format(d)} IST`;
}

function toHeikinAshi(candles: CandlePoint[]): CandlePoint[] {
  const out: CandlePoint[] = [];
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const haClose = Number(((c.open + c.high + c.low + c.close) / 4).toFixed(2));
    const haOpen =
      i === 0
        ? Number(((c.open + c.close) / 2).toFixed(2))
        : Number(((out[i - 1].open + out[i - 1].close) / 2).toFixed(2));
    const haHigh = Number(Math.max(c.high, haOpen, haClose).toFixed(2));
    const haLow = Number(Math.min(c.low, haOpen, haClose).toFixed(2));
    out.push({
      time: c.time,
      open: haOpen,
      high: haHigh,
      low: haLow,
      close: haClose,
      volume: c.volume,
    });
  }
  return out;
}

function computeSeriesSMA(candles: CandlePoint[], period: number) {
  const result: Array<{ time: UTCTimestamp; value: number }> = [];
  let sum = 0;
  for (let i = 0; i < candles.length; i++) {
    sum += candles[i].close;
    if (i >= period) sum -= candles[i - period].close;
    if (i >= period - 1) {
      result.push({
        time: candles[i].time as UTCTimestamp,
        value: Number((sum / period).toFixed(2)),
      });
    }
  }
  return result;
}

function computeSeriesEMA(candles: CandlePoint[], period: number) {
  if (candles.length < period) return [];
  const k = 2 / (period + 1);
  let ema = candles.slice(0, period).reduce((acc, c) => acc + c.close, 0) / period;
  const result: Array<{ time: UTCTimestamp; value: number }> = [
    { time: candles[period - 1].time as UTCTimestamp, value: Number(ema.toFixed(2)) },
  ];
  for (let i = period; i < candles.length; i++) {
    ema = candles[i].close * k + ema * (1 - k);
    result.push({ time: candles[i].time as UTCTimestamp, value: Number(ema.toFixed(2)) });
  }
  return result;
}

function computeSeriesVWAP(candles: CandlePoint[]) {
  const result: Array<{ time: UTCTimestamp; value: number }> = [];
  let cumPv = 0;
  let cumVol = 0;
  for (const c of candles) {
    const tp = (c.high + c.low + c.close) / 3;
    const vol = Math.max(1, c.volume);
    cumPv += tp * vol;
    cumVol += vol;
    result.push({
      time: c.time as UTCTimestamp,
      value: Number((cumPv / cumVol).toFixed(2)),
    });
  }
  return result;
}

function computeBollingerBands(candles: CandlePoint[], period = 20, mult = 2) {
  const upper: Array<{ time: UTCTimestamp; value: number }> = [];
  const lower: Array<{ time: UTCTimestamp; value: number }> = [];
  if (candles.length < period) return { upper, lower };

  for (let i = period - 1; i < candles.length; i++) {
    const windowSlice = candles.slice(i - period + 1, i + 1);
    const mean = windowSlice.reduce((acc, c) => acc + c.close, 0) / period;
    const variance =
      windowSlice.reduce((acc, c) => acc + Math.pow(c.close - mean, 2), 0) / period;
    const std = Math.sqrt(variance);
    upper.push({
      time: candles[i].time as UTCTimestamp,
      value: Number((mean + mult * std).toFixed(2)),
    });
    lower.push({
      time: candles[i].time as UTCTimestamp,
      value: Number((mean - mult * std).toFixed(2)),
    });
  }
  return { upper, lower };
}

export function StockChart({
  candles,
  symbol,
  range,
  interval,
  onRangeChange,
  isLoading,
  errorMessage = null,
  onRetry,
  positive,
  livePrice = null,
  previousClose = null,
  avgBuyPrice = null,
  pendingOrders = [],
  activeAlerts = [],
}: StockChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const isChartDisposedRef = useRef<boolean>(true);
  const mainSeriesRef = useRef<ISeriesApi<any> | null>(null);
  const mainSeriesModeRef = useRef<ChartViewMode | null>(null);
  const overlaySeriesRefs = useRef<{
    vol: ISeriesApi<any> | null;
    sma: ISeriesApi<any> | null;
    ema: ISeriesApi<any> | null;
    vwap: ISeriesApi<any> | null;
    bbUpper: ISeriesApi<any> | null;
    bbLower: ISeriesApi<any> | null;
  }>({
    vol: null,
    sma: null,
    ema: null,
    vwap: null,
    bbUpper: null,
    bbLower: null,
  });
  const priceLinesRef = useRef<IPriceLine[]>([]);
  const candleMapRef = useRef<Map<number, CandlePoint>>(new Map());
  const lastPlottedCandleRef = useRef<CandlePoint | null>(null);
  const lastViewKeyRef = useRef<string>('');
  const hadCandlesRef = useRef<boolean>(false);

  const [chartMode, setChartMode] = useState<ChartViewMode>('candle');
  const [styleMenuOpen, setStyleMenuOpen] = useState(false);
  const [scaleMode, setScaleMode] = useState<ScaleMode>('normal');
  const [showSma, setShowSma] = useState(true);
  const [showEma, setShowEma] = useState(false);
  const [showVwap, setShowVwap] = useState(false);
  const [showBB, setShowBB] = useState(false);
  const [showVolume, setShowVolume] = useState(true);
  const [showGrid, setShowGrid] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const [hovered, setHovered] = useState<CandlePoint | null>(null);

  const activeTimeframe = useMemo(
    () => TIMEFRAMES.find((tf) => tf.range === range) ?? TIMEFRAMES[0],
    [range]
  );

  // Guarantee strictly ascending unique timestamps so Lightweight Charts never throws
  const orderedCandles = useMemo(() => {
    if (candles.length === 0) return [];
    const byTime = new Map<number, CandlePoint>();
    for (const c of candles) {
      if (
        Number.isFinite(c.time) &&
        Number.isFinite(c.open) &&
        Number.isFinite(c.high) &&
        Number.isFinite(c.low) &&
        Number.isFinite(c.close)
      ) {
        byTime.set(c.time, c);
      }
    }
    return Array.from(byTime.values()).sort((a, b) => a.time - b.time);
  }, [candles]);

  const plottedCandles = useMemo(
    () => (chartMode === 'heikin' ? toHeikinAshi(orderedCandles) : orderedCandles),
    [orderedCandles, chartMode]
  );

  // Stable overlay signature prevents chart teardown on unrelated parent re-renders
  const overlaySignature = useMemo(() => {
    const ordSig = pendingOrders
      .map(
        (o) =>
          `${o.id}:${o.side}:${o.orderType}:${o.price}:${o.triggerPrice}:${o.stopLossPrice ?? 0}:${o.quantity}`
      )
      .join('|');
    const alrtSig = activeAlerts
      .map((a) => `${a.id}:${a.condition}:${a.targetPrice}`)
      .join('|');
    return `${avgBuyPrice ?? 'none'}::${ordSig}::${alrtSig}`;
  }, [avgBuyPrice, pendingOrders, activeAlerts]);

  const latestOrdersRef = useRef(pendingOrders);
  const latestAlertsRef = useRef(activeAlerts);
  latestOrdersRef.current = pendingOrders;
  latestAlertsRef.current = activeAlerts;

  const latestCandle = useMemo(() => {
    if (plottedCandles.length === 0) return null;
    const last = plottedCandles[plottedCandles.length - 1];
    if (livePrice && livePrice > 0) {
      return {
        ...last,
        close: livePrice,
        high: Math.max(last.high, livePrice),
        low: Math.min(last.low, livePrice),
      };
    }
    return last;
  }, [plottedCandles, livePrice]);

  const displayCandle = hovered ?? latestCandle;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (styleMenuOpen) setStyleMenuOpen(false);
        else if (fullscreen) setFullscreen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [fullscreen, styleMenuOpen]);

  const rangeRef = useRef(range);
  rangeRef.current = range;

  // 1. Mount / Unmount chart ONCE per component lifetime so live 1.5s data polls never tear down the canvas
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let localDisposed = false;
    isChartDisposedRef.current = false;

    const initialHeight = fullscreen ? Math.max(460, window.innerHeight - 210) : 390;
    const isIntraday = rangeRef.current === '1d' || rangeRef.current === '5d' || rangeRef.current === '1mo';

    const chart = createChart(container, {
      layout: {
        background: { type: ColorType.Solid, color: 'transparent' },
        textColor: '#8B84A3',
        fontFamily: "'JetBrains Mono', monospace",
        fontSize: 11,
      },
      localization: {
        locale: 'en-IN',
        timeFormatter: (time: Time) =>
          formatIstCrosshairTime(
            time,
            rangeRef.current === '1d' || rangeRef.current === '5d' || rangeRef.current === '1mo'
          ),
      },
      grid: {
        vertLines: { color: showGrid ? 'rgba(255, 255, 255, 0.038)' : 'transparent' },
        horzLines: { color: showGrid ? 'rgba(255, 255, 255, 0.038)' : 'transparent' },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: {
          color: 'rgba(139, 108, 246, 0.5)',
          labelBackgroundColor: '#2B224C',
        },
        horzLine: {
          color: 'rgba(139, 108, 246, 0.5)',
          labelBackgroundColor: '#2B224C',
        },
      },
      rightPriceScale: {
        borderColor: '#231F35',
        mode: PriceScaleMode.Normal,
        scaleMargins: { top: 0.08, bottom: showVolume ? 0.22 : 0.08 },
      },
      timeScale: {
        borderColor: '#231F35',
        timeVisible: isIntraday,
        secondsVisible: false,
        rightOffset: 2,
        tickMarkFormatter: (time: Time, tickMarkType: TickMarkType) =>
          formatIstTickMark(time, tickMarkType),
      },
      width: Math.max(240, container.clientWidth),
      height: initialHeight,
    });

    chartRef.current = chart;

    chart.subscribeCrosshairMove((param) => {
      if (localDisposed || isChartDisposedRef.current) return;
      if (!param.time || typeof param.time !== 'number') {
        setHovered(null);
        return;
      }
      setHovered(candleMapRef.current.get(param.time) ?? null);
    });

    // Ensure accurate width after tab transition (e.g., Home -> Terminal)
    const rafId = window.requestAnimationFrame(() => {
      if (localDisposed || isChartDisposedRef.current || chartRef.current !== chart) return;
      try {
        const w = Math.floor(container.clientWidth);
        if (w > 0) {
          chart.applyOptions({ width: w });
        }
      } catch {
        // Ignore if disposed concurrently
      }
    });

    const resizeObserver = new ResizeObserver((entries) => {
      if (localDisposed || isChartDisposedRef.current || chartRef.current !== chart) return;
      for (const entry of entries) {
        const width = Math.floor(entry.contentRect.width);
        if (width > 0) {
          try {
            chart.applyOptions({ width });
          } catch {
            // Ignore if disposed concurrently
          }
        }
      }
    });
    resizeObserver.observe(container);

    return () => {
      localDisposed = true;
      isChartDisposedRef.current = true;
      window.cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      chartRef.current = null;
      mainSeriesRef.current = null;
      mainSeriesModeRef.current = null;
      overlaySeriesRefs.current = {
        vol: null,
        sma: null,
        ema: null,
        vwap: null,
        bbUpper: null,
        bbLower: null,
      };
      priceLinesRef.current = [];
      lastPlottedCandleRef.current = null;
      lastViewKeyRef.current = '';
      hadCandlesRef.current = false;
      try {
        chart.remove();
      } catch {
        // Ignore already-disposed instance
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 2. Sync chart options (grid, scale mode, height, IST timeScale) in-place without recreating chart
  useEffect(() => {
    const chart = chartRef.current;
    const container = containerRef.current;
    if (!chart || !container || isChartDisposedRef.current) return;

    const chartHeight = fullscreen ? Math.max(460, window.innerHeight - 210) : 390;
    const priceScaleMode =
      scaleMode === 'log'
        ? PriceScaleMode.Logarithmic
        : scaleMode === 'percent'
        ? PriceScaleMode.Percentage
        : PriceScaleMode.Normal;
    const isIntradayRange = range === '1d' || range === '5d' || range === '1mo';

    try {
      chart.applyOptions({
        width: Math.max(240, Math.floor(container.clientWidth) || 240),
        height: chartHeight,
        localization: {
          locale: 'en-IN',
          timeFormatter: (time: Time) => formatIstCrosshairTime(time, isIntradayRange),
        },
        grid: {
          vertLines: { color: showGrid ? 'rgba(255, 255, 255, 0.038)' : 'transparent' },
          horzLines: { color: showGrid ? 'rgba(255, 255, 255, 0.038)' : 'transparent' },
        },
        rightPriceScale: {
          borderColor: '#231F35',
          mode: priceScaleMode,
          scaleMargins: { top: 0.08, bottom: showVolume ? 0.22 : 0.08 },
        },
        timeScale: {
          borderColor: '#231F35',
          timeVisible: isIntradayRange,
          secondsVisible: false,
          rightOffset: 2,
          tickMarkFormatter: (time: Time, tickMarkType: TickMarkType) =>
            formatIstTickMark(time, tickMarkType),
        },
      });
    } catch {
      // Ignore if chart is mid-disposal
    }
  }, [showGrid, showVolume, scaleMode, range, fullscreen]);

  // 3. Update series & indicator overlays smoothly in-place
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || isChartDisposedRef.current) return;

    candleMapRef.current = new Map<number, CandlePoint>(
      plottedCandles.map((c) => [c.time, c])
    );

    const safeRemoveSeries = (s: ISeriesApi<any> | null) => {
      if (!s || isChartDisposedRef.current) return;
      try {
        chart.removeSeries(s);
      } catch {
        // Ignore already removed
      }
    };

    if (plottedCandles.length === 0) {
      safeRemoveSeries(mainSeriesRef.current);
      mainSeriesRef.current = null;
      mainSeriesModeRef.current = null;
      priceLinesRef.current = [];
      lastPlottedCandleRef.current = null;

      safeRemoveSeries(overlaySeriesRefs.current.vol);
      safeRemoveSeries(overlaySeriesRefs.current.sma);
      safeRemoveSeries(overlaySeriesRefs.current.ema);
      safeRemoveSeries(overlaySeriesRefs.current.vwap);
      safeRemoveSeries(overlaySeriesRefs.current.bbUpper);
      safeRemoveSeries(overlaySeriesRefs.current.bbLower);
      overlaySeriesRefs.current = {
        vol: null,
        sma: null,
        ema: null,
        vwap: null,
        bbUpper: null,
        bbLower: null,
      };
      hadCandlesRef.current = false;
      return;
    }

    try {
      // Recreate main series only when chartMode changes (e.g. Candles <-> Line)
      const needsNewMainSeries =
        !mainSeriesRef.current || mainSeriesModeRef.current !== chartMode;

      if (needsNewMainSeries) {
        safeRemoveSeries(mainSeriesRef.current);
        mainSeriesRef.current = null;
        priceLinesRef.current = [];
      }

      let mainSeries = mainSeriesRef.current;
      if (chartMode === 'candle' || chartMode === 'heikin') {
        if (!mainSeries) {
          mainSeries = chart.addSeries(CandlestickSeries, {
            upColor: '#00D09C',
            downColor: '#EB5B6F',
            borderUpColor: '#00D09C',
            borderDownColor: '#EB5B6F',
            wickUpColor: '#00D09C',
            wickDownColor: '#EB5B6F',
          });
        }
        mainSeries.setData(
          plottedCandles.map((c) => ({
            time: c.time as UTCTimestamp,
            open: c.open,
            high: c.high,
            low: c.low,
            close: c.close,
          }))
        );
      } else if (chartMode === 'hollow') {
        if (!mainSeries) {
          mainSeries = chart.addSeries(CandlestickSeries, {
            upColor: 'rgba(0, 0, 0, 0)',
            downColor: '#EB5B6F',
            borderVisible: true,
            borderUpColor: '#00D09C',
            borderDownColor: '#EB5B6F',
            wickUpColor: '#00D09C',
            wickDownColor: '#EB5B6F',
          });
        }
        mainSeries.setData(
          plottedCandles.map((c) => ({
            time: c.time as UTCTimestamp,
            open: c.open,
            high: c.high,
            low: c.low,
            close: c.close,
          }))
        );
      } else if (chartMode === 'bar') {
        if (!mainSeries) {
          mainSeries = chart.addSeries(BarSeries, {
            upColor: '#00D09C',
            downColor: '#EB5B6F',
            thinBars: false,
          });
        }
        mainSeries.setData(
          plottedCandles.map((c) => ({
            time: c.time as UTCTimestamp,
            open: c.open,
            high: c.high,
            low: c.low,
            close: c.close,
          }))
        );
      } else if (chartMode === 'line') {
        const lineColor = positive ? '#00D09C' : '#EB5B6F';
        if (!mainSeries) {
          mainSeries = chart.addSeries(LineSeries, {
            color: lineColor,
            lineWidth: 2,
            crosshairMarkerRadius: 4,
            crosshairMarkerBorderColor: '#0A0910',
            crosshairMarkerBackgroundColor: lineColor,
          });
        } else {
          mainSeries.applyOptions({
            color: lineColor,
            crosshairMarkerBackgroundColor: lineColor,
          });
        }
        mainSeries.setData(
          plottedCandles.map((c) => ({
            time: c.time as UTCTimestamp,
            value: c.close,
          }))
        );
      } else if (chartMode === 'baseline') {
        const baseVal =
          previousClose && previousClose > 0
            ? previousClose
            : plottedCandles[0]?.open ?? plottedCandles[0]?.close ?? 0;
        if (!mainSeries) {
          mainSeries = chart.addSeries(BaselineSeries, {
            baseValue: { type: 'price', price: baseVal },
            topLineColor: '#00D09C',
            topFillColor1: 'rgba(0, 208, 156, 0.24)',
            topFillColor2: 'rgba(0, 208, 156, 0.02)',
            bottomLineColor: '#EB5B6F',
            bottomFillColor1: 'rgba(235, 91, 111, 0.02)',
            bottomFillColor2: 'rgba(235, 91, 111, 0.24)',
            lineWidth: 2,
          });
        } else {
          mainSeries.applyOptions({
            baseValue: { type: 'price', price: baseVal },
          });
        }
        mainSeries.setData(
          plottedCandles.map((c) => ({
            time: c.time as UTCTimestamp,
            value: c.close,
          }))
        );
      } else {
        const lineColor = positive ? '#00D09C' : '#EB5B6F';
        const topColor = positive ? 'rgba(0, 208, 156, 0.24)' : 'rgba(235, 91, 111, 0.24)';
        if (!mainSeries) {
          mainSeries = chart.addSeries(AreaSeries, {
            lineColor,
            topColor,
            bottomColor: 'rgba(17, 15, 26, 0.0)',
            lineWidth: 2,
          });
        } else {
          mainSeries.applyOptions({ lineColor, topColor });
        }
        mainSeries.setData(
          plottedCandles.map((c) => ({
            time: c.time as UTCTimestamp,
            value: c.close,
          }))
        );
      }

      mainSeriesRef.current = mainSeries;
      mainSeriesModeRef.current = chartMode;
      lastPlottedCandleRef.current = plottedCandles[plottedCandles.length - 1];

      // Volume histogram overlay
      if (showVolume) {
        if (!overlaySeriesRefs.current.vol) {
          const volSeries = chart.addSeries(HistogramSeries, {
            priceFormat: { type: 'volume' },
            priceScaleId: '',
          });
          volSeries.priceScale().applyOptions({
            scaleMargins: { top: 0.82, bottom: 0 },
          });
          overlaySeriesRefs.current.vol = volSeries;
        }
        overlaySeriesRefs.current.vol.setData(
          orderedCandles.map((c) => ({
            time: c.time as UTCTimestamp,
            value: c.volume,
            color:
              c.close >= c.open
                ? 'rgba(0, 208, 156, 0.22)'
                : 'rgba(235, 91, 111, 0.22)',
          }))
        );
      } else if (overlaySeriesRefs.current.vol) {
        safeRemoveSeries(overlaySeriesRefs.current.vol);
        overlaySeriesRefs.current.vol = null;
      }

      // SMA 20 overlay
      if (showSma && orderedCandles.length >= 20) {
        if (!overlaySeriesRefs.current.sma) {
          overlaySeriesRefs.current.sma = chart.addSeries(LineSeries, {
            color: '#8B6CF6',
            lineWidth: 2,
            priceLineVisible: false,
            lastValueVisible: false,
          });
        }
        overlaySeriesRefs.current.sma.setData(computeSeriesSMA(orderedCandles, 20));
      } else if (overlaySeriesRefs.current.sma) {
        safeRemoveSeries(overlaySeriesRefs.current.sma);
        overlaySeriesRefs.current.sma = null;
      }

      // EMA 50 overlay
      if (showEma && orderedCandles.length >= 50) {
        if (!overlaySeriesRefs.current.ema) {
          overlaySeriesRefs.current.ema = chart.addSeries(LineSeries, {
            color: '#F59E0B',
            lineWidth: 2,
            priceLineVisible: false,
            lastValueVisible: false,
          });
        }
        overlaySeriesRefs.current.ema.setData(computeSeriesEMA(orderedCandles, 50));
      } else if (overlaySeriesRefs.current.ema) {
        safeRemoveSeries(overlaySeriesRefs.current.ema);
        overlaySeriesRefs.current.ema = null;
      }

      // VWAP overlay
      if (showVwap && orderedCandles.length >= 5) {
        if (!overlaySeriesRefs.current.vwap) {
          overlaySeriesRefs.current.vwap = chart.addSeries(LineSeries, {
            color: '#E879F9',
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            priceLineVisible: false,
            lastValueVisible: false,
          });
        }
        overlaySeriesRefs.current.vwap.setData(computeSeriesVWAP(orderedCandles));
      } else if (overlaySeriesRefs.current.vwap) {
        safeRemoveSeries(overlaySeriesRefs.current.vwap);
        overlaySeriesRefs.current.vwap = null;
      }

      // Bollinger Bands overlay
      if (showBB && orderedCandles.length >= 20) {
        const { upper, lower } = computeBollingerBands(orderedCandles, 20, 2);
        if (!overlaySeriesRefs.current.bbUpper) {
          overlaySeriesRefs.current.bbUpper = chart.addSeries(LineSeries, {
            color: 'rgba(56, 189, 248, 0.55)',
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            priceLineVisible: false,
            lastValueVisible: false,
          });
        }
        if (!overlaySeriesRefs.current.bbLower) {
          overlaySeriesRefs.current.bbLower = chart.addSeries(LineSeries, {
            color: 'rgba(56, 189, 248, 0.55)',
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            priceLineVisible: false,
            lastValueVisible: false,
          });
        }
        overlaySeriesRefs.current.bbUpper.setData(upper);
        overlaySeriesRefs.current.bbLower.setData(lower);
      } else {
        if (overlaySeriesRefs.current.bbUpper) {
          safeRemoveSeries(overlaySeriesRefs.current.bbUpper);
          overlaySeriesRefs.current.bbUpper = null;
        }
        if (overlaySeriesRefs.current.bbLower) {
          safeRemoveSeries(overlaySeriesRefs.current.bbLower);
          overlaySeriesRefs.current.bbLower = null;
        }
      }

      const viewKey = `${symbol}:${range}:${interval}`;
      if (lastViewKeyRef.current !== viewKey || !hadCandlesRef.current) {
        lastViewKeyRef.current = viewKey;
        hadCandlesRef.current = true;
        chart.timeScale().fitContent();
      }
    } catch {
      // Ignore if chart is disposing during unmount
    }
  }, [
    plottedCandles,
    orderedCandles,
    chartMode,
    positive,
    previousClose,
    showVolume,
    showSma,
    showEma,
    showVwap,
    showBB,
    symbol,
    range,
    interval,
  ]);

  // 4. Sync Avg Buy, Pending Orders, & Price Alert lines without tearing down chart
  useEffect(() => {
    const mainSeries = mainSeriesRef.current;
    if (!mainSeries || isChartDisposedRef.current || plottedCandles.length === 0) return;

    try {
      for (const line of priceLinesRef.current) {
        try {
          mainSeries.removePriceLine(line);
        } catch {
          // Ignore stale line
        }
      }
      const nextLines: IPriceLine[] = [];

      if (avgBuyPrice && avgBuyPrice > 0) {
        nextLines.push(
          mainSeries.createPriceLine({
            price: avgBuyPrice,
            color: '#A78BFA',
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            axisLabelVisible: true,
            title: 'AVG BUY',
          })
        );
      }

      for (const ord of latestOrdersRef.current) {
        const isSlOrder = ord.orderType === 'SL' || ord.orderType === 'SL_M';
        const linePrice = ord.orderType === 'SL_M' ? ord.triggerPrice : ord.price;
        if (linePrice > 0) {
          nextLines.push(
            mainSeries.createPriceLine({
              price: linePrice,
              color: isSlOrder ? '#F97316' : ord.side === 'BUY' ? '#00D09C' : '#EB5B6F',
              lineWidth: 1,
              lineStyle: isSlOrder ? LineStyle.Dashed : LineStyle.Dotted,
              axisLabelVisible: true,
              title: `${ord.side} ${ord.orderType.replace('_', '-')} (${ord.quantity})`,
            })
          );
        }
        if (ord.side === 'BUY' && (ord.stopLossPrice ?? 0) > 0) {
          nextLines.push(
            mainSeries.createPriceLine({
              price: ord.stopLossPrice!,
              color: '#F97316',
              lineWidth: 1,
              lineStyle: LineStyle.SparseDotted,
              axisLabelVisible: true,
              title: `AUTO SL (${ord.quantity})`,
            })
          );
        }
      }

      for (const alert of latestAlertsRef.current) {
        if (alert.targetPrice > 0) {
          nextLines.push(
            mainSeries.createPriceLine({
              price: alert.targetPrice,
              color: '#F59E0B',
              lineWidth: 1,
              lineStyle: LineStyle.SparseDotted,
              axisLabelVisible: true,
              title: `ALERT ${alert.condition === 'ABOVE' ? '▲' : '▼'}`,
            })
          );
        }
      }

      priceLinesRef.current = nextLines;
    } catch {
      // Ignore if series/chart disposed
    }
  }, [avgBuyPrice, overlaySignature, chartMode, plottedCandles.length]);

  // 5. Smooth real-time millisecond/sub-second last-candle update WITHOUT tearing down the chart
  useEffect(() => {
    if (isChartDisposedRef.current || !chartRef.current) return;
    const series = mainSeriesRef.current;
    const last = lastPlottedCandleRef.current;
    if (!series || !last || !livePrice || !Number.isFinite(livePrice) || livePrice <= 0) return;

    try {
      const updatedClose = Number(livePrice.toFixed(2));
      const updatedHigh = Number(Math.max(last.high, updatedClose).toFixed(2));
      const updatedLow = Number(Math.min(last.low, updatedClose).toFixed(2));

      if (
        chartMode === 'candle' ||
        chartMode === 'hollow' ||
        chartMode === 'heikin' ||
        chartMode === 'bar'
      ) {
        series.update({
          time: last.time as UTCTimestamp,
          open: last.open,
          high: updatedHigh,
          low: updatedLow,
          close: updatedClose,
        });
      } else {
        series.update({
          time: last.time as UTCTimestamp,
          value: updatedClose,
        });
      }
    } catch {
      // Ignore update if series was concurrently swapped
    }
  }, [livePrice, chartMode]);

  const activeStyleMeta =
    CHART_VIEW_OPTIONS.find((opt) => opt.id === chartMode) ?? CHART_VIEW_OPTIONS[0];

  const wrapperClass = fullscreen
    ? 'fixed inset-4 z-50 glass-popover rounded-lg p-5 flex flex-col'
    : 'bg-[#110F1A] border-b border-[#231F35]';

  return (
    <>
      {fullscreen && (
        <div
          className="fixed inset-0 z-40 bg-black/75 backdrop-blur-sm"
          onClick={() => setFullscreen(false)}
        />
      )}
      <div className={wrapperClass}>
        {/* Row 1: Span (1D..MAX) + Interval + Chart Style Selector */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 sm:px-4 py-2 border-b border-[#231F35]">
          <div className="flex items-center gap-0.5 overflow-x-auto max-w-full">
            {TIMEFRAMES.map((tf) => (
              <button
                key={tf.label}
                type="button"
                onClick={() => onRangeChange(tf.range, tf.defaultInterval)}
                className={`px-2 py-1 text-[11px] font-mono-num font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  range === tf.range
                    ? 'bg-[#8B6CF6]/24 text-[#E4DCFF]'
                    : 'text-[#8B84A3] hover:text-[#F3F2F8] hover:bg-white/[0.04]'
                }`}
              >
                {tf.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {/* Custom Candle Interval Switcher */}
            <div className="flex items-center gap-0.5 pr-2 border-r border-[#231F35]">
              {activeTimeframe.allowedIntervals.map((iv) => (
                <button
                  key={iv}
                  type="button"
                  onClick={() => onRangeChange(range, iv)}
                  className={`px-1.5 py-1 text-[11px] font-mono-num rounded transition-colors whitespace-nowrap cursor-pointer ${
                    interval === iv
                      ? 'bg-[#00D09C]/18 text-[#00D09C] font-semibold'
                      : 'text-[#766F8E] hover:text-[#F3F2F8]'
                  }`}
                >
                  {INTERVAL_LABELS[iv] ?? iv}
                </button>
              ))}
            </div>

            {/* Quick Chart Style Buttons + Full 7-Style Picker */}
            <div className="relative flex items-center gap-0.5">
              {(
                [
                  { id: 'candle', label: 'Candles', icon: CandlestickChart },
                  { id: 'hollow', label: 'Hollow', icon: BarChart2 },
                  { id: 'line', label: 'Line', icon: Activity },
                  { id: 'area', label: 'Area', icon: TrendingUp },
                ] as const
              ).map((quick) => {
                const Icon = quick.icon;
                const active = chartMode === quick.id;
                return (
                  <button
                    key={quick.id}
                    type="button"
                    onClick={() => {
                      setChartMode(quick.id);
                      setStyleMenuOpen(false);
                    }}
                    className={`hidden xl:inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-[#1F1A33] text-[#F3F2F8]'
                        : 'text-[#8B84A3] hover:text-[#F3F2F8]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {quick.label}
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => setStyleMenuOpen((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap cursor-pointer ${
                  styleMenuOpen || ['heikin', 'bar', 'baseline'].includes(chartMode)
                    ? 'bg-[#8B6CF6]/20 border-[#8B6CF6]/50 text-[#DDD6FE]'
                    : 'bg-[#0D0B14] border-[#231F35] text-[#C8C3DA] hover:text-[#F3F2F8]'
                }`}
                title="All chart styles (Candles, Hollow, Heikin Ashi, OHLC Bars, Line, Area, Baseline)"
              >
                <span className="xl:hidden">{activeStyleMeta.shortLabel}</span>
                <span className="hidden xl:inline">
                  {['heikin', 'bar', 'baseline'].includes(chartMode)
                    ? activeStyleMeta.shortLabel
                    : 'Styles'}
                </span>
                <ChevronDown className="w-3 h-3" />
              </button>

              {styleMenuOpen && (
                <div className="absolute right-0 top-full mt-1.5 w-60 glass-popover rounded-lg border border-[#2E2747] py-1.5 z-40 shadow-2xl">
                  {CHART_VIEW_OPTIONS.map((opt) => {
                    const selected = chartMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setChartMode(opt.id);
                          setStyleMenuOpen(false);
                        }}
                        className={`w-full text-left px-3 py-2 transition-colors cursor-pointer ${
                          selected
                            ? 'bg-[#8B6CF6]/18 text-[#F3F2F8]'
                            : 'text-[#C8C3DA] hover:bg-white/[0.04]'
                        }`}
                      >
                        <div className="flex items-center justify-between text-xs font-medium">
                          <span>{opt.label}</span>
                          {selected && <span className="text-[10px] text-[#00D09C]">Active</span>}
                        </div>
                        <div className="text-[10px] text-[#766F8E] mt-0.5">{opt.description}</div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Row 2: Technical Overlays + Price Scale Mode + Utilities */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 sm:px-4 py-1.5 border-b border-[#1A1727] bg-[#0D0B14]/60">
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => setShowSma((s) => !s)}
              className={`px-2 py-0.5 text-[11px] font-mono-num font-medium rounded transition-colors cursor-pointer ${
                showSma
                  ? 'text-[#C4B5FD] bg-[#8B6CF6]/15'
                  : 'text-[#766F8E] hover:text-[#F3F2F8]'
              }`}
            >
              SMA20
            </button>
            <button
              type="button"
              onClick={() => setShowEma((s) => !s)}
              className={`px-2 py-0.5 text-[11px] font-mono-num font-medium rounded transition-colors cursor-pointer ${
                showEma
                  ? 'text-amber-300 bg-amber-500/15'
                  : 'text-[#766F8E] hover:text-[#F3F2F8]'
              }`}
            >
              EMA50
            </button>
            <button
              type="button"
              onClick={() => setShowVwap((s) => !s)}
              className={`px-2 py-0.5 text-[11px] font-mono-num font-medium rounded transition-colors cursor-pointer ${
                showVwap
                  ? 'text-fuchsia-300 bg-fuchsia-500/15'
                  : 'text-[#766F8E] hover:text-[#F3F2F8]'
              }`}
            >
              VWAP
            </button>
            <button
              type="button"
              onClick={() => setShowBB((s) => !s)}
              className={`px-2 py-0.5 text-[11px] font-mono-num font-medium rounded transition-colors cursor-pointer ${
                showBB
                  ? 'text-sky-300 bg-sky-500/15'
                  : 'text-[#766F8E] hover:text-[#F3F2F8]'
              }`}
            >
              BB
            </button>
            <button
              type="button"
              onClick={() => setShowVolume((s) => !s)}
              className={`px-2 py-0.5 text-[11px] font-mono-num font-medium rounded transition-colors cursor-pointer ${
                showVolume
                  ? 'text-[#00D09C] bg-[#00D09C]/12'
                  : 'text-[#766F8E] hover:text-[#F3F2F8]'
              }`}
            >
              Vol
            </button>
          </div>

          <div className="flex items-center gap-1">
            {(
              [
                { id: 'normal', label: '₹' },
                { id: 'log', label: 'Log' },
                { id: 'percent', label: '%' },
              ] as Array<{ id: ScaleMode; label: string }>
            ).map((sc) => (
              <button
                key={sc.id}
                type="button"
                onClick={() => setScaleMode(sc.id)}
                title={`Price axis: ${sc.id}`}
                className={`px-2 py-0.5 text-[11px] font-mono-num rounded transition-colors cursor-pointer ${
                  scaleMode === sc.id
                    ? 'bg-[#1F1A33] text-[#F3F2F8]'
                    : 'text-[#766F8E] hover:text-[#F3F2F8]'
                }`}
              >
                {sc.label}
              </button>
            ))}

            <button
              type="button"
              onClick={() => setShowGrid((g) => !g)}
              title={showGrid ? 'Hide grid lines' : 'Show grid lines'}
              className={`p-1 rounded transition-colors cursor-pointer ${
                showGrid ? 'text-[#C4B5FD]' : 'text-[#6B6582] hover:text-[#F3F2F8]'
              }`}
            >
              <Grid3X3 className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => {
                if (!isChartDisposedRef.current && chartRef.current) {
                  try {
                    chartRef.current.timeScale().fitContent();
                  } catch {
                    // Ignore if disposed
                  }
                }
              }}
              title="Reset zoom"
              className="p-1 rounded text-[#8B84A3] hover:text-[#F3F2F8] hover:bg-white/[0.05] transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => setFullscreen((v) => !v)}
              title={fullscreen ? 'Exit fullscreen (Esc)' : 'Expand chart'}
              className="p-1 rounded text-[#8B84A3] hover:text-[#F3F2F8] hover:bg-white/[0.05] transition-colors cursor-pointer"
            >
              {fullscreen ? (
                <Minimize2 className="w-3.5 h-3.5" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>

        {/* Row 3: Inline OHLCV Crosshair Readout */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 sm:px-4 py-2 text-[11px] text-[#8B84A3] border-b border-[#1A1727]">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono-num">
            <span className="text-[#F3F2F8] font-semibold">
              {symbol.replace(/\.(NS|BO)$/, '')}
            </span>
            <span className="text-[#766F8E]">
              {activeStyleMeta.label} · {INTERVAL_LABELS[interval] ?? interval}
            </span>
            {displayCandle ? (
              <>
                <span className="text-[#A78BFA]">
                  {formatIstCrosshairTime(
                    displayCandle.time as UTCTimestamp,
                    range === '1d' || range === '5d' || range === '1mo'
                  )}
                </span>
                <span>
                  O <span className="text-[#F3F2F8]">{formatINR(displayCandle.open)}</span>
                </span>
                <span>
                  H <span className="text-[#00D09C]">{formatINR(displayCandle.high)}</span>
                </span>
                <span>
                  L <span className="text-[#EB5B6F]">{formatINR(displayCandle.low)}</span>
                </span>
                <span>
                  C <span className="text-[#F3F2F8]">{formatINR(displayCandle.close)}</span>
                </span>
                <span>
                  V <span className="text-[#9B95B2]">{formatVolume(displayCandle.volume)}</span>
                </span>
              </>
            ) : (
              <span>{isLoading ? 'Fetching exchange candles...' : 'No candles loaded'}</span>
            )}
          </div>
          <span className="text-[11px] text-[#6B6582] hidden sm:inline">
            {fullscreen ? 'Esc to close · ' : ''}IST (NSE/BSE) · Scroll zoom
          </span>
        </div>

        {/* Interactive TradingView Chart Viewport */}
        <div
          className={`relative w-full px-2 pt-2 ${
            fullscreen ? 'flex-1 min-h-[460px]' : 'h-[390px]'
          }`}
        >
          {isLoading && plottedCandles.length === 0 && (
            <div className="absolute inset-0 flex items-center justify-center bg-[#110F1A]/80 z-10">
              <div className="text-xs text-[#9B95B2]">Loading live NSE/BSE candles...</div>
            </div>
          )}
          {!isLoading && plottedCandles.length === 0 && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#110F1A]/90 z-10 px-4 text-center">
              <div className="text-xs sm:text-sm font-medium text-[#C8C3DA]">
                {errorMessage || `Live intraday chart candles unavailable for ${symbol.replace(/\.(NS|BO)$/, '')}.`}
              </div>
              <div className="flex items-center gap-2">
                {onRetry && (
                  <button
                    type="button"
                    onClick={onRetry}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-[#8B6CF6] hover:bg-[#7A5AF0] text-white text-xs font-semibold cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Retry Chart
                  </button>
                )}
                {range === '1d' && (
                  <button
                    type="button"
                    onClick={() => onRangeChange('1mo', '60m')}
                    className="px-3.5 py-1.5 rounded-md bg-[#1B172B] hover:bg-[#25203B] border border-[#2F2849] text-xs text-[#C8C3DA] cursor-pointer"
                  >
                    Try 1M View
                  </button>
                )}
              </div>
            </div>
          )}
          <div ref={containerRef} className="w-full h-full" />
        </div>
      </div>
    </>
  );
}
