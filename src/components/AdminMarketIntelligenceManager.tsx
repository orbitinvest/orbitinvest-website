import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Layers,
  PieChart,
  RefreshCw,
  Save,
  Sliders,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import {
  MarketFeedStatusReport,
  MarketIntelligenceAdminConfig,
  MarketTimeframe,
} from '../types';
import {
  DEFAULT_MARKET_INTELLIGENCE_CONFIG,
  loadMarketIntelligenceConfig,
  saveMarketIntelligenceConfig,
} from '../lib/marketIntelligenceConfig';
import {
  INVESTOR_PROFILE_CATALOG,
  InvestorAvatarMark,
} from '../lib/investorBrandRegistry';
import { EIGHT_STRATEGIES } from '../lib/strategyBacktest';
import { apiRequest, formatCurrency, formatDateTime } from '../lib/api';
import { getFirebaseIdToken } from '../lib/firebaseAuth';

const TIMEFRAME_CHOICES: MarketTimeframe[] = ['1D', '1W', '1M', '3M', '6M', '1Y', 'ALL'];

export function AdminMarketIntelligenceManager({
  adminActor,
}: {
  adminActor: string;
}) {
  const [config, setConfig] = useState<MarketIntelligenceAdminConfig>(
    DEFAULT_MARKET_INTELLIGENCE_CONFIG
  );
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [feedStatus, setFeedStatus] = useState<MarketFeedStatusReport | null>(null);
  const [syncingFeed, setSyncingFeed] = useState(false);
  const [activeSubTab, setActiveSubTab] = useState<'charts' | 'investors' | 'strategies' | 'feed'>(
    'charts'
  );

  const loadFeedStatus = useCallback(async () => {
    try {
      const report = await apiRequest<MarketFeedStatusReport>('/api/public/market/status');
      setFeedStatus(report);
    } catch {
      // Keep previous status if offline
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    void (async () => {
      try {
        const [loadedCfg] = await Promise.all([
          loadMarketIntelligenceConfig(),
          loadFeedStatus(),
        ]);
        if (mounted) setConfig(loadedCfg);
      } finally {
        if (mounted) setLoading(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [loadFeedStatus]);

  const persistConfig = async (nextConfig: MarketIntelligenceAdminConfig, successText?: string) => {
    const approxBytes = new Blob([JSON.stringify(nextConfig)]).size;
    if (approxBytes > 900_000) {
      setErrorMessage(
        'Configuration size exceeds Firestore 1 MB document limit (likely due to multiple large uploaded photos). Use smaller images or HTTPS URLs.'
      );
      return;
    }
    setSaving(true);
    setStatusMessage(null);
    setErrorMessage(null);
    try {
      const saved = await saveMarketIntelligenceConfig(nextConfig, adminActor || 'super_admin');
      setConfig(saved);
      setStatusMessage(
        successText ||
          'Market Intelligence Centre settings published to Firestore (publicState/intelligence). All customer & public charts updated live.'
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to save Market Intelligence configuration.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSave = async () => {
    await persistConfig(config);
  };

  const handleForceSync = async () => {
    setSyncingFeed(true);
    setErrorMessage(null);
    try {
      const idToken = await getFirebaseIdToken(true);
      await apiRequest('/api/public/market/sync', { method: 'POST', token: idToken || undefined });
      await loadFeedStatus();
      setStatusMessage('Twelve Data live market feeds (TSLA & SPCX) synchronized successfully.');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Market feed sync failed.');
    } finally {
      setSyncingFeed(false);
    }
  };

  const handleInvestorPhotoUpload = (investorKey: string, file: File) => {
    if (!file.type.startsWith('image/')) {
      setErrorMessage('Please select a valid PNG, JPG, or WebP image file.');
      return;
    }
    if (file.size > 450 * 1024) {
      setErrorMessage('Image must be under 450 KB for fast Firestore distribution. Please compress or use an HTTPS URL.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      setConfig((prev) => ({
        ...prev,
        investorMediaOverrides: {
          ...prev.investorMediaOverrides,
          [investorKey]: {
            ...(prev.investorMediaOverrides[investorKey] || {}),
            imageUrl: dataUrl,
          },
        },
      }));
      setStatusMessage(`Loaded new image for ${INVESTOR_PROFILE_CATALOG[investorKey]?.shortName || investorKey}. Click "Publish Settings" to save.`);
    };
    reader.readAsDataURL(file);
  };

  const toggleFeaturedInvestor = (key: string) => {
    setConfig((prev) => {
      const exists = prev.featuredInvestorKeys.includes(key);
      const next = exists
        ? prev.featuredInvestorKeys.filter((k) => k !== key)
        : [key, ...prev.featuredInvestorKeys];
      return { ...prev, featuredInvestorKeys: next };
    });
  };

  if (loading) {
    return (
      <div className="rounded-xl border border-[#1E212B] bg-[#0B0C10] p-6 text-xs text-slate-400">
        Loading Market Intelligence Centre controls...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="rounded-xl border border-[#1E212B] bg-[#0B0C10] p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Activity className="h-5 w-5 text-amber-400" />
            <h2 className="font-display text-lg font-bold text-white">
              Market Intelligence Centre — Super Admin Controls
            </h2>
          </div>
          <p className="text-xs text-slate-400">
            Configure Tesla (TSLA), SpaceX (SPCX), and Combined stock charts, manage investor photos/logos, customize all 8 investment strategy descriptions, and monitor Twelve Data API health.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void handleForceSync()}
            disabled={syncingFeed}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#262A36] bg-[#11131A] text-xs font-medium text-slate-200 hover:text-white cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-amber-400 ${syncingFeed ? 'animate-spin' : ''}`} />
            {syncingFeed ? 'Syncing Twelve Data...' : 'Sync Market Feeds'}
          </button>

          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#050608] text-xs font-bold cursor-pointer disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? 'Publishing...' : 'Publish Settings'}
          </button>
        </div>
      </div>

      {statusMessage && (
        <div className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{statusMessage}</span>
        </div>
      )}

      {errorMessage && (
        <div className="rounded-lg border border-red-500/35 bg-red-500/10 px-4 py-3 text-xs text-red-300">
          {errorMessage}
        </div>
      )}

      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[#1E212B] pb-3">
        {(
          [
            { id: 'charts', label: 'Charts & Featured Sections', icon: Sliders },
            { id: 'investors', label: 'Investors & Photos/Logos', icon: Users },
            { id: 'strategies', label: '8 Strategy Descriptions', icon: PieChart },
            { id: 'feed', label: 'Twelve Data API Monitor', icon: Layers },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeSubTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveSubTab(tab.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium cursor-pointer ${
                active
                  ? 'bg-[#171A23] text-amber-300 border border-amber-500/40 font-semibold'
                  : 'text-slate-400 hover:text-white border border-[#1B1E26] bg-[#0B0C10]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: CHART DISPLAY SETTINGS & FEATURED SECTIONS */}
      {activeSubTab === 'charts' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="rounded-xl border border-[#1E212B] bg-[#0B0C10] p-5 space-y-4">
            <h3 className="font-display text-sm font-bold text-white">
              Chart Sizing, Indicators &amp; Default Mode
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <label className="block text-slate-400 mb-1">
                  Desktop Chart Height (px)
                </label>
                <select
                  value={config.desktopChartHeight}
                  onChange={(e) =>
                    setConfig((p) => ({ ...p, desktopChartHeight: Number(e.target.value) }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-[#242836] bg-[#06070A] font-mono text-white"
                >
                  <option value={440}>440px (Large)</option>
                  <option value={480}>480px (Institutional Recommended)</option>
                  <option value={520}>520px (Ultra-Wide Terminal)</option>
                  <option value={560}>560px (Command Wall)</option>
                </select>
              </div>

              <div>
                <label className="block text-slate-400 mb-1">Default Timeframe</label>
                <select
                  value={config.defaultRange}
                  onChange={(e) =>
                    setConfig((p) => ({ ...p, defaultRange: e.target.value as MarketTimeframe }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-[#242836] bg-[#06070A] font-mono text-white"
                >
                  {TIMEFRAME_CHOICES.map((tf) => (
                    <option key={tf} value={tf}>
                      {tf}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-slate-400 mb-1">Default Chart Style</label>
                <select
                  value={config.defaultChartType}
                  onChange={(e) =>
                    setConfig((p) => ({
                      ...p,
                      defaultChartType: e.target.value as 'line' | 'candlestick',
                    }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-[#242836] bg-[#06070A] font-mono text-white"
                >
                  <option value="line">Minimalist White Line</option>
                  <option value="candlestick">OHLC Candlesticks</option>
                </select>
              </div>

              <div>
                <label className="block text-slate-400 mb-1">
                  Auto-Refresh Interval (Seconds)
                </label>
                <input
                  type="number"
                  min={45}
                  max={600}
                  value={config.autoRefreshSeconds}
                  onChange={(e) =>
                    setConfig((p) => ({ ...p, autoRefreshSeconds: Number(e.target.value) || 120 }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-[#242836] bg-[#06070A] font-mono text-white"
                />
              </div>

              <div>
                <label className="block text-slate-400 mb-1">
                  Default Strategy Simulation Capital (USD)
                </label>
                <input
                  type="number"
                  min={1000}
                  max={1000000}
                  step={1000}
                  value={config.defaultSimulationCapital}
                  onChange={(e) =>
                    setConfig((p) => ({
                      ...p,
                      defaultSimulationCapital: Number(e.target.value) || 25000,
                    }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-[#242836] bg-[#06070A] font-mono text-white"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-3 pt-2 text-xs">
              <label className="inline-flex items-center gap-2 cursor-pointer text-slate-300">
                <input
                  type="checkbox"
                  checked={config.showVolume}
                  onChange={(e) => setConfig((p) => ({ ...p, showVolume: e.target.checked }))}
                />
                Show Volume Histogram by default
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer text-slate-300">
                <input
                  type="checkbox"
                  checked={config.showSma20}
                  onChange={(e) => setConfig((p) => ({ ...p, showSma20: e.target.checked }))}
                />
                Show SMA-20 Moving Average by default
              </label>
            </div>
          </div>

          <div className="rounded-xl border border-[#1E212B] bg-[#0B0C10] p-5 space-y-3">
            <h3 className="font-display text-sm font-bold text-white">
              Featured Market Sections Visibility
            </h3>
            <p className="text-xs text-slate-400">
              Enable or hide individual charts and modules across the public homepage and customer Market Centre.
            </p>
            <div className="space-y-2.5">
              {(
                [
                  { key: 'showTeslaChart', label: 'A. Tesla Live Stock Chart (NASDAQ: TSLA)' },
                  { key: 'showSpacexChart', label: 'B. SpaceX Live Stock Chart (NASDAQ: SPCX)' },
                  { key: 'showCombinedChart', label: 'C. Combined Tesla & SpaceX Comparison Chart' },
                  { key: 'showInvestorsSection', label: 'Major Investors & Shareholders Directory' },
                  { key: 'showStrategiesSection', label: '8 Large Investment Strategy Charts' },
                  { key: 'showSecFilingsSection', label: 'SEC EDGAR Filings, IPO Records & Live FX Desk' },
                ] as const
              ).map((item) => {
                const enabled = config[item.key];
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setConfig((p) => ({ ...p, [item.key]: !p[item.key] }))}
                    className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-lg border text-xs transition-colors cursor-pointer ${
                      enabled
                        ? 'border-emerald-500/35 bg-emerald-500/10 text-white'
                        : 'border-[#1E212B] bg-[#06070A] text-slate-500'
                    }`}
                  >
                    <span className="font-medium">{item.label}</span>
                    <span className="inline-flex items-center gap-1.5 font-mono text-[11px]">
                      {enabled ? (
                        <>
                          <Eye className="h-3.5 w-3.5 text-emerald-400" />
                          Visible
                        </>
                      ) : (
                        <>
                          <EyeOff className="h-3.5 w-3.5 text-slate-500" />
                          Hidden
                        </>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: FEATURED INVESTORS & CUSTOM PHOTOS / LOGOS */}
      {activeSubTab === 'investors' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {Object.values(INVESTOR_PROFILE_CATALOG).map((meta) => {
            const ov = config.investorMediaOverrides[meta.key] || {};
            const isFeatured = config.featuredInvestorKeys.includes(meta.key);
            return (
              <div
                key={meta.key}
                className="rounded-xl border border-[#1E212B] bg-[#0B0C10] p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <InvestorAvatarMark
                      investorName={meta.canonicalName}
                      customImageUrl={ov.imageUrl}
                      size="sm"
                    />
                    <div>
                      <h4 className="font-display text-sm font-bold text-white">
                        {meta.canonicalName}
                      </h4>
                      <p className="text-[11px] text-slate-400">{meta.roleOrSector}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => toggleFeaturedInvestor(meta.key)}
                    className={`px-2.5 py-1 rounded text-[11px] font-mono cursor-pointer border ${
                      isFeatured
                        ? 'border-amber-500/45 bg-amber-500/15 text-amber-300'
                        : 'border-[#242836] bg-[#06070A] text-slate-500'
                    }`}
                  >
                    {isFeatured ? 'Featured' : 'Standard'}
                  </button>
                </div>

                <div className="space-y-2 text-xs">
                  <label className="text-[11px] text-slate-400 flex items-center gap-1.5">
                    <ImageIcon className="h-3.5 w-3.5 text-amber-400" />
                    Custom Photo / Official Logo URL (optional override)
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={ov.imageUrl || ''}
                      onChange={(e) =>
                        setConfig((p) => ({
                          ...p,
                          investorMediaOverrides: {
                            ...p.investorMediaOverrides,
                            [meta.key]: { ...ov, imageUrl: e.target.value },
                          },
                        }))
                      }
                      placeholder="https://... or upload image"
                      className="flex-1 px-2.5 py-1.5 rounded-lg border border-[#242836] bg-[#06070A] text-xs text-white"
                    />
                    <label className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#262A36] bg-[#141720] text-slate-200 hover:text-amber-300 cursor-pointer shrink-0">
                      <Upload className="h-3.5 w-3.5" />
                      Upload
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) handleInvestorPhotoUpload(meta.key, file);
                        }}
                      />
                    </label>
                  </div>

                  <textarea
                    rows={2}
                    value={ov.bio ?? ''}
                    onChange={(e) =>
                      setConfig((p) => ({
                        ...p,
                        investorMediaOverrides: {
                          ...p.investorMediaOverrides,
                          [meta.key]: { ...ov, bio: e.target.value },
                        },
                      }))
                    }
                    placeholder="Custom biography override (leave blank for default verified bio)..."
                    className="w-full px-2.5 py-1.5 rounded-lg border border-[#242836] bg-[#06070A] text-xs text-slate-200"
                  />
                  {(ov.imageUrl || ov.bio || ov.featured !== undefined || ov.order !== undefined) && (
                    <div className="flex justify-end pt-1">
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => {
                          const nextOverrides = { ...config.investorMediaOverrides };
                          delete nextOverrides[meta.key];
                          const nextCfg = { ...config, investorMediaOverrides: nextOverrides };
                          setConfig(nextCfg);
                          void persistConfig(
                            nextCfg,
                            `Deleted custom override for ${meta.canonicalName} and saved live.`
                          );
                        }}
                        className="inline-flex items-center gap-1 rounded border border-rose-500/35 px-2 py-1 text-[11px] text-rose-300 hover:bg-rose-500/10 cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" /> Delete Custom Override
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* TAB 3: 8 INVESTMENT STRATEGIES CUSTOMIZATION */}
      {activeSubTab === 'strategies' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {EIGHT_STRATEGIES.map((strat) => {
            const ov = config.strategyOverrides[strat.code] || {};
            const isEnabled = ov.enabled !== false;
            return (
              <div
                key={strat.code}
                className="rounded-xl border border-[#1E212B] bg-[#0B0C10] p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="h-6 w-6 rounded-full border border-amber-500/40 bg-[#14120B] text-amber-300 font-mono text-xs font-bold flex items-center justify-center">
                      {strat.number}
                    </span>
                    <span className="font-mono text-xs text-slate-400">{strat.code}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setConfig((p) => ({
                        ...p,
                        strategyOverrides: {
                          ...p.strategyOverrides,
                          [strat.code]: { ...ov, enabled: !isEnabled },
                        },
                      }))
                    }
                    className={`px-2.5 py-1 rounded text-[11px] font-mono border cursor-pointer ${
                      isEnabled
                        ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                        : 'border-[#242836] bg-[#06070A] text-slate-500'
                    }`}
                  >
                    {isEnabled ? 'Enabled' : 'Hidden'}
                  </button>
                </div>

                <div className="space-y-2 text-xs">
                  <input
                    type="text"
                    value={ov.title ?? strat.name}
                    onChange={(e) =>
                      setConfig((p) => ({
                        ...p,
                        strategyOverrides: {
                          ...p.strategyOverrides,
                          [strat.code]: { ...ov, title: e.target.value },
                        },
                      }))
                    }
                    className="w-full px-3 py-1.5 rounded-lg border border-[#242836] bg-[#06070A] font-semibold text-white"
                  />
                  <textarea
                    rows={3}
                    value={ov.description ?? strat.description}
                    onChange={(e) =>
                      setConfig((p) => ({
                        ...p,
                        strategyOverrides: {
                          ...p.strategyOverrides,
                          [strat.code]: { ...ov, description: e.target.value },
                        },
                      }))
                    }
                    className="w-full px-3 py-1.5 rounded-lg border border-[#242836] bg-[#06070A] text-slate-300"
                  />
                  {(ov.title || ov.description || ov.enabled === false) && (
                    <div className="flex justify-end pt-1">
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => {
                          const nextOverrides = { ...config.strategyOverrides };
                          delete nextOverrides[strat.code];
                          const nextCfg = { ...config, strategyOverrides: nextOverrides };
                          setConfig(nextCfg);
                          void persistConfig(
                            nextCfg,
                            `Deleted custom override for strategy ${strat.code} and restored default.`
                          );
                        }}
                        className="inline-flex items-center gap-1 rounded border border-rose-500/35 px-2 py-1 text-[11px] text-rose-300 hover:bg-rose-500/10 cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" /> Delete Override
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* TAB 4: TWELVE DATA API MONITOR */}
      {activeSubTab === 'feed' && (
        <div className="rounded-xl border border-[#1E212B] bg-[#0B0C10] p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-sm font-bold text-white">
                Twelve Data Server-Side Proxy Status
              </h3>
              <p className="text-xs text-slate-400">
                API credentials are stored strictly in server-side environment variables and never exposed to client browsers.
              </p>
            </div>
            <span
              className={`font-mono text-xs font-semibold ${
                feedStatus?.twelveDataConfigured ? 'text-emerald-400' : 'text-amber-300'
              }`}
            >
              {feedStatus?.twelveDataConfigured ? 'TWELVE_DATA_API_KEY Active' : 'Checking Provider...'}
            </span>
          </div>

          {feedStatus && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 font-mono text-xs tabular-nums">
              <div className="p-4 rounded-lg border border-[#1E212B] bg-[#06070A] space-y-1.5">
                <span className="text-[10px] uppercase text-slate-500 block">
                  Tesla ({feedStatus.tesla.exchange}: {feedStatus.tesla.symbol})
                </span>
                <span className="text-xl font-bold text-white block">
                  {feedStatus.tesla.price
                    ? formatCurrency(feedStatus.tesla.price)
                    : '—'}
                </span>
                <span className="text-emerald-400 block">
                  Feed Mode: {feedStatus.tesla.dataMode}
                </span>
                <span className="text-slate-500 block">
                  Series bars: {feedStatus.tesla.seriesPoints}
                </span>
                <span className="text-slate-500 block">
                  Updated:{' '}
                  {feedStatus.tesla.fetchedAt
                    ? formatDateTime(feedStatus.tesla.fetchedAt)
                    : '—'}
                </span>
              </div>

              <div className="p-4 rounded-lg border border-[#1E212B] bg-[#06070A] space-y-1.5">
                <span className="text-[10px] uppercase text-slate-500 block">
                  SpaceX ({feedStatus.spacex.exchange}: {feedStatus.spacex.symbol})
                </span>
                <span className="text-xl font-bold text-amber-300 block">
                  {feedStatus.spacex.price
                    ? formatCurrency(feedStatus.spacex.price)
                    : '—'}
                </span>
                <span className="text-amber-300 block">
                  Feed Mode: {feedStatus.spacex.dataMode}
                </span>
                <span className="text-slate-500 block">
                  IPO: {feedStatus.spacex.ipoDate || '2026-06-12'} ($
                  {feedStatus.spacex.ipoPrice ?? 135})
                </span>
                <span className="text-slate-500 block">
                  Series bars: {feedStatus.spacex.seriesPoints}
                </span>
              </div>

              <div className="p-4 rounded-lg border border-[#1E212B] bg-[#06070A] space-y-1.5">
                <span className="text-[10px] uppercase text-slate-500 block">
                  Rate Limit &amp; Sync Health
                </span>
                <span className="text-xl font-bold text-white block">
                  {feedStatus.provider.requests_window_count} / {feedStatus.provider.rate_limit_per_min} req/min
                </span>
                <span className="text-slate-400 block">
                  Last Success:{' '}
                  {feedStatus.provider.last_success_at ? formatDateTime(feedStatus.provider.last_success_at) : '—'}
                </span>
                {feedStatus.provider.last_error_message && (
                  <span className="text-amber-300 block truncate">
                    Last Note: {feedStatus.provider.last_error_message}
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
