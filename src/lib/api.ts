export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  token?: string | null;
  body?: unknown;
  isFormData?: boolean;
  headers?: Record<string, string>;
}

export async function apiRequest<T>(url: string, opts: ApiRequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { ...(opts.headers || {}) };
  if (opts.token) {
    headers['Authorization'] = `Bearer ${opts.token}`;
  }

  let fetchBody: BodyInit | undefined;
  if (opts.body !== undefined) {
    if (opts.isFormData && opts.body instanceof FormData) {
      fetchBody = opts.body;
    } else {
      headers['Content-Type'] = 'application/json';
      fetchBody = JSON.stringify(opts.body);
    }
  }

  const res = await fetch(url, {
    method: opts.method || 'GET',
    headers,
    body: fetchBody,
  });

  const text = await res.text();
  let parsed: Record<string, unknown> = {};
  if (text) {
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      parsed = { error: text };
    }
  }

  if (!res.ok) {
    const err = new Error(String(parsed.error || parsed.message || `Request failed (${res.status})`)) as Error & {
      status?: number;
      data?: Record<string, unknown>;
    };
    err.status = res.status;
    err.data = parsed;
    throw err;
  }

  return parsed as T;
}

export function formatCurrency(val: number | null | undefined): string {
  const safe = typeof val === 'number' && Number.isFinite(val) ? val : 0;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safe);
}

/**
 * Formats a verified market price (must be strictly positive and finite).
 * Never substitutes "$0.00" when live or cached market data is unavailable.
 */
export function formatMarketPrice(
  val: number | null | undefined,
  fallback = 'Unavailable'
): string {
  if (typeof val !== 'number' || !Number.isFinite(val) || val <= 0) {
    return fallback;
  }
  return formatCurrency(val);
}

export function formatMoneyWithCurrency(
  val: number | null | undefined,
  currencyCode = 'USD'
): string {
  const safe = typeof val === 'number' && Number.isFinite(val) ? val : 0;
  const code = (currencyCode || 'USD').trim().toUpperCase();
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: code,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(safe);
  } catch {
    return `${code} ${safe.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
}

export function convertWithRates(
  amount: number,
  fromCurrency: string,
  toCurrency: string,
  rates: Array<{ quote_currency: string; rate: number; is_stale?: number }>
): { convertedAmount: number; effectiveRate: number; isStale: boolean } | null {
  if (!Number.isFinite(amount) || amount < 0) return null;
  const from = fromCurrency.trim().toUpperCase();
  const to = toCurrency.trim().toUpperCase();
  if (from === to) {
    return { convertedAmount: amount, effectiveRate: 1, isStale: false };
  }
  const map = new Map(rates.map((r) => [r.quote_currency.toUpperCase(), r]));
  const fromRate = from === 'USD' ? 1 : map.get(from)?.rate;
  const toRate = to === 'USD' ? 1 : map.get(to)?.rate;
  if (!fromRate || !toRate) return null;
  const effectiveRate = toRate / fromRate;
  return {
    convertedAmount: amount * effectiveRate,
    effectiveRate,
    isStale: Boolean(map.get(from)?.is_stale || map.get(to)?.is_stale),
  };
}

export function formatDate(raw: string | null | undefined): string {
  if (!raw) return '—';
  const normalized = raw.includes('T') ? raw : `${raw.replace(' ', 'T')}Z`;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function formatDateTime(raw: string | null | undefined): string {
  if (!raw) return '—';
  const normalized = raw.includes('T') ? raw : `${raw.replace(' ', 'T')}Z`;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
