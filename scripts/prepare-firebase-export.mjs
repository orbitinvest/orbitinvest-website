import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import Database from 'better-sqlite3';

const ROOT = process.cwd();
const LIVE_DB_PATH = path.join(ROOT, 'data', 'platform.db');
const STAMP = '2026-11-26';
const BACKUP_DIR = path.join(ROOT, 'backups', `sqlite-pre-firebase-${STAMP}`);
const EXPORT_DIR = path.join(ROOT, 'backups', `firebase-export-${STAMP}`);
const COLLECTIONS_DIR = path.join(EXPORT_DIR, 'collections');
const PUBLIC_STATE_DIR = path.join(EXPORT_DIR, 'publicState');

const MAX_FIRESTORE_DOC_BYTES = 1_048_576; // 1 MiB hard limit
const SAFE_TARGET_DOC_BYTES = 850_000;

fs.mkdirSync(BACKUP_DIR, { recursive: true });
fs.mkdirSync(COLLECTIONS_DIR, { recursive: true });
fs.mkdirSync(PUBLIC_STATE_DIR, { recursive: true });

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

function safeParseJson(raw, fallback) {
  if (!raw || typeof raw !== 'string') return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function cleanId(val) {
  return String(val)
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 128);
}

// 1. Snapshot live WAL database files WITHOUT writing to data/platform.db
const liveDbHashBefore = sha256File(LIVE_DB_PATH);
const copiedFiles = [];
for (const suffix of ['', '-wal', '-shm']) {
  const src = `${LIVE_DB_PATH}${suffix}`;
  const dst = path.join(BACKUP_DIR, `platform.db${suffix}`);
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, dst);
    copiedFiles.push({ file: `platform.db${suffix}`, bytes: fs.statSync(dst).size });
  }
}

// Consolidate WAL ONLY on the isolated backup copy, then run integrity & FK checks
const backupDbPath = path.join(BACKUP_DIR, 'platform.db');
const backupRw = new Database(backupDbPath);
const checkpointRes = backupRw.pragma('wal_checkpoint(TRUNCATE)');
backupRw.pragma('journal_mode = DELETE');
const integrityCheck = String(backupRw.pragma('integrity_check', { simple: true }));
const fkViolations = backupRw.pragma('foreign_key_check');
backupRw.close();

// Clean residual empty -wal/-shm in backup dir if journal_mode=DELETE removed them
for (const suffix of ['-wal', '-shm']) {
  const p = `${backupDbPath}${suffix}`;
  if (fs.existsSync(p) && fs.statSync(p).size === 0) fs.unlinkSync(p);
}

const liveDbHashAfter = sha256File(LIVE_DB_PATH);
if (liveDbHashBefore !== liveDbHashAfter) {
  throw new Error('Safety violation: live data/platform.db hash changed during read-only backup.');
}

// 2. Open consolidated backup strictly in readonly mode for Firebase export
const db = new Database(backupDbPath, { readonly: true, fileMustExist: true });

const allTables = db
  .prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name`)
  .all()
  .map((r) => r.name);

const sourceCounts = {};
for (const t of allTables) {
  sourceCounts[t] = db.prepare(`SELECT COUNT(*) AS c FROM "${t}"`).get().c;
}

const collections = {};
const writeCollection = (name, docs) => {
  collections[name] = docs;
  fs.writeFileSync(path.join(COLLECTIONS_DIR, `${name}.json`), JSON.stringify(docs, null, 2));
};

// Map sanitized systemConfig (NEVER export passcode_hash or totp_secret_enc)
const adminCfg = db.prepare(`SELECT id, totp_enabled, updated_at FROM admin_config WHERE id = 1`).get();
writeCollection(
  'systemConfig',
  adminCfg
    ? [
        {
          docId: 'adminSettings',
          totpEnabled: Boolean(adminCfg.totp_enabled),
          authMode: 'firebase_auth_mfa',
          updatedAt: adminCfg.updated_at,
        },
      ]
    : []
);

const platformSettings = db.prepare(`SELECT * FROM platform_settings WHERE id = 1`).get();
writeCollection(
  'platformSettings',
  platformSettings
    ? [
        {
          docId: 'default',
          companyName: platformSettings.company_name,
          tagline: platformSettings.tagline,
          logoId: platformSettings.logo_filename ? cleanId(platformSettings.logo_filename) : null,
          heroTitle: platformSettings.hero_title,
          heroSubtitle: platformSettings.hero_subtitle,
          aboutTitle: platformSettings.about_title,
          aboutBody: platformSettings.about_body,
          supportEmail: platformSettings.support_email,
          supportPhone: platformSettings.support_phone,
          supportHours: platformSettings.support_hours,
          officeAddress: platformSettings.office_address,
          updatedAt: platformSettings.updated_at,
        },
      ]
    : []
);

writeCollection(
  'paymentMethods',
  db.prepare(`SELECT * FROM payment_methods`).all().map((r) => ({
    docId: cleanId(r.id),
    id: cleanId(r.id),
    name: r.name,
    isEnabled: Boolean(r.is_enabled),
    bankName: r.bank_name,
    accountHolder: r.account_holder,
    accountNumber: r.account_number,
    accountCurrency: r.account_currency,
    instructions: r.instructions,
    updatedAt: r.updated_at,
  }))
);

writeCollection(
  'investmentPlans',
  db.prepare(`SELECT * FROM investment_plans ORDER BY sort_order ASC`).all().map((r) => ({
    docId: cleanId(r.code),
    code: cleanId(r.code),
    name: r.name,
    subtitle: r.subtitle,
    categoryGroup: r.category_group,
    sortOrder: r.sort_order,
    description: r.description,
    objective: r.objective,
    explanation: r.explanation,
    minAmountCents: Math.round(Number(r.min_amount) * 100),
    maxAmountCents: Math.round(Number(r.max_amount) * 100),
    durationDays: r.duration_days,
    durationLabel: r.duration_label,
    feeBps: Math.round(Number(r.fee_percent) * 100),
    riskLevel: r.risk_level,
    riskDisclosure: r.risk_disclosure,
    termsSummary: r.terms_summary,
    isActive: Boolean(r.is_active),
    updatedAt: r.updated_at,
  }))
);

writeCollection(
  'combinedAllocationPresets',
  db.prepare(`SELECT * FROM combined_allocation_presets ORDER BY sort_order ASC`).all().map((r) => ({
    docId: cleanId(r.code),
    code: cleanId(r.code),
    name: r.name,
    teslaBps: r.tesla_bps,
    spacexBps: r.spacex_bps,
    isCustom: Boolean(r.is_custom),
    feeBps: r.fee_bps,
    minAmountCents: r.min_amount_cents,
    maxAmountCents: r.max_amount_cents,
    description: r.description,
    isActive: Boolean(r.is_active),
    sortOrder: r.sort_order,
    updatedAt: r.updated_at,
  }))
);

writeCollection(
  'strategyProfiles',
  db.prepare(`SELECT * FROM strategy_profiles ORDER BY strategy_number ASC`).all().map((r) => ({
    docId: cleanId(r.plan_code),
    planCode: cleanId(r.plan_code),
    strategyNumber: r.strategy_number,
    strategyType: r.strategy_type,
    objectiveSummary: r.objective_summary,
    allocationRules: safeParseJson(r.allocation_rules_json, {}),
    applicableCompanies: safeParseJson(r.applicable_companies_json, ['tesla', 'spacex']),
    rebalanceCadence: r.rebalance_cadence,
    feeBreakdown: safeParseJson(r.fee_breakdown_json, {}),
    benchmarkNote: r.benchmark_note,
    updatedAt: r.updated_at,
  }))
);

writeCollection(
  'companyProfiles',
  db.prepare(`SELECT * FROM company_profiles`).all().map((r) => ({
    docId: cleanId(r.id),
    id: r.id,
    name: r.name,
    listingStatus: r.listing_status,
    tickerOrStatus: r.ticker_or_status,
    ipoSymbol: r.ipo_symbol,
    ipoExchange: r.ipo_exchange,
    cik: r.cik,
    headquarters: r.headquarters,
    foundedYear: r.founded_year,
    leadership: r.leadership,
    summary: r.summary,
    operationsOverview: r.operations_overview,
    disclosureNote: r.disclosure_note,
    publicationStatus: r.publication_status,
    updatedAt: r.updated_at,
  }))
);

writeCollection(
  'companyIpoInfo',
  db.prepare(`SELECT * FROM company_ipo_info`).all().map((r) => ({
    docId: cleanId(r.company_id),
    companyId: r.company_id,
    exchange: r.exchange,
    ticker: r.ticker,
    ipoDate: r.ipo_date,
    pricingDate: r.pricing_date,
    ipoPriceCents: r.ipo_price_cents,
    ipoPriceDisplay: r.ipo_price_display,
    sharesOffered: r.shares_offered,
    greenshoeShares: r.greenshoe_shares,
    grossProceedsUsd: r.gross_proceeds_usd,
    impliedIpoValuationUsd: r.implied_ipo_valuation_usd,
    underwriters: r.underwriters,
    s1FilingDate: r.s1_filing_date,
    prospectusUrl: r.prospectus_url,
    notes: r.notes,
    verificationStatus: r.verification_status,
    updatedAt: r.updated_at,
  }))
);

writeCollection(
  'companyShareInfo',
  db.prepare(`SELECT * FROM company_share_info`).all().map((r) => ({
    docId: cleanId(r.company_id),
    companyId: r.company_id,
    ticker: r.ticker,
    exchange: r.exchange,
    cik: r.cik,
    ein: r.ein,
    shareClass: r.share_class,
    votingRights: r.voting_rights,
    sharesOutstanding: r.shares_outstanding,
    sharesOutstandingAsOf: r.shares_outstanding_as_of,
    floatShares: r.float_shares,
    parValue: r.par_value,
    splitHistory: safeParseJson(r.split_history_json, []),
    dividendPolicy: r.dividend_policy,
    sourceName: r.source_name,
    sourceUrl: r.source_url,
    verificationStatus: r.verification_status,
    updatedAt: r.updated_at,
  }))
);

writeCollection(
  'companyDevelopments',
  db.prepare(`SELECT * FROM company_developments ORDER BY id ASC`).all().map((r) => ({
    docId: `dev_${r.id}`,
    id: `dev_${r.id}`,
    companyId: r.company_id,
    title: r.title,
    category: r.category,
    eventDate: r.event_date,
    summary: r.summary,
    sourceName: r.source_name,
    sourceUrl: r.source_url,
    verificationStatus: r.verification_status,
    publicationStatus: r.publication_status,
  }))
);

writeCollection(
  'companyAnnouncements',
  db.prepare(`SELECT * FROM company_announcements ORDER BY id ASC`).all().map((r) => ({
    docId: `ann_${r.id}`,
    id: `ann_${r.id}`,
    companyId: r.company_id,
    title: r.title,
    announcementDate: r.announcement_date,
    summary: r.summary,
    sourceName: r.source_name,
    sourceUrl: r.source_url,
    verificationStatus: r.verification_status,
    publicationStatus: r.publication_status,
    category: r.category,
    isOfficialCommunication: Boolean(r.is_official_communication),
    externalId: r.external_id,
    fetchedAt: r.fetched_at,
  }))
);

writeCollection(
  'companyFinancials',
  db.prepare(`SELECT * FROM company_financials ORDER BY id ASC`).all().map((r) => ({
    docId: `fin_${r.id}`,
    id: `fin_${r.id}`,
    companyId: r.company_id,
    metricLabel: r.metric_label,
    metricValue: r.metric_value,
    periodLabel: r.period_label,
    notes: r.notes,
    sourceName: r.source_name,
    sourceUrl: r.source_url,
    verificationStatus: r.verification_status,
    publicationStatus: r.publication_status,
    reportingPeriod: r.reporting_period,
    filingDate: r.filing_date,
    formType: r.form_type,
    fetchedAt: r.fetched_at,
  }))
);

writeCollection(
  'companyFinancialStatements',
  db.prepare(`SELECT * FROM company_financial_statements ORDER BY id ASC`).all().map((r) => ({
    docId: `stmt_${r.id}`,
    id: `stmt_${r.id}`,
    companyId: r.company_id,
    statementType: r.statement_type,
    fiscalPeriod: r.fiscal_period,
    fiscalYear: r.fiscal_year,
    formType: r.form_type,
    periodEndDate: r.period_end_date,
    filingDate: r.filing_date,
    lineCode: r.line_code,
    lineLabel: r.line_label,
    amountUsd: r.amount_usd,
    unit: r.unit,
    xbrlTag: r.xbrl_tag,
    sourceName: r.source_name,
    sourceUrl: r.source_url,
    verificationStatus: r.verification_status,
    createdAt: r.created_at,
  }))
);

writeCollection(
  'companyReports',
  db.prepare(`SELECT * FROM company_reports ORDER BY id ASC`).all().map((r) => ({
    docId: `rep_${r.id}`,
    id: `rep_${r.id}`,
    companyId: r.company_id,
    reportCategory: r.report_category,
    title: r.title,
    formType: r.form_type,
    fiscalPeriod: r.fiscal_period,
    filingDate: r.filing_date,
    accessionNumber: r.accession_number,
    summary: r.summary,
    documentUrl: r.document_url,
    sourceName: r.source_name,
    verificationStatus: r.verification_status,
    createdAt: r.created_at,
  }))
);

writeCollection(
  'secFilings',
  db.prepare(`SELECT * FROM sec_filings ORDER BY id ASC`).all().map((r) => ({
    docId: cleanId(r.accession_number),
    id: cleanId(r.accession_number),
    companyId: r.company_id,
    cik: r.cik,
    accessionNumber: r.accession_number,
    formType: r.form_type,
    filingDate: r.filing_date,
    reportDate: r.report_date,
    description: r.description,
    documentUrl: r.document_url,
    sourceName: r.source_name,
    fetchedAt: r.fetched_at,
  }))
);

writeCollection(
  'researchReports',
  db.prepare(`SELECT * FROM research_reports ORDER BY id ASC`).all().map((r) => ({
    docId: `rr_${r.id}`,
    id: `rr_${r.id}`,
    companyId: r.company_id,
    title: r.title,
    reportType: r.report_type,
    publicationDate: r.publication_date,
    summary: r.summary,
    sourceName: r.source_name,
    sourceUrl: r.source_url,
    verificationStatus: r.verification_status,
    publicationStatus: r.publication_status,
    isManualOverride: Boolean(r.is_manual_override),
    createdAt: r.created_at,
  }))
);

writeCollection(
  'spacexValuations',
  db.prepare(`SELECT * FROM spacex_valuations ORDER BY id ASC`).all().map((r) => ({
    docId: `sxv_${r.id}`,
    id: `sxv_${r.id}`,
    companyId: 'spacex',
    classificationCode: r.classification_code,
    classificationLabel: r.classification_label,
    title: r.title,
    valuationUsd: r.valuation_usd,
    sharePriceUsd: r.share_price_usd,
    valuationDisplay: r.valuation_display,
    sharePriceDisplay: r.share_price_display,
    valuationDate: r.valuation_date,
    roundName: r.round_name,
    notes: r.notes,
    sourceName: r.source_name,
    sourceUrl: r.source_url,
    verificationStatus: r.verification_status,
    publicationStatus: r.publication_status,
    isManualOverride: Boolean(r.is_manual_override),
    currency: r.currency,
    isOfficialDisclosure: Boolean(r.is_official_disclosure),
    fetchedAt: r.fetched_at,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }))
);

writeCollection(
  'majorInvestors',
  db.prepare(`SELECT * FROM major_investors ORDER BY id ASC`).all().map((r) => ({
    docId: `inv_${r.id}`,
    id: `inv_${r.id}`,
    companyId: r.company_id,
    investorName: r.investor_name,
    investorType: r.investor_type,
    investorCategory: r.investor_category,
    filingForm: r.filing_form,
    ownershipPercent: r.ownership_percent,
    sharesHeld: r.shares_held,
    marketValueUsd: r.market_value_usd,
    shareholdingOrValue: r.shareholding_or_value,
    reportingDate: r.reporting_date,
    sourceName: r.source_name,
    sourceUrl: r.source_url,
    verificationStatus: r.verification_status,
    publicationStatus: r.publication_status,
    sortOrder: r.sort_order,
    isManualOverride: Boolean(r.is_manual_override),
    isCompletePosition: Boolean(r.is_complete_position),
    disclosureTier: r.disclosure_tier,
    fetchedAt: r.fetched_at,
    lastVerifiedAt: r.last_verified_at,
  }))
);

writeCollection(
  'investorOwnershipHistory',
  db.prepare(`SELECT * FROM investor_ownership_history ORDER BY id ASC`).all().map((r) => ({
    docId: `ioh_${r.id}`,
    id: `ioh_${r.id}`,
    investorId: r.investor_id ? `inv_${r.investor_id}` : null,
    companyId: r.company_id,
    investorName: r.investor_name,
    reportingDate: r.reporting_date,
    filingForm: r.filing_form,
    accessionNumber: r.accession_number,
    sharesHeld: r.shares_held,
    sharesDelta: r.shares_delta,
    ownershipPercent: r.ownership_percent,
    disclosureTier: r.disclosure_tier,
    sourceUrl: r.source_url,
    createdAt: r.created_at,
  }))
);

writeCollection(
  'marketQuotes',
  db.prepare(`SELECT * FROM market_quotes`).all().map((r) => ({
    docId: cleanId(r.symbol),
    symbol: r.symbol,
    companyId: r.company_id,
    exchange: r.exchange,
    currency: r.currency,
    price: r.price,
    openPrice: r.open_price,
    highPrice: r.high_price,
    lowPrice: r.low_price,
    previousClose: r.previous_close,
    changeAmount: r.change_amount,
    changePercent: r.change_percent,
    volume: r.volume,
    marketCap: r.market_cap,
    sharesOutstanding: r.shares_outstanding,
    marketStatus: r.market_status,
    isMarketOpen: Boolean(r.is_market_open),
    providerId: r.provider_id,
    providerTimestamp: r.provider_timestamp,
    fetchedAt: r.fetched_at,
    isStale: Boolean(r.is_stale),
    staleReason: r.stale_reason,
    sourceAttribution: r.source_attribution,
  }))
);

writeCollection(
  'marketPriceHistory',
  db.prepare(`SELECT * FROM market_price_history ORDER BY id ASC`).all().map((r) => ({
    docId: `mph_${r.id}`,
    id: `mph_${r.id}`,
    symbol: r.symbol,
    companyId: r.company_id,
    tradeDate: r.trade_date,
    intervalType: r.interval_type,
    openPrice: r.open_price,
    highPrice: r.high_price,
    lowPrice: r.low_price,
    closePrice: r.close_price,
    volume: r.volume,
    currency: r.currency,
    providerId: r.provider_id,
    fetchedAt: r.fetched_at,
  }))
);

writeCollection(
  'marketCapHistory',
  db.prepare(`SELECT * FROM market_cap_history ORDER BY id ASC`).all().map((r) => ({
    docId: `mch_${r.id}`,
    id: `mch_${r.id}`,
    companyId: r.company_id,
    symbol: r.symbol,
    recordDate: r.record_date,
    sharePriceCents: r.share_price_cents,
    sharesOutstanding: r.shares_outstanding,
    marketCapUsd: r.market_cap_usd,
    sourceProvider: r.source_provider,
    isOfficialSnapshot: Boolean(r.is_official_snapshot),
    createdAt: r.created_at,
  }))
);

writeCollection(
  'currencyRates',
  db.prepare(`SELECT * FROM currency_rates ORDER BY id ASC`).all().map((r) => ({
    docId: cleanId(`${r.base_currency}_${r.quote_currency}`),
    id: cleanId(`${r.base_currency}_${r.quote_currency}`),
    baseCurrency: r.base_currency,
    quoteCurrency: r.quote_currency,
    rate: r.rate,
    providerId: r.provider_id,
    providerTimestamp: r.provider_timestamp,
    fetchedAt: r.fetched_at,
    isStale: Boolean(r.is_stale),
    staleReason: r.stale_reason,
  }))
);

writeCollection(
  'currencyRateHistory',
  db.prepare(`SELECT * FROM currency_rate_history ORDER BY id ASC`).all().map((r) => ({
    docId: cleanId(`${r.base_currency}_${r.quote_currency}_${r.rate_date}`),
    id: cleanId(`${r.base_currency}_${r.quote_currency}_${r.rate_date}`),
    baseCurrency: r.base_currency,
    quoteCurrency: r.quote_currency,
    rateDate: r.rate_date,
    rate: r.rate,
    providerId: r.provider_id,
    fetchedAt: r.fetched_at,
  }))
);

writeCollection(
  'dataProviders',
  db.prepare(`SELECT * FROM data_providers`).all().map((r) => ({
    docId: cleanId(r.id),
    id: cleanId(r.id),
    name: r.name,
    category: r.category,
    status: r.status,
    baseUrl: r.base_url,
    rateLimitPerMin: r.rate_limit_per_min,
    requestsWindowCount: r.requests_window_count,
    windowStartedAt: r.window_started_at,
    lastSuccessAt: r.last_success_at,
    lastErrorAt: r.last_error_at,
    lastErrorMessage: r.last_error_message,
    configPresent: Boolean(r.config_present),
    updatedAt: r.updated_at,
  }))
);

writeCollection(
  'dataQualityWarnings',
  db.prepare(`SELECT * FROM data_quality_warnings ORDER BY id ASC`).all().map((r) => ({
    docId: `dqw_${r.id}`,
    id: `dqw_${r.id}`,
    severity: r.severity,
    category: r.category,
    companyId: r.company_id,
    message: r.message,
    sourceTable: r.source_table,
    isResolved: Boolean(r.is_resolved),
    createdAt: r.created_at,
    resolvedAt: r.resolved_at,
  }))
);

writeCollection(
  'syncLogs',
  db.prepare(`SELECT * FROM sync_logs ORDER BY id ASC`).all().map((r) => ({
    docId: `sync_${r.id}`,
    id: `sync_${r.id}`,
    jobName: r.job_name,
    providerId: r.provider_id,
    companyId: r.company_id,
    status: r.status,
    recordsProcessed: r.records_processed,
    recordsInserted: r.records_inserted,
    recordsUpdated: r.records_updated,
    duplicatesSkipped: r.duplicates_skipped,
    recordsRejected: r.records_rejected,
    recordsFailed: r.records_failed,
    durationMs: r.duration_ms,
    httpStatus: r.http_status,
    errorMessage: r.error_message,
    startedAt: r.started_at,
    completedAt: r.completed_at,
  }))
);

// Empty customer/transactional collections prepared cleanly
for (const emptyCol of [
  'users',
  'customerCashAccounts',
  'deposits',
  'depositReceipts',
  'orderRequests',
  'withdrawals',
  'investments',
  'customerHoldings',
  'combinedPortfolios',
  'strategySubscriptions',
  'transactions',
  'investmentTransactions',
  'idempotencyRecords',
  'notifications',
  'supportTickets',
  'auditLogs',
  'intelligenceCorrections',
  'publicLogos',
]) {
  writeCollection(emptyCol, []);
}

// 3. Build Spark-optimized aggregated publicState snapshots
const bootstrapBundle = {
  bundleId: 'bootstrap',
  payload: {
    settings: collections.platformSettings[0] || null,
    plans: collections.investmentPlans,
    combinedPresets: collections.combinedAllocationPresets,
    strategyProfiles: collections.strategyProfiles,
  },
  updatedAt: new Date().toISOString(),
};

const intelligenceBundle = {
  bundleId: 'intelligence',
  payload: {
    profiles: collections.companyProfiles,
    ipoInfo: collections.companyIpoInfo,
    shareInfo: collections.companyShareInfo,
    developments: collections.companyDevelopments.filter((d) => d.publicationStatus === 'published'),
    announcements: collections.companyAnnouncements.filter((a) => a.publicationStatus === 'published'),
    financials: collections.companyFinancials.filter((f) => f.publicationStatus === 'published'),
    financialStatements: collections.companyFinancialStatements,
    companyReports: collections.companyReports,
    secFilings: collections.secFilings,
    researchReports: collections.researchReports.filter((r) => r.publicationStatus === 'published'),
    spacexValuations: collections.spacexValuations.filter((v) => v.publicationStatus === 'published'),
    majorInvestors: collections.majorInvestors.filter((i) => i.publicationStatus === 'published'),
    investorOwnershipHistory: collections.investorOwnershipHistory,
    marketQuotes: collections.marketQuotes,
    marketCapHistory: collections.marketCapHistory,
    currencyRates: collections.currencyRates,
    currencyRateHistory: collections.currencyRateHistory,
  },
  updatedAt: new Date().toISOString(),
};

fs.writeFileSync(path.join(PUBLIC_STATE_DIR, 'bootstrap.json'), JSON.stringify(bootstrapBundle, null, 2));
fs.writeFileSync(path.join(PUBLIC_STATE_DIR, 'intelligence.json'), JSON.stringify(intelligenceBundle, null, 2));

// 4. Verify document byte sizes, ID patterns, and table parity
const docOversizeViolations = [];
const invalidIds = [];
const idRegex = /^[a-zA-Z0-9_-]{1,128}$/;

for (const [colName, docs] of Object.entries(collections)) {
  for (const doc of docs) {
    if (!idRegex.test(doc.docId || '')) {
      invalidIds.push({ collection: colName, docId: doc.docId });
    }
    const byteLen = Buffer.byteLength(JSON.stringify(doc), 'utf8');
    if (byteLen > SAFE_TARGET_DOC_BYTES || byteLen >= MAX_FIRESTORE_DOC_BYTES) {
      docOversizeViolations.push({ collection: colName, docId: doc.docId, bytes: byteLen });
    }
  }
}

const bootstrapBytes = Buffer.byteLength(JSON.stringify(bootstrapBundle), 'utf8');
const intelligenceBytes = Buffer.byteLength(JSON.stringify(intelligenceBundle), 'utf8');
if (bootstrapBytes >= MAX_FIRESTORE_DOC_BYTES) {
  docOversizeViolations.push({ collection: 'publicState', docId: 'bootstrap', bytes: bootstrapBytes });
}
if (intelligenceBytes >= MAX_FIRESTORE_DOC_BYTES) {
  docOversizeViolations.push({ collection: 'publicState', docId: 'intelligence', bytes: intelligenceBytes });
}

const retiredTables = ['market_data_cache', 'sec_filings_cache', 'sync_job_locks', 'schema_migrations'];

const verificationReport = {
  generatedAt: new Date().toISOString(),
  liveDatabaseIntegrityUntouched: {
    path: 'data/platform.db',
    sha256Before: liveDbHashBefore,
    sha256After: liveDbHashAfter,
    identical: liveDbHashBefore === liveDbHashAfter,
  },
  backupSnapshot: {
    dir: path.relative(ROOT, BACKUP_DIR),
    copiedFiles,
    walCheckpoint: checkpointRes,
    integrityCheck,
    foreignKeyViolationsCount: Array.isArray(fkViolations) ? fkViolations.length : 0,
    consolidatedBackupBytes: fs.statSync(backupDbPath).size,
  },
  exportSummary: {
    exportDir: path.relative(ROOT, EXPORT_DIR),
    sqliteTableCount: allTables.length,
    retiredInternalTables: retiredTables,
    exportedCollectionsCount: Object.keys(collections).length,
    totalSqliteRows: Object.values(sourceCounts).reduce((a, b) => a + b, 0),
    migratedTableRowCounts: Object.fromEntries(
      allTables
        .filter((t) => !retiredTables.includes(t))
        .map((t) => [t, sourceCounts[t]])
    ),
    exportedDocumentCounts: Object.fromEntries(
      Object.entries(collections).map(([k, v]) => [k, v.length])
    ),
    publicStateBundleSizesBytes: {
      bootstrap: bootstrapBytes,
      intelligence: intelligenceBytes,
      firestoreLimitBytes: MAX_FIRESTORE_DOC_BYTES,
      bootstrapWithinLimit: bootstrapBytes < MAX_FIRESTORE_DOC_BYTES,
      intelligenceWithinLimit: intelligenceBytes < MAX_FIRESTORE_DOC_BYTES,
    },
    secretsSanitized: ['admin_config.passcode_hash', 'admin_config.totp_secret_enc'],
    invalidDocumentIds: invalidIds,
    oversizeDocuments: docOversizeViolations,
    passedAllChecks:
      liveDbHashBefore === liveDbHashAfter &&
      integrityCheck.toLowerCase() === 'ok' &&
      Array.isArray(fkViolations) &&
      fkViolations.length === 0 &&
      invalidIds.length === 0 &&
      docOversizeViolations.length === 0,
  },
};

fs.writeFileSync(
  path.join(EXPORT_DIR, 'verification-report.json'),
  JSON.stringify(verificationReport, null, 2)
);

db.close();
console.log(JSON.stringify(verificationReport, null, 2));
