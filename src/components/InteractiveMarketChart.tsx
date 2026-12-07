import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BarChart2,
  CandlestickChart,
  ChevronRight,
  Clock,
  Maximize2,
  RefreshCw,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  CombinedAllocationPresetRecord,
  InvestmentPlan,
  MarketQuoteBlock,
  MarketRangeSeriesPayload,
  MarketSeriesPoint,
  MarketTimeframe,
} from '../types';
import { apiRequest, formatCurrency, formatDateTime, formatMarketPrice } from '../lib/api';
import { ChartDirectInvestBox } from './ChartDirectInvestBox';

const TIMEFRAMES: MarketTimeframe[] = ['1D', '1W', '1M', '3M', '6M', '1Y', 'ALL'];

function formatCompactMoney(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  const abs = Math.abs(val);
  if (abs >= 1e12) return `$${(val / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `$${(val / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `$${(val / 1e6).toFixed(2)}M`;
  return formatCurrency(val);
}

function formatCompactVolume(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val) || val <= 0) return '—';
  if (val >= 1e9) return `${(val / 1e9).toFixed(2)}B`;
  if (val >= 1e6) return `${(val / 1e6).toFixed(2)}M`;
  if (val >= 1e3) return `${(val / 1e3).toFixed(1)}K`;
  return val.toLocaleString('en-US');
}

function formatAxisDate(datetime: string, range: MarketTimeframe): string {
  if (!datetime) return '';
  if (range === '1D' && datetime.length >= 16) {
    return datetime.slice(11, 16);
  }
  const d = new Date(datetime.includes('T') || datetime.includes(' ') ? datetime.replace(' ', 'T') : `${datetime}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return datetime.slice(0, 10);
  if (range === '1W' || range === '1M') {
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  }
  return d.toLocaleDateString('en-US', { month: 'short', year: '2-digit' });
}

function computeSma(series: MarketSeriesPoint[], period = 20): Array<number | null> {
  const out: Array<number | null> = [];
  let sum = 0;
  for (let i = 0; i < series.length; i++) {
    sum += series[i].close;
    if (i >= period) sum -= series[i - period].close;
    out.push(i >= period - 1 ? sum / period : null);
  }
  return out;
}

function dataModeBadge(mode?: string, label?: string): { text: string; tone: string } {
  if (mode === 'live') {
    return { text: label || 'Live Market Feed', tone: 'text-emerald-400' };
  }
  if (mode === 'delayed') {
    return { text: label || 'Delayed Exchange Feed', tone: 'text-amber-300' };
  }
  if (mode === 'reference_post_ipo') {
    return { text: label || 'Post-IPO NASDAQ Reference', tone: 'text-amber-300' };
  }
  if (mode === 'historical') {
    return { text: label || 'Historical Series', tone: 'text-slate-400' };
  }
  return { text: label || 'Market Feed', tone: 'text-slate-400' };
}

function AssetIconBadge({ symbol }: { symbol: 'TSLA' | 'SPCX' }) {
  if (symbol === 'TSLA') {
    return (
      <div className="h-9 w-9 rounded-lg bg-[#140B0C] border border-red-500/35 flex items-center justify-center shrink-0">
        <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden="true">
          <path
            d="M4 5.2c4.8-1.4 11.2-1.4 16 0l-.9 1.9c-2.1-.6-4.5-.9-7.1-.9s-5 .3-7.1.9L4 5.2zm8 3.2c2.2 0 4.3.3 5.8.8l-.8 1.7c-1.4-.3-2.9-.5-4.3-.5L12 20.8l-.7-10.4c-1.4 0-2.9.2-4.3.5l-.8-1.7c1.5-.5 3.6-.8 5.8-.8z"
            fill="#EF4444"
          />
        </svg>
      </div>
    );
  }
  return (
    <div className="h-9 w-9 rounded-lg bg-[#14120A] border border-amber-500/35 flex items-center justify-center shrink-0">
      <svg viewBox="0 0 28 28" className="h-5 w-5" aria-hidden="true">
        <path
          d="M4 21 C10 14, 17 9, 25 6"
          fill="none"
          stroke="#F8FAFC"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        <path
          d="M7 9 L19 20"
          fill="none"
          stroke="#E5B94C"
          strokeWidth="1.9"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
}

interface SingleAssetChartProps {
  symbol: 'TSLA' | 'SPCX';
  companyName: string;
  chartTitle?: string;
  chartBadge?: string;
  initialQuote: MarketQuoteBlock;
  initialSeries: MarketSeriesPoint[];
  defaultRange?: MarketTimeframe;
  defaultChartType?: 'line' | 'candlestick';
  desktopHeight?: number;
  showVolumeDefault?: boolean;
  showSma20Default?: boolean;
  accentColor?: string;
  investPlan?: InvestmentPlan | null;
  onSelectInvest?: (planCode: string, amount: number) => void;
}

export function SingleAssetMarketChart({
  symbol,
  companyName,
  chartTitle,
  chartBadge,
  initialQuote,
  initialSeries,
  defaultRange = '1Y',
  defaultChartType = 'line',
  desktopHeight = 480,
  showVolumeDefault = true,
  showSma20Default = true,
  accentColor = '#F8FAFC',
  investPlan = null,
  onSelectInvest,
}: SingleAssetChartProps) {
  const resolvedChartTitle =
    chartTitle || (symbol === 'TSLA' ? 'Tesla Live Stock Chart' : 'SpaceX Live Stock Chart');
  const resolvedChartBadge =
    chartBadge ||
    (symbol === 'TSLA'
      ? 'TESLA LIVE STOCK CHART · NASDAQ: TSLA'
      : 'SPACEX LIVE STOCK CHART · NASDAQ: SPCX');
  const smaColor = '#64748B';
  const [range, setRange] = useState<MarketTimeframe>(defaultRange);
  const [chartType, setChartType] = useState<'line' | 'candlestick'>(defaultChartType);
  const [showVolume, setShowVolume] = useState<boolean>(showVolumeDefault);
  const [showSma, setShowSma] = useState<boolean>(showSma20Default);
  const [rangeCache, setRangeCache] = useState<Partial<Record<MarketTimeframe, MarketRangeSeriesPayload>>>({});
  const [loadingRange, setLoadingRange] = useState(false);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [fullscreenOpen, setFullscreenOpen] = useState(false);
  const svgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    setRange(defaultRange);
  }, [defaultRange]);

  useEffect(() => {
    setChartType(defaultChartType);
  }, [defaultChartType]);

  useEffect(() => {
    setShowVolume(showVolumeDefault);
  }, [showVolumeDefault]);

  useEffect(() => {
    setShowSma(showSma20Default);
  }, [showSma20Default]);

  const fetchRangeData = useCallback(
    async (targetRange: MarketTimeframe, force = false) => {
      if (!force && rangeCache[targetRange]) return;
      // Avoid redundant API calls on initial render when initialSeries already provides daily bars
      if (
        !force &&
        ['1M', '3M', '6M', '1Y'].includes(targetRange) &&
        initialSeries.length >= 20
      ) {
        return;
      }
      setLoadingRange(true);
      try {
        const res = await apiRequest<MarketRangeSeriesPayload>(
          `/api/public/market/series?symbol=${encodeURIComponent(symbol)}&range=${encodeURIComponent(targetRange)}`
        );
        if (res && Array.isArray(res.series) && res.series.length > 0) {
          setRangeCache((prev) => ({ ...prev, [targetRange]: res }));
        }
      } catch {
        // Gracefully retain initial series slice on network interruption
      } finally {
        setLoadingRange(false);
      }
    },
    [symbol, rangeCache, initialSeries.length]
  );

  useEffect(() => {
    void fetchRangeData(range);
  }, [range, fetchRangeData]);

  const activePayload = rangeCache[range];
  const quote = activePayload?.quote || initialQuote;

  const series = useMemo(() => {
    if (activePayload?.series && activePayload.series.length >= 2) {
      return activePayload.series;
    }
    if (!initialSeries.length) return [];
    const sliceMap: Record<MarketTimeframe, number> = {
      '1D': 14,
      '1W': 10,
      '1M': 24,
      '3M': 65,
      '6M': 126,
      '1Y': 252,
      ALL: initialSeries.length,
    };
    const count = sliceMap[range] || initialSeries.length;
    return initialSeries.slice(-Math.min(count, initialSeries.length));
  }, [activePayload, initialSeries, range]);

  const sma20 = useMemo(() => computeSma(series, 20), [series]);

  const periodDelta = useMemo(() => {
    if (series.length < 2) {
      return {
        change: quote.change ?? 0,
        pct: quote.percentChange ?? 0,
      };
    }
    const first = series[0].close;
    const last = series[series.length - 1].close;
    const change = last - first;
    const pct = first > 0 ? (change / first) * 100 : 0;
    return { change, pct };
  }, [series, quote.change, quote.percentChange]);

  const validQuotePrice =
    typeof quote.price === 'number' && Number.isFinite(quote.price) && quote.price > 0
      ? quote.price
      : null;
  const latestSeriesClose =
    series.length && Number.isFinite(series[series.length - 1].close) && series[series.length - 1].close > 0
      ? series[series.length - 1].close
      : null;
  const displayPrice = validQuotePrice ?? latestSeriesClose;
  const displayChange = range === '1D' && quote.change !== null ? quote.change : periodDelta.change;
  const displayPct = range === '1D' && quote.percentChange !== null ? quote.percentChange : periodDelta.pct;
  const isPositive = displayChange >= 0;

  const badge = dataModeBadge(
    activePayload?.dataMode || quote.dataMode,
    activePayload?.dataLabel || quote.dataDelayLabel
  );

  const renderChartSvg = (heightPx: number, variant: 'desktop' | 'mobile' | 'modal' = 'desktop') => {
    if (series.length < 2) {
      return (
        <div
          style={{ height: `${heightPx}px` }}
          className="w-full flex flex-col items-center justify-center bg-[#06070A] border border-[#1B1E26] rounded-lg text-xs text-slate-400 gap-2"
        >
          <Activity className="h-5 w-5 text-slate-500" />
          <span>Awaiting market price series for {symbol}...</span>
        </div>
      );
    }

    const viewW = 1120;
    const viewH = Math.max(320, heightPx);
    const padLeft = 18;
    const padRight = 72;
    const padTop = 20;
    const padBottom = 34;
    const volHeight = showVolume ? Math.round(viewH * 0.17) : 0;
    const volGap = showVolume ? 14 : 0;
    const pricePlotH = viewH - padTop - padBottom - volHeight - volGap;
    const plotW = viewW - padLeft - padRight;

    const lows = series.map((p) => (chartType === 'candlestick' ? p.low : p.close));
    const highs = series.map((p) => (chartType === 'candlestick' ? p.high : p.close));
    const rawMin = Math.min(...lows);
    const rawMax = Math.max(...highs);
    const padding = (rawMax - rawMin || rawMax * 0.05 || 1) * 0.07;
    const minP = Math.max(0, rawMin - padding);
    const maxP = rawMax + padding;
    const spanP = maxP - minP || 1;
    const maxVol = Math.max(...series.map((p) => p.volume || 0), 1);

    const xAt = (i: number) =>
      padLeft + (i / Math.max(1, series.length - 1)) * plotW;
    const yAt = (price: number) =>
      padTop + pricePlotH - ((price - minP) / spanP) * pricePlotH;

    const linePath = series
      .map((pt, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yAt(pt.close).toFixed(1)}`)
      .join(' ');
    const areaPath = `${linePath} L${xAt(series.length - 1).toFixed(1)},${(padTop + pricePlotH).toFixed(1)} L${xAt(0).toFixed(1)},${(padTop + pricePlotH).toFixed(1)} Z`;

    const smaPath = sma20
      .map((val, i) =>
        val === null
          ? ''
          : `${sma20[i - 1] === null || i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yAt(val).toFixed(1)}`
      )
      .filter(Boolean)
      .join(' ');

    // Y-axis ticks (5 crisp horizontal levels)
    const yTicks = Array.from({ length: 5 }, (_, k) => {
      const ratio = k / 4;
      const val = maxP - ratio * spanP;
      return { val, y: padTop + ratio * pricePlotH };
    });

    // X-axis ticks (6 spaced date labels)
    const xTickCount = 6;
    const xTicks = Array.from({ length: xTickCount }, (_, k) => {
      const idx = Math.min(
        series.length - 1,
        Math.round((k / (xTickCount - 1)) * (series.length - 1))
      );
      return {
        idx,
        x: xAt(idx),
        label: formatAxisDate(series[idx].datetime, range),
      };
    });

    // Optional IPO marker for SpaceX if pre-IPO & post-IPO both present
    const ipoTransitionIdx =
      symbol === 'SPCX'
        ? series.findIndex((p, idx) => idx > 0 && series[idx - 1].isEstimatedOrPreIpo && !p.isEstimatedOrPreIpo)
        : -1;

    const activeIdx = hoverIdx !== null && series[hoverIdx] ? hoverIdx : series.length - 1;
    const activePt = series[activeIdx];
    const activeX = xAt(activeIdx);
    const activeY = yAt(activePt.close);
    const candleW = Math.max(2, Math.min(11, (plotW / series.length) * 0.66));
    const gradId = `orbitGrad-${symbol}-${variant}`;

    const handlePointerMove = (clientX: number, rect: DOMRect) => {
      const relX = ((clientX - rect.left) / rect.width) * viewW;
      const clamped = Math.max(padLeft, Math.min(padLeft + plotW, relX));
      const ratio = (clamped - padLeft) / plotW;
      const idx = Math.round(ratio * (series.length - 1));
      setHoverIdx(Math.max(0, Math.min(series.length - 1, idx)));
    };

    return (
      <div className="space-y-2.5">
        {/* Interactive OHLCV Crosshair Readout Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] font-mono tabular-nums text-slate-400">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="inline-flex items-center gap-1.5 text-white font-semibold">
              <span
                className="h-2 w-2 rounded-full inline-block"
                style={{ backgroundColor: accentColor }}
              />
              {symbol}
            </span>
            <span className="text-amber-300 font-semibold">{activePt.datetime}</span>
            <span>
              O <span className="text-slate-100">{formatCurrency(activePt.open)}</span>
            </span>
            <span>
              H <span className="text-slate-100">{formatCurrency(activePt.high)}</span>
            </span>
            <span>
              L <span className="text-slate-100">{formatCurrency(activePt.low)}</span>
            </span>
            <span>
              C <span className="text-white font-semibold">{formatCurrency(activePt.close)}</span>
            </span>
            <span>
              Vol <span className="text-slate-200">{formatCompactVolume(activePt.volume)}</span>
            </span>
            {showSma && sma20[activeIdx] !== null && (
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 border-t border-dashed border-slate-400 inline-block" />
                SMA20 <span className="text-slate-300">{formatCurrency(sma20[activeIdx])}</span>
              </span>
            )}
          </div>
          {activePt.isEstimatedOrPreIpo && (
            <span className="text-[10px] text-amber-300/90">
              Pre-IPO Historical Milestone
            </span>
          )}
        </div>

        <div className="relative w-full rounded-lg bg-[#050608] border border-[#191C24] overflow-hidden select-none">
          {loadingRange && (
            <div className="absolute top-3 right-20 z-10 flex items-center gap-1.5 text-[11px] font-mono text-amber-300 bg-[#0B0C10]/90 px-2.5 py-1 rounded border border-[#242834]">
              <RefreshCw className="h-3 w-3 animate-spin" />
              Syncing {range}...
            </div>
          )}
          <svg
            ref={svgRef}
            viewBox={`0 0 ${viewW} ${viewH}`}
            style={{ height: `${heightPx}px` }}
            className="w-full block touch-pan-y cursor-crosshair"
            onMouseMove={(e) => handlePointerMove(e.clientX, e.currentTarget.getBoundingClientRect())}
            onTouchMove={(e) => {
              if (e.touches[0]) {
                handlePointerMove(e.touches[0].clientX, e.currentTarget.getBoundingClientRect());
              }
            }}
            onMouseLeave={() => setHoverIdx(null)}
          >
            <defs>
              <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={accentColor} stopOpacity="0.18" />
                <stop offset="75%" stopColor={accentColor} stopOpacity="0.03" />
                <stop offset="100%" stopColor={accentColor} stopOpacity="0" />
              </linearGradient>
            </defs>

            {/* Horizontal Grid Lines & Right-Aligned Price Axis */}
            {yTicks.map((tick, idx) => (
              <g key={`ytick-${idx}`}>
                <line
                  x1={padLeft}
                  y1={tick.y}
                  x2={padLeft + plotW}
                  y2={tick.y}
                  stroke="#171A22"
                  strokeWidth="1"
                />
                <text
                  x={padLeft + plotW + 8}
                  y={tick.y + 4}
                  fill="#64748B"
                  fontSize="11"
                  fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                >
                  ${tick.val.toFixed(tick.val >= 100 ? 0 : 2)}
                </text>
              </g>
            ))}

            {/* SpaceX IPO Milestone Reference Line on ALL view */}
            {ipoTransitionIdx > 0 && (
              <g>
                <line
                  x1={xAt(ipoTransitionIdx)}
                  y1={padTop}
                  x2={xAt(ipoTransitionIdx)}
                  y2={padTop + pricePlotH}
                  stroke="#D4AF37"
                  strokeOpacity="0.5"
                  strokeDasharray="4 4"
                />
                <text
                  x={Math.min(padLeft + plotW - 150, xAt(ipoTransitionIdx) + 6)}
                  y={padTop + 13}
                  fill="#E5B94C"
                  fontSize="10"
                  fontFamily="ui-monospace, monospace"
                >
                  NASDAQ IPO · Jun 12, 2026 ($135)
                </text>
              </g>
            )}

            {/* Price Layer: Crisp White Line OR OHLC Candlesticks */}
            {chartType === 'line' ? (
              <>
                <path d={areaPath} fill={`url(#${gradId})`} />
                <path
                  d={linePath}
                  fill="none"
                  stroke={accentColor}
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </>
            ) : (
              <g>
                {series.map((pt, i) => {
                  const cx = xAt(i);
                  const yHigh = yAt(pt.high);
                  const yLow = yAt(pt.low);
                  const yOpen = yAt(pt.open);
                  const yClose = yAt(pt.close);
                  const up = pt.close >= pt.open;
                  const fill = up ? '#10B981' : '#EF4444';
                  const bodyTop = Math.min(yOpen, yClose);
                  const bodyH = Math.max(1.5, Math.abs(yClose - yOpen));
                  return (
                    <g key={`c-${pt.datetime}-${i}`}>
                      <line
                        x1={cx}
                        y1={yHigh}
                        x2={cx}
                        y2={yLow}
                        stroke={fill}
                        strokeWidth="1.2"
                        strokeOpacity="0.9"
                      />
                      <rect
                        x={cx - candleW / 2}
                        y={bodyTop}
                        width={candleW}
                        height={bodyH}
                        fill={fill}
                        rx="0.7"
                      />
                    </g>
                  );
                })}
              </g>
            )}

            {/* Optional SMA-20 Subtle Slate Overlay (distinct from Combined SpaceX gold line) */}
            {showSma && smaPath && (
              <path
                d={smaPath}
                fill="none"
                stroke={smaColor}
                strokeWidth="1.35"
                strokeOpacity="0.8"
                strokeDasharray="4 3"
              />
            )}

            {/* Volume Bar Strip */}
            {showVolume && (
              <g>
                <line
                  x1={padLeft}
                  y1={padTop + pricePlotH + volGap * 0.5}
                  x2={padLeft + plotW}
                  y2={padTop + pricePlotH + volGap * 0.5}
                  stroke="#171A22"
                  strokeWidth="1"
                />
                {series.map((pt, i) => {
                  const barH = Math.max(1.5, ((pt.volume || 0) / maxVol) * volHeight);
                  const up = pt.close >= pt.open;
                  const yTop = padTop + pricePlotH + volGap + volHeight - barH;
                  return (
                    <rect
                      key={`v-${pt.datetime}-${i}`}
                      x={xAt(i) - candleW / 2}
                      y={yTop}
                      width={candleW}
                      height={barH}
                      fill={
                        hoverIdx === i
                          ? '#E5B94C'
                          : up
                          ? 'rgba(16, 185, 129, 0.35)'
                          : 'rgba(239, 68, 68, 0.35)'
                      }
                      rx="0.5"
                    />
                  );
                })}
                <text
                  x={padLeft + plotW + 8}
                  y={padTop + pricePlotH + volGap + 12}
                  fill="#475569"
                  fontSize="10"
                  fontFamily="ui-monospace, monospace"
                >
                  VOL
                </text>
              </g>
            )}

            {/* Crosshair Lines & Active Price Marker */}
            <line
              x1={activeX}
              y1={padTop}
              x2={activeX}
              y2={viewH - padBottom}
              stroke="#D4AF37"
              strokeOpacity="0.45"
              strokeDasharray="3 3"
            />
            <line
              x1={padLeft}
              y1={activeY}
              x2={padLeft + plotW}
              y2={activeY}
              stroke="#94A3B8"
              strokeOpacity="0.25"
              strokeDasharray="3 3"
            />
            <circle
              cx={activeX}
              cy={activeY}
              r="4.2"
              fill="#F8FAFC"
              stroke="#D4AF37"
              strokeWidth="2"
            />
            {/* Active Price Tag on Y-Axis */}
            <rect
              x={padLeft + plotW + 3}
              y={activeY - 10}
              width={66}
              height={20}
              rx="3"
              fill="#171A22"
              stroke="#D4AF37"
              strokeWidth="0.9"
            />
            <text
              x={padLeft + plotW + 36}
              y={activeY + 4}
              textAnchor="middle"
              fill="#F8FAFC"
              fontSize="10.5"
              fontWeight="600"
              fontFamily="ui-monospace, monospace"
            >
              ${activePt.close.toFixed(2)}
            </text>

            {/* X-Axis Dates */}
            {xTicks.map((tk, i) => (
              <text
                key={`xtick-${i}`}
                x={tk.x}
                y={viewH - 10}
                textAnchor={i === 0 ? 'start' : i === xTicks.length - 1 ? 'end' : 'middle'}
                fill="#64748B"
                fontSize="11"
                fontFamily="ui-monospace, monospace"
              >
                {tk.label}
              </text>
            ))}
          </svg>
        </div>
      </div>
    );
  };

  return (
    <>
      <article
        data-chart-id={symbol === 'TSLA' ? 'tesla-live-chart' : 'spacex-live-chart'}
        className="w-full rounded-xl border border-[#1E212B] bg-[#0B0C10] p-5 sm:p-6 space-y-5"
      >
        {/* Top Row: Ticker Identity, Large Price Readout, Controls */}
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4 border-b border-[#191C24] pb-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-3">
              <AssetIconBadge symbol={symbol} />
              <div>
                <div className="flex flex-wrap items-center gap-2 mb-0.5">
                  <span
                    className={`font-mono text-[10px] font-semibold uppercase tracking-[0.14em] ${
                      symbol === 'TSLA' ? 'text-red-400' : 'text-amber-300'
                    }`}
                  >
                    {resolvedChartBadge}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <h3 className="font-display text-lg sm:text-xl font-bold text-white tracking-tight">
                    {resolvedChartTitle}
                  </h3>
                  <span className="font-mono text-xs font-semibold text-amber-300">
                    {companyName} ({quote.exchange || 'NASDAQ'}: {symbol})
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] font-mono text-slate-400">
                  <span className={badge.tone}>{badge.text}</span>
                  <span>·</span>
                  <span>{quote.provider}</span>
                  {quote.fetchedAt && (
                    <>
                      <span>·</span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        {formatDateTime(quote.fetchedAt)}
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="space-y-1 pt-1">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] font-mono uppercase tracking-wider text-slate-400">
                <span>
                  {quote.isMarketOpen && quote.dataMode === 'live'
                    ? 'Current Market Price'
                    : 'Current Market Price · Delayed Close'}
                </span>
                {typeof quote.ipoPrice === 'number' && quote.ipoPrice > 0 && (
                  <>
                    <span className="text-slate-600">·</span>
                    <span className="text-amber-300/85">
                      IPO Price: {formatMarketPrice(quote.ipoPrice)}
                      {quote.ipoDate ? ` (${quote.ipoDate})` : ''}
                    </span>
                  </>
                )}
              </div>
              <div className="flex flex-wrap items-baseline gap-3">
                <span className="font-mono tabular-nums text-3xl sm:text-4xl font-bold text-white tracking-tight">
                  {displayPrice !== null ? formatMarketPrice(displayPrice, 'Unavailable') : 'Unavailable'}
                </span>
                {displayPrice !== null && (
                  <span
                    className={`inline-flex items-center gap-1 font-mono tabular-nums text-sm font-semibold ${
                      isPositive ? 'text-emerald-400' : 'text-red-400'
                    }`}
                  >
                    {isPositive ? (
                      <TrendingUp className="h-4 w-4" />
                    ) : (
                      <TrendingDown className="h-4 w-4" />
                    )}
                    {isPositive ? '+' : ''}
                    {displayChange.toFixed(2)} ({isPositive ? '+' : ''}
                    {displayPct.toFixed(2)}%)
                    <span className="text-slate-500 font-normal ml-1">{range}</span>
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Interactive Controls: Timeframe, Chart Mode, Volume/SMA, Expand */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center bg-[#06070A] border border-[#1E212B] rounded-lg p-0.5">
              {TIMEFRAMES.map((tf) => (
                <button
                  key={tf}
                  type="button"
                  onClick={() => {
                    setRange(tf);
                    setHoverIdx(null);
                  }}
                  className={`px-2.5 py-1.5 text-xs font-mono font-medium rounded-md transition-colors cursor-pointer ${
                    range === tf
                      ? 'bg-[#1D202A] text-amber-300 font-semibold border border-amber-500/35'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {tf}
                </button>
              ))}
            </div>

            <div className="inline-flex items-center bg-[#06070A] border border-[#1E212B] rounded-lg p-0.5">
              <button
                type="button"
                onClick={() => setChartType('line')}
                title="Line Chart"
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  chartType === 'line'
                    ? 'bg-[#1D202A] text-white font-semibold'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Activity className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Line</span>
              </button>
              <button
                type="button"
                onClick={() => setChartType('candlestick')}
                title="Candlestick Chart"
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  chartType === 'candlestick'
                    ? 'bg-[#1D202A] text-white font-semibold'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <CandlestickChart className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Candles</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowVolume((v) => !v)}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-mono rounded-lg border transition-colors cursor-pointer ${
                showVolume
                  ? 'border-[#2B3040] bg-[#141720] text-slate-100'
                  : 'border-[#1B1E26] bg-[#06070A] text-slate-500 hover:text-slate-300'
              }`}
            >
              <BarChart2 className="h-3.5 w-3.5" />
              Vol
            </button>

            <button
              type="button"
              onClick={() => setShowSma((v) => !v)}
              className={`px-2.5 py-1.5 text-xs font-mono rounded-lg border transition-colors cursor-pointer ${
                showSma
                  ? 'border-amber-500/35 bg-amber-500/10 text-amber-300'
                  : 'border-[#1B1E26] bg-[#06070A] text-slate-500 hover:text-slate-300'
              }`}
            >
              SMA20
            </button>

            <button
              type="button"
              onClick={() => setFullscreenOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#262A36] bg-[#11131A] text-slate-200 hover:text-white hover:border-amber-500/45 transition-colors cursor-pointer"
              title="Expand Fullscreen Chart"
            >
              <Maximize2 className="h-3.5 w-3.5 text-amber-300" />
              <span className="hidden sm:inline">Expand</span>
            </button>
          </div>
        </div>

        {/* LARGE FULL-WIDTH INTERACTIVE CHART CANVAS */}
        <div className="hidden md:block">{renderChartSvg(desktopHeight, 'desktop')}</div>
        <div className="block md:hidden">{renderChartSvg(330, 'mobile')}</div>

        {/* Clean Financial Statistics Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 pt-2 border-t border-[#191C24]">
          <div>
            <span className="text-[11px] uppercase tracking-wider text-slate-500 block">Volume</span>
            <span className="font-mono tabular-nums text-sm font-semibold text-white">
              {formatCompactVolume(quote.volume)}
            </span>
          </div>
          <div>
            <span className="text-[11px] uppercase tracking-wider text-slate-500 block">Market Cap</span>
            <span className="font-mono tabular-nums text-sm font-semibold text-white">
              {formatCompactMoney(quote.marketCap)}
            </span>
          </div>
          <div>
            <span className="text-[11px] uppercase tracking-wider text-slate-500 block">
              {symbol === 'SPCX' ? 'Post-IPO High' : '52W High'}
            </span>
            <span className="font-mono tabular-nums text-sm font-semibold text-white">
              {formatMarketPrice(
                quote.fiftyTwoWeekHigh && quote.fiftyTwoWeekHigh > 0 ? quote.fiftyTwoWeekHigh : quote.high,
                '—'
              )}
            </span>
          </div>
          <div>
            <span className="text-[11px] uppercase tracking-wider text-slate-500 block">
              {symbol === 'SPCX' ? 'Post-IPO Low' : '52W Low'}
            </span>
            <span className="font-mono tabular-nums text-sm font-semibold text-white">
              {formatMarketPrice(
                quote.fiftyTwoWeekLow && quote.fiftyTwoWeekLow > 0 ? quote.fiftyTwoWeekLow : quote.low,
                '—'
              )}
            </span>
          </div>
          <div>
            <span className="text-[11px] uppercase tracking-wider text-slate-500 block">
              {symbol === 'SPCX' ? 'IPO Price (Jun 12, 2026)' : 'Previous Close'}
            </span>
            <span className="font-mono tabular-nums text-sm font-semibold text-amber-300">
              {symbol === 'SPCX'
                ? formatMarketPrice(quote.ipoPrice ?? 135, '$135.00')
                : formatMarketPrice(quote.previousClose, '—')}
            </span>
          </div>
          <div>
            <span className="text-[11px] uppercase tracking-wider text-slate-500 block">Day Range</span>
            <span className="font-mono tabular-nums text-sm font-semibold text-slate-200">
              {typeof quote.low === 'number' &&
              quote.low > 0 &&
              typeof quote.high === 'number' &&
              quote.high > 0
                ? `${formatMarketPrice(quote.low, '—')} – ${formatMarketPrice(quote.high, '—')}`
                : '—'}
            </span>
          </div>
        </div>

        {/* Direct Investment Panel Underneath Live Chart */}
        {investPlan && onSelectInvest && (
          <ChartDirectInvestBox plan={investPlan} onSelectInvest={onSelectInvest} />
        )}

        {/* Transparent Source & Methodology Footer */}
        <p className="text-[11px] text-slate-500 leading-relaxed">{quote.note}</p>
      </article>

      {/* FULLSCREEN ANALYTICAL CHART MODAL */}
      {fullscreenOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/90 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label={`${companyName} Expanded Market Chart`}
        >
          <div className="w-full max-w-[1440px] rounded-2xl border border-[#242836] bg-[#08090C] p-5 sm:p-7 space-y-5 my-auto max-h-[95vh] overflow-y-auto">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#1B1E26] pb-4">
              <div className="flex items-center gap-3">
                <AssetIconBadge symbol={symbol} />
                <div>
                  <h3 className="font-display text-xl font-bold text-white">
                    {companyName} ({quote.exchange || 'NASDAQ'}: {symbol}) — Expanded Analysis
                  </h3>
                  <p className="text-xs font-mono text-slate-400">
                    {badge.text} · {quote.provider}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <div className="inline-flex items-center bg-[#050608] border border-[#1E212B] rounded-lg p-0.5">
                  {TIMEFRAMES.map((tf) => (
                    <button
                      key={`m-${tf}`}
                      type="button"
                      onClick={() => setRange(tf)}
                      className={`px-2.5 py-1 text-xs font-mono rounded-md cursor-pointer ${
                        range === tf ? 'bg-[#1D202A] text-amber-300 font-semibold' : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {tf}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setChartType((c) => (c === 'line' ? 'candlestick' : 'line'))}
                  className="px-3 py-1.5 text-xs font-mono rounded-lg border border-[#242836] bg-[#11131A] text-slate-200 hover:text-white cursor-pointer"
                >
                  Switch to {chartType === 'line' ? 'Candlesticks' : 'Line'}
                </button>
                <button
                  type="button"
                  onClick={() => setFullscreenOpen(false)}
                  className="p-2 rounded-lg border border-[#262A36] bg-[#11131A] text-slate-300 hover:text-white cursor-pointer"
                  aria-label="Close fullscreen chart"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {renderChartSvg(560, 'modal')}

            {investPlan && onSelectInvest && (
              <ChartDirectInvestBox
                plan={investPlan}
                onSelectInvest={(code, amt) => {
                  setFullscreenOpen(false);
                  onSelectInvest(code, amt);
                }}
              />
            )}

            {/* Recent Sessions Table */}
            <div className="rounded-lg border border-[#1B1E26] bg-[#06070A] overflow-hidden">
              <div className="px-4 py-2.5 border-b border-[#1B1E26] flex items-center justify-between text-xs">
                <span className="font-semibold text-white">Recent Trading Sessions ({symbol})</span>
                <span className="font-mono text-slate-500">Showing latest 8 bars</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs font-mono tabular-nums">
                  <thead>
                    <tr className="border-b border-[#191C24] text-slate-500">
                      <th className="py-2 px-4 text-start">Session</th>
                      <th className="py-2 px-4 text-end">Open</th>
                      <th className="py-2 px-4 text-end">High</th>
                      <th className="py-2 px-4 text-end">Low</th>
                      <th className="py-2 px-4 text-end">Close</th>
                      <th className="py-2 px-4 text-end">Volume</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#14171F]">
                    {series
                      .slice(-8)
                      .reverse()
                      .map((bar) => (
                        <tr key={bar.datetime} className="hover:bg-[#0D0F15]">
                          <td className="py-2 px-4 text-slate-300">{bar.datetime}</td>
                          <td className="py-2 px-4 text-end text-slate-300">{formatCurrency(bar.open)}</td>
                          <td className="py-2 px-4 text-end text-slate-300">{formatCurrency(bar.high)}</td>
                          <td className="py-2 px-4 text-end text-slate-300">{formatCurrency(bar.low)}</td>
                          <td className="py-2 px-4 text-end text-white font-semibold">{formatCurrency(bar.close)}</td>
                          <td className="py-2 px-4 text-end text-slate-400">{formatCompactVolume(bar.volume)}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

interface CombinedComparisonChartProps {
  chartTitle?: string;
  chartBadge?: string;
  teslaQuote: MarketQuoteBlock;
  teslaSeries: MarketSeriesPoint[];
  spacexQuote: MarketQuoteBlock;
  spacexSeries: MarketSeriesPoint[];
  defaultRange?: MarketTimeframe;
  desktopHeight?: number;
  investPlan?: InvestmentPlan | null;
  combinedPresets?: CombinedAllocationPresetRecord[];
  onSelectInvest?: (planCode: string, amount: number) => void;
}

export function CombinedMarketComparisonChart({
  chartTitle = 'Combined Tesla & SpaceX Live Chart',
  chartBadge = 'DUAL COMPARISON · TSLA + SPCX',
  teslaQuote,
  teslaSeries,
  spacexQuote,
  spacexSeries,
  defaultRange = '1Y',
  desktopHeight = 480,
  investPlan = null,
  combinedPresets = [],
  onSelectInvest,
}: CombinedComparisonChartProps) {
  const [range, setRange] = useState<MarketTimeframe>(defaultRange);
  const [mode, setMode] = useState<'normalized_pct' | 'combined_usd'>('normalized_pct');
  const [showBlended, setShowBlended] = useState(true);
  const [tslaSeriesMap, setTslaSeriesMap] = useState<Partial<Record<MarketTimeframe, MarketSeriesPoint[]>>>({});
  const [spcxSeriesMap, setSpcxSeriesMap] = useState<Partial<Record<MarketTimeframe, MarketSeriesPoint[]>>>({});
  const [loading, setLoading] = useState(false);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [fullscreenOpen, setFullscreenOpen] = useState(false);

  const loadCombinedRange = useCallback(
    async (tf: MarketTimeframe) => {
      if (tslaSeriesMap[tf] && spcxSeriesMap[tf]) return;
      if (
        ['1M', '3M', '6M', '1Y'].includes(tf) &&
        teslaSeries.length >= 20 &&
        spacexSeries.length >= 20
      ) {
        return;
      }
      setLoading(true);
      try {
        const [tRes, sRes] = await Promise.all([
          apiRequest<MarketRangeSeriesPayload>(`/api/public/market/series?symbol=TSLA&range=${tf}`),
          apiRequest<MarketRangeSeriesPayload>(`/api/public/market/series?symbol=SPCX&range=${tf}`),
        ]);
        if (tRes?.series?.length) {
          setTslaSeriesMap((prev) => ({ ...prev, [tf]: tRes.series }));
        }
        if (sRes?.series?.length) {
          setSpcxSeriesMap((prev) => ({ ...prev, [tf]: sRes.series }));
        }
      } catch {
        // Retain cached/initial series
      } finally {
        setLoading(false);
      }
    },
    [tslaSeriesMap, spcxSeriesMap, teslaSeries.length, spacexSeries.length]
  );

  useEffect(() => {
    void loadCombinedRange(range);
  }, [range, loadCombinedRange]);

  const aligned = useMemo(() => {
    const tList = tslaSeriesMap[range]?.length ? tslaSeriesMap[range]! : teslaSeries;
    const sList = spcxSeriesMap[range]?.length ? spcxSeriesMap[range]! : spacexSeries;
    if (tList.length < 2 || sList.length < 2) return [];

    // Align by index length on overlapping window for smooth comparative visual
    const count = Math.min(260, Math.max(tList.length, sList.length));
    const sampleAt = (arr: MarketSeriesPoint[], i: number, total: number) => {
      const mapped = Math.min(arr.length - 1, Math.round((i / Math.max(1, total - 1)) * (arr.length - 1)));
      return arr[mapped];
    };

    const t0 = tList[0].close || 1;
    const s0 = sList[0].close || 1;

    return Array.from({ length: count }, (_, i) => {
      const tPt = sampleAt(tList, i, count);
      const sPt = sampleAt(sList, i, count);
      const tslaPct = ((tPt.close - t0) / t0) * 100;
      const spcxPct = ((sPt.close - s0) / s0) * 100;
      const blendedPct = (tslaPct + spcxPct) / 2;
      const combinedBasketUsd = tPt.close + sPt.close;
      const tenKPortfolioUsd = 5000 * (tPt.close / t0) + 5000 * (sPt.close / s0);
      return {
        date: tPt.datetime,
        tslaClose: tPt.close,
        spcxClose: sPt.close,
        tslaPct,
        spcxPct,
        blendedPct,
        combinedBasketUsd,
        tenKPortfolioUsd,
        hasPreIpoSpacex: Boolean(sPt.isEstimatedOrPreIpo),
      };
    });
  }, [tslaSeriesMap, spcxSeriesMap, teslaSeries, spacexSeries, range]);

  const combinedShareValue = (teslaQuote.price ?? 0) + (spacexQuote.price ?? 0);
  const combinedMarketCap = (teslaQuote.marketCap ?? 0) + (spacexQuote.marketCap ?? 0);
  const latest = aligned[aligned.length - 1];
  const blendedChangePct = latest ? latest.blendedPct : 0;
  const isUp = blendedChangePct >= 0;

  const renderDualSvg = (heightPx: number) => {
    if (aligned.length < 2) {
      return (
        <div
          style={{ height: `${heightPx}px` }}
          className="w-full rounded-lg bg-[#050608] border border-[#191C24] flex items-center justify-center text-xs text-slate-400"
        >
          Synchronizing Tesla and SpaceX comparison series...
        </div>
      );
    }

    const viewW = 1120;
    const viewH = Math.max(320, heightPx);
    const padLeft = 18;
    const padRight = 76;
    const padTop = 24;
    const padBottom = 34;
    const plotW = viewW - padLeft - padRight;
    const plotH = viewH - padTop - padBottom;

    const vals =
      mode === 'normalized_pct'
        ? aligned.flatMap((d) => [d.tslaPct, d.spcxPct, ...(showBlended ? [d.blendedPct] : [])])
        : aligned.flatMap((d) => [d.tslaClose, d.spcxClose, d.combinedBasketUsd]);

    const rawMin = Math.min(...vals);
    const rawMax = Math.max(...vals);
    const pad = (rawMax - rawMin || 10) * 0.08;
    const minV = rawMin - pad;
    const maxV = rawMax + pad;
    const span = maxV - minV || 1;

    const xAt = (i: number) => padLeft + (i / Math.max(1, aligned.length - 1)) * plotW;
    const yAt = (v: number) => padTop + plotH - ((v - minV) / span) * plotH;

    const buildPath = (fn: (d: (typeof aligned)[number]) => number) =>
      aligned.map((d, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yAt(fn(d)).toFixed(1)}`).join(' ');

    const tslaPath = buildPath((d) => (mode === 'normalized_pct' ? d.tslaPct : d.tslaClose));
    const spcxPath = buildPath((d) => (mode === 'normalized_pct' ? d.spcxPct : d.spcxClose));
    const blendedPath = buildPath((d) =>
      mode === 'normalized_pct' ? d.blendedPct : d.combinedBasketUsd
    );

    const yTicks = Array.from({ length: 5 }, (_, k) => {
      const r = k / 4;
      const val = maxV - r * span;
      return { val, y: padTop + r * plotH };
    });

    const xTicks = Array.from({ length: 6 }, (_, k) => {
      const idx = Math.min(aligned.length - 1, Math.round((k / 5) * (aligned.length - 1)));
      return { x: xAt(idx), label: formatAxisDate(aligned[idx].date, range) };
    });

    const activeIdx = hoverIdx !== null && aligned[hoverIdx] ? hoverIdx : aligned.length - 1;
    const pt = aligned[activeIdx];
    const ax = xAt(activeIdx);

    const handleMove = (clientX: number, rect: DOMRect) => {
      const relX = ((clientX - rect.left) / rect.width) * viewW;
      const clamped = Math.max(padLeft, Math.min(padLeft + plotW, relX));
      const idx = Math.round(((clamped - padLeft) / plotW) * (aligned.length - 1));
      setHoverIdx(Math.max(0, Math.min(aligned.length - 1, idx)));
    };

    return (
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] font-mono tabular-nums">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
            <span className="text-slate-400">{pt.date}</span>
            <span className="inline-flex items-center gap-1.5 text-white">
              <span className="h-2 w-2 rounded-full bg-white inline-block" />
              TSLA: {formatCurrency(pt.tslaClose)} ({pt.tslaPct >= 0 ? '+' : ''}
              {pt.tslaPct.toFixed(2)}%)
            </span>
            <span className="inline-flex items-center gap-1.5 text-amber-300">
              <span className="h-2 w-2 rounded-full bg-amber-400 inline-block" />
              SPCX: {formatCurrency(pt.spcxClose)} ({pt.spcxPct >= 0 ? '+' : ''}
              {pt.spcxPct.toFixed(2)}%)
            </span>
            {showBlended && (
              <span className="inline-flex items-center gap-1.5 text-slate-300">
                <span className="h-2 w-2 rounded-full bg-slate-400 inline-block" />
                50/50 Basket: {formatCurrency(pt.combinedBasketUsd)} ({pt.blendedPct >= 0 ? '+' : ''}
                {pt.blendedPct.toFixed(2)}%)
              </span>
            )}
          </div>
          {pt.hasPreIpoSpacex && (
            <span className="text-[10px] text-amber-300/90">
              SPCX segment includes historical pre-IPO milestone reference (IPO Jun 12, 2026)
            </span>
          )}
        </div>

        <div className="relative w-full rounded-lg bg-[#050608] border border-[#191C24] overflow-hidden select-none">
          {loading && (
            <div className="absolute top-3 right-20 z-10 flex items-center gap-1.5 text-[11px] font-mono text-amber-300 bg-[#0B0C10]/90 px-2.5 py-1 rounded border border-[#242834]">
              <RefreshCw className="h-3 w-3 animate-spin" />
              Updating {range}...
            </div>
          )}
          <svg
            viewBox={`0 0 ${viewW} ${viewH}`}
            style={{ height: `${heightPx}px` }}
            className="w-full block touch-pan-y cursor-crosshair"
            onMouseMove={(e) => handleMove(e.clientX, e.currentTarget.getBoundingClientRect())}
            onTouchMove={(e) => {
              if (e.touches[0]) handleMove(e.touches[0].clientX, e.currentTarget.getBoundingClientRect());
            }}
            onMouseLeave={() => setHoverIdx(null)}
          >
            {yTicks.map((tk, i) => (
              <g key={`cy-${i}`}>
                <line x1={padLeft} y1={tk.y} x2={padLeft + plotW} y2={tk.y} stroke="#171A22" strokeWidth="1" />
                <text
                  x={padLeft + plotW + 8}
                  y={tk.y + 4}
                  fill="#64748B"
                  fontSize="11"
                  fontFamily="ui-monospace, monospace"
                >
                  {mode === 'normalized_pct'
                    ? `${tk.val >= 0 ? '+' : ''}${tk.val.toFixed(1)}%`
                    : `$${tk.val.toFixed(0)}`}
                </text>
              </g>
            ))}

            {/* Zero baseline for normalized return mode */}
            {mode === 'normalized_pct' && minV < 0 && maxV > 0 && (
              <line
                x1={padLeft}
                y1={yAt(0)}
                x2={padLeft + plotW}
                y2={yAt(0)}
                stroke="#334155"
                strokeWidth="1"
                strokeDasharray="4 4"
              />
            )}

            {/* Blended 50/50 Index Line */}
            {showBlended && (
              <path
                d={blendedPath}
                fill="none"
                stroke="#94A3B8"
                strokeWidth="1.5"
                strokeDasharray="5 3"
                strokeOpacity="0.8"
              />
            )}

            {/* SpaceX Gold Line */}
            <path
              d={spcxPath}
              fill="none"
              stroke="#E5B94C"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {/* Tesla Pure White Line */}
            <path
              d={tslaPath}
              fill="none"
              stroke="#F8FAFC"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {/* Crosshair */}
            <line
              x1={ax}
              y1={padTop}
              x2={ax}
              y2={viewH - padBottom}
              stroke="#D4AF37"
              strokeOpacity="0.4"
              strokeDasharray="3 3"
            />
            <circle
              cx={ax}
              cy={yAt(mode === 'normalized_pct' ? pt.tslaPct : pt.tslaClose)}
              r="4"
              fill="#F8FAFC"
              stroke="#050608"
              strokeWidth="1.5"
            />
            <circle
              cx={ax}
              cy={yAt(mode === 'normalized_pct' ? pt.spcxPct : pt.spcxClose)}
              r="4"
              fill="#E5B94C"
              stroke="#050608"
              strokeWidth="1.5"
            />

            {xTicks.map((tk, i) => (
              <text
                key={`cx-${i}`}
                x={tk.x}
                y={viewH - 10}
                textAnchor={i === 0 ? 'start' : i === xTicks.length - 1 ? 'end' : 'middle'}
                fill="#64748B"
                fontSize="11"
                fontFamily="ui-monospace, monospace"
              >
                {tk.label}
              </text>
            ))}
          </svg>
        </div>
      </div>
    );
  };

  return (
    <>
      <article
        data-chart-id="combined-live-chart"
        className="w-full rounded-xl border border-[#1E212B] bg-[#0B0C10] p-5 sm:p-6 space-y-5"
      >
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4 border-b border-[#191C24] pb-4">
          <div className="space-y-2">
            <div className="flex items-center gap-3">
              <div className="flex items-center -space-x-2">
                <AssetIconBadge symbol="TSLA" />
                <AssetIconBadge symbol="SPCX" />
              </div>
              <div>
                <div className="mb-0.5">
                  <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-amber-300">
                    {chartBadge}
                  </span>
                </div>
                <h3 className="font-display text-lg sm:text-xl font-bold text-white tracking-tight">
                  {chartTitle}
                </h3>
                <p className="text-[11px] font-mono text-slate-400">
                  Dual-Asset Relative Performance · NASDAQ: TSLA (White) vs NASDAQ: SPCX (Gold)
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-baseline gap-4 pt-1">
              <span className="font-mono tabular-nums text-3xl sm:text-4xl font-bold text-white tracking-tight">
                {formatCurrency(combinedShareValue)}
              </span>
              <span
                className={`inline-flex items-center gap-1 font-mono tabular-nums text-sm font-semibold ${
                  isUp ? 'text-emerald-400' : 'text-red-400'
                }`}
              >
                {isUp ? <TrendingUp className="h-4 w-4" /> : <TrendingDown className="h-4 w-4" />}
                {isUp ? '+' : ''}
                {blendedChangePct.toFixed(2)}% Equal-Weight ({range})
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center bg-[#06070A] border border-[#1E212B] rounded-lg p-0.5">
              {TIMEFRAMES.map((tf) => (
                <button
                  key={`comb-${tf}`}
                  type="button"
                  onClick={() => {
                    setRange(tf);
                    setHoverIdx(null);
                  }}
                  className={`px-2.5 py-1.5 text-xs font-mono rounded-md transition-colors cursor-pointer ${
                    range === tf
                      ? 'bg-[#1D202A] text-amber-300 font-semibold border border-amber-500/35'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {tf}
                </button>
              ))}
            </div>

            <div className="inline-flex items-center bg-[#06070A] border border-[#1E212B] rounded-lg p-0.5">
              <button
                type="button"
                onClick={() => setMode('normalized_pct')}
                className={`px-2.5 py-1.5 text-xs font-mono rounded-md cursor-pointer ${
                  mode === 'normalized_pct' ? 'bg-[#1D202A] text-white font-semibold' : 'text-slate-400 hover:text-white'
                }`}
              >
                Normalized %
              </button>
              <button
                type="button"
                onClick={() => setMode('combined_usd')}
                className={`px-2.5 py-1.5 text-xs font-mono rounded-md cursor-pointer ${
                  mode === 'combined_usd' ? 'bg-[#1D202A] text-white font-semibold' : 'text-slate-400 hover:text-white'
                }`}
              >
                Price USD ($)
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowBlended((v) => !v)}
              className={`px-2.5 py-1.5 text-xs font-mono rounded-lg border cursor-pointer ${
                showBlended
                  ? 'border-[#2D3242] bg-[#141720] text-slate-200'
                  : 'border-[#1B1E26] bg-[#06070A] text-slate-500'
              }`}
            >
              50/50 Line
            </button>

            <button
              type="button"
              onClick={() => setFullscreenOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#262A36] bg-[#11131A] text-slate-200 hover:text-white hover:border-amber-500/45 cursor-pointer"
            >
              <Maximize2 className="h-3.5 w-3.5 text-amber-300" />
              <span className="hidden sm:inline">Expand</span>
            </button>
          </div>
        </div>

        <div className="hidden md:block">{renderDualSvg(desktopHeight)}</div>
        <div className="block md:hidden">{renderDualSvg(320)}</div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-2 border-t border-[#191C24]">
          <div>
            <span className="text-[11px] uppercase tracking-wider text-slate-500 block">
              Combined 1+1 Share Price
            </span>
            <span className="font-mono tabular-nums text-sm font-semibold text-white">
              {formatCurrency(combinedShareValue)}
            </span>
          </div>
          <div>
            <span className="text-[11px] uppercase tracking-wider text-slate-500 block">
              Combined Market Cap
            </span>
            <span className="font-mono tabular-nums text-sm font-semibold text-amber-300">
              {formatCompactMoney(combinedMarketCap)}
            </span>
          </div>
          <div>
            <span className="text-[11px] uppercase tracking-wider text-slate-500 block">
              TSLA Return ({range})
            </span>
            <span
              className={`font-mono tabular-nums text-sm font-semibold ${
                (latest?.tslaPct ?? 0) >= 0 ? 'text-emerald-400' : 'text-red-400'
              }`}
            >
              {(latest?.tslaPct ?? 0) >= 0 ? '+' : ''}
              {(latest?.tslaPct ?? 0).toFixed(2)}%
            </span>
          </div>
          <div>
            <span className="text-[11px] uppercase tracking-wider text-slate-500 block">
              SPCX Return ({range})
            </span>
            <span
              className={`font-mono tabular-nums text-sm font-semibold ${
                (latest?.spcxPct ?? 0) >= 0 ? 'text-emerald-400' : 'text-red-400'
              }`}
            >
              {(latest?.spcxPct ?? 0) >= 0 ? '+' : ''}
              {(latest?.spcxPct ?? 0).toFixed(2)}%
            </span>
          </div>
        </div>

        {/* Direct Combined Investment Panel Underneath Combined Live Chart */}
        {investPlan && onSelectInvest && (
          <ChartDirectInvestBox
            plan={investPlan}
            combinedPresets={combinedPresets}
            onSelectInvest={onSelectInvest}
          />
        )}

        <p className="text-[11px] text-slate-500">
          Comparison aligns publicly traded Tesla (NASDAQ: TSLA) and SpaceX (NASDAQ: SPCX · Nasdaq-100, Class A IPO June 12, 2026 at $135.00). Extended ALL timeframes include historical pre-IPO SpaceX milestones clearly annotated when hovered.
        </p>
      </article>

      {fullscreenOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/90 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label="Combined Tesla and SpaceX Expanded Chart"
        >
          <div className="w-full max-w-[1440px] rounded-2xl border border-[#242836] bg-[#08090C] p-5 sm:p-7 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1B1E26] pb-4">
              <div>
                <h3 className="font-display text-xl font-bold text-white">
                  Tesla (TSLA) vs SpaceX (SPCX) — Expanded Dual Comparison
                </h3>
                <p className="text-xs font-mono text-slate-400">
                  Toggle between normalized % return and combined USD valuation
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFullscreenOpen(false)}
                className="p-2 rounded-lg border border-[#262A36] bg-[#11131A] text-slate-300 hover:text-white cursor-pointer"
                aria-label="Close expanded comparison"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {renderDualSvg(560)}

            {investPlan && onSelectInvest && (
              <ChartDirectInvestBox
                plan={investPlan}
                combinedPresets={combinedPresets}
                onSelectInvest={(code, amt) => {
                  setFullscreenOpen(false);
                  onSelectInvest(code, amt);
                }}
              />
            )}
          </div>
        </div>
      )}
    </>
  );
}
