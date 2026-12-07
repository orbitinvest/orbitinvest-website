export type LanguageCode =
  | 'en'
  | 'es'
  | 'fr'
  | 'de'
  | 'pt'
  | 'ru'
  | 'it'
  | 'nl'
  | 'pl'
  | 'uk'
  | 'zh-CN'
  | 'hi'
  | 'bn'
  | 'ur'
  | 'ja'
  | 'id'
  | 'vi'
  | 'ko'
  | 'th'
  | 'tr'
  | 'ar'
  | 'fa'
  | 'he'
  | 'sw'
  | 'am'
  | 'ta'
  | 'ms';

export type VerificationStatus =
  | 'verified'
  | 'reported'
  | 'historical'
  | 'estimate'
  | 'not_disclosed';

export interface PlatformSettings {
  company_name: string;
  tagline: string;
  logo_filename: string | null;
  hero_title: string;
  hero_subtitle: string;
  about_title: string;
  about_body: string;
  support_email: string;
  support_phone: string;
  support_hours: string;
  office_address: string;
}

export interface InvestmentPlan {
  id: number;
  code: string;
  name: string;
  subtitle: string;
  category_group: 'tesla' | 'spacex' | 'combined' | 'strategy';
  sort_order: number;
  description: string;
  objective: string;
  explanation: string;
  min_amount: number;
  max_amount: number;
  duration_days: number;
  duration_label: string;
  fee_percent: number;
  risk_level: string;
  risk_disclosure: string;
  terms_summary: string;
  is_active: number;
}

export interface PaymentMethod {
  id: 'bank_transfer' | 'bitcoin';
  name: string;
  is_enabled: number;
  method_type?: 'bank_transfer' | 'bitcoin';
  bank_name?: string | null;
  account_holder?: string | null;
  account_number?: string | null;
  wallet_address?: string | null;
  wallet_network?: string | null;
  confirmations_required?: number | null;
  min_amount_cents?: number | null;
  max_amount_cents?: number | null;
  processing_time_label?: string | null;
  supports_deposit?: number;
  supports_withdrawal?: number;
  account_currency?: string | null;
  instructions: string;
}

export interface DepositRules {
  id: number;
  min_deposit_cents: number;
  max_deposit_cents: number;
  daily_limit_cents?: number | null;
  monthly_limit_cents?: number | null;
  request_expiry_minutes?: number;
  require_receipt_upload: number;
  require_tx_reference: number;
  btc_confirmations_required: number;
  bank_processing_note: string;
  btc_processing_note: string;
  usdt_processing_note?: string;
  verification_mode?: string;
  suspicious_threshold_cents?: number | null;
  require_additional_info_above_cents?: number | null;
  allowed_currencies_json?: string;
  auto_credit_enabled: number;
  updated_by?: string;
  updated_at?: string;
}

export interface CustomerUser {
  id: number;
  fullName: string;
  email: string;
  phone: string;
  emailVerified: boolean;
  status: 'active' | 'suspended';
  preferredLanguage: LanguageCode;
  withdrawalAccessApproved?: boolean;
  withdrawalApprovedAt?: string | null;
  withdrawalApprovedBy?: string | null;
  withdrawalAccessUpdatedAt?: string | null;
  withdrawalAccessUpdatedBy?: string | null;
  withdrawalAccessNote?: string | null;
  createdAt: string;
}

export interface CustomerMetrics {
  totalDeposited: number;
  totalInvested: number;
  currentBalance: number;
  accruedProfit: number;
  totalWithdrawals: number;
  pendingDeposits: number;
  pendingWithdrawals: number;
  completedTransactionsCount: number;
  availableCash?: number;
  reservedCash?: number;
  withdrawableCash?: number;
  holdingsCostBasis?: number;
  totalFees?: number;
}

export type DepositLifecycleStatus =
  | 'INITIATED'
  | 'AWAITING_PAYMENT'
  | 'PAYMENT_SUBMITTED'
  | 'PENDING_VERIFICATION'
  | 'PENDING_BLOCKCHAIN_CONFIRMATION'
  | 'UNDER_REVIEW'
  | 'ADDITIONAL_INFO_REQUIRED'
  | 'VERIFIED'
  | 'APPROVED'
  | 'CREDITED'
  | 'REJECTED'
  | 'EXPIRED'
  | 'FAILED'
  | 'REVERSED';

export interface DepositStatusHistoryRow {
  id: number;
  deposit_id: number;
  deposit_reference: string;
  previous_status: string | null;
  new_status: DepositLifecycleStatus | string;
  actor: string;
  actor_role: string;
  comment: string | null;
  metadata_json: string;
  created_at: string;
}

export interface DepositRecord {
  id: number;
  deposit_reference?: string;
  user_id: number;
  plan_code: string;
  amount: number;
  amount_cents?: number;
  fee_cents?: number;
  currency?: string;
  asset_symbol?: 'USD' | 'BTC' | 'USDT' | string;
  payment_method: 'bank_transfer' | 'bitcoin' | 'usdt' | string;
  network_code?: 'BTC_MAINNET' | 'TRC20' | 'ERC20' | 'BEP20' | string | null;
  network_display_name?: string | null;
  expected_crypto_amount?: number | null;
  bank_account_id?: number | null;
  crypto_network_id?: string | null;
  receiving_target_snapshot?: string | null;
  receiving_target_snapshot_parsed?: Record<string, unknown> | null;
  sender_wallet_address?: string | null;
  token_contract_address?: string | null;
  token_contract_verified?: number;
  confirmations_observed?: number;
  confirmations_required?: number;
  transaction_ref: string;
  receipt_filename?: string;
  receipt_original_name: string;
  receipt_mime?: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'REVERSED' | string;
  lifecycle_status?: DepositLifecycleStatus;
  rejection_reason: string | null;
  additional_info_request?: string | null;
  customer_response_note?: string | null;
  flagged_suspicious?: number;
  suspicious_reason?: string | null;
  verification_mode?: string;
  verified_by?: string | null;
  verified_at?: string | null;
  credited_at?: string | null;
  reversed_at?: string | null;
  reversal_reason?: string | null;
  reversal_reference?: string | null;
  expires_at?: string | null;
  created_at: string;
  reviewed_at: string | null;
  updated_at?: string | null;
  customer_name?: string;
  customer_email?: string;
  customer_phone?: string;
  tx_hash_format_valid?: boolean;
  tx_hash_format_note?: string | null;
  statusHistory?: DepositStatusHistoryRow[];
}

export interface InvestmentRecord {
  id: number;
  user_id: number;
  plan_code: string;
  plan_name?: string;
  category_group?: 'tesla' | 'spacex' | 'combined' | 'strategy';
  principal_amount: number;
  accrued_profit: number;
  status: 'active' | 'matured' | 'closed';
  reconciliation_status?: 'reconciled' | 'pending_custody' | 'closed';
  started_at: string;
  maturity_at: string | null;
  customer_name?: string;
}

export interface TransactionRecord {
  id: number;
  user_id: number;
  type: 'deposit' | 'investment' | 'profit' | 'loss' | 'withdrawal';
  plan_code: string | null;
  amount: number;
  direction: 'credit' | 'debit';
  status: 'pending' | 'completed' | 'rejected';
  reference: string;
  description: string;
  created_at: string;
  customer_name?: string;
}

export type NotificationCategory =
  | 'financial'
  | 'security'
  | 'rewards'
  | 'investments'
  | 'support'
  | 'account'
  | 'announcement';

export type NotificationEventType =
  | 'account_registered'
  | 'email_verified'
  | 'deposit_submitted'
  | 'deposit_approved'
  | 'deposit_rejected'
  | 'balance_credited'
  | 'withdrawal_requested'
  | 'withdrawal_access_approved'
  | 'withdrawal_access_revoked'
  | 'withdrawal_approved'
  | 'withdrawal_completed'
  | 'withdrawal_rejected'
  | 'investment_created'
  | 'investment_approved'
  | 'investment_completed'
  | 'investment_rejected'
  | 'reward_claimed'
  | 'reward_credited'
  | 'reward_declined'
  | 'membership_payment_submitted'
  | 'membership_upgraded'
  | 'membership_rejected'
  | 'account_adjustment'
  | 'account_status_changed'
  | 'security_alert'
  | 'password_reset'
  | 'platform_announcement'
  | 'support_ticket_created'
  | 'support_reply';

export type NotificationActionTab =
  | 'overview'
  | 'deposit'
  | 'withdrawals'
  | 'investments'
  | 'transactions'
  | 'trust_premium'
  | 'support';

export type NotificationDeliveryStatus =
  | 'delivered'
  | 'failed'
  | 'not_configured'
  | 'skipped'
  | 'pending';

export type NotificationTargetTier = 'ALL' | 'REGULAR' | 'BRONZE' | 'SILVER' | 'GOLD';

export interface NotificationRecord {
  id: number;
  docId?: string;
  sourceCollection?: 'notifications' | 'trustPremiumNotifications';
  user_id: number | null;
  user_uid?: string | null;
  is_broadcast?: boolean;
  title: string;
  message: string;
  original_title?: string | null;
  original_message?: string | null;
  target_language?: LanguageCode | null;
  translation_status?: string | null;
  severity: 'info' | 'success' | 'warning' | 'error';
  is_read: number;
  created_at: string;
  read_at?: string | null;
  event_id?: string | null;
  event_type?: NotificationEventType | null;
  category?: NotificationCategory | null;
  target_tier?: NotificationTargetTier | null;
  action_tab?: NotificationActionTab | null;
  related_entity_type?: string | null;
  related_entity_id?: string | null;
  transaction_reference?: string | null;
  amount_cents?: number | null;
  currency?: string | null;
  in_app_status?: NotificationDeliveryStatus | null;
  email_status?: NotificationDeliveryStatus | null;
  push_status?: NotificationDeliveryStatus | null;
}

export interface NotificationTemplateRecord {
  id: string;
  eventType: NotificationEventType;
  label: string;
  category: NotificationCategory;
  severity: 'info' | 'success' | 'warning' | 'error';
  titleTemplate: string;
  messageTemplate: string;
  actionTab: NotificationActionTab;
  inAppEnabled: boolean;
  emailEnabled: boolean;
  pushEnabled: boolean;
  isEnabled: boolean;
  updatedBy?: string | null;
  updatedAt?: string | null;
}

export interface NotificationSettingsRecord {
  id: string;
  inAppEnabled: boolean;
  emailEnabled: boolean;
  pushEnabled: boolean;
  maxEmailRetries: number;
  financialEnabled: boolean;
  securityEnabled: boolean;
  rewardsEnabled: boolean;
  investmentsEnabled: boolean;
  supportEnabled: boolean;
  accountEnabled: boolean;
  announcementsEnabled: boolean;
  updatedBy?: string | null;
  updatedAt?: string | null;
}

export interface CustomerNotificationPreferences {
  userId: string;
  inAppEnabled: boolean;
  emailEnabled: boolean;
  pushEnabled: boolean;
  financialAlerts: boolean;
  securityAlerts: boolean;
  rewardAlerts: boolean;
  marketingAnnouncements: boolean;
  updatedAt?: string | null;
}

export interface NotificationDeliveryLogRecord {
  id: string;
  notificationId: string;
  eventId?: string | null;
  userId?: string | null;
  recipientEmail?: string | null;
  eventType: string;
  category: NotificationCategory;
  channel: 'in_app' | 'email' | 'push';
  provider: 'firestore' | 'resend' | 'smtp' | 'web_push' | 'none';
  status: NotificationDeliveryStatus;
  attempts: number;
  errorReason?: string | null;
  titleSnapshot?: string | null;
  messageSnapshot?: string | null;
  language?: LanguageCode | null;
  createdAt: string;
  updatedAt?: string | null;
}

export interface CustomerSupportTicketRecord {
  docId: string;
  subject: string;
  message: string;
  customerLanguage?: LanguageCode | null;
  status: 'open' | 'in_progress' | 'resolved';
  adminReply: string | null;
  adminReplyOriginal?: string | null;
  adminReplyLanguage?: LanguageCode | null;
  translationStatus?: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

export interface CompanyProfileRecord {
  id: 'tesla' | 'spacex';
  name: string;
  listing_status: 'public' | 'private';
  ticker_or_status: string;
  ipo_symbol?: string | null;
  ipo_exchange?: string | null;
  cik: string | null;
  headquarters: string;
  founded_year: string;
  leadership: string;
  summary: string;
  operations_overview: string;
  disclosure_note: string;
  publication_status: 'published' | 'draft';
  updated_at: string;
}

export interface CompanyDevelopmentRecord {
  id: number;
  company_id: 'tesla' | 'spacex';
  title: string;
  category: string;
  event_date: string;
  summary: string;
  source_name: string;
  source_url: string;
  verification_status: VerificationStatus;
  publication_status: 'published' | 'draft';
}

export interface CompanyAnnouncementRecord {
  id: number;
  company_id: 'tesla' | 'spacex';
  title: string;
  category?: string;
  announcement_date: string;
  summary: string;
  source_name: string;
  source_url: string;
  verification_status: VerificationStatus;
  publication_status: 'published' | 'draft';
  is_official_communication?: number;
  fetched_at?: string | null;
}

export interface CompanyFinancialRecord {
  id: number;
  company_id: 'tesla' | 'spacex';
  metric_label: string;
  metric_value: string;
  period_label: string;
  reporting_period?: string | null;
  filing_date?: string | null;
  form_type?: string | null;
  notes: string;
  source_name: string;
  source_url: string;
  verification_status: VerificationStatus;
  publication_status: 'published' | 'draft';
  fetched_at?: string | null;
}

export type InvestorCategory =
  | 'institutional_asset_manager'
  | 'individual_insider'
  | 'disclosed_major_shareholder'
  | 'venture_capital'
  | 'private_institutional'
  | 'other_publicly_identified'
  | 'undisclosed';

export interface MajorInvestorRecord {
  id: number;
  company_id: 'tesla' | 'spacex';
  investor_name: string;
  investor_type: string;
  investor_category?: InvestorCategory;
  filing_form?: string;
  ownership_percent: string;
  shares_held?: number | null;
  market_value_usd?: number | null;
  shareholding_or_value: string;
  reporting_date: string;
  source_name: string;
  source_url: string;
  verification_status: VerificationStatus;
  publication_status: 'published' | 'draft';
  sort_order: number;
  is_manual_override?: number;
  is_complete_position?: number;
  disclosure_tier?: 'confirmed' | 'historical' | 'indirect' | 'unverified';
  last_verified_at?: string | null;
  fetched_at?: string | null;
}

export type SpaceXClassificationCode = 'A' | 'B' | 'C' | 'D' | 'E';

export interface SpaceXValuationRecord {
  id: number;
  company_id: 'spacex';
  classification_code: SpaceXClassificationCode;
  classification_label: string;
  title: string;
  valuation_usd: number | null;
  share_price_usd: number | null;
  valuation_display: string;
  share_price_display: string;
  valuation_date: string;
  round_name: string;
  notes: string;
  source_name: string;
  source_url: string;
  verification_status: VerificationStatus;
  publication_status: 'published' | 'draft';
  is_manual_override: number;
  currency?: string;
  is_official_disclosure?: number;
  fetched_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface ResearchReportRecord {
  id: number;
  company_id: 'tesla' | 'spacex';
  title: string;
  report_type: string;
  publication_date: string;
  summary: string;
  source_name: string;
  source_url: string;
  verification_status: VerificationStatus;
  publication_status: 'published' | 'draft';
  is_manual_override: number;
  created_at: string;
}

export interface DataProviderStatus {
  id: string;
  name: string;
  category: string;
  status: 'active' | 'degraded' | 'rate_limited' | 'unconfigured';
  rate_limit_per_min: number;
  requests_window_count: number;
  last_success_at: string | null;
  last_error_at: string | null;
  last_error_message: string | null;
  config_present: number;
}

export interface SyncLogRecord {
  id: number;
  job_name: string;
  provider_id: string;
  company_id: string | null;
  status: 'success' | 'failed' | 'skipped_rate_limit' | 'unconfigured';
  records_processed: number;
  records_inserted: number;
  records_updated: number;
  duplicates_skipped: number;
  records_rejected?: number;
  records_failed?: number;
  duration_ms: number;
  http_status: number | null;
  error_message: string | null;
  started_at: string;
  completed_at: string;
}

export interface CurrencyRateRecord {
  id: number;
  base_currency: string;
  quote_currency: string;
  rate: number;
  provider_id: string;
  provider_timestamp: string | null;
  fetched_at: string;
  is_stale: number;
  stale_reason: string | null;
}

export interface CurrencyHistoryRecord {
  base_currency: string;
  quote_currency: string;
  rate_date: string;
  rate: number;
  provider_id: string;
}

export interface DataQualityWarningRecord {
  id: number;
  severity: 'info' | 'warning' | 'error';
  category: string;
  company_id: string | null;
  message: string;
  source_table: string | null;
  is_resolved: number;
  first_detected_at: string;
  last_detected_at: string;
  resolved_at: string | null;
}

export interface DatabaseHealthReport {
  engine: string;
  persistenceMode: 'firebase_firestore';
  cloudSqlEnabled: boolean;
  journalMode: string;
  dbPath: string;
  dbSizeBytes: number;
  walSizeBytes: number;
  shmSizeBytes: number;
  integrity: string;
  tableCount: number;
  migrationVersion: number;
  lastBackupAt: string | null;
  backupCount: number;
}

export interface IntelligenceCorrectionRecord {
  id: number;
  table_name: string;
  record_id: string;
  field_name: string;
  previous_value: string | null;
  new_value: string | null;
  reason: string;
  admin_actor: string;
  created_at: string;
}

export interface DatabaseBackupRecord {
  filename: string;
  sizeBytes: number;
  createdAt: string;
}

export type MarketTimeframe = '1D' | '1W' | '1M' | '3M' | '6M' | '1Y' | 'ALL';

export interface MarketQuoteBlock {
  configured: boolean;
  provider: string;
  symbol: string;
  exchange?: string;
  currency?: string;
  price: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
  previousClose: number | null;
  change: number | null;
  percentChange: number | null;
  volume: number | null;
  marketCap?: number | null;
  sharesOutstanding?: number | null;
  fiftyTwoWeekHigh?: number | null;
  fiftyTwoWeekLow?: number | null;
  ipoPrice?: number | null;
  ipoDate?: string | null;
  marketStatus: string;
  isMarketOpen?: boolean;
  isStale?: boolean;
  staleReason?: string | null;
  fetchedAt: string | null;
  providerTimestamp?: string | null;
  sourceAttribution?: string;
  dataMode?: 'live' | 'delayed' | 'reference_post_ipo' | 'historical' | 'unconfigured';
  dataDelayLabel?: string;
  note: string;
}

export interface MarketSeriesPoint {
  datetime: string;
  close: number;
  high: number;
  low: number;
  open: number;
  volume: number;
  isEstimatedOrPreIpo?: boolean;
}

export interface MarketRangeSeriesPayload {
  symbol: 'TSLA' | 'SPCX';
  exchange: string;
  range: MarketTimeframe;
  interval: string;
  provider: string;
  dataMode: 'live' | 'delayed' | 'reference_post_ipo' | 'historical' | 'unconfigured';
  dataLabel: string;
  fetchedAt: string;
  isStale: boolean;
  note: string;
  quote: MarketQuoteBlock;
  series: MarketSeriesPoint[];
}

export interface MarketFeedStatusReport {
  twelveDataConfigured: boolean;
  supportedSymbols: string[];
  supportedTimeframes: MarketTimeframe[];
  provider: {
    id: string;
    name: string;
    category: string;
    status: string;
    rate_limit_per_min: number;
    requests_window_count: number;
    last_success_at: string | null;
    last_error_at: string | null;
    last_error_message: string | null;
    config_present: number;
  };
  tesla: {
    symbol: string;
    exchange: string;
    price: number | null;
    dataMode: string;
    fetchedAt: string | null;
    seriesPoints: number;
    isStale: boolean;
  };
  spacex: {
    symbol: string;
    exchange: string;
    price: number | null;
    ipoDate: string | null;
    ipoPrice: number | null;
    dataMode: string;
    fetchedAt: string | null;
    seriesPoints: number;
    isStale: boolean;
  };
  checkedAt: string;
}

export interface MarketIntelligenceAdminConfig {
  desktopChartHeight: number;
  defaultRange: MarketTimeframe;
  defaultChartType: 'line' | 'candlestick';
  showVolume: boolean;
  showSma20: boolean;
  showTeslaChart: boolean;
  showSpacexChart: boolean;
  showCombinedChart: boolean;
  showInvestorsSection: boolean;
  showStrategiesSection: boolean;
  showSecFilingsSection: boolean;
  autoRefreshSeconds: number;
  defaultSimulationCapital: number;
  featuredInvestorKeys: string[];
  investorMediaOverrides: Record<string, { imageUrl?: string; bio?: string; featured?: boolean; order?: number }>;
  strategyOverrides: Record<string, { title?: string; description?: string; defaultCapital?: number; enabled?: boolean }>;
  updatedAt?: string;
  updatedBy?: string;
}

export interface IntelligencePayload {
  profiles: CompanyProfileRecord[];
  developments: CompanyDevelopmentRecord[];
  announcements: CompanyAnnouncementRecord[];
  financials: CompanyFinancialRecord[];
  majorInvestors: MajorInvestorRecord[];
  spacexValuations: SpaceXValuationRecord[];
  researchReports: ResearchReportRecord[];
  providers: DataProviderStatus[];
  teslaMarket: {
    quote: MarketQuoteBlock;
    series: MarketSeriesPoint[];
  };
  spacexMarket?: {
    quote: MarketQuoteBlock;
    series: MarketSeriesPoint[];
  } | null;
  teslaSecFilings: {
    provider: string;
    cik: string;
    entityName: string;
    fetchedAt: string | null;
    error: string | null;
    filings: Array<{
      accessionNumber: string;
      form: string;
      filingDate: string;
      reportDate: string;
      description: string;
      url: string;
      sourceName?: string;
    }>;
  };
  spacexSecFilings?: {
    provider: string;
    cik: string;
    entityName: string;
    fetchedAt: string | null;
    error: string | null;
    filings: Array<{
      accessionNumber: string;
      form: string;
      filingDate: string;
      reportDate: string;
      description: string;
      url: string;
      sourceName?: string;
    }>;
  };
  currencyRates?: CurrencyRateRecord[];
  currencyRateHistory?: CurrencyHistoryRecord[];
  dataQualityWarnings?: DataQualityWarningRecord[];
  databaseHealth?: DatabaseHealthReport;
  ipoInfo?: CompanyIpoInfoRecord[];
  shareInfo?: CompanyShareInfoRecord[];
  financialStatements?: FinancialStatementLineRecord[];
  companyReports?: CompanyReportRecord[];
  marketCapHistory?: MarketCapHistoryRecord[];
  investorOwnershipHistory?: InvestorOwnershipHistoryRecord[];
  combinedPresets?: CombinedAllocationPresetRecord[];
  strategyProfiles?: StrategyProfileRecord[];
  strategyMarkets?: Record<string, StrategyMarketFeedRecord>;
  syncedAt?: string;
}

export interface StrategyMarketPoint {
  date: string;
  close: number;
}

export interface StrategyMarketFeedRecord {
  strategyCode: string;
  symbol: string;
  exchange: string;
  benchmarkName: string;
  rationale: string;
  visualStyle: 'ink' | 'gold';
  currency: string;
  price: number | null;
  previousClose: number | null;
  change: number | null;
  percentChange: number | null;
  provider: string;
  status: 'live' | 'syncing' | 'unavailable';
  fetchedAt: string | null;
  error?: string;
  series: StrategyMarketPoint[];
}

export interface CompanyIpoInfoRecord {
  id: number;
  company_id: 'tesla' | 'spacex';
  symbol: string;
  exchange: string;
  ipo_date: string;
  ipo_price_cents: number;
  ipo_price_display: string;
  shares_offered: number;
  gross_proceeds_usd: number | null;
  underwriters: string;
  filing_url: string;
  notes: string;
  source_name: string;
  verification_status: VerificationStatus;
  updated_at: string;
}

export interface CompanyShareInfoRecord {
  id: number;
  company_id: 'tesla' | 'spacex';
  symbol: string;
  exchange: string;
  share_class: string;
  cusip_or_isin: string;
  voting_rights: string;
  shares_outstanding: number | null;
  float_shares: number | null;
  authorized_shares: number | null;
  par_value_display: string;
  split_history_json: string;
  dividend_policy: string;
  source_name: string;
  source_url: string;
  verification_status: VerificationStatus;
  updated_at: string;
}

export interface FinancialStatementLineRecord {
  id: number;
  company_id: 'tesla' | 'spacex';
  statement_type: 'income' | 'balance_sheet' | 'cash_flow';
  fiscal_period: string;
  fiscal_year: number;
  form_type: string;
  period_end_date: string;
  filing_date: string;
  line_code: string;
  line_label: string;
  amount_usd: number;
  unit: string;
  xbrl_tag: string;
  source_name: string;
  source_url: string;
  verification_status: VerificationStatus;
}

export interface CompanyReportRecord {
  id: number;
  company_id: 'tesla' | 'spacex';
  report_period_type: 'quarterly' | 'annual' | 'current_event' | 'registration';
  form_type: string;
  fiscal_year: number | null;
  fiscal_quarter: string | null;
  filing_date: string;
  report_date: string;
  accession_number: string;
  title: string;
  summary: string;
  document_url: string;
  source_name: string;
  verification_status: VerificationStatus;
}

export interface MarketCapHistoryRecord {
  id: number;
  company_id: 'tesla' | 'spacex';
  symbol: string;
  record_date: string;
  share_price_usd: number;
  shares_outstanding: number;
  market_cap_usd: number;
  source_provider: string;
  verification_status: VerificationStatus;
}

export interface InvestorOwnershipHistoryRecord {
  id: number;
  investor_id: number | null;
  company_id: 'tesla' | 'spacex';
  investor_name: string;
  reporting_date: string;
  filing_form: string;
  accession_number: string;
  shares_held: number | null;
  shares_delta: number | null;
  ownership_percent: string;
  disclosure_tier: 'confirmed' | 'historical' | 'indirect' | 'unverified';
  source_url: string;
}

export interface CombinedAllocationPresetRecord {
  id: number;
  code: string;
  name: string;
  tesla_bps: number;
  spacex_bps: number;
  is_custom: number;
  fee_bps: number;
  min_amount_cents: number;
  max_amount_cents: number;
  description: string;
  is_active: number;
  sort_order: number;
}

export interface StrategyProfileRecord {
  id: number;
  plan_code: string;
  strategy_number: number;
  strategy_type: string;
  objective_summary: string;
  rebalance_cadence: string;
  benchmark_note: string;
  allocation_rules_json: string;
  plan_name?: string;
  subtitle?: string;
  min_amount?: number;
  max_amount?: number;
  duration_days?: number;
  duration_label?: string;
  fee_percent?: number;
  risk_level?: string;
  is_active?: number;
}

export interface CustomerHoldingRecord {
  id: number;
  user_id: number;
  company_id: 'tesla' | 'spacex' | null;
  symbol: string | null;
  portfolio_type: 'tesla' | 'spacex' | 'combined' | 'strategy';
  plan_code: string;
  plan_name?: string | null;
  combined_portfolio_id: number | null;
  strategy_subscription_id: number | null;
  shares_micro: number;
  shares: number;
  avg_cost_usd: number | null;
  cost_basis_usd: number;
  cost_basis_cents?: number;
  realized_pnl_usd: number;
  current_price_usd: number | null;
  market_value_usd: number | null;
  unrealized_pnl_usd: number | null;
  quote_status: 'live' | 'stale' | 'unconfigured';
  reconciliation_status: 'reconciled' | 'pending_custody' | 'closed';
  custody_ref: string | null;
  created_at: string;
  updated_at: string;
  customer_name?: string;
  customer_email?: string;
}

export interface CombinedPortfolioRecord {
  id: number;
  user_id: number;
  plan_code: string;
  preset_code: string;
  preset_name?: string | null;
  portfolio_name: string;
  tesla_bps: number;
  spacex_bps: number;
  tesla_percent: number;
  spacex_percent: number;
  total_invested_usd: number;
  fee_usd: number;
  net_allocated_usd: number;
  tesla_allocated_usd: number;
  spacex_allocated_usd: number;
  tesla_shares: number;
  spacex_shares: number;
  tesla_avg_price_usd: number | null;
  spacex_avg_price_usd: number | null;
  verified_market_value_usd: number | null;
  realized_pnl_usd: number;
  unrealized_pnl_usd: number | null;
  reconciliation_status: string;
  status: string;
  created_at: string;
  customer_name?: string;
  customer_email?: string;
}

export interface StrategySubscriptionRecord {
  id: number;
  user_id: number;
  plan_code: string;
  strategy_name: string;
  strategy_type?: string;
  rebalance_cadence?: string;
  benchmark_note?: string;
  risk_level?: string;
  allocated_usd: number;
  fee_usd: number;
  net_allocated_usd: number;
  tesla_percent: number;
  spacex_percent: number;
  cash_reserve_percent: number;
  cadence: string;
  realized_pnl_usd: number;
  reconciliation_status: string;
  status: string;
  created_at: string;
  customer_name?: string;
  customer_email?: string;
}

export interface InvestmentTransactionRecord {
  id: number;
  user_id: number;
  holding_id: number | null;
  combined_portfolio_id: number | null;
  strategy_subscription_id: number | null;
  company_id: string | null;
  symbol: string | null;
  plan_code: string | null;
  tx_type: string;
  direction: string;
  gross_amount_usd: number;
  fee_usd: number;
  net_amount_usd: number;
  shares_delta: number;
  execution_price_usd: number | null;
  reconciliation_status: string;
  external_payment_ref: string | null;
  brokerage_custody_ref: string | null;
  idempotency_key: string | null;
  description: string;
  created_at: string;
}

export interface CustomerPortfolioDetail {
  cashAccount: {
    available_usd: number;
    reserved_usd: number;
    total_deposited_usd: number;
    total_withdrawn_usd: number;
    total_fees_usd: number;
    realized_pnl_usd: number;
  };
  holdings: CustomerHoldingRecord[];
  combinedPortfolios: CombinedPortfolioRecord[];
  strategySubscriptions: StrategySubscriptionRecord[];
  investmentTransactions: InvestmentTransactionRecord[];
  quotesStatus: {
    tesla: { symbol: string; priceCents: number | null; fetchedAt: string | null; isStale: boolean; status: string };
    spacex: { symbol: string; priceCents: number | null; fetchedAt: string | null; isStale: boolean; status: string };
  };
}

export type TrustTier = 'NONE' | 'BRONZE' | 'SILVER' | 'GOLD';
export type TrustStatus =
  | 'not_qualified'
  | 'active'
  | 'grace_period'
  | 'expired'
  | 'suspended'
  | 'manual_override';

export type EligibleSourceKey =
  | 'verified_deposits'
  | 'active_reconciled_holdings'
  | 'combined_portfolios'
  | 'strategy_subscriptions'
  | 'available_cash';

export interface TrustPremiumConfigClient {
  isEnabled: boolean;
  bronzeEnabled: boolean;
  silverEnabled: boolean;
  goldEnabled: boolean;
  bronzeThresholdUsd: number;
  silverThresholdUsd: number;
  goldThresholdUsd: number;
  qualificationCurrency: string;
  eligibleSources: EligibleSourceKey[];
  maintainBalanceRequired: boolean;
  minHoldingDays: number;
  membershipValidityDays: number;
  renewalRequired: boolean;
  gracePeriodDays: number;
  bronzeRequirementNote?: string;
  silverRequirementNote?: string;
  goldRequirementNote?: string;
  checkinEnabled: boolean;
  checkinCashRewardEnabled: boolean;
  checkinCashRewardCents: number;
  checkinStreakBonusCashCents: number;
  checkinDailyXp: number;
  checkinStreakBonusEnabled: boolean;
  checkinStreakBonusEveryDays: number;
  checkinStreakBonusXp: number;
  checkinTimezone: string;
  xpEnabled: boolean;
  xpDailyCap: number;
  xpExpiryDays: number;
  xpRedemptionEnabled: boolean;
  referralXpReward: number;
  referralRequiresVerifiedDeposit: boolean;
}

export type RewardCreditStatus =
  | 'pending_authorization'
  | 'credited'
  | 'zero_reward'
  | 'no_prize'
  | 'declined';

export interface MembershipPaymentRecord {
  id: string;
  userId: string;
  customerEmail: string;
  requestedTier: 'BRONZE' | 'SILVER' | 'GOLD';
  amountCents: number;
  currency: string;
  paymentMethod: 'bank_transfer' | 'bitcoin' | 'usdt' | 'account_balance';
  paymentReference: string;
  customerNote: string | null;
  status: 'pending' | 'approved' | 'rejected';
  adminNote: string | null;
  approvedBy: string | null;
  createdAt: string;
  reviewedAt: string | null;
}

export interface DailyShakePrizeConfig {
  id: string;
  label: string;
  cashAmountCents: number;
  probabilityWeight: number;
  dailyWinCap: number;
  isEnabled: boolean;
}

export interface DailyShakeConfigClient {
  isEnabled: boolean;
  dailyParticipationLimitPerUser: number;
  dailyRewardBudgetCents: number;
  timezone: string;
  prizes: DailyShakePrizeConfig[];
  updatedAt: string;
}

export interface DailyShakeEntryRecord {
  id: string;
  userId: string;
  shakeDate: string;
  attemptNumber: number;
  prizeId: string;
  prizeLabel: string;
  cashAmountCents: number;
  creditStatus: RewardCreditStatus;
  createdAt: string;
}

export interface DailyShakeSummary {
  config: DailyShakeConfigClient;
  todayDate: string;
  shakesUsedToday: number;
  shakesRemainingToday: number;
  totalCashWonCents: number;
  pendingCashCents: number;
  creditedCashCents: number;
  nextResetInSeconds: number;
  history: DailyShakeEntryRecord[];
}

export type CustomerRewardTier = 'REGULAR' | 'BRONZE' | 'SILVER' | 'GOLD';

export type CustomerRewardType = 'fixed_cash' | 'percentage_bonus' | 'points_xp';

export type CustomerRewardFrequency = 'daily' | 'weekly' | 'monthly' | 'per_qualifying_event';

export interface CustomerRewardsConfigClient {
  id: string;
  isEnabled: boolean;
  rewardType: CustomerRewardType;
  rewardFrequency: CustomerRewardFrequency;
  currency: string;
  timezone: string;
  regularRewardValue: number;
  bronzeRewardValue: number;
  silverRewardValue: number;
  goldRewardValue: number;
  regularLabel: string;
  bronzeLabel: string;
  silverLabel: string;
  goldLabel: string;
  updatedBy: string;
  updatedAt: string;
}

export interface TierRewardClaimRecord {
  id: string;
  userId: string;
  customerEmail?: string;
  customerTier: CustomerRewardTier;
  rewardType: CustomerRewardType;
  rewardFrequency: CustomerRewardFrequency;
  configuredValue: number;
  cashAmountCents: number;
  xpAwarded: number;
  periodKey: string;
  transactionReference: string;
  rewardTxId?: string | null;
  creditStatus: RewardCreditStatus;
  description: string;
  createdAt: string;
  creditedAt?: string | null;
}

export interface CustomerTierRewardSummary {
  config: CustomerRewardsConfigClient;
  effectiveTier: CustomerRewardTier;
  applicableValue: number;
  applicableCashCents: number;
  applicableXp: number;
  applicableLabel: string;
  currentPeriodKey: string;
  alreadyClaimedCurrentPeriod: boolean;
  totalCashEarnedCents: number;
  pendingCashCents: number;
  creditedCashCents: number;
  totalXpEarned: number;
  claimHistory: TierRewardClaimRecord[];
}

export interface RewardTransactionRecord {
  id: string;
  userId: string;
  customerEmail?: string;
  source: 'daily_checkin' | 'daily_shake' | 'tier_reward' | 'admin_reward_adjustment';
  sourceRefId: string;
  customerTier?: CustomerRewardTier | null;
  rewardType?: CustomerRewardType | null;
  rewardFrequency?: CustomerRewardFrequency | null;
  rewardValue?: number | null;
  periodKey?: string | null;
  transactionReference?: string | null;
  cashAmountCents: number;
  creditStatus: RewardCreditStatus;
  description: string;
  prizeLabel?: string | null;
  streakCount?: number | null;
  adminNote?: string | null;
  authorizedBy?: string | null;
  ledgerTransactionId?: string | null;
  createdAt: string;
  creditedAt?: string | null;
}

export interface TrustPremiumQualifyingBreakdown {
  currency: string;
  fxRateFromUsd: number;
  eligibleSources: EligibleSourceKey[];
  verifiedDepositsGrossCents: number;
  completedWithdrawalsCents: number;
  verifiedDepositsNetCents: number;
  availableCashCents: number;
  reconciledHoldingsCents: number;
  combinedPortfoliosCents: number;
  strategySubscriptionsCents: number;
  realizedLossAdjustmentCents: number;
  finalQualifyingUsdCents: number;
  finalQualifyingCurrencyCents: number;
  minHoldingDaysApplied: number;
}

export interface TrustPremiumMembershipSnapshot {
  user_id: number;
  current_tier: TrustTier;
  status: TrustStatus;
  verified_qualifying_cents: number;
  qualified_at: string | null;
  activated_at: string | null;
  expires_at: string | null;
  grace_until: string | null;
  last_evaluated_at: string | null;
  is_manual_override: number;
  manual_override_tier: TrustTier | null;
  manual_override_reason: string | null;
  suspended_reason: string | null;
  updated_at: string;
  breakdown: TrustPremiumQualifyingBreakdown;
  nextTier: {
    targetTier: 'BRONZE' | 'SILVER' | 'GOLD' | null;
    thresholdCents: number;
    remainingCents: number;
    progressPercent: number;
  };
}

export interface TrustPremiumFeeDiscounts {
  tier: TrustTier;
  status: TrustStatus;
  txFeeDiscountPercent: number;
  serviceFeeDiscountPercent: number;
  prioritySupport: boolean;
  campaignAccess: boolean;
  vipPrivilege: boolean;
  isDiscountActive: boolean;
}

export interface TrustPremiumBenefitRecord {
  id: number;
  tier: 'BRONZE' | 'SILVER' | 'GOLD';
  code: string;
  title: string;
  description: string;
  benefit_type:
    | 'tx_fee_discount'
    | 'service_fee_discount'
    | 'priority_support'
    | 'campaign_access'
    | 'vip_privilege'
    | 'custom';
  value_percent: number;
  value_text: string | null;
  is_enabled: number;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface OrbitXpAccountRecord {
  user_id: number;
  balance_xp: number;
  lifetime_earned_xp: number;
  lifetime_redeemed_xp: number;
  updated_at: string;
}

export interface OrbitXpTransactionRecord {
  id: number;
  user_id: number;
  direction: 'credit' | 'debit' | 'expire';
  activity_code: string;
  xp_amount: number;
  balance_after_xp: number;
  reference_id: string | null;
  idempotency_key: string;
  description: string;
  expires_at: string | null;
  created_at: string;
}

export interface OrbitXpActivityRecord {
  code: string;
  title: string;
  description: string;
  xp_amount: number;
  daily_limit_xp: number;
  is_enabled: number;
  requires_verification: number;
}

export interface DailyCheckInEntryRecord {
  id: number;
  docId?: string;
  checkin_date: string;
  server_utc_at: string;
  timezone: string;
  streak_count: number;
  xp_awarded: number;
  bonus_xp: number;
  cash_reward_cents: number;
  bonus_cash_cents: number;
  credit_status: RewardCreditStatus;
}

export interface DailyCheckInSummary {
  enabled: boolean;
  cashRewardEnabled: boolean;
  dailyCashRewardCents: number;
  streakBonusCashCents: number;
  checkedInToday: boolean;
  todayDate: string;
  timezone: string;
  currentStreak: number;
  totalDaysCheckedIn: number;
  totalCashEarnedCents: number;
  pendingCashCents: number;
  creditedCashCents: number;
  lastCheckInDate: string | null;
  dailyXpReward: number;
  streakBonusEveryDays: number;
  streakBonusXp: number;
  nextAvailableInSeconds: number;
  history: DailyCheckInEntryRecord[];
}

export interface TrustPremiumLessonRecord {
  id: number;
  code: string;
  title: string;
  category: string;
  summary: string;
  content_body: string;
  duration_minutes: number;
  xp_reward: number;
  is_enabled: number;
  sort_order: number;
  is_completed?: number;
  completed_at?: string | null;
}

export interface TrustPremiumReferralRecord {
  id: number;
  referrer_user_id: number;
  referred_user_id: number;
  referral_code: string;
  status: 'pending' | 'qualified' | 'rewarded' | 'rejected';
  xp_awarded: number;
  reason: string | null;
  created_at: string;
  rewarded_at: string | null;
  referred_email?: string;
  referrer_email?: string;
}

export interface TrustPremiumCampaignRecord {
  id: number;
  code: string;
  title: string;
  description: string;
  eligible_tiers_json: string;
  category: 'campaign' | 'announcement';
  reward_type: 'xp_bonus' | 'fee_waiver' | 'badge' | 'announcement';
  reward_xp: number;
  starts_at: string | null;
  ends_at: string | null;
  max_claims: number;
  current_claims: number;
  is_active: number;
  is_claimed?: number;
  claimed_at?: string | null;
}

export interface TrustPremiumHistoryRecord {
  id: number;
  user_id: number;
  event_type: string;
  previous_tier: TrustTier;
  new_tier: TrustTier;
  previous_status: string;
  new_status: string;
  verified_qualifying_cents: number;
  reason: string;
  actor: string;
  created_at: string;
  customer_email?: string;
}

export interface TrustPremiumManualRequestRecord {
  id: number;
  user_id: number;
  requested_tier: 'BRONZE' | 'SILVER' | 'GOLD';
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  admin_note: string | null;
  created_at: string;
  reviewed_at: string | null;
  customer_email?: string;
}

export interface TrustPremiumOverviewPayload {
  config: TrustPremiumConfigClient;
  membership: TrustPremiumMembershipSnapshot;
  feeDiscounts: TrustPremiumFeeDiscounts;
  benefits: TrustPremiumBenefitRecord[];
  orbitXp: {
    account: OrbitXpAccountRecord;
    transactions: OrbitXpTransactionRecord[];
    activities: OrbitXpActivityRecord[];
  };
  dailyCheckIn: DailyCheckInSummary;
  dailyShake: DailyShakeSummary;
  tierRewards: CustomerTierRewardSummary;
  membershipPayments: MembershipPaymentRecord[];
  rewardTransactions: RewardTransactionRecord[];
  lessons: TrustPremiumLessonRecord[];
  referrals: {
    myReferralCode: string;
    items: TrustPremiumReferralRecord[];
  };
  campaigns: TrustPremiumCampaignRecord[];
  membershipHistory: TrustPremiumHistoryRecord[];
  manualRequests: TrustPremiumManualRequestRecord[];
  trustNotifications: NotificationRecord[];
}

export interface AdminTrustPremiumConfigRow {
  id: number;
  is_enabled: number;
  bronze_enabled: number;
  silver_enabled: number;
  gold_enabled: number;
  bronze_threshold_cents: number;
  silver_threshold_cents: number;
  gold_threshold_cents: number;
  qualification_currency: string;
  eligible_sources_json: string;
  maintain_balance_required: number;
  min_holding_days: number;
  membership_validity_days: number;
  renewal_required: number;
  grace_period_days: number;
  auto_upgrade_enabled: number;
  auto_downgrade_enabled: number;
  checkin_enabled: number;
  checkin_daily_xp: number;
  checkin_streak_bonus_enabled: number;
  checkin_streak_bonus_every_days: number;
  checkin_streak_bonus_xp: number;
  checkin_max_streak_reward_days: number;
  checkin_reset_on_miss: number;
  checkin_timezone: string;
  xp_enabled: number;
  xp_daily_cap: number;
  xp_expiry_days: number;
  xp_redemption_enabled: number;
  referral_xp_reward: number;
  referral_requires_verified_deposit: number;
  email_notifications_enabled: number;
  updated_at: string;
}

export interface AdminTrustPremiumMemberRow {
  user_id: number;
  customer_email: string;
  account_status: string;
  current_tier: TrustTier;
  status: TrustStatus;
  verified_qualifying_cents: number;
  is_manual_override: number;
  manual_override_tier: TrustTier | null;
  manual_override_reason: string | null;
  suspended_reason: string | null;
  qualified_at: string | null;
  expires_at: string | null;
  grace_until: string | null;
  xp_balance: number;
  lifetime_earned_xp: number;
  latest_streak: number | null;
  total_checkins: number;
}

export interface AdminTrustPremiumAuditRow {
  id: number;
  actor: string;
  actor_type: string;
  action: string;
  target_type: string;
  target_id: string;
  reason: string;
  created_at: string;
}

export interface AdminTrustPremiumPayload {
  config: AdminTrustPremiumConfigRow;
  benefits: TrustPremiumBenefitRecord[];
  members: AdminTrustPremiumMemberRow[];
  recentCheckIns: Array<{
    id: number;
    user_id: number;
    customer_email: string;
    checkin_date: string;
    timezone: string;
    streak_count: number;
    xp_awarded: number;
    bonus_xp: number;
    created_at: string;
  }>;
  xpActivities: OrbitXpActivityRecord[];
  recentXpTransactions: Array<OrbitXpTransactionRecord & { customer_email: string }>;
  campaigns: TrustPremiumCampaignRecord[];
  lessons: TrustPremiumLessonRecord[];
  referrals: TrustPremiumReferralRecord[];
  manualRequests: TrustPremiumManualRequestRecord[];
  auditLogs: AdminTrustPremiumAuditRow[];
  history: TrustPremiumHistoryRecord[];
  analytics: {
    tierDistribution: Array<{ tier: TrustTier; count: number; qualifying_cents: number }>;
    activeTierCounts: Record<TrustTier, number>;
    totalIssuedXp: number;
    totalRedeemedOrExpiredXp: number;
    totalCheckIns: number;
    uniqueCheckInUsers: number;
    maxStreak: number;
    referralConversionCount: number;
  };
}

export type WithdrawalStatus =
  | 'PENDING_ADMIN_APPROVAL'
  | 'UNDER_REVIEW'
  | 'ADDITIONAL_VERIFICATION_REQUIRED'
  | 'APPROVED'
  | 'PAYMENT_PROCESSING'
  | 'COMPLETED'
  | 'REJECTED'
  | 'CANCELLED'
  | 'PAYMENT_FAILED'
  | 'PAYMENT_REVERSED';

export type WithdrawalMethodType = 'bank_transfer' | 'bitcoin';
export type FeeSettlementMode = 'deduct_from_payout' | 'separate_payment';

export interface WithdrawalAccountSummary {
  totalAccountBalanceCents: number;
  availableCashCents: number;
  reservedCashCents: number;
  withdrawableCashCents: number;
  investedPrincipalCents: number;
  realizedProfitCents: number;
  unrealizedProfitCents: number;
  pendingWithdrawalCents: number;
  totalWithdrawnCents: number;
  dailyWithdrawnAndPendingCents: number;
  monthlyWithdrawnAndPendingCents: number;
  lockedInvestmentsCount: number;
  maturedInvestmentsCount: number;
  lockedPrincipalCents: number;
  maturedPrincipalCents: number;
}

export interface WithdrawalFeeQuote {
  configId: number;
  configVersion: number;
  configName: string;
  currency: string;
  methodType: WithdrawalMethodType;
  planCode: string | null;
  requestedAmountCents: number;
  serviceFeeBps: number;
  effectiveServiceFeePercent: number;
  percentageFeeCents: number;
  fixedProcessingFeeCents: number;
  paymentHandlingFeeCents: number;
  minFeeCents: number;
  maxFeeCents: number;
  totalFeeCents: number;
  effectiveTotalFeePercent: number;
  feeSettlementMode: FeeSettlementMode;
  netPayoutCents: number;
  allowSeparateFeePayment: boolean;
  termsVersion: string;
  termsText: string;
  quoteTimestamp: string;
  quoteHash: string;
}

export interface WithdrawalEligibilityResult {
  eligible: boolean;
  reasons: string[];
  checks: Array<{ key: string; label: string; passed: boolean; detail: string }>;
  limits: {
    minWithdrawalCents: number;
    maxWithdrawalCents: number;
    dailyLimitCents: number;
    monthlyLimitCents: number;
    dailyRemainingCents: number;
    monthlyRemainingCents: number;
  };
  termsRequired: boolean;
  termsVersion: string;
}

export interface WithdrawalFeeOverrideSpec {
  service_fee_bps?: number;
  fixed_processing_fee_cents?: number;
  payment_handling_fee_cents?: number;
}

export interface WithdrawalFeeConfigRecord {
  id: number;
  version_number: number;
  name: string;
  is_active: number;
  service_fee_bps: number;
  fixed_processing_fee_cents: number;
  payment_handling_fee_cents: number;
  min_fee_cents: number;
  max_fee_cents: number;
  min_withdrawal_cents: number;
  max_withdrawal_cents: number;
  currency: string;
  supported_currencies_json?: string;
  supportedCurrencies?: string[];
  product_overrides_json?: string;
  productOverrides?: Record<string, WithdrawalFeeOverrideSpec>;
  method_overrides_json?: string;
  methodOverrides?: Record<string, WithdrawalFeeOverrideSpec>;
  allow_separate_fee_payment: number;
  apply_trust_discount: number;
  effective_from: string;
  effective_to: string | null;
  terms_version: string;
  terms_text: string;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface WithdrawalEligibilityRulesRecord {
  id: number;
  min_withdrawal_cents: number;
  max_withdrawal_cents: number;
  daily_limit_cents: number;
  monthly_limit_cents: number;
  require_email_verified: number;
  require_active_account: number;
  require_maturity_check: number;
  allow_realized_profit_withdrawal: number;
  allow_unrealized_profit_withdrawal: number;
  dual_approval_enabled: number;
  dual_approval_threshold_cents: number;
  supported_methods_json?: string;
  supportedMethods?: WithdrawalMethodType[];
  supported_currencies_json?: string;
  supportedCurrencies?: string[];
  processing_time_text: string;
  terms_version: string;
  updated_by: string;
  updated_at: string;
}

export interface WithdrawalDestinationRecord {
  id: number;
  user_id: number;
  method_type: WithdrawalMethodType;
  label: string;
  currency: string;
  bank_name: string | null;
  account_holder: string | null;
  wallet_network: string | null;
  masked_summary: string;
  is_verified: number;
  is_default: number;
  created_at: string;
}

export interface WithdrawalStatusHistoryRow {
  id: number;
  withdrawal_id: number;
  withdrawal_reference: string;
  previous_status: string | null;
  new_status: WithdrawalStatus;
  actor: string;
  actor_role: string;
  comment: string | null;
  metadata_json: string;
  created_at: string;
}

export interface WithdrawalPaymentRecordRow {
  id: number;
  withdrawal_id: number;
  withdrawal_reference: string;
  payout_reference: string | null;
  provider: string;
  method_type: WithdrawalMethodType;
  gross_amount_cents: number;
  fee_cents: number;
  net_payout_cents: number;
  currency: string;
  status: string;
  webhook_verified: number;
  failure_reason: string | null;
  reversal_reason: string | null;
  evidence_note: string | null;
  created_at: string;
  settled_at: string | null;
}

export interface WithdrawalRequestRecord {
  id: number;
  reference: string;
  user_id: number;
  customer_name?: string;
  customer_email?: string;
  customer_status?: string;
  customer_email_verified?: boolean;
  customerAccountSummary?: WithdrawalAccountSummary;
  source_type: string;
  plan_code: string | null;
  investment_id: number | null;
  requested_amount_cents: number;
  requested_amount: number;
  currency: string;
  fee_config_version: number;
  service_fee_bps: number;
  service_fee_percent: number;
  percentage_fee_cents: number;
  fixed_processing_fee_cents: number;
  payment_handling_fee_cents: number;
  total_fee_cents: number;
  total_fee: number;
  net_payout_cents: number;
  net_payout: number;
  fee_settlement_mode: FeeSettlementMode;
  fee_payment_method: string | null;
  fee_payment_ref: string | null;
  fee_receipt_original_name: string | null;
  has_fee_receipt: boolean;
  fee_payment_status: 'not_required' | 'pending_verification' | 'verified' | 'rejected' | string;
  fee_payment_rejection_reason: string | null;
  destination_id: number | null;
  destination_type: WithdrawalMethodType;
  destination_masked: string;
  status: WithdrawalStatus;
  customer_note: string | null;
  admin_comment: string | null;
  rejection_reason: string | null;
  verification_request_note: string | null;
  customer_verification_note: string | null;
  has_customer_verification_file: boolean;
  requires_second_approval: boolean;
  first_approved_by: string | null;
  first_approved_at: string | null;
  approved_by: string | null;
  approved_at: string | null;
  second_approved_by: string | null;
  second_approved_at: string | null;
  payout_provider: string | null;
  payout_reference: string | null;
  failure_reason: string | null;
  reversal_reference: string | null;
  reversal_reason: string | null;
  terms_version_accepted: string;
  receipt_available: boolean;
  fee_quote: Partial<WithdrawalFeeQuote>;
  eligibility_snapshot: Partial<WithdrawalEligibilityResult>;
  created_at: string;
  updated_at: string;
  processing_started_at: string | null;
  completed_at: string | null;
  rejected_at: string | null;
  cancelled_at: string | null;
  failed_at: string | null;
  reversed_at: string | null;
  history?: WithdrawalStatusHistoryRow[];
  paymentRecords?: WithdrawalPaymentRecordRow[];
}

export interface CustomerWithdrawalOverview {
  summary: WithdrawalAccountSummary;
  feeConfig: WithdrawalFeeConfigRecord;
  eligibilityRules: WithdrawalEligibilityRulesRecord;
  eligibility: WithdrawalEligibilityResult;
  destinations: WithdrawalDestinationRecord[];
  enabledPaymentMethods: PaymentMethod[];
  requests: WithdrawalRequestRecord[];
  investments: Array<{
    id: number;
    plan_code: string;
    principal_amount: number;
    principal_cents: number | null;
    accrued_profit: number;
    status: string;
    started_at: string;
    maturity_at: string | null;
    plan_name: string | null;
  }>;
}

export interface WithdrawalReceiptPayload {
  branding: {
    companyName: string;
    tagline: string;
    supportEmail: string;
    officeAddress: string;
  };
  receipt: {
    withdrawalReference: string;
    customerName: string;
    customerId: number;
    customerEmail: string;
    requestedAmountUsd: number;
    serviceFeePercent: number;
    percentageFeeUsd: number;
    fixedProcessingFeeUsd: number;
    paymentHandlingFeeUsd: number;
    totalServiceFeeUsd: number;
    feeSettlementMode: FeeSettlementMode | string;
    netAmountPaidUsd: number;
    currency: string;
    paymentMethod: WithdrawalMethodType | string;
    maskedDestination: string;
    payoutReference: string;
    payoutProvider: string;
    verifiedStatus: string;
    submittedAt: string;
    approvedAt: string | null;
    completedAt: string;
  };
}

export interface WithdrawalAuditLogRow {
  id: number;
  actor: string;
  actor_role: string;
  withdrawal_reference: string | null;
  action: string;
  previous_status: string | null;
  new_status: string | null;
  previous_config_json: string;
  new_config_json: string;
  reason: string | null;
  payment_reference: string | null;
  created_at: string;
}

export interface AdminWithdrawalWorkspace {
  overview: {
    totalRequests: number;
    pendingApproval: number;
    underReview: number;
    verificationRequired: number;
    approved: number;
    paymentProcessing: number;
    completed: number;
    rejected: number;
    cancelled: number;
    failed: number;
    reversed: number;
    totalCompletedVolumeUsd: number;
    totalCollectedFeesUsd: number;
    averageProcessingHours: number;
  };
  requests: WithdrawalRequestRecord[];
  activeFeeConfig: WithdrawalFeeConfigRecord;
  feeConfigHistory: WithdrawalFeeConfigRecord[];
  eligibilityRules: WithdrawalEligibilityRulesRecord;
  auditLogs: WithdrawalAuditLogRow[];
  paymentRecords: WithdrawalPaymentRecordRow[];
  depositRules: DepositRules;
  paymentMethods: PaymentMethod[];
}

export interface BankDepositAccount {
  id: number;
  label: string;
  bank_name: string;
  account_holder: string;
  account_number: string;
  routing_or_swift: string | null;
  bank_country: string;
  account_type: string;
  currency: string;
  min_amount_cents: number | null;
  max_amount_cents: number | null;
  processing_time_label: string;
  instructions: string;
  is_active?: number;
  is_default: number;
  is_archived?: number;
  updated_by?: string;
  updated_at?: string;
}

export interface CryptoDepositNetwork {
  id: string;
  method_type: 'bitcoin' | 'usdt';
  asset_symbol: 'BTC' | 'USDT';
  network_code: 'BTC_MAINNET' | 'TRC20' | 'ERC20' | 'BEP20';
  display_name: string;
  receiving_wallet_address: string | null;
  token_contract_address: string | null;
  contract_verified: number;
  min_amount: number | null;
  max_amount: number | null;
  confirmations_required: number;
  expected_processing_time: string;
  instructions: string;
  warning_message: string;
  verification_mode: 'manual' | 'explorer_assisted';
  is_enabled: number;
  config_version: number;
  updated_by?: string;
  updated_at?: string;
  isConfigured?: boolean;
}

export type PaymentChannelAvailabilityStatus = 'enabled' | 'disabled' | 'uninitialized';

export interface DepositCenterCustomerPayload {
  brandName: string;
  tagline: string;
  supportedMethods: {
    bankTransfer: {
      enabled: boolean;
      status?: PaymentChannelAvailabilityStatus;
      accounts: BankDepositAccount[];
      processingNote: string;
    };
    bitcoin: {
      enabled: boolean;
      status?: PaymentChannelAvailabilityStatus;
      network: CryptoDepositNetwork | null;
      processingNote: string;
    };
    usdt: {
      enabled: boolean;
      status?: PaymentChannelAvailabilityStatus;
      networks: CryptoDepositNetwork[];
      processingNote: string;
    };
  };
  configDiagnostics?: {
    hasFirestorePaymentMethods: boolean;
    loadErrors: string[];
  };
  rules: DepositRules;
  usageLimits: {
    dailyUsedUsd: number;
    monthlyUsedUsd: number;
    dailyLimitUsd: number | null;
    monthlyLimitUsd: number | null;
  };
  indicativeRates: {
    btcUsd: number | null;
    usdtUsd: number;
    source: string;
  };
  deposits: DepositRecord[];
}

export interface DepositAuditLogRow {
  id: number;
  actor: string;
  actor_role: string;
  deposit_reference: string | null;
  target_type: string;
  target_id: string | null;
  action: string;
  previous_json: string;
  new_json: string;
  reason: string | null;
  created_at: string;
}

export interface DepositConfigHistoryRow {
  id: number;
  config_type: 'bank_account' | 'crypto_network' | 'deposit_rules' | string;
  config_key: string;
  version_number: number;
  previous_snapshot_json: string;
  new_snapshot_json: string;
  changed_by: string;
  reason: string | null;
  created_at: string;
}

export interface AdminDepositCenterWorkspace {
  overview: {
    totalRequests: number;
    pendingVerificationCount: number;
    pendingVerificationVolumeUsd: number;
    awaitingPaymentCount: number;
    underReviewCount: number;
    approvedCreditedCount: number;
    verifiedVolumeUsd: number;
    rejectedCount: number;
    reversedCount: number;
    flaggedSuspiciousCount: number;
    verificationSuccessRate: number;
    averageVerificationHours: number;
    methodBreakdown: {
      bank_transfer: { count: number; verifiedCount: number; verifiedVolumeUsd: number };
      bitcoin: { count: number; verifiedCount: number; verifiedVolumeUsd: number };
      usdt: {
        count: number;
        verifiedCount: number;
        verifiedVolumeUsd: number;
        byNetwork: { TRC20: number; ERC20: number; BEP20: number };
      };
    };
    currencyBreakdown: { USD: number; BTC: number; USDT: number };
  };
  analytics: {
    dailySeries: Array<{
      day: string;
      totalRequests: number;
      verifiedCount: number;
      verifiedVolumeUsd: number;
      pendingVolumeUsd: number;
    }>;
    methodBreakdown: AdminDepositCenterWorkspace['overview']['methodBreakdown'];
    verificationSuccessRate: number;
  };
  bankAccounts: BankDepositAccount[];
  cryptoNetworks: CryptoDepositNetwork[];
  rules: DepositRules;
  blockchainIntegrations: Record<string, { configured: boolean; note: string }>;
  indicativeRates: { btcUsd: number | null; usdtUsd: number; source: string };
  deposits: DepositRecord[];
  auditLogs: DepositAuditLogRow[];
  configHistory: DepositConfigHistoryRow[];
}

export type { SiteContentRecord, SiteFeatureRecord } from './lib/firestoreBootstrap';



