import { useMemo } from 'react';
import { RefreshCw } from 'lucide-react';
import type { MarketSentimentResponse, SentimentClassification } from '../types/market';

interface MarketSentimentProps {
  sentiment: MarketSentimentResponse | null;
  loading: boolean;
  onRefresh: () => void;
}

export function getSentimentTone(classification: SentimentClassification): {
  text: string;
  hex: string;
} {
  switch (classification) {
    case 'Extreme Fear':
      return { text: 'text-[#EB5B6F]', hex: '#EB5B6F' };
    case 'Fear':
      return { text: 'text-[#F97316]', hex: '#F97316' };
    case 'Neutral':
      return { text: 'text-[#F59E0B]', hex: '#F59E0B' };
    case 'Greed':
      return { text: 'text-[#34D399]', hex: '#34D399' };
    case 'Extreme Greed':
      return { text: 'text-[#00D09C]', hex: '#00D09C' };
  }
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 180) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeArc(
  cx: number,
  cy: number,
  r: number,
  startAngle: number,
  endAngle: number
): string {
  const start = polarToCartesian(cx, cy, r, startAngle);
  const end = polarToCartesian(cx, cy, r, endAngle);
  const largeArc = endAngle - startAngle > 180 ? 1 : 0;
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

const GAUGE_SEGMENTS = [
  { start: 0, end: 43, color: '#EB5B6F', label: 'Extreme Fear' },
  { start: 46, end: 79, color: '#F97316', label: 'Fear' },
  { start: 82, end: 98, color: '#F59E0B', label: 'Neutral' },
  { start: 101, end: 134, color: '#34D399', label: 'Greed' },
  { start: 137, end: 180, color: '#00D09C', label: 'Extreme Greed' },
];

export function MarketSentiment({
  sentiment,
  loading,
  onRefresh,
}: MarketSentimentProps) {
  const sparklineData = useMemo(() => {
    const pts = sentiment?.history ?? [];
    if (pts.length < 2) return null;
    const width = 220;
    const height = 40;
    const coords = pts.map((p, idx) => {
      const x = (idx / (pts.length - 1)) * width;
      const y = height - (p.score / 100) * (height - 8) - 4;
      return { x, y, ...p };
    });
    const line = coords
      .map((c, idx) => `${idx === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`)
      .join(' ');
    return { line, coords, width, height };
  }, [sentiment?.history]);

  if (loading && !sentiment) {
    return (
      <div className="py-6 space-y-4 animate-pulse">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
          <div className="md:col-span-5 space-y-3">
            <div className="h-32 w-full rounded bg-[#181526]" />
            <div className="h-4 w-40 rounded bg-[#181526] mx-auto" />
          </div>
          <div className="md:col-span-7 space-y-3">
            <div className="h-9 w-full rounded bg-[#181526]" />
            <div className="h-9 w-full rounded bg-[#181526]" />
            <div className="h-9 w-full rounded bg-[#181526]" />
            <div className="h-9 w-full rounded bg-[#181526]" />
          </div>
        </div>
      </div>
    );
  }

  if (!sentiment) {
    return (
      <div className="py-8 text-center space-y-3">
        <p className="text-xs text-[#8B84A3]">
          Unable to compute live Indian Fear & Greed Index right now.
        </p>
        <button
          type="button"
          onClick={onRefresh}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#171424] hover:bg-[#1E1A30] border border-[#262138] text-xs font-medium text-[#F3F2F8] cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5 text-[#8B6CF6]" />
          Retry Sentiment Feed
        </button>
      </div>
    );
  }

  const tone = getSentimentTone(sentiment.classification);
  const clampedScore = Math.max(0, Math.min(100, sentiment.score));
  const needleRotation = -90 + (clampedScore / 100) * 180;
  const dayDelta = sentiment.score - sentiment.previousDayScore;
  const weekDelta = sentiment.score - sentiment.previousWeekScore;

  return (
    <div className="space-y-5">
      {/* Top Row: Gauge + Historical Comparisons | 4-Factor Quantitative Breakdown */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
        {/* Left: Precision Semi-Circular Fear & Greed Gauge */}
        <div className="md:col-span-5 flex flex-col items-center">
          <div className="w-full flex items-center justify-between mb-1">
            <span className="text-xs font-medium text-[#9B95B2]">
              India Fear & Greed Index
            </span>
            <button
              type="button"
              onClick={onRefresh}
              title="Refresh market sentiment"
              className="inline-flex items-center gap-1 text-[11px] text-[#766F8E] hover:text-[#F3F2F8] transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin text-[#8B6CF6]' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>

          <div className="relative w-full max-w-[260px] pt-1">
            <svg
              viewBox="0 0 240 138"
              className="w-full h-auto overflow-visible"
              role="img"
              aria-label={`India Market Sentiment Score ${sentiment.score} out of 100, ${sentiment.classification}`}
            >
              {/* 5 Architectural Color-Band Arcs */}
              {GAUGE_SEGMENTS.map((seg) => (
                <path
                  key={seg.label}
                  d={describeArc(120, 120, 92, seg.start, seg.end)}
                  fill="none"
                  stroke={seg.color}
                  strokeWidth="12"
                  strokeLinecap="butt"
                  opacity="0.88"
                />
              ))}

              {/* Subtle Inner Reference Track */}
              <path
                d={describeArc(120, 120, 78, 0, 180)}
                fill="none"
                stroke="#231F35"
                strokeWidth="1"
              />

              {/* Scale Ticks: 0, 25, 50, 75, 100 */}
              {[0, 25, 50, 75, 100].map((tick) => {
                const pos = polarToCartesian(120, 120, 110, (tick / 100) * 180);
                return (
                  <text
                    key={tick}
                    x={pos.x}
                    y={pos.y + 3}
                    textAnchor="middle"
                    fill="#6B6582"
                    fontSize="9"
                    fontFamily="'JetBrains Mono', monospace"
                  >
                    {tick}
                  </text>
                );
              })}

              {/* Precision Needle rotated smoothly around pivot (120, 120) */}
              <g
                style={{
                  transform: `rotate(${needleRotation}deg)`,
                  transformOrigin: '120px 120px',
                  transition: 'transform 200ms cubic-bezier(0.16, 1, 0.3, 1)',
                }}
              >
                <line
                  x1="120"
                  y1="120"
                  x2="120"
                  y2="38"
                  stroke="#F3F2F8"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              </g>
              <circle cx="120" cy="120" r="5" fill="#F3F2F8" />
              <circle cx="120" cy="120" r="2.2" fill="#110F1A" />
            </svg>

            <div className="text-center -mt-1">
              <div className="text-3xl font-mono-num font-bold text-[#F3F2F8] leading-none">
                {sentiment.score}
              </div>
              <div className={`text-xs font-semibold mt-1 ${tone.text}`}>
                {sentiment.classification}
              </div>
            </div>
          </div>

          {/* Previous Close & 1-Week Comparison Strip */}
          <div className="w-full grid grid-cols-3 gap-2 pt-4 mt-4 border-t border-[#1D192B] text-center font-mono-num">
            <div>
              <div className="text-[10px] text-[#6B6582]">Now</div>
              <div className="text-xs font-semibold text-[#F3F2F8] mt-0.5">
                {sentiment.score}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-[#6B6582]">1D Ago</div>
              <div className="text-xs font-semibold text-[#9B95B2] mt-0.5">
                {sentiment.previousDayScore}
                <span
                  className={`ml-1 text-[10px] ${
                    dayDelta >= 0 ? 'text-[#00D09C]' : 'text-[#EB5B6F]'
                  }`}
                >
                  {dayDelta >= 0 ? `+${dayDelta}` : dayDelta}
                </span>
              </div>
            </div>
            <div>
              <div className="text-[10px] text-[#6B6582]">1W Ago</div>
              <div className="text-xs font-semibold text-[#9B95B2] mt-0.5">
                {sentiment.previousWeekScore}
                <span
                  className={`ml-1 text-[10px] ${
                    weekDelta >= 0 ? 'text-[#00D09C]' : 'text-[#EB5B6F]'
                  }`}
                >
                  {weekDelta >= 0 ? `+${weekDelta}` : weekDelta}
                </span>
              </div>
            </div>
          </div>

          {/* 14-Session Sentiment Trend Sparkline */}
          {sparklineData && (
            <div className="w-full pt-3 mt-3 border-t border-[#1D192B]">
              <div className="flex items-center justify-between text-[10px] text-[#6B6582] mb-1.5">
                <span>14-Session Sentiment Trajectory</span>
                <span className="font-mono-num">Neutral 50</span>
              </div>
              <svg
                viewBox={`0 0 ${sparklineData.width} ${sparklineData.height}`}
                className="w-full h-10 overflow-visible"
                preserveAspectRatio="none"
              >
                <line
                  x1="0"
                  y1={sparklineData.height / 2}
                  x2={sparklineData.width}
                  y2={sparklineData.height / 2}
                  stroke="#231F35"
                  strokeDasharray="3 3"
                  strokeWidth="1"
                />
                <path
                  d={sparklineData.line}
                  fill="none"
                  stroke={tone.hex}
                  strokeWidth="1.75"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
          )}
        </div>

        {/* Right: 4 Live Quantitative Drivers (Movers + VIX + Historical Volatility + Momentum) */}
        <div className="md:col-span-7 divide-y divide-[#1D192B] md:border-l md:border-[#1D192B] md:pl-6">
          {sentiment.factors.map((factor) => {
            const fTone = getSentimentTone(factor.signal);
            return (
              <div key={factor.id} className="py-3 first:pt-0 last:pb-0 space-y-1.5">
                <div className="flex items-baseline justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-xs font-medium text-[#F3F2F8]">
                      {factor.label}
                    </span>
                    <span className="text-[11px] text-[#6B6582] ml-1.5 font-mono-num">
                      ({factor.weight}%)
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 font-mono-num text-xs">
                    <span className={`font-semibold ${fTone.text}`}>
                      {factor.score}
                    </span>
                    <span className="text-[11px] text-[#766F8E]">{factor.signal}</span>
                  </div>
                </div>

                {/* Thin Institutional Progress Bar */}
                <div className="h-1 w-full rounded-full bg-[#1C182B] overflow-hidden">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${Math.max(3, Math.min(100, factor.score))}%`,
                      backgroundColor: fTone.hex,
                    }}
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="text-[#6B6582]">{factor.detail}</span>
                  <span className="font-mono-num text-[#9B95B2]">{factor.valueText}</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Transparent Methodology Footnote */}
      <div className="pt-3 border-t border-[#1D192B] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#6B6582]">
        <span>
          Composite score derived live from {sentiment.metrics.totalTracked} NSE movers, India VIX ({sentiment.metrics.indiaVix.toFixed(2)}), and Nifty 50 20D/60D realized volatility ({sentiment.metrics.niftyHv20.toFixed(1)}% / {sentiment.metrics.niftyHv60.toFixed(1)}%).
        </span>
        <span className="font-mono-num">Scale 0 (Extreme Fear) – 100 (Extreme Greed)</span>
      </div>
    </div>
  );
}
