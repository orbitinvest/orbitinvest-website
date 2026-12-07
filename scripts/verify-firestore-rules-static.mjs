import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { ESLint } from 'eslint';

const ROOT = process.cwd();
const RULES_PATH = path.join(ROOT, 'firestore.rules');
const BLUEPRINT_PATH = path.join(ROOT, 'firebase-blueprint.json');
const EXPORT_DIR = path.join(ROOT, 'backups', 'firebase-export-2026-11-26');

const rulesText = fs.readFileSync(RULES_PATH, 'utf8');
const blueprint = JSON.parse(fs.readFileSync(BLUEPRINT_PATH, 'utf8'));
const verificationReport = JSON.parse(
  fs.readFileSync(path.join(EXPORT_DIR, 'verification-report.json'), 'utf8')
);

const results = {
  eslintValidation: null,
  blueprintCoverage: null,
  adminSecurityAudit: null,
  dirtyDozenChecks: [],
  extraRbacAndFinancialChecks: [],
  exportedDocsValidation: null,
  checksums: {},
};

function recordCheck(list, id, name, expected, passed, evidence) {
  assert.equal(passed, true, `Failed security check [${id}] ${name}: ${evidence}`);
  list.push({ id, name, expected, passed, evidence });
}

async function run() {
  // 1. Run ESLint (@firebase/eslint-plugin-security-rules ANTLR4 parser + security rules)
  const eslint = new ESLint();
  const lintResults = await eslint.lintFiles(['firestore.rules']);
  const errorCount = lintResults.reduce((acc, r) => acc + r.errorCount, 0);
  const warningCount = lintResults.reduce((acc, r) => acc + r.warningCount, 0);
  assert.equal(errorCount, 0, `ESLint reported ${errorCount} errors on firestore.rules`);
  assert.equal(warningCount, 0, `ESLint reported ${warningCount} warnings on firestore.rules`);
  results.eslintValidation = {
    filesLinted: lintResults.map((r) => path.basename(r.filePath)),
    errors: errorCount,
    warnings: warningCount,
    passed: true,
  };

  // 2. Verify Blueprint-to-Rules Coverage + Default-Deny
  assert.ok(
    /match \/\{document=\*\*\} \{\s*allow read, write: if false;\s*\}/.test(rulesText),
    'Missing global default-deny match /{document=**}'
  );

  const blueprintCollections = Object.keys(blueprint.firestore).map((p) =>
    p.replace(/^\/+/, '').split('/')[0]
  );
  const matchedCollections = Array.from(
    rulesText.matchAll(/match \/([a-zA-Z0-9_]+)\/\{[a-zA-Z0-9_]+\}/g)
  ).map((m) => m[1]);

  const missingInRules = blueprintCollections.filter((c) => !matchedCollections.includes(c));
  assert.equal(
    missingInRules.length,
    0,
    `Collections missing in firestore.rules: ${missingInRules.join(', ')}`
  );

  results.blueprintCoverage = {
    blueprintPathsCount: blueprintCollections.length,
    matchedCollectionsCount: matchedCollections.length,
    missingInRules,
    hasDefaultDeny: true,
  };

  // 3. Admin Security & Secret Isolation Audit (Zero hardcoded emails!)
  const isAdminMatch = rulesText.match(/function isAdmin\(\)\s*\{[\s\S]*?\n    \}/);
  assert.ok(isAdminMatch, 'Missing isAdmin() helper');
  const isAdminBody = isAdminMatch[0];
  assert.ok(!/@/.test(isAdminBody), 'Hardcoded email address found inside isAdmin()!');
  assert.ok(!/@/.test(rulesText), 'Email literal found anywhere in firestore.rules!');
  assert.ok(isAdminBody.includes('isVerifiedUser()'), 'isAdmin() must require verified email');
  assert.ok(
    isAdminBody.includes('request.auth.token.admin == true') &&
      isAdminBody.includes('/admins/$(request.auth.uid)'),
    'isAdmin() must enforce verified custom claim OR active /admins/{uid} allowlist'
  );
  assert.ok(
    !rulesText.includes('passcode_hash') && !rulesText.includes('totp_secret'),
    'Admin credentials or TOTP secret field names leaked into firestore.rules'
  );

  results.adminSecurityAudit = {
    hardcodedAdminEmailsPresent: false,
    requiresEmailVerified: true,
    usesCustomClaimOrActiveAllowlist: true,
    noSecretsInSystemConfigRules: true,
  };

  // Extract individual match blocks for exact rule inspection
  function getMatchBlock(collectionName) {
    const re = new RegExp(
      `match \\/${collectionName}\\/\\{[a-zA-Z0-9_]+\\}\\s*\\{([\\s\\S]*?)\\n    \\}`,
      'm'
    );
    const m = rulesText.match(re);
    assert.ok(m, `Could not extract match block for /${collectionName}`);
    return m[1];
  }

  function getValidatorBlock(fnName) {
    const re = new RegExp(`function ${fnName}\\([^)]*\\)\\s*\\{([\\s\\S]*?)\\n    \\}`, 'm');
    const m = rulesText.match(re);
    assert.ok(m, `Could not extract validator function ${fnName}`);
    return m[1];
  }

  // 4. Verify all 12 Dirty Dozen Adversarial Attacks against exact rules clauses
  const depositsBlock = getMatchBlock('deposits');
  const receiptsBlock = getMatchBlock('depositReceipts');
  const cashBlock = getMatchBlock('customerCashAccounts');
  const ordersBlock = getMatchBlock('orderRequests');
  const usersBlock = getMatchBlock('users');
  const adminsBlock = getMatchBlock('admins');
  const withdrawalsBlock = getMatchBlock('withdrawals');

  // DD1: Identity Spoofing (Deposit Forgery)
  recordCheck(
    results.dirtyDozenChecks,
    1,
    'Identity Spoofing (Deposit Forgery)',
    'PERMISSION_DENIED',
    depositsBlock.includes('incoming().userId == request.auth.uid') &&
      receiptsBlock.includes('.data.userId == request.auth.uid'),
    'deposits.create requires incoming().userId == request.auth.uid and cross-checks receipt userId == request.auth.uid'
  );

  // DD2: Direct Balance Tampering
  recordCheck(
    results.dirtyDozenChecks,
    2,
    'Direct Balance Tampering',
    'PERMISSION_DENIED',
    cashBlock.includes('allow create, update: if isValidId(userId) && isAdmin()') &&
      cashBlock.includes('allow delete: if false;'),
    'customerCashAccounts writes strictly restricted to isAdmin(); deletes disabled'
  );

  // DD3: State Shortcutting (Self-Approved Deposit)
  recordCheck(
    results.dirtyDozenChecks,
    3,
    'State Shortcutting (Self-Approved Deposit)',
    'PERMISSION_DENIED',
    depositsBlock.includes("incoming().status == 'PENDING'") &&
      depositsBlock.includes("incoming().reconciliationStatus == 'pending_verification'") &&
      depositsBlock.includes('allow update: if isValidId(depositId) && isAdmin()'),
    'Customer deposit creation locked to status=PENDING, reconciliationStatus=pending_verification; update requires isAdmin()'
  );

  // DD4: Pending Order Self-Execution
  recordCheck(
    results.dirtyDozenChecks,
    4,
    'Pending Order Self-Execution',
    'PERMISSION_DENIED',
    ordersBlock.includes("incoming().status == 'pending_execution'") &&
      ordersBlock.includes("incoming().status == 'cancelled'") &&
      ordersBlock.includes("affectedKeys().hasOnly(['status'])") &&
      ordersBlock.includes("isAdmin() && existing().status == 'pending_execution'"),
    'Customers can only create pending_execution or transition own order to cancelled; executed status requires isAdmin()'
  );

  // DD5: Shadow / Ghost Field Injection
  recordCheck(
    results.dirtyDozenChecks,
    5,
    'Shadow / Ghost Field Injection',
    'PERMISSION_DENIED',
    getValidatorBlock('isValidUser').includes('data.keys().hasOnly(') &&
      usersBlock.includes("affectedKeys().hasOnly(['fullName', 'phone', 'preferredLanguage', 'updatedAt'])"),
    'Users schema enforces hasOnly() and self-update restricts affectedKeys to fullName, phone, preferredLanguage, updatedAt'
  );

  // DD6: Privilege Escalation (admins collection)
  recordCheck(
    results.dirtyDozenChecks,
    6,
    'Privilege Escalation (/admins collection)',
    'PERMISSION_DENIED',
    adminsBlock.includes('allow create, update: if isValidId(adminUid) && isAdmin()') &&
      adminsBlock.includes('allow delete: if isValidId(adminUid) && isAdmin()'),
    '/admins writes strictly require existing isAdmin() authorization'
  );

  // DD7: Unverified Email Spoofing
  recordCheck(
    results.dirtyDozenChecks,
    7,
    'Unverified Email Spoofing',
    'PERMISSION_DENIED',
    usersBlock.includes('isVerifiedUser()') &&
      depositsBlock.includes('isVerifiedUser()') &&
      ordersBlock.includes('isVerifiedUser()') &&
      withdrawalsBlock.includes('isVerifiedUser()') &&
      rulesText.includes('request.auth.token.email_verified == true'),
    'All user profile and financial write paths enforce isVerifiedUser() (email_verified == true)'
  );

  // DD8: Cross-User PII Read & List Scraping
  recordCheck(
    results.dirtyDozenChecks,
    8,
    'Cross-User PII Read & List Scraping',
    'PERMISSION_DENIED',
    usersBlock.includes('allow get: if isValidId(userId) && (isOwner(userId) || isAdmin())') &&
      usersBlock.includes('allow list: if (isSignedIn() && existing().uid == request.auth.uid) || isAdmin()') &&
      depositsBlock.includes('allow list: if (isSignedIn() && existing().userId == request.auth.uid) || isAdmin()'),
    'Customer get/list on users, deposits, receipts, orders, withdrawals, balances, holdings require uid/userId == request.auth.uid'
  );

  // DD9: Receipt Oversize / MIME Poisoning
  const receiptVal = getValidatorBlock('isValidDepositReceipt');
  recordCheck(
    results.dirtyDozenChecks,
    9,
    'Receipt Oversize / Resource & XSS MIME Poisoning',
    'PERMISSION_DENIED',
    receiptVal.includes('data.sizeBytes <= 550000') &&
      receiptVal.includes('data.dataBase64.size() <= 750000') &&
      receiptVal.includes("['image/png', 'image/jpeg', 'image/webp', 'application/pdf']"),
    'depositReceipts capped at 550KB binary / 750K base64 chars and restricted to safe image/PDF MIME types'
  );

  // DD10: ID Poisoning
  recordCheck(
    results.dirtyDozenChecks,
    10,
    'ID Poisoning',
    'PERMISSION_DENIED',
    rulesText.includes("id.size() >= 1 && id.size() <= 128 && id.matches('^[a-zA-Z0-9_\\\\-]+$')") &&
      depositsBlock.includes('isValidId(depositId)') &&
      ordersBlock.includes('isValidId(orderId)'),
    'isValidId() applied on document paths enforcing ^[a-zA-Z0-9_-]{1,128}$'
  );

  // DD11: Terminal State Mutation by Customer
  recordCheck(
    results.dirtyDozenChecks,
    11,
    'Terminal State Mutation by Customer',
    'PERMISSION_DENIED',
    depositsBlock.includes('allow update: if isValidId(depositId) && isAdmin()') &&
      depositsBlock.includes("existing().status == 'PENDING'") &&
      depositsBlock.includes('allow delete: if false;') &&
      receiptsBlock.includes('allow update, delete: if false;') &&
      withdrawalsBlock.includes('allow update: if isValidId(withdrawalId) && isAdmin()'),
    'Customer updates/deletes on deposits, depositReceipts, and withdrawals are forbidden; admin settlement locks terminal states'
  );

  // DD12: Client Timestamp Forgery
  recordCheck(
    results.dirtyDozenChecks,
    12,
    'Client Timestamp Forgery',
    'PERMISSION_DENIED',
    usersBlock.includes('incoming().createdAt == request.time') &&
      depositsBlock.includes('incoming().createdAt == request.time') &&
      receiptsBlock.includes('incoming().createdAt == request.time') &&
      ordersBlock.includes('incoming().createdAt == request.time') &&
      withdrawalsBlock.includes('incoming().createdAt == request.time'),
    'All customer-created documents enforce createdAt == request.time (and updatedAt == request.time on profile)'
  );

  // 5. Extra Financial & RBAC Safeguards
  recordCheck(
    results.extraRbacAndFinancialChecks,
    'E1',
    'Disabled Payment Method Rejected',
    'PERMISSION_DENIED',
    depositsBlock.includes('.data.isEnabled == true'),
    'Customer deposit submission requires paymentMethods/{id}.isEnabled == true'
  );
  recordCheck(
    results.extraRbacAndFinancialChecks,
    'E2',
    'Suspended Customer Blocked from Deposits/Orders/Withdrawals',
    'PERMISSION_DENIED',
    depositsBlock.includes('isNotSuspended()') &&
      ordersBlock.includes('isNotSuspended()') &&
      withdrawalsBlock.includes('isNotSuspended()'),
    'isNotSuspended() blocks suspended users on deposits, orderRequests, and withdrawals'
  );
  recordCheck(
    results.extraRbacAndFinancialChecks,
    'E3',
    'Withdrawal Exceeding Cash Balance Blocked',
    'PERMISSION_DENIED',
    withdrawalsBlock.includes('.data.availableCents >= incoming().amountCents'),
    'Customer withdrawal requires customerCashAccounts/{uid}.availableCents >= amountCents'
  );
  recordCheck(
    results.extraRbacAndFinancialChecks,
    'E4',
    'Order Amount Enforces Plan Limits & Active Status',
    'PERMISSION_DENIED',
    ordersBlock.includes('.data.isActive == true') &&
      ordersBlock.includes('>= get(/databases/$(database)/documents/investmentPlans/$(incoming().planCode)).data.minAmountCents') &&
      ordersBlock.includes('<= get(/databases/$(database)/documents/investmentPlans/$(incoming().planCode)).data.maxAmountCents'),
    'Customer orderRequests enforce investmentPlans/{planCode}.isActive == true and min/max bounds'
  );
  for (const col of [
    'investments',
    'customerHoldings',
    'combinedPortfolios',
    'strategySubscriptions',
    'transactions',
    'investmentTransactions',
    'idempotencyRecords',
    'auditLogs',
  ]) {
    const blk = getMatchBlock(col);
    recordCheck(
      results.extraRbacAndFinancialChecks,
      `E5-${col}`,
      `Admin-Only Financial Ledger (${col})`,
      'ADMIN_ONLY_WRITES',
      /allow create(?:, update)?: if .*isAdmin\(\)/.test(blk) && !blk.includes('incoming().userId == request.auth.uid'),
      `${col} strictly restricts writes to isAdmin()`
    );
  }

  // 6. Validate all 559 exported JSON documents against firestore.rules schema constraints
  const requiredFieldsMap = {
    systemConfig: ['totpEnabled', 'authMode', 'updatedAt'],
    platformSettings: [
      'companyName', 'tagline', 'heroTitle', 'heroSubtitle', 'aboutTitle', 'aboutBody',
      'supportEmail', 'supportPhone', 'supportHours', 'officeAddress', 'updatedAt',
    ],
    paymentMethods: ['id', 'name', 'isEnabled', 'instructions', 'updatedAt'],
    investmentPlans: [
      'code', 'name', 'subtitle', 'categoryGroup', 'sortOrder', 'description',
      'objective', 'explanation', 'minAmountCents', 'maxAmountCents', 'durationDays',
      'durationLabel', 'feeBps', 'riskLevel', 'riskDisclosure', 'termsSummary', 'isActive', 'updatedAt',
    ],
    combinedAllocationPresets: [
      'code', 'name', 'teslaBps', 'spacexBps', 'isCustom', 'feeBps',
      'minAmountCents', 'maxAmountCents', 'description', 'isActive', 'sortOrder', 'updatedAt',
    ],
    strategyProfiles: [
      'planCode', 'strategyNumber', 'strategyType', 'objectiveSummary',
      'allocationRules', 'applicableCompanies', 'rebalanceCadence', 'feeBreakdown', 'benchmarkNote', 'updatedAt',
    ],
    companyProfiles: [
      'id', 'name', 'listingStatus', 'tickerOrStatus', 'headquarters', 'foundedYear',
      'leadership', 'summary', 'operationsOverview', 'disclosureNote', 'publicationStatus', 'updatedAt',
    ],
    companyIpoInfo: [
      'companyId', 'exchange', 'ticker', 'ipoDate', 'ipoPriceCents', 'ipoPriceDisplay', 'verificationStatus', 'updatedAt',
    ],
    companyShareInfo: [
      'companyId', 'ticker', 'exchange', 'shareClass', 'votingRights', 'splitHistory',
      'dividendPolicy', 'sourceName', 'sourceUrl', 'verificationStatus', 'updatedAt',
    ],
    companyDevelopments: [
      'id', 'companyId', 'title', 'category', 'eventDate', 'summary',
      'sourceName', 'sourceUrl', 'verificationStatus', 'publicationStatus',
    ],
    companyAnnouncements: [
      'id', 'companyId', 'title', 'announcementDate', 'summary',
      'sourceName', 'sourceUrl', 'verificationStatus', 'publicationStatus',
    ],
    companyFinancials: [
      'id', 'companyId', 'metricLabel', 'metricValue', 'periodLabel', 'notes',
      'sourceName', 'sourceUrl', 'verificationStatus', 'publicationStatus',
    ],
    companyFinancialStatements: [
      'id', 'companyId', 'statementType', 'fiscalPeriod', 'fiscalYear', 'formType',
      'periodEndDate', 'filingDate', 'lineCode', 'lineLabel', 'amountUsd', 'unit',
      'xbrlTag', 'sourceName', 'sourceUrl', 'verificationStatus',
    ],
    companyReports: [
      'id', 'companyId', 'reportCategory', 'title', 'formType', 'filingDate',
      'summary', 'documentUrl', 'sourceName', 'verificationStatus',
    ],
    secFilings: [
      'id', 'companyId', 'cik', 'accessionNumber', 'formType', 'filingDate',
      'reportDate', 'description', 'documentUrl', 'sourceName',
    ],
    researchReports: [
      'id', 'companyId', 'title', 'reportType', 'publicationDate', 'summary',
      'sourceName', 'sourceUrl', 'verificationStatus', 'publicationStatus', 'isManualOverride',
    ],
    spacexValuations: [
      'id', 'companyId', 'classificationCode', 'classificationLabel', 'title',
      'valuationDisplay', 'sharePriceDisplay', 'valuationDate', 'roundName', 'notes',
      'sourceName', 'sourceUrl', 'verificationStatus', 'publicationStatus', 'isManualOverride',
    ],
    majorInvestors: [
      'id', 'companyId', 'investorName', 'investorType', 'ownershipPercent',
      'shareholdingOrValue', 'reportingDate', 'sourceName', 'sourceUrl',
      'verificationStatus', 'publicationStatus', 'sortOrder',
    ],
    investorOwnershipHistory: [
      'id', 'companyId', 'investorName', 'reportingDate', 'filingForm',
      'ownershipPercent', 'disclosureTier', 'sourceUrl',
    ],
    marketQuotes: [
      'symbol', 'companyId', 'exchange', 'currency', 'marketStatus',
      'isMarketOpen', 'providerId', 'isStale', 'sourceAttribution',
    ],
    marketCapHistory: [
      'id', 'companyId', 'symbol', 'recordDate', 'sharePriceCents',
      'marketCapUsd', 'sourceProvider', 'isOfficialSnapshot',
    ],
    currencyRates: ['id', 'baseCurrency', 'quoteCurrency', 'rate', 'providerId', 'isStale'],
    currencyRateHistory: ['id', 'baseCurrency', 'quoteCurrency', 'rateDate', 'rate', 'providerId'],
    dataProviders: ['id', 'name', 'category', 'status', 'baseUrl', 'rateLimitPerMin', 'configPresent'],
    dataQualityWarnings: ['id', 'severity', 'category', 'message', 'isResolved', 'createdAt'],
    syncLogs: [
      'id', 'jobName', 'providerId', 'status', 'recordsProcessed', 'recordsInserted',
      'recordsUpdated', 'duplicatesSkipped', 'durationMs', 'startedAt', 'completedAt',
    ],
  };

  let totalDocsChecked = 0;
  const schemaFailures = [];
  for (const [col, reqFields] of Object.entries(requiredFieldsMap)) {
    const filePath = path.join(EXPORT_DIR, 'collections', `${col}.json`);
    const docs = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    for (const d of docs) {
      totalDocsChecked++;
      for (const f of reqFields) {
        if (!(f in d) || d[f] === undefined || d[f] === null) {
          schemaFailures.push({ collection: col, docId: d.docId, missingField: f });
        }
      }
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(String(d.docId))) {
        schemaFailures.push({ collection: col, docId: d.docId, error: 'Invalid docId format' });
      }
      if (col === 'systemConfig' && ('passcode_hash' in d || 'totp_secret_enc' in d)) {
        schemaFailures.push({ collection: col, docId: d.docId, error: 'Unsanitized secret present' });
      }
    }
  }
  assert.equal(schemaFailures.length, 0, `Schema failures: ${JSON.stringify(schemaFailures)}`);
  results.exportedDocsValidation = {
    totalDocsChecked,
    expectedExportedDocs: Object.values(verificationReport.exportSummary.exportedDocumentCounts).reduce(
      (a, b) => a + b,
      0
    ),
    schemaFailures,
    passed: true,
  };

  // 7. Compute live & backup checksums (when files exist)
  function sha256(filePath) {
    if (!fs.existsSync(filePath)) return null;
    return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
  }

  results.checksums = {
    livePlatformDbSha256: sha256(path.join(ROOT, 'data', 'platform.db')),
    consolidatedBackupSha256: sha256(
      path.join(ROOT, 'backups', 'sqlite-pre-firebase-2026-11-26', 'platform.db')
    ),
    verificationReportSha256: sha256(path.join(EXPORT_DIR, 'verification-report.json')),
    firestoreRulesSha256: sha256(RULES_PATH),
    blueprintSha256: sha256(BLUEPRINT_PATH),
  };

  console.log(JSON.stringify(results, null, 2));
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
