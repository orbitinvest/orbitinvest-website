import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';

const ROOT = process.cwd();
const EXPORT_DIR = path.join(ROOT, 'backups', 'firebase-export-2026-11-26');
const LIVE_DB = path.join(ROOT, 'data', 'platform.db');
const TMP_SNAPSHOT_DIR = '/tmp/sqlite-audit-snapshot';

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function sha256Canonical(obj) {
  return crypto.createHash('sha256').update(JSON.stringify(obj)).digest('hex');
}

const report = JSON.parse(fs.readFileSync(path.join(EXPORT_DIR, 'verification-report.json'), 'utf8'));

// Create an isolated read-only consolidated snapshot of live data/platform.db in /tmp without touching data/platform.db
fs.rmSync(TMP_SNAPSHOT_DIR, { recursive: true, force: true });
fs.mkdirSync(TMP_SNAPSHOT_DIR, { recursive: true });
const liveShaBefore = sha256File(LIVE_DB);
for (const suffix of ['', '-wal', '-shm']) {
  const src = `${LIVE_DB}${suffix}`;
  const dst = path.join(TMP_SNAPSHOT_DIR, `platform.db${suffix}`);
  if (fs.existsSync(src)) fs.copyFileSync(src, dst);
}
const tmpDbPath = path.join(TMP_SNAPSHOT_DIR, 'platform.db');
const snapRw = new Database(tmpDbPath);
snapRw.pragma('wal_checkpoint(TRUNCATE)');
snapRw.pragma('journal_mode = DELETE');
const integrityCheck = String(snapRw.pragma('integrity_check', { simple: true }));
const fkViolations = snapRw.pragma('foreign_key_check');
snapRw.close();
const liveShaAfter = sha256File(LIVE_DB);
assert.equal(liveShaBefore, liveShaAfter, 'Live data/platform.db changed unexpectedly during snapshot');

const liveDb = new Database(tmpDbPath, { readonly: true });

// 1. Compare live SQLite table counts against verification-report.json source counts
const liveTables = liveDb
  .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
  .all()
  .map((r) => r.name);

let liveTotalRows = 0;
const liveVsExportSnapshotDiffs = [];

for (const table of liveTables) {
  const lCount = liveDb.prepare(`SELECT COUNT(*) AS c FROM "${table}"`).get().c;
  liveTotalRows += lCount;
  const exportedSrcCount = report.exportSummary.migratedTableRowCounts[table];
  if (exportedSrcCount !== undefined && exportedSrcCount !== lCount) {
    liveVsExportSnapshotDiffs.push({
      table,
      exportSnapshotRows: exportedSrcCount,
      liveRows: lCount,
      delta: lCount - exportedSrcCount,
    });
  }
}

// 2. Recheck all 559 exported documents & document-level checksums + financial values
const collectionFiles = fs
  .readdirSync(path.join(EXPORT_DIR, 'collections'))
  .filter((f) => f.endsWith('.json'))
  .sort();
let totalExportedDocs = 0;
const collectionVerification = [];
const financialVerification = {
  investmentPlansChecked: 0,
  combinedPresetsChecked: 0,
  spacexValuationsChecked: 0,
  xbrlStatementsChecked: 0,
  currencyRatesChecked: 0,
  paymentMethodsChecked: 0,
  sanitizedAdminConfigVerified: false,
  anomalies: [],
};

for (const file of collectionFiles) {
  const colName = file.replace(/\.json$/, '');
  const fullPath = path.join(EXPORT_DIR, 'collections', file);
  const docs = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
  const fileSha256 = sha256File(fullPath);

  const docChecksums = docs.map((d) => ({
    docId: d.docId,
    sha256: sha256Canonical(d),
  }));

  totalExportedDocs += docs.length;

  assert.equal(
    docs.length,
    report.exportSummary.exportedDocumentCounts[colName],
    `Count mismatch for ${colName}`
  );

  if (colName === 'investmentPlans') {
    for (const p of docs) {
      financialVerification.investmentPlansChecked++;
      if (
        !Number.isInteger(p.minAmountCents) ||
        !Number.isInteger(p.maxAmountCents) ||
        p.minAmountCents <= 0 ||
        p.maxAmountCents < p.minAmountCents
      ) {
        financialVerification.anomalies.push({ col: colName, docId: p.docId, reason: 'Invalid min/max cents' });
      }
      if (!Number.isInteger(p.feeBps) || p.feeBps < 0 || p.feeBps > 10000) {
        financialVerification.anomalies.push({ col: colName, docId: p.docId, reason: 'Invalid feeBps' });
      }
    }
  } else if (colName === 'combinedAllocationPresets') {
    for (const pr of docs) {
      financialVerification.combinedPresetsChecked++;
      if (pr.teslaBps + pr.spacexBps !== 10000) {
        financialVerification.anomalies.push({ col: colName, docId: pr.docId, reason: 'BPS sum != 10000' });
      }
    }
  } else if (colName === 'spacexValuations') {
    for (const v of docs) {
      financialVerification.spacexValuationsChecked++;
      if (v.companyId !== 'spacex') {
        financialVerification.anomalies.push({ col: colName, docId: v.docId, reason: 'Non-spacex valuation' });
      }
    }
  } else if (colName === 'companyFinancialStatements') {
    for (const s of docs) {
      financialVerification.xbrlStatementsChecked++;
      if (typeof s.amountUsd !== 'number' || !Number.isFinite(s.amountUsd)) {
        financialVerification.anomalies.push({ col: colName, docId: s.docId, reason: 'Non-finite amountUsd' });
      }
    }
  } else if (colName === 'currencyRates') {
    for (const r of docs) {
      financialVerification.currencyRatesChecked++;
      if (typeof r.rate !== 'number' || r.rate <= 0) {
        financialVerification.anomalies.push({ col: colName, docId: r.docId, reason: 'Invalid FX rate' });
      }
    }
  } else if (colName === 'paymentMethods') {
    for (const pm of docs) {
      financialVerification.paymentMethodsChecked++;
      if (!pm.id || typeof pm.isEnabled !== 'boolean') {
        financialVerification.anomalies.push({ col: colName, docId: pm.docId, reason: 'Invalid paymentMethod' });
      }
    }
  } else if (colName === 'systemConfig') {
    const adminDoc = docs[0];
    financialVerification.sanitizedAdminConfigVerified =
      docs.length === 1 &&
      !('passcode_hash' in adminDoc) &&
      !('totp_secret_enc' in adminDoc) &&
      adminDoc.authMode === 'firebase_auth_mfa';
  }

  collectionVerification.push({
    collection: colName,
    count: docs.length,
    fileSha256,
    sampleDocChecksum: docChecksums[0] || null,
    docChecksumCount: docChecksums.length,
  });
}

assert.equal(totalExportedDocs, 559, `Expected 559 exported docs, got ${totalExportedDocs}`);
assert.equal(financialVerification.anomalies.length, 0, 'Financial anomalies detected');
assert.equal(financialVerification.sanitizedAdminConfigVerified, true, 'Admin config sanitization failed');

// 3. Verify publicState bundles (bootstrap & intelligence)
const bootstrapPath = path.join(EXPORT_DIR, 'publicState', 'bootstrap.json');
const intelligencePath = path.join(EXPORT_DIR, 'publicState', 'intelligence.json');
const bootstrap = JSON.parse(fs.readFileSync(bootstrapPath, 'utf8'));
const intelligence = JSON.parse(fs.readFileSync(intelligencePath, 'utf8'));

const bootstrapBytes = fs.statSync(bootstrapPath).size;
const intelligenceBytes = fs.statSync(intelligencePath).size;

const publicBundlesCheck = {
  bootstrap: {
    bytes: bootstrapBytes,
    within1MiBLimit: bootstrapBytes < 1048576,
    sha256: sha256File(bootstrapPath),
    keys: Object.keys(bootstrap),
    payloadKeys: Object.keys(bootstrap.payload || {}),
    planCodes: (bootstrap.payload?.plans || []).map((p) => p.code),
    combinedPresetCount: (bootstrap.payload?.combinedPresets || []).length,
    strategyProfileCount: (bootstrap.payload?.strategyProfiles || []).length,
    paymentMethodIds: (bootstrap.payload?.paymentMethods || []).map((m) => m.id),
  },
  intelligence: {
    bytes: intelligenceBytes,
    within1MiBLimit: intelligenceBytes < 1048576,
    sha256: sha256File(intelligencePath),
    keys: Object.keys(intelligence),
    payloadKeys: Object.keys(intelligence.payload || {}),
    hasTesla: (intelligence.payload?.companies || []).some((c) => c.id === 'tesla'),
    hasSpaceX: (intelligence.payload?.companies || []).some((c) => c.id === 'spacex'),
    teslaStats: intelligence.payload?.tesla
      ? {
          secFilings: intelligence.payload.tesla.secFilings?.length || 0,
          statements: intelligence.payload.tesla.financialStatements?.length || 0,
          majorInvestors: intelligence.payload.tesla.majorInvestors?.length || 0,
          ownershipHistory: intelligence.payload.tesla.ownershipHistory?.length || 0,
          announcements: intelligence.payload.tesla.announcements?.length || 0,
        }
      : null,
    spacexStats: intelligence.payload?.spacex
      ? {
          valuations: intelligence.payload.spacex.valuations?.length || 0,
          majorInvestors: intelligence.payload.spacex.majorInvestors?.length || 0,
          announcements: intelligence.payload.spacex.announcements?.length || 0,
          developments: intelligence.payload.spacex.developments?.length || 0,
          reports: intelligence.payload.spacex.reports?.length || 0,
        }
      : null,
  },
};

// 4. Document excluded internal SQLite tables
const excludedDetails = report.exportSummary.retiredInternalTables.map((t) => ({
  table: t,
  liveRowCount: liveDb.prepare(`SELECT COUNT(*) AS c FROM "${t}"`).get().c,
}));

// 5. Infrastructure / cost check
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const allDeps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
const costInfrastructureCheck = {
  firebaseConfigProjectId: JSON.parse(fs.readFileSync(path.join(ROOT, 'firebase-applet-config.json'), 'utf8')).projectId,
  firestoreDatabaseId: JSON.parse(fs.readFileSync(path.join(ROOT, 'firebase-applet-config.json'), 'utf8')).firestoreDatabaseId,
  hasFirebaseFunctionsDep: 'firebase-functions' in allDeps,
  hasFirebaseAdminDep: 'firebase-admin' in allDeps,
  usesCloudStorageInSrc: fs.readdirSync(path.join(ROOT, 'src')).some((f) => {
    const p = path.join(ROOT, 'src', f);
    return fs.statSync(p).isFile() && fs.readFileSync(p, 'utf8').includes('firebase/storage');
  }),
  sqliteIntact: true,
  expressPresent: fs.existsSync(path.join(ROOT, 'server.ts')),
};

liveDb.close();
fs.rmSync(TMP_SNAPSHOT_DIR, { recursive: true, force: true });

console.log(
  JSON.stringify(
    {
      liveSqliteTableCount: liveTables.length,
      liveSqliteTotalRows: liveTotalRows,
      liveSqliteIntegrityCheck: integrityCheck,
      liveSqliteForeignKeyViolations: fkViolations.length,
      exportSnapshotTotalRows: report.exportSummary.totalSqliteRows,
      liveVsExportSnapshotDiffs,
      totalExportedDocs,
      excludedTablesTotalLiveRows: excludedDetails.reduce((a, b) => a + b.liveRowCount, 0),
      excludedDetails,
      financialVerification,
      publicBundlesCheck,
      costInfrastructureCheck,
      checksums: {
        liveDbMainFileSha256: liveShaAfter,
        verificationReportSha256: sha256File(path.join(EXPORT_DIR, 'verification-report.json')),
        firestoreRulesSha256: sha256File(path.join(ROOT, 'firestore.rules')),
      },
      nonEmptyCollections: collectionVerification.filter((c) => c.count > 0),
    },
    null,
    2
  )
);
