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
  createChart,
  type IChartApi,
  type ISeriesApi,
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
  positive,
  livePrice = null,
  previousClose = null,
  avgBuyPrice = null,
  pendingOrders = [],
  activeAlerts = [],
}: StockChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const mainSeriesRef = useRef<ISeriesApi<any> | null>(null);
  const lastPlottedCandleRef = useRef<CandlePoint | null>(null);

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

  // Build / rebuild chart only when structural series, timeframe, or overlay settings change
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const chartHeight = fullscreen ? Math.max(460, window.innerHeight - 210) : 390;
    const priceScaleMode =
      scaleMode === 'log'
        ? PriceScaleMode.Logarithmic
        : scaleMode === 'percent'
        ? PriceScaleMode.Percentage
        : PriceScaleMode.Normal;

    const chart = createChart(container, {
      layout: {
        background: { type: ColorType.Solid, color: 'transparent' },
        textColor: '#8B84A3',
        fontFamily: "'JetBrains Mono', monospace",
        fontSize: 11,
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
        mode: priceScaleMode,
        scaleMargins: { top: 0.08, bottom: showVolume ? 0.22 : 0.08 },
      },
      timeScale: {
        borderColor: '#231F35',
        timeVisible: range === '1d' || range === '5d' || range === '1mo',
        secondsVisible: false,
      },
      width: Math.max(240, container.clientWidth),
      height: chartHeight,
    });

    chartRef.current = chart;
    mainSeriesRef.current = null;
    lastPlottedCandleRef.current = null;

    if (plottedCandles.length > 0) {
      let mainSeries: ISeriesApi<any>;
      if (chartMode === 'candle' || chartMode === 'heikin') {
        mainSeries = chart.addSeries(CandlestickSeries, {
          upColor: '#00D09C',
          downColor: '#EB5B6F',
          borderUpColor: '#00D09C',
          borderDownColor: '#EB5B6F',
          wickUpColor: '#00D09C',
          wickDownColor: '#EB5B6F',
        });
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
        mainSeries = chart.addSeries(CandlestickSeries, {
          upColor: 'rgba(0, 0, 0, 0)',
          downColor: '#EB5B6F',
          borderVisible: true,
          borderUpColor: '#00D09C',
          borderDownColor: '#EB5B6F',
          wickUpColor: '#00D09C',
          wickDownColor: '#EB5B6F',
        });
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
        mainSeries = chart.addSeries(BarSeries, {
          upColor: '#00D09C',
          downColor: '#EB5B6F',
          thinBars: false,
        });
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
        mainSeries = chart.addSeries(LineSeries, {
          color: positive ? '#00D09C' : '#EB5B6F',
          lineWidth: 2,
          crosshairMarkerRadius: 4,
          crosshairMarkerBorderColor: '#0A0910',
          crosshairMarkerBackgroundColor: positive ? '#00D09C' : '#EB5B6F',
        });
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
        mainSeries.setData(
          plottedCandles.map((c) => ({
            time: c.time as UTCTimestamp,
            value: c.close,
          }))
        );
      } else {
        const lineColor = positive ? '#00D09C' : '#EB5B6F';
        mainSeries = chart.addSeries(AreaSeries, {
          lineColor,
          topColor: positive ? 'rgba(0, 208, 156, 0.24)' : 'rgba(235, 91, 111, 0.24)',
          bottomColor: 'rgba(17, 15, 26, 0.0)',
          lineWidth: 2,
        });
        mainSeries.setData(
          plottedCandles.map((c) => ({
            time: c.time as UTCTimestamp,
            value: c.close,
          }))
        );
      }

      mainSeriesRef.current = mainSeries;
      lastPlottedCandleRef.current = plottedCandles[plottedCandles.length - 1];

      if (avgBuyPrice && avgBuyPrice > 0) {
        mainSeries.createPriceLine({
          price: avgBuyPrice,
          color: '#A78BFA',
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: 'AVG BUY',
        });
      }

      for (const ord of latestOrdersRef.current) {
        const isSlOrder = ord.orderType === 'SL' || ord.orderType === 'SL_M';
        const linePrice = ord.orderType === 'SL_M' ? ord.triggerPrice : ord.price;
        if (linePrice > 0) {
          mainSeries.createPriceLine({
            price: linePrice,
            color: isSlOrder ? '#F97316' : ord.side === 'BUY' ? '#00D09C' : '#EB5B6F',
            lineWidth: 1,
            lineStyle: isSlOrder ? LineStyle.Dashed : LineStyle.Dotted,
            axisLabelVisible: true,
            title: `${ord.side} ${ord.orderType.replace('_', '-')} (${ord.quantity})`,
          });
        }
        if (ord.side === 'BUY' && (ord.stopLossPrice ?? 0) > 0) {
          mainSeries.createPriceLine({
            price: ord.stopLossPrice!,
            color: '#F97316',
            lineWidth: 1,
            lineStyle: LineStyle.SparseDotted,
            axisLabelVisible: true,
            title: `AUTO SL (${ord.quantity})`,
          });
        }
      }

      for (const alert of latestAlertsRef.current) {
        if (alert.targetPrice > 0) {
          mainSeries.createPriceLine({
            price: alert.targetPrice,
            color: '#F59E0B',
            lineWidth: 1,
            lineStyle: LineStyle.SparseDotted,
            axisLabelVisible: true,
            title: `ALERT ${alert.condition === 'ABOVE' ? '▲' : '▼'}`,
          });
        }
      }

      if (showVolume) {
        const volSeries = chart.addSeries(HistogramSeries, {
          priceFormat: { type: 'volume' },
          priceScaleId: '',
        });
        volSeries.priceScale().applyOptions({
          scaleMargins: { top: 0.82, bottom: 0 },
        });
        volSeries.setData(
          orderedCandles.map((c) => ({
            time: c.time as UTCTimestamp,
            value: c.volume,
            color:
              c.close >= c.open
                ? 'rgba(0, 208, 156, 0.22)'
                : 'rgba(235, 91, 111, 0.22)',
          }))
        );
      }

      if (showSma && orderedCandles.length >= 20) {
        const smaSeries = chart.addSeries(LineSeries, {
          color: '#8B6CF6',
          lineWidth: 2,
          priceLineVisible: false,
          lastValueVisible: false,
        });
        smaSeries.setData(computeSeriesSMA(orderedCandles, 20));
      }

      if (showEma && orderedCandles.length >= 50) {
        const emaSeries = chart.addSeries(LineSeries, {
          color: '#F59E0B',
          lineWidth: 2,
          priceLineVisible: false,
          lastValueVisible: false,
        });
        emaSeries.setData(computeSeriesEMA(orderedCandles, 50));
      }

      if (showVwap && orderedCandles.length >= 5) {
        const vwapSeries = chart.addSeries(LineSeries, {
          color: '#E879F9',
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          priceLineVisible: false,
          lastValueVisible: false,
        });
        vwapSeries.setData(computeSeriesVWAP(orderedCandles));
      }

      if (showBB && orderedCandles.length >= 20) {
        const { upper, lower } = computeBollingerBands(orderedCandles, 20, 2);
        const bbUpper = chart.addSeries(LineSeries, {
          color: 'rgba(56, 189, 248, 0.55)',
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          priceLineVisible: false,
          lastValueVisible: false,
        });
        bbUpper.setData(upper);

        const bbLower = chart.addSeries(LineSeries, {
          color: 'rgba(56, 189, 248, 0.55)',
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          priceLineVisible: false,
          lastValueVisible: false,
        });
        bbLower.setData(lower);
      }

      const candleMap = new Map<number, CandlePoint>(plottedCandles.map((c) => [c.time, c]));
      chart.subscribeCrosshairMove((param) => {
        if (!param.time || typeof param.time !== 'number') {
          setHovered(null);
          return;
        }
        setHovered(candleMap.get(param.time) ?? null);
      });

      chart.timeScale().fitContent();
    }

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const width = Math.floor(entry.contentRect.width);
        if (width > 0) {
          chart.applyOptions({ width });
        }
      }
    });
    resizeObserver.observe(container);

    return () => {
      resizeObserver.disconnect();
      try {
        chart.remove();
      } catch {
        // Ignore already-disposed instance
      }
      chartRef.current = null;
      mainSeriesRef.current = null;
    };
  }, [
    plottedCandles,
    orderedCandles,
    chartMode,
    scaleMode,
    showSma,
    showEma,
    showVwap,
    showBB,
    showVolume,
    showGrid,
    positive,
    previousClose,
    range,
    fullscreen,
    avgBuyPrice,
    overlaySignature,
  ]);

  // Smooth real-time millisecond/sub-second last-candle update WITHOUT tearing down the chart
  useEffect(() => {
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
        {/* Row 1: Span (Day / Week / Month / Year / All) + Custom Interval + Chart Type Selector */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-b border-[#231F35]">
          <div className="flex items-center gap-0.5 overflow-x-auto">
            {TIMEFRAMES.map((tf) => (
              <button
                key={tf.label}
                type="button"
                onClick={() => onRangeChange(tf.range, tf.defaultInterval)}
                className={`px-2 py-1 text-[11px] font-mono-num font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  range === tf.range
                    ? 'bg-[#8B6CF6]/22 text-[#DDD6FE]'
                    : 'text-[#8B84A3] hover:text-[#F3F2F8] hover:bg-white/[0.04]'
                }`}
              >
                {tf.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {/* Custom Candle Interval Switcher */}
            <div className="flex items-center gap-0.5 pr-2 border-r border-[#231F35]">
              <span className="text-[10px] text-[#6B6582] mr-1 hidden xl:inline">Int</span>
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
                    className={`hidden sm:inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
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
                className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap cursor-pointer ${
                  ['heikin', 'bar', 'baseline'].includes(chartMode) || styleMenuOpen
                    ? 'bg-[#8B6CF6]/20 border-[#8B6CF6]/50 text-[#DDD6FE]'
                    : 'bg-[#0D0B14] border-[#231F35] text-[#9B95B2] hover:text-[#F3F2F8]'
                }`}
                title="All chart styles (Candles, Hollow, Heikin Ashi, OHLC Bars, Line, Area, Baseline)"
              >
                <span>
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
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-1.5 border-b border-[#1A1727] bg-[#0D0B14]/60">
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
              onClick={() => chartRef.current?.timeScale().fitContent()}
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
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-[11px] text-[#8B84A3] border-b border-[#1A1727]">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono-num">
            <span className="text-[#F3F2F8] font-semibold">
              {symbol.replace(/\.(NS|BO)$/, '')}
            </span>
            <span className="text-[#766F8E]">
              {activeStyleMeta.label} · {INTERVAL_LABELS[interval] ?? interval}
            </span>
            {displayCandle ? (
              <>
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
              <span>Fetching exchange candles...</span>
            )}
          </div>
          <span className="text-[11px] text-[#6B6582] hidden sm:inline">
            {fullscreen ? 'Esc to close · ' : ''}Scroll zoom · Drag pan
          </span>
        </div>

        {/* Interactive TradingView Chart Viewport */}
        <div
          className={`relative w-full px-2 pt-2 ${
            fullscreen ? 'flex-1 min-h-[460px]' : 'h-[390px]'
          }`}
        >
          {isLoading && plottedCandles.length === 0 && (
            <div className="absolute inset-0 flex items-center justify-center bg-[#110F1A]/70 z-10">
              <div className="text-xs text-[#9B95B2]">Loading live NSE/BSE candles...</div>
            </div>
          )}
          <div ref={containerRef} className="w-full h-full" />
        </div>
      </div>
    </>
  );
}
