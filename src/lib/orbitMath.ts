import { TrustTier } from '../types';

export type CryptoNetworkCodePure = 'BTC_MAINNET' | 'TRC20' | 'ERC20' | 'BEP20';

export const OFFICIAL_USDT_CONTRACTS: Record<'TRC20' | 'ERC20' | 'BEP20', string> = {
  TRC20: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t',
  ERC20: '0xdAC17F958D2ee523a2206206994597C13D831ec7',
  BEP20: '0x55d398326f99059fF775485246999027B3197955',
};

export function dollarsToCents(dollars: number): number {
  if (!Number.isFinite(dollars)) return 0;
  return Math.round(dollars * 100);
}

export function centsToDollars(cents: number): number {
  if (!Number.isFinite(cents)) return 0;
  return Math.round(cents) / 100;
}

export function sharesMicroToNumber(sharesMicro: number): number {
  if (!Number.isFinite(sharesMicro)) return 0;
  return sharesMicro / 1_000_000;
}

export function computeSharesMicroFromCents(allocatedCents: number, priceCents: number): number {
  if (!Number.isFinite(allocatedCents) || !Number.isFinite(priceCents)) return 0;
  if (allocatedCents <= 0 || priceCents <= 0) return 0;
  return Math.floor((Math.round(allocatedCents) * 1_000_000) / Math.round(priceCents));
}

export function computeValueCentsFromShares(sharesMicro: number, priceCents: number): number {
  if (!Number.isFinite(sharesMicro) || !Number.isFinite(priceCents)) return 0;
  if (sharesMicro <= 0 || priceCents <= 0) return 0;
  return Math.round((Math.round(sharesMicro) * Math.round(priceCents)) / 1_000_000);
}

export function computeFeeCents(amountCents: number, feeBps: number): number {
  if (!Number.isFinite(amountCents) || !Number.isFinite(feeBps)) return 0;
  if (amountCents <= 0 || feeBps <= 0) return 0;
  return Math.round((amountCents * feeBps) / 10_000);
}

/**
 * Allocates an integer amount of cents across basis-point weights using largest-remainder
 * allocation so the sum of allocated cents is guaranteed to equal totalCents.
 */
export function allocateByBps(totalCents: number, weightsBps: number[]): number[] {
  const safeTotal = Math.max(0, Math.round(totalCents));
  if (weightsBps.length === 0) return [];
  const weightSum = weightsBps.reduce((s, w) => s + Math.max(0, Math.round(w)), 0);
  if (weightSum <= 0) {
    return weightsBps.map(() => 0);
  }

  const exact = weightsBps.map((w, index) => {
    const cleanW = Math.max(0, Math.round(w));
    const numerator = safeTotal * cleanW;
    const floor = Math.floor(numerator / weightSum);
    const remainder = numerator % weightSum;
    return { index, floor, remainder };
  });

  const allocated = exact.map((e) => e.floor);
  let remaining = safeTotal - allocated.reduce((s, v) => s + v, 0);

  const byRemainder = [...exact].sort((a, b) =>
    b.remainder !== a.remainder ? b.remainder - a.remainder : a.index - b.index
  );
  for (let i = 0; i < byRemainder.length && remaining > 0; i++) {
    allocated[byRemainder[i].index] += 1;
    remaining -= 1;
  }

  return allocated;
}

export function isValidAddressForNetwork(
  network: CryptoNetworkCodePure | string,
  address: string
): boolean {
  const clean = (address || '').trim();
  if (!clean) return false;
  switch (network) {
    case 'BTC_MAINNET':
      return (
        /^(bc1)[a-z0-9]{25,87}$/i.test(clean) ||
        /^[13][a-km-zA-HJ-NP-Z1-9]{25,34}$/.test(clean)
      );
    case 'TRC20':
      return /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(clean);
    case 'ERC20':
    case 'BEP20':
      return /^0x[a-fA-F0-9]{40}$/.test(clean);
    default:
      return false;
  }
}

export function validateCryptoTxHashFormat(
  network: CryptoNetworkCodePure | string,
  txHash: string
): { validFormat: boolean; reason: string | null; note: string | null } {
  const clean = (txHash || '').trim();
  if (!clean) {
    const msg = 'Transaction hash is required.';
    return { validFormat: false, reason: msg, note: msg };
  }
  switch (network) {
    case 'BTC_MAINNET': {
      const ok = /^[a-fA-F0-9]{64}$/.test(clean);
      const msg = ok
        ? 'Valid 64-character Bitcoin TXID format.'
        : 'Bitcoin TXID must be 64 hexadecimal characters.';
      return { validFormat: ok, reason: ok ? null : msg, note: msg };
    }
    case 'TRC20': {
      const ok = /^[a-fA-F0-9]{64}$/.test(clean);
      const msg = ok
        ? 'Valid 64-character TRON (TRC20) transaction hash format.'
        : 'TRC20 transaction hash must be 64 hexadecimal characters.';
      return { validFormat: ok, reason: ok ? null : msg, note: msg };
    }
    case 'ERC20':
    case 'BEP20': {
      const ok = /^0x[a-fA-F0-9]{64}$/.test(clean);
      const msg = ok
        ? `Valid ${network} 0x-prefixed 64-hex transaction hash.`
        : `${network} transaction hash must start with 0x followed by 64 hexadecimal characters.`;
      return { validFormat: ok, reason: ok ? null : msg, note: msg };
    }
    default: {
      const msg = 'Unsupported network code.';
      return { validFormat: false, reason: msg, note: msg };
    }
  }
}

export function maskBankAccount(accountNumber: string, bankName?: string): string {
  const clean = (accountNumber || '').replace(/\s+/g, '');
  const last4 = clean.slice(-4) || '****';
  const prefix = bankName?.trim() ? `${bankName.trim()} ` : '';
  return `${prefix}••••${last4}`;
}

export function maskBitcoinAddress(address: string, network = 'BTC'): string {
  const clean = (address || '').trim();
  if (clean.length <= 12) return `${network} ${clean}`;
  return `${network} ${clean.slice(0, 6)}...${clean.slice(-6)}`;
}

export interface PureWithdrawalFeeQuoteInput {
  requestedAmountCents: number;
  serviceFeePercentBps: number;
  flatFeeCents: number;
  minFeeCents: number;
  maxFeeCents: number;
  feeSettlementMode: 'deduct_from_payout' | 'separate_payment';
  allowSeparateFeePayment: boolean;
  trustServiceFeeDiscountPercent?: number;
}

export interface PureWithdrawalFeeQuoteResult {
  requestedAmountCents: number;
  serviceFeePercentBps: number;
  discountedFeeBps: number;
  percentageFeeCents: number;
  flatFeeCents: number;
  totalFeeCents: number;
  effectiveFeePercent: number;
  feeSettlementMode: 'deduct_from_payout' | 'separate_payment';
  netPayoutCents: number;
  allowSeparateFeePayment: boolean;
}

export function computeWithdrawalFeeQuotePure(
  params: PureWithdrawalFeeQuoteInput
): PureWithdrawalFeeQuoteResult {
  const requestedAmountCents = Math.max(0, Math.round(params.requestedAmountCents));
  const baseBps = Math.max(0, Math.round(params.serviceFeePercentBps));
  const discountPct = Math.min(100, Math.max(0, Number(params.trustServiceFeeDiscountPercent || 0)));
  const discountedFeeBps = Math.round(baseBps * ((100 - discountPct) / 100));

  const percentageFeeCents = computeFeeCents(requestedAmountCents, discountedFeeBps);
  const flatFeeCents = Math.max(0, Math.round(params.flatFeeCents));
  let totalFeeCents = percentageFeeCents + flatFeeCents;

  if (params.minFeeCents > 0) {
    totalFeeCents = Math.max(totalFeeCents, Math.round(params.minFeeCents));
  }
  if (params.maxFeeCents > 0) {
    totalFeeCents = Math.min(totalFeeCents, Math.round(params.maxFeeCents));
  }

  const feeSettlementMode: 'deduct_from_payout' | 'separate_payment' =
    params.feeSettlementMode === 'separate_payment' && params.allowSeparateFeePayment
      ? 'separate_payment'
      : 'deduct_from_payout';

  const netPayoutCents =
    feeSettlementMode === 'separate_payment'
      ? requestedAmountCents
      : Math.max(0, requestedAmountCents - totalFeeCents);

  const effectiveFeePercent =
    requestedAmountCents > 0 ? (totalFeeCents / requestedAmountCents) * 100 : 0;

  return {
    requestedAmountCents,
    serviceFeePercentBps: baseBps,
    discountedFeeBps,
    percentageFeeCents,
    flatFeeCents,
    totalFeeCents,
    effectiveFeePercent,
    feeSettlementMode,
    netPayoutCents,
    allowSeparateFeePayment: Boolean(params.allowSeparateFeePayment),
  };
}

export interface TierThresholdConfig {
  isEnabled: boolean;
  bronzeEnabled: boolean;
  silverEnabled: boolean;
  goldEnabled: boolean;
  bronzeThresholdCents: number;
  silverThresholdCents: number;
  goldThresholdCents: number;
}

export function determineQualifiedTierFromCents(
  qualifyingCents: number,
  cfg: TierThresholdConfig
): TrustTier {
  if (!cfg.isEnabled || !Number.isFinite(qualifyingCents) || qualifyingCents <= 0) {
    return 'NONE';
  }
  if (cfg.goldEnabled && qualifyingCents >= cfg.goldThresholdCents) {
    return 'GOLD';
  }
  if (cfg.silverEnabled && qualifyingCents >= cfg.silverThresholdCents) {
    return 'SILVER';
  }
  if (cfg.bronzeEnabled && qualifyingCents >= cfg.bronzeThresholdCents) {
    return 'BRONZE';
  }
  return 'NONE';
}

export function formatCalendarDateInTz(date: Date, timeZone = 'UTC'): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);
    const year = parts.find((p) => p.type === 'year')?.value || '1970';
    const month = parts.find((p) => p.type === 'month')?.value || '01';
    const day = parts.find((p) => p.type === 'day')?.value || '01';
    return `${year}-${month}-${day}`;
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

export function shiftCalendarDate(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split('-').map((n) => Number(n));
  const utc = new Date(Date.UTC(y || 1970, (m || 1) - 1, (d || 1) + deltaDays));
  return utc.toISOString().slice(0, 10);
}

export function getSecondsUntilNextCalendarDay(now: Date, timeZone = 'UTC'): number {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).formatToParts(now);
    const hour = Number(parts.find((p) => p.type === 'hour')?.value || 0) % 24;
    const minute = Number(parts.find((p) => p.type === 'minute')?.value || 0);
    const second = Number(parts.find((p) => p.type === 'second')?.value || 0);
    const elapsedSeconds = hour * 3600 + minute * 60 + second;
    return Math.max(1, 86_400 - elapsedSeconds);
  } catch {
    const elapsedSeconds =
      now.getUTCHours() * 3600 + now.getUTCMinutes() * 60 + now.getUTCSeconds();
    return Math.max(1, 86_400 - elapsedSeconds);
  }
}
