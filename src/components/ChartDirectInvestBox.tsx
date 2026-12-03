import React, { useEffect, useState } from 'react';
import { ArrowRight, ShieldAlert } from 'lucide-react';
import { CombinedAllocationPresetRecord, InvestmentPlan } from '../types';
import { formatCurrency } from '../lib/api';
import { getLocalizedPlanCopy, useI18n } from '../lib/i18n';
import { useCms } from '../lib/cmsContext';

interface ChartDirectInvestBoxProps {
  plan: InvestmentPlan;
  onSelectInvest?: (planCode: string, amount: number) => void;
  combinedPresets?: CombinedAllocationPresetRecord[];
  compact?: boolean;
  className?: string;
}

export function ChartDirectInvestBox({
  plan,
  onSelectInvest,
  combinedPresets = [],
  compact = false,
  className = '',
}: ChartDirectInvestBoxProps) {
  const { language, t } = useI18n();
  const cms = useCms();
  const [amountInput, setAmountInput] = useState<string>(String(plan.min_amount));
  const [error, setError] = useState<string>('');
  const [selectedPresetCode, setSelectedPresetCode] = useState<string>('PRESET_50_50');
  const [customTeslaPct, setCustomTeslaPct] = useState<number>(50);

  useEffect(() => {
    setAmountInput((prev) => {
      const n = Number(prev);
      if (!Number.isFinite(n) || n < plan.min_amount || n > plan.max_amount) {
        return String(plan.min_amount);
      }
      return prev;
    });
  }, [plan.code, plan.min_amount, plan.max_amount]);

  if (!onSelectInvest) return null;

  const isCombined = plan.category_group === 'combined' || plan.code === 'CMBX';

  const basePresets: CombinedAllocationPresetRecord[] =
    combinedPresets.length > 0
      ? combinedPresets
      : [
          {
            id: 1,
            code: 'PRESET_50_50',
            name: '50 / 50 Balanced',
            tesla_bps: 5000,
            spacex_bps: 5000,
            is_custom: 0,
            fee_bps: 125,
            min_amount_cents: 50000,
            max_amount_cents: 100000000,
            description: '',
            is_active: 1,
            sort_order: 1,
          },
          {
            id: 2,
            code: 'PRESET_60_40',
            name: '60 / 40 TSLA Lead',
            tesla_bps: 6000,
            spacex_bps: 4000,
            is_custom: 0,
            fee_bps: 125,
            min_amount_cents: 50000,
            max_amount_cents: 100000000,
            description: '',
            is_active: 1,
            sort_order: 2,
          },
          {
            id: 3,
            code: 'PRESET_70_30',
            name: '70 / 30 Core EV',
            tesla_bps: 7000,
            spacex_bps: 3000,
            is_custom: 0,
            fee_bps: 125,
            min_amount_cents: 50000,
            max_amount_cents: 100000000,
            description: '',
            is_active: 1,
            sort_order: 3,
          },
          {
            id: 4,
            code: 'CUSTOM',
            name: 'Custom Split',
            tesla_bps: 5000,
            spacex_bps: 5000,
            is_custom: 1,
            fee_bps: 135,
            min_amount_cents: 100000,
            max_amount_cents: 100000000,
            description: '',
            is_active: 1,
            sort_order: 4,
          },
        ];

  const visiblePresets = isCombined
    ? cms
        .getOrderedBlocks(
          'combined_presets',
          basePresets.map((pr) => ({ ...pr, id: `preset.${pr.code}`, presetId: pr.id }))
        )
        .filter((item) => cms.isBlockVisible(item.id, true))
    : [];

  const activePreset =
    visiblePresets.find((p) => p.code === selectedPresetCode) || visiblePresets[0];
  const activeTeslaPct =
    activePreset?.is_custom === 1
      ? customTeslaPct
      : activePreset
        ? activePreset.tesla_bps / 100
        : 50;
  const activeSpacexPct = 100 - activeTeslaPct;

  const copy = getLocalizedPlanCopy(plan, language);

  const rawInvestCta = cms.getText('visitor.opportunities.invest_cta', '');
  const investCtaLabel = cms.isContentCleared('visitor.opportunities.invest_cta')
    ? ''
    : rawInvestCta.trim()
      ? rawInvestCta
      : t('investNow');

  const handleInvest = () => {
    const parsed = Number(amountInput);
    if (!Number.isFinite(parsed) || parsed < plan.min_amount || parsed > plan.max_amount) {
      setError(
        `${t('amountMinMaxError')} (${formatCurrency(plan.min_amount)} – ${formatCurrency(plan.max_amount)})`
      );
      return;
    }
    setError('');
    onSelectInvest(plan.code, parsed);
  };

  const parsedNum = Number(amountInput);
  const validPreviewAmount = Number.isFinite(parsedNum) && parsedNum > 0 ? parsedNum : plan.min_amount;
  const disclosureText = copy.risk_disclosure || plan.terms_summary || '';

  return (
    <div
      className={`rounded-xl border border-[#1E3158]/90 bg-[#081022] ${
        compact ? 'p-4 space-y-3.5' : 'p-4 sm:p-5 space-y-4'
      } ${className}`}
    >
      {/* 2x2 on mobile / 4-column metric bar matching ORBITINVEST direct investment card */}
      <div
        className={`grid ${
          compact ? 'grid-cols-2 gap-x-4 gap-y-3' : 'grid-cols-2 sm:grid-cols-4 gap-x-5 gap-y-3'
        } pb-3.5 border-b border-[#1E3158]/80`}
      >
        <div>
          <span className="text-[11px] text-slate-400 block">{t('minimumLabel')}</span>
          <span className="font-mono tabular-nums text-sm sm:text-[15px] font-bold text-white mt-0.5 block">
            {formatCurrency(plan.min_amount)}
          </span>
        </div>
        <div>
          <span className="text-[11px] text-slate-400 block">{t('maximumLabel')}</span>
          <span className="font-mono tabular-nums text-sm sm:text-[15px] font-bold text-white mt-0.5 block">
            {formatCurrency(plan.max_amount)}
          </span>
        </div>
        <div>
          <span className="text-[11px] text-slate-400 block">{t('mgmtFeeLabel')}</span>
          <span className="font-mono tabular-nums text-sm sm:text-[15px] font-bold text-amber-400 mt-0.5 block">
            {plan.fee_percent}%
          </span>
        </div>
        <div>
          <span className="text-[11px] text-slate-400 block">{t('riskProfileLabel')}</span>
          <span className="text-sm sm:text-[15px] font-semibold text-white mt-0.5 block">
            {copy.risk_level}
          </span>
        </div>
      </div>

      {/* Optional Dual-Equity Split Selector for Combined Tesla & SpaceX Live Chart */}
      {isCombined && visiblePresets.length > 0 && (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {visiblePresets.map((pr) => {
                const active = activePreset?.code === pr.code;
                return (
                  <button
                    key={pr.code}
                    type="button"
                    onClick={() => setSelectedPresetCode(pr.code)}
                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer ${
                      active
                        ? 'border-amber-400 bg-amber-400/15 text-amber-300'
                        : 'border-[#1E3158] bg-[#060D1F] text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    {pr.name}
                  </button>
                );
              })}
            </div>
            <span className="font-mono text-[11px] tabular-nums text-slate-300">
              TSLA <strong className="text-amber-300">{activeTeslaPct}%</strong> (
              {formatCurrency((validPreviewAmount * activeTeslaPct) / 100)}) · SPCX{' '}
              <strong className="text-sky-300">{activeSpacexPct}%</strong> (
              {formatCurrency((validPreviewAmount * activeSpacexPct) / 100)})
            </span>
          </div>

          {activePreset?.is_custom === 1 && (
            <div className="flex items-center gap-3 text-[11px] font-mono text-slate-300">
              <span className="shrink-0">TSLA {customTeslaPct}%</span>
              <input
                type="range"
                min={5}
                max={95}
                step={5}
                value={customTeslaPct}
                onChange={(e) => setCustomTeslaPct(Number(e.target.value))}
                className="w-full accent-amber-400 cursor-pointer"
                aria-label="Custom Tesla percentage split"
              />
              <span className="shrink-0">SPCX {100 - customTeslaPct}%</span>
            </div>
          )}
        </div>
      )}

      {/* Direct Amount Input + Gold Gradient Invest Now CTA */}
      <div
        className={
          compact
            ? 'space-y-2.5'
            : 'flex flex-col sm:flex-row sm:items-center gap-3'
        }
      >
        <div className="relative flex-1">
          <span className="absolute start-3.5 top-1/2 -translate-y-1/2 font-mono text-sm text-slate-400 select-none">
            $
          </span>
          <input
            type="number"
            min={plan.min_amount}
            max={plan.max_amount}
            step="50"
            aria-label={`Investment amount for ${copy.name}`}
            value={amountInput}
            onChange={(e) => {
              setAmountInput(e.target.value);
              setError('');
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleInvest();
              }
            }}
            className="w-full ps-8 pe-3.5 py-2.5 rounded-lg border border-[#24385E] bg-[#060D1F] font-mono tabular-nums text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-amber-400"
          />
        </div>

        {investCtaLabel.trim() && (
          <button
            type="button"
            data-cms-key="visitor.opportunities.invest_cta"
            onClick={handleInvest}
            className={`inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 hover:to-yellow-300 text-[#060D1F] text-sm font-bold whitespace-nowrap transition-all cursor-pointer ${
              compact ? 'w-full' : 'w-full sm:w-auto sm:min-w-[230px]'
            }`}
          >
            <span>
              {investCtaLabel} ({plan.code})
            </span>
            <ArrowRight className="h-4 w-4 shrink-0" />
          </button>
        )}
      </div>

      {error && (
        <p role="alert" className="text-xs text-red-400">
          {error}
        </p>
      )}

      {/* Subtle Bottom Governance / Fee / Risk Line matching reference screenshot */}
      {disclosureText && (
        <div className="flex items-start gap-2 text-[11px] text-slate-400 leading-relaxed pt-0.5">
          <ShieldAlert className="h-3.5 w-3.5 text-amber-400 shrink-0 mt-0.5" />
          <span>{disclosureText}</span>
        </div>
      )}
    </div>
  );
}
