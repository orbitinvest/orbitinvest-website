import React from 'react';
import {
  CombinedAllocationPresetRecord,
  IntelligencePayload,
  InvestmentPlan,
  InvestmentRecord,
  InvestorOwnershipHistoryRecord,
  MajorInvestorRecord,
  StrategySubscriptionRecord,
} from '../types';
import { MarketIntelligenceCentre } from './MarketIntelligenceCentre';
import { MajorInvestorsDirectory } from './MajorInvestorsDirectory';
import { StrategyCode } from '../lib/strategyBacktest';

export function MajorInvestorsShowcase({
  investors,
  ownershipHistory = [],
  spacexListingStatus: _spacexListingStatus = 'public',
  embedded = false,
  teslaPriceUsd,
  spacexPriceUsd,
}: {
  investors: MajorInvestorRecord[];
  ownershipHistory?: InvestorOwnershipHistoryRecord[];
  spacexListingStatus?: 'public' | 'private';
  embedded?: boolean;
  teslaPriceUsd?: number | null;
  spacexPriceUsd?: number | null;
}) {
  return (
    <MajorInvestorsDirectory
      investors={investors}
      ownershipHistory={ownershipHistory}
      embedded={embedded}
      teslaPriceUsd={teslaPriceUsd}
      spacexPriceUsd={spacexPriceUsd}
    />
  );
}

export function IntelligenceHub({
  intelligence,
  compact = false,
  plans = [],
  combinedPresets = [],
  customerSubscriptions = [],
  customerInvestments = [],
  onSelectStrategyForAction,
  onSelectInvest,
}: {
  intelligence: IntelligencePayload | null;
  compact?: boolean;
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
      plans={plans}
      combinedPresets={combinedPresets}
      customerSubscriptions={customerSubscriptions}
      customerInvestments={customerInvestments}
      onSelectStrategyForAction={onSelectStrategyForAction}
      onSelectInvest={onSelectInvest}
    />
  );
}
