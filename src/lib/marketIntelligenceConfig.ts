import { doc, getDoc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from './firebase';
import { MarketIntelligenceAdminConfig, MarketTimeframe } from '../types';

export const DEFAULT_MARKET_INTELLIGENCE_CONFIG: MarketIntelligenceAdminConfig = {
  desktopChartHeight: 480,
  defaultRange: '1Y',
  defaultChartType: 'line',
  showVolume: true,
  showSma20: true,
  showTeslaChart: true,
  showSpacexChart: true,
  showCombinedChart: true,
  showInvestorsSection: true,
  showStrategiesSection: true,
  showSecFilingsSection: true,
  autoRefreshSeconds: 120,
  defaultSimulationCapital: 25000,
  featuredInvestorKeys: [
    'elon_musk',
    'blackrock',
    'vanguard',
    'state_street',
    'fidelity',
    'alphabet',
    'founders_fund',
    'valor_equity',
    'gigafund',
    'gwynne_shotwell',
  ],
  investorMediaOverrides: {},
  strategyOverrides: {},
};

const VALID_RANGES: MarketTimeframe[] = ['1D', '1W', '1M', '3M', '6M', '1Y', 'ALL'];

export function sanitizeMarketIntelligenceConfig(
  raw: unknown
): MarketIntelligenceAdminConfig {
  const input = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const rawHeight = Number(input.desktopChartHeight);
  const desktopChartHeight =
    Number.isFinite(rawHeight) && rawHeight >= 380 && rawHeight <= 620
      ? Math.round(rawHeight)
      : DEFAULT_MARKET_INTELLIGENCE_CONFIG.desktopChartHeight;

  const rawRange = String(input.defaultRange || '').toUpperCase() as MarketTimeframe;
  const defaultRange: MarketTimeframe = VALID_RANGES.includes(rawRange)
    ? rawRange
    : DEFAULT_MARKET_INTELLIGENCE_CONFIG.defaultRange;

  const defaultChartType: 'line' | 'candlestick' =
    input.defaultChartType === 'candlestick' ? 'candlestick' : 'line';

  const rawAuto = Number(input.autoRefreshSeconds);
  const autoRefreshSeconds =
    Number.isFinite(rawAuto) && rawAuto >= 30 && rawAuto <= 900
      ? Math.round(rawAuto)
      : DEFAULT_MARKET_INTELLIGENCE_CONFIG.autoRefreshSeconds;

  const rawCap = Number(input.defaultSimulationCapital);
  const defaultSimulationCapital =
    Number.isFinite(rawCap) && rawCap >= 1000 && rawCap <= 5000000
      ? Math.round(rawCap)
      : DEFAULT_MARKET_INTELLIGENCE_CONFIG.defaultSimulationCapital;

  const featuredInvestorKeys = Array.isArray(input.featuredInvestorKeys)
    ? input.featuredInvestorKeys.filter((k): k is string => typeof k === 'string' && k.trim().length > 0)
    : DEFAULT_MARKET_INTELLIGENCE_CONFIG.featuredInvestorKeys;

  const investorMediaOverrides =
    input.investorMediaOverrides && typeof input.investorMediaOverrides === 'object'
      ? (input.investorMediaOverrides as MarketIntelligenceAdminConfig['investorMediaOverrides'])
      : {};

  const strategyOverrides =
    input.strategyOverrides && typeof input.strategyOverrides === 'object'
      ? (input.strategyOverrides as MarketIntelligenceAdminConfig['strategyOverrides'])
      : {};

  return {
    desktopChartHeight,
    defaultRange,
    defaultChartType,
    showVolume: typeof input.showVolume === 'boolean' ? input.showVolume : true,
    showSma20: typeof input.showSma20 === 'boolean' ? input.showSma20 : true,
    showTeslaChart: typeof input.showTeslaChart === 'boolean' ? input.showTeslaChart : true,
    showSpacexChart: typeof input.showSpacexChart === 'boolean' ? input.showSpacexChart : true,
    showCombinedChart: typeof input.showCombinedChart === 'boolean' ? input.showCombinedChart : true,
    showInvestorsSection: typeof input.showInvestorsSection === 'boolean' ? input.showInvestorsSection : true,
    showStrategiesSection: typeof input.showStrategiesSection === 'boolean' ? input.showStrategiesSection : true,
    showSecFilingsSection: typeof input.showSecFilingsSection === 'boolean' ? input.showSecFilingsSection : true,
    autoRefreshSeconds,
    defaultSimulationCapital,
    featuredInvestorKeys,
    investorMediaOverrides,
    strategyOverrides,
    updatedAt: typeof input.updatedAt === 'string' ? input.updatedAt : undefined,
    updatedBy: typeof input.updatedBy === 'string' ? input.updatedBy : undefined,
  };
}

export async function loadMarketIntelligenceConfig(): Promise<MarketIntelligenceAdminConfig> {
  try {
    const snap = await getDoc(doc(db, 'publicState', 'intelligence'));
    if (!snap.exists()) return DEFAULT_MARKET_INTELLIGENCE_CONFIG;
    const data = snap.data() as { payload?: { marketCentreConfig?: unknown } };
    if (!data?.payload?.marketCentreConfig) return DEFAULT_MARKET_INTELLIGENCE_CONFIG;
    return sanitizeMarketIntelligenceConfig(data.payload.marketCentreConfig);
  } catch {
    return DEFAULT_MARKET_INTELLIGENCE_CONFIG;
  }
}

export function subscribeMarketIntelligenceConfig(
  callback: (config: MarketIntelligenceAdminConfig) => void
): () => void {
  try {
    return onSnapshot(
      doc(db, 'publicState', 'intelligence'),
      (snap) => {
        if (!snap.exists()) {
          callback(DEFAULT_MARKET_INTELLIGENCE_CONFIG);
          return;
        }
        const data = snap.data() as { payload?: { marketCentreConfig?: unknown } };
        if (!data?.payload?.marketCentreConfig) {
          callback(DEFAULT_MARKET_INTELLIGENCE_CONFIG);
          return;
        }
        callback(sanitizeMarketIntelligenceConfig(data.payload.marketCentreConfig));
      },
      () => {
        callback(DEFAULT_MARKET_INTELLIGENCE_CONFIG);
      }
    );
  } catch {
    callback(DEFAULT_MARKET_INTELLIGENCE_CONFIG);
    return () => {};
  }
}

export async function saveMarketIntelligenceConfig(
  config: MarketIntelligenceAdminConfig,
  adminEmailOrUid: string
): Promise<MarketIntelligenceAdminConfig> {
  const sanitized = sanitizeMarketIntelligenceConfig({
    ...config,
    updatedAt: new Date().toISOString(),
    updatedBy: adminEmailOrUid,
  });

  const ref = doc(db, 'publicState', 'intelligence');
  let existingPayload: Record<string, unknown> = {};
  try {
    const currentSnap = await getDoc(ref);
    if (currentSnap.exists()) {
      const currentData = currentSnap.data() as { payload?: Record<string, unknown> };
      if (currentData?.payload && typeof currentData.payload === 'object') {
        existingPayload = { ...currentData.payload };
      }
    }
  } catch {
    existingPayload = {};
  }

  await setDoc(
    ref,
    {
      bundleId: 'intelligence',
      payload: {
        ...existingPayload,
        marketCentreConfig: sanitized,
      },
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );

  return sanitized;
}
