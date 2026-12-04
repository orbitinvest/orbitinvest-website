import type { LocalizedPlanCopy, TranslationBundle } from './types';

export const EN: TranslationBundle = new Proxy(
  {},
  {
    get: (_target, prop: string) =>
      typeof prop === 'string'
        ? prop.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
        : '',
  }
);

export const EN_PLANS: Record<string, LocalizedPlanCopy> = {};
