import React, { useEffect, useState } from 'react';
import {
  CombinedAllocationPresetRecord,
  IntelligencePayload,
  InvestmentPlan,
  InvestmentRecord,
  InvestorOwnershipHistoryRecord,
  MajorInvestorRecord,
  MarketIntelligenceAdminConfig,
  StrategySubscriptionRecord,
} from '../types';
import { MarketIntelligenceCentre } from './MarketIntelligenceCentre';
import { MajorInvestorsDirectory } from './MajorInvestorsDirectory';
import { StrategyCode } from '../lib/strategyBacktest';
import {
  DEFAULT_MARKET_INTELLIGENCE_CONFIG,
  subscribeMarketIntelligenceConfig,
} from '../lib/marketIntelligenceConfig';

export function MajorInvestorsShowcase({
  investors = [],
  ownershipHistory = [],
  spacexListingStatus: _spacexListingStatus = 'public',
  embedded = false,
  teslaPriceUsd,
  spacexPriceUsd,
  adminConfig: providedAdminConfig,
}: {
  investors?: MajorInvestorRecord[];
  ownershipHistory?: InvestorOwnershipHistoryRecord[];
  spacexListingStatus?: 'public' | 'private';
  embedded?: boolean;
  teslaPriceUsd?: number | null;
  spacexPriceUsd?: number | null;
  adminConfig?: MarketIntelligenceAdminConfig;
}) {
  const [liveAdminConfig, setLiveAdminConfig] = useState<MarketIntelligenceAdminConfig>(
    providedAdminConfig || DEFAULT_MARKET_INTELLIGENCE_CONFIG
  );

  useEffect(() => {
    if (providedAdminConfig) {
      setLiveAdminConfig(providedAdminConfig);
      return;
    }
    const unsub = subscribeMarketIntelligenceConfig((cfg) => {
      setLiveAdminConfig(cfg);
    });
    return () => unsub();
  }, [providedAdminConfig]);

  return (
    <MajorInvestorsDirectory
      investors={Array.isArray(investors) ? investors : []}
      ownershipHistory={Array.isArray(ownershipHistory) ? ownershipHistory : []}
      embedded={embedded}
      teslaPriceUsd={teslaPriceUsd}
      spacexPriceUsd={spacexPriceUsd}
      adminConfig={providedAdminConfig || liveAdminConfig}
    />
  );
}

export function IntelligenceHub({
  intelligence,
  compact = false,
  hideInvestorsSection = false,
  plans = [],
  combinedPresets = [],
  customerSubscriptions = [],
  customerInvestments = [],
  onSelectStrategyForAction,
  onSelectInvest,
}: {
  intelligence: IntelligencePayload | null;
  compact?: boolean;
  hideInvestorsSection?: boolean;
  plans?: InvestmentPlan[];
  combinedPresets?: CombinedAllocationPresetRecord[];
  customerSubscriptions?: StrategySubscriptionRecord[];
  customerInvestments?: InvestmentRecord[];
  onSelectStrategyForAction?: (strategyCode: StrategyCode) => void;
  onSelectInvest?: (planCode: string, amount: number) => void;
}) {
  return (
    <MarketIntelligenceCentre
      intelligence={intelligence}
      compact={compact}
      hideInvestorsSection={hideInvestorsSection}
      plans={plans}
      combinedPresets={combinedPresets}
      customerSubscriptions={customerSubscriptions}
      customerInvestments={customerInvestments}
      onSelectStrategyForAction={onSelectStrategyForAction}
      onSelectInvest={onSelectInvest}
    />
  );
}
