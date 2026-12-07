import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Briefcase, PieChart, RefreshCw, ShieldCheck } from 'lucide-react';
import {
  InvestmentPlan,
  InvestmentRecord,
  MarketIntelligenceAdminConfig,
  MarketSeriesPoint,
  StrategyMarketFeedRecord,
  StrategySubscriptionRecord,
} from '../types';
import { EIGHT_STRATEGIES, StrategyCode } from '../lib/strategyBacktest';
import { apiRequest, formatCurrency } from '../lib/api';
import { DEFAULT_PLANS } from '../lib/firestoreBootstrap';
import { StrategyReferenceCard } from './StrategyReferenceCard';

interface StrategyMarketsApiResponse {
  ok?: boolean;
  strategyMarkets?: Record<string, StrategyMarketFeedRecord>;
  strategies?: Record<string, StrategyMarketFeedRecord>;
}

export function StrategyPerformanceCharts({
  teslaSeries: _teslaSeries,
  spacexSeries: _spacexSeries,
  strategyMarkets: initialStrategyMarkets,
  adminConfig,
  plans = [],
  customerSubscriptions = [],
  customerInvestments = [],
  onSelectStrategyForAction,
  onSelectInvest,
}: {
  teslaSeries?: MarketSeriesPoint[];
  spacexSeries?: MarketSeriesPoint[];
  strategyMarkets?: Record<string, StrategyMarketFeedRecord>;
  adminConfig?: MarketIntelligenceAdminConfig;
  plans?: InvestmentPlan[];
  customerSubscriptions?: StrategySubscriptionRecord[];
  customerInvestments?: InvestmentRecord[];
  onSelectStrategyForAction?: (strategyCode: StrategyCode) => void;
  onSelectInvest?: (planCode: string, amount: number) => void;
}) {
  const [strategyMarkets, setStrategyMarkets] = useState<
    Record<string, StrategyMarketFeedRecord>
  >(initialStrategyMarkets || {});
  const [loadingFeeds, setLoadingFeeds] = useState(false);

  useEffect(() => {
    if (initialStrategyMarkets && Object.keys(initialStrategyMarkets).length > 0) {
      setStrategyMarkets((prev) => ({ ...prev, ...initialStrategyMarkets }));
    }
  }, [initialStrategyMarkets]);

  const hasLiveFeeds = useMemo(
    () =>
      EIGHT_STRATEGIES.some(
        (s) => (strategyMarkets[s.code]?.series?.length || 0) >= 2
      ),
    [strategyMarkets]
  );

  const fetchStrategyFeeds = useCallback(async (force = false) => {
    setLoadingFeeds(true);
    try {
      const url = force
        ? '/api/public/market/strategies?refresh=1'
        : '/api/public/market/strategies';
      const res = await apiRequest<StrategyMarketsApiResponse>(url, {
        method: 'GET',
      });
      const feeds = res?.strategyMarkets || res?.strategies;
      if (feeds && typeof feeds === 'object') {
        setStrategyMarkets(feeds);
      }
    } catch {
      // Honest unavailable state is rendered inside StrategyReferenceChart
    } finally {
      setLoadingFeeds(false);
    }
  }, []);

  useEffect(() => {
    if (!hasLiveFeeds) {
      void fetchStrategyFeeds(false);
    }
  }, [hasLiveFeeds, fetchStrategyFeeds]);

  const planByCode = useMemo(() => {
    const map = new Map<string, InvestmentPlan>();
    for (const p of DEFAULT_PLANS) {
      map.set(p.code, p);
    }
    for (const p of plans) {
      map.set(p.code, p);
    }
    return map;
  }, [plans]);

  const handleDirectInvest = useMemo(() => {
    if (onSelectInvest) return onSelectInvest;
    if (onSelectStrategyForAction) {
      return (planCode: string) => onSelectStrategyForAction(planCode as StrategyCode);
    }
    return undefined;
  }, [onSelectInvest, onSelectStrategyForAction]);

  const visibleStrategies = useMemo(() => {
    const overrides = adminConfig?.strategyOverrides || {};
    return EIGHT_STRATEGIES.filter((def) => overrides[def.code]?.enabled !== false)
      .map((def) => {
        const plan = planByCode.get(def.code);
        const ov = overrides[def.code];
        return {
          def,
          plan,
          titleOverride: ov?.title?.trim() || undefined,
          descriptionOverride: ov?.description?.trim() || undefined,
        };
      })
      .filter((item): item is typeof item & { plan: InvestmentPlan } => Boolean(item.plan));
  }, [adminConfig, planByCode]);

  // Separate actual customer ledger holdings by plan_code
  const actualByCode = useMemo(() => {
    const map = new Map<string, { allocatedUsd: number; realizedPnlUsd: number; count: number }>();
    for (const sub of customerSubscriptions) {
      const cur = map.get(sub.plan_code) || { allocatedUsd: 0, realizedPnlUsd: 0, count: 0 };
      cur.allocatedUsd += sub.net_allocated_usd || sub.allocated_usd || 0;
      cur.realizedPnlUsd += sub.realized_pnl_usd || 0;
      cur.count += 1;
      map.set(sub.plan_code, cur);
    }
    for (const inv of customerInvestments) {
      if (inv.category_group === 'strategy' || inv.plan_code.startsWith('STRAT_')) {
        const cur = map.get(inv.plan_code) || { allocatedUsd: 0, realizedPnlUsd: 0, count: 0 };
        cur.allocatedUsd += inv.principal_amount || 0;
        cur.realizedPnlUsd += inv.accrued_profit || 0;
        cur.count += 1;
        map.set(inv.plan_code, cur);
      }
    }
    return map;
  }, [customerSubscriptions, customerInvestments]);

  const totalActualAllocated = Array.from(actualByCode.values()).reduce(
    (sum, item) => sum + item.allocatedUsd,
    0
  );
  const totalActualPnl = Array.from(actualByCode.values()).reduce(
    (sum, item) => sum + item.realizedPnlUsd,
    0
  );

  return (
    <section
      data-testid="eight-strategies-section"
      className="rounded-2xl border border-slate-200/80 bg-[#F8FAFC] p-5 sm:p-7 space-y-6 text-[#0F172A]"
    >
      {/* Section Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border-b border-slate-200 pb-5">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <PieChart className="h-5 w-5 text-[#B8922E]" />
            <h2 className="font-display text-lg sm:text-xl font-bold text-[#0F172A] tracking-tight">
              8 Investment Strategies — Dedicated Live Market Charts
            </h2>
          </div>
          <p className="text-xs sm:text-sm text-slate-600 max-w-3xl">
            Every ORBITINVEST strategy displays its own dedicated live public exchange benchmark chart, transparent minimum and maximum limits, applicable investment fee, and direct allocation controls.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void fetchStrategyFeeds(true)}
          disabled={loadingFeeds}
          className="inline-flex items-center justify-center gap-2 self-start lg:self-auto px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-[#0F172A] shadow-xs disabled:opacity-60 cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loadingFeeds ? 'animate-spin' : ''}`} />
          {loadingFeeds ? 'Syncing Live Feeds...' : 'Refresh Live Charts'}
        </button>
      </div>

      {/* Actual Customer Account Strategy Ledger Banner */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white px-4 py-3.5 flex items-start gap-3 text-xs">
          <ShieldCheck className="h-4 w-4 text-[#B8922E] shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <span className="font-semibold text-[#0F172A] block">
              Dedicated Benchmark Feeds &amp; Transparent Fee Controls
            </span>
            <p className="text-slate-600 leading-relaxed">
              Each strategy tracks its own independent exchange-traded benchmark (SPY, QQQ, VTI, VUG, ITA, AOR, RSP, VT) — completely separate from the Tesla, SpaceX, and Combined market dashboards.
            </p>
          </div>
        </div>

        <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white px-4 py-3.5 flex items-center justify-between gap-3 text-xs">
          <div className="space-y-0.5">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#0F172A]">
              <Briefcase className="h-3.5 w-3.5 text-emerald-600" />
              Your Active Strategy Holdings
            </span>
            <p className="text-slate-500">
              {totalActualAllocated > 0
                ? 'Verified ledger balances from your account.'
                : 'No active strategy subscriptions in your account ledger yet.'}
            </p>
          </div>
          <div className="text-end font-mono tabular-nums shrink-0">
            <span className="text-sm font-bold text-[#0F172A] block">
              {formatCurrency(totalActualAllocated)}
            </span>
            <span
              className={`text-[11px] font-semibold ${
                totalActualPnl >= 0 ? 'text-emerald-600' : 'text-rose-600'
              }`}
            >
              {totalActualPnl >= 0 ? '+' : ''}
              {formatCurrency(totalActualPnl)} Realized
            </span>
          </div>
        </div>
      </div>

      {/* All Eight White-Card Strategy Charts (2-Column Responsive Layout) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {visibleStrategies.map(({ def, plan, titleOverride, descriptionOverride }) => (
          <StrategyReferenceCard
            key={def.code}
            plan={plan}
            feed={strategyMarkets[def.code]}
            loadingFeed={loadingFeeds && !strategyMarkets[def.code]?.series?.length}
            titleOverride={titleOverride}
            descriptionOverride={descriptionOverride}
            actualAllocation={actualByCode.get(def.code) || null}
            onSelectInvest={handleDirectInvest}
          />
        ))}
      </div>
    </section>
  );
}
