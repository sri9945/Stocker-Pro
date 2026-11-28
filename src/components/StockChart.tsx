import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AreaSeries,
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  createChart,
  type IChartApi,
  type UTCTimestamp,
} from 'lightweight-charts';
import { CandlestickChart, Maximize2, Minimize2, TrendingUp } from 'lucide-react';
import type { CandlePoint, OrderDoc, PriceAlertDoc } from '../types/market';
import { formatINR, formatVolume } from '../lib/formatters';

interface StockChartProps {
  candles: CandlePoint[];
  symbol: string;
  range: string;
  onRangeChange: (range: string, interval: string) => void;
  isLoading: boolean;
  positive: boolean;
  avgBuyPrice?: number | null;
  pendingOrders?: OrderDoc[];
  activeAlerts?: PriceAlertDoc[];
}

const TIMEFRAMES = [
  { label: '1D', range: '1d', interval: '5m' },
  { label: '5D', range: '5d', interval: '15m' },
  { label: '1M', range: '1mo', interval: '60m' },
  { label: '3M', range: '3mo', interval: '1d' },
  { label: '6M', range: '6mo', interval: '1d' },
  { label: '1Y', range: '1y', interval: '1d' },
  { label: '5Y', range: '5y', interval: '1wk' },
];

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
  onRangeChange,
  isLoading,
  positive,
  avgBuyPrice = null,
  pendingOrders = [],
  activeAlerts = [],
}: StockChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const [chartMode, setChartMode] = useState<'candle' | 'area'>('candle');
  const [showSma, setShowSma] = useState(true);
  const [showEma, setShowEma] = useState(false);
  const [showBB, setShowBB] = useState(false);
  const [showVolume, setShowVolume] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const [hovered, setHovered] = useState<CandlePoint | null>(null);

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

  const latestCandle = useMemo(
    () => (orderedCandles.length > 0 ? orderedCandles[orderedCandles.length - 1] : null),
    [orderedCandles]
  );

  const displayCandle = hovered ?? latestCandle;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && fullscreen) {
        setFullscreen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [fullscreen]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const chartHeight = fullscreen ? Math.max(460, window.innerHeight - 190) : 370;
    const chart = createChart(container, {
      layout: {
        background: { type: ColorType.Solid, color: 'transparent' },
        textColor: '#8B84A3',
        fontFamily: "'JetBrains Mono', monospace",
        fontSize: 11,
      },
      grid: {
        vertLines: { color: 'rgba(255, 255, 255, 0.035)' },
        horzLines: { color: 'rgba(255, 255, 255, 0.035)' },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: {
          color: 'rgba(139, 108, 246, 0.45)',
          labelBackgroundColor: '#2B224C',
        },
        horzLine: {
          color: 'rgba(139, 108, 246, 0.45)',
          labelBackgroundColor: '#2B224C',
        },
      },
      rightPriceScale: {
        borderColor: '#231F35',
        scaleMargins: { top: 0.09, bottom: showVolume ? 0.22 : 0.08 },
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

    if (orderedCandles.length > 0) {
      let mainSeries;
      if (chartMode === 'candle') {
        mainSeries = chart.addSeries(CandlestickSeries, {
          upColor: '#00D09C',
          downColor: '#EB5B6F',
          borderUpColor: '#00D09C',
          borderDownColor: '#EB5B6F',
          wickUpColor: '#00D09C',
          wickDownColor: '#EB5B6F',
        });
        mainSeries.setData(
          orderedCandles.map((c) => ({
            time: c.time as UTCTimestamp,
            open: c.open,
            high: c.high,
            low: c.low,
            close: c.close,
          }))
        );
      } else {
        const lineColor = positive ? '#00D09C' : '#EB5B6F';
        mainSeries = chart.addSeries(AreaSeries, {
          lineColor,
          topColor: positive ? 'rgba(0, 208, 156, 0.22)' : 'rgba(235, 91, 111, 0.22)',
          bottomColor: 'rgba(17, 15, 26, 0.0)',
          lineWidth: 2,
        });
        mainSeries.setData(
          orderedCandles.map((c) => ({
            time: c.time as UTCTimestamp,
            value: c.close,
          }))
        );
      }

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

      const candleMap = new Map<number, CandlePoint>(orderedCandles.map((c) => [c.time, c]));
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
    };
  }, [
    orderedCandles,
    chartMode,
    showSma,
    showEma,
    showBB,
    showVolume,
    positive,
    range,
    fullscreen,
    avgBuyPrice,
    overlaySignature,
  ]);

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
        {/* Clean Institutional Chart Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-b border-[#231F35]">
          <div className="flex items-center gap-0.5">
            {TIMEFRAMES.map((tf) => (
              <button
                key={tf.label}
                type="button"
                onClick={() => onRangeChange(tf.range, tf.interval)}
                className={`px-2.5 py-1 text-xs font-mono-num font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  range === tf.range
                    ? 'bg-[#8B6CF6]/20 text-[#C4B5FD]'
                    : 'text-[#8B84A3] hover:text-[#F3F2F8] hover:bg-white/[0.04]'
                }`}
              >
                {tf.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <div className="flex items-center gap-0.5 pr-2 border-r border-[#231F35]">
              <button
                type="button"
                onClick={() => setChartMode('candle')}
                className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                  chartMode === 'candle'
                    ? 'bg-[#1D192E] text-[#F3F2F8]'
                    : 'text-[#8B84A3] hover:text-[#F3F2F8]'
                }`}
              >
                <CandlestickChart className="w-3.5 h-3.5" />
                Candles
              </button>
              <button
                type="button"
                onClick={() => setChartMode('area')}
                className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                  chartMode === 'area'
                    ? 'bg-[#1D192E] text-[#F3F2F8]'
                    : 'text-[#8B84A3] hover:text-[#F3F2F8]'
                }`}
              >
                <TrendingUp className="w-3.5 h-3.5" />
                Area
              </button>
            </div>

            <div className="flex items-center gap-0.5 pr-2 border-r border-[#231F35]">
              <button
                type="button"
                onClick={() => setShowSma((s) => !s)}
                className={`px-2 py-1 text-[11px] font-mono-num font-medium rounded transition-colors cursor-pointer ${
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
                className={`px-2 py-1 text-[11px] font-mono-num font-medium rounded transition-colors cursor-pointer ${
                  showEma
                    ? 'text-amber-300 bg-amber-500/15'
                    : 'text-[#766F8E] hover:text-[#F3F2F8]'
                }`}
              >
                EMA50
              </button>
              <button
                type="button"
                onClick={() => setShowBB((s) => !s)}
                className={`px-2 py-1 text-[11px] font-mono-num font-medium rounded transition-colors cursor-pointer ${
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
                className={`px-2 py-1 text-[11px] font-mono-num font-medium rounded transition-colors cursor-pointer ${
                  showVolume
                    ? 'text-[#00D09C] bg-[#00D09C]/12'
                    : 'text-[#766F8E] hover:text-[#F3F2F8]'
                }`}
              >
                Vol
              </button>
            </div>

            <button
              type="button"
              onClick={() => setFullscreen((v) => !v)}
              title={fullscreen ? 'Exit fullscreen (Esc)' : 'Expand chart'}
              className="p-1.5 rounded text-[#8B84A3] hover:text-[#F3F2F8] hover:bg-white/[0.05] transition-colors cursor-pointer"
            >
              {fullscreen ? (
                <Minimize2 className="w-3.5 h-3.5" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>

        {/* Inline OHLCV Crosshair Readout */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-[11px] text-[#8B84A3] border-b border-[#1A1727]">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono-num">
            <span className="text-[#F3F2F8] font-semibold">
              {symbol.replace(/\.(NS|BO)$/, '')}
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
            fullscreen ? 'flex-1 min-h-[460px]' : 'h-[370px]'
          }`}
        >
          {isLoading && orderedCandles.length === 0 && (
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
