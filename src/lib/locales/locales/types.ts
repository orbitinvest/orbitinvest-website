export type TranslationBundle = Record<string, string>;

export interface LocalizedPlanCopy {
  name?: string;
  subtitle?: string;
  description?: string;
  objective?: string;
  explanation?: string;
  risk_level?: string;
  duration_label?: string;
  risk_disclosure?: string;
}

export interface LocaleModule {
  strings: TranslationBundle;
  plans: Record<string, LocalizedPlanCopy>;
}
