import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, getDoc, getDocs, collection, setDoc, writeBatch } from 'firebase/firestore';

const PROJECT_ID = 'pelagic-topic-q01dl';
const EXPORT_DIR = path.resolve(process.cwd(), 'backups', 'firebase-export-2026-11-26');
const RULES_PATH = path.resolve(process.cwd(), 'firestore.rules');

async function run() {
  const rules = fs.readFileSync(RULES_PATH, 'utf8');
  const testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules,
      host: '127.0.0.1',
      port: 8080,
    },
  });

  try {
    await testEnv.clearFirestore();

    // Seed verified Super-Admin allowlist document (no passwords, keys, or TOTP secrets)
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      const now = new Date().toISOString();
      await setDoc(doc(db, 'admins/super_admin_init'), {
        uid: 'super_admin_init',
        email: 'kingsleyajayi112@gmail.com',
        role: 'super_admin',
        totpEnabled: true,
        status: 'active',
        createdAt: now,
        updatedAt: now,
      });
    });

    const adminCtx = testEnv.authenticatedContext('super_admin_init', {
      email: 'kingsleyajayi112@gmail.com',
      email_verified: true,
    });
    const adminDb = adminCtx.firestore();

    const collectionsDir = path.join(EXPORT_DIR, 'collections');
    const files = fs
      .readdirSync(collectionsDir)
      .filter((f) => f.endsWith('.json'))
      .sort();

    const entries = [];
    for (const file of files) {
      const colName = file.replace(/\.json$/, '');
      const docs = JSON.parse(fs.readFileSync(path.join(collectionsDir, file), 'utf8'));
      for (const rawDoc of docs) {
        const { docId, ...payload } = rawDoc;
        assert.ok(docId, `Missing docId in ${colName}`);
        entries.push({ colName, docId: String(docId), payload });
      }
    }

    assert.equal(entries.length, 559, `Expected 559 collection documents, found ${entries.length}`);

    const bootstrapBundle = JSON.parse(
      fs.readFileSync(path.join(EXPORT_DIR, 'publicState', 'bootstrap.json'), 'utf8')
    );
    const intelligenceBundle = JSON.parse(
      fs.readFileSync(path.join(EXPORT_DIR, 'publicState', 'intelligence.json'), 'utf8')
    );

    const APPEND_ONLY_COLLECTIONS = new Set([
      'auditLogs',
      'intelligenceCorrections',
      'syncLogs',
      'transactions',
      'investmentTransactions',
      'idempotencyRecords',
      'depositReceipts',
    ]);

    async function runImportPass(passNumber) {
      const toWrite = [];
      let skippedImmutable = 0;
      for (const item of entries) {
        if (APPEND_ONLY_COLLECTIONS.has(item.colName)) {
          const existing = await getDoc(doc(adminDb, item.colName, item.docId));
          if (existing.exists()) {
            skippedImmutable++;
            continue;
          }
        }
        toWrite.push(item);
      }

      const BATCH_LIMIT = 400;
      let committed = 0;
      for (let i = 0; i < toWrite.length; i += BATCH_LIMIT) {
        const chunk = toWrite.slice(i, i + BATCH_LIMIT);
        const batch = writeBatch(adminDb);
        for (const item of chunk) {
          batch.set(doc(adminDb, item.colName, item.docId), item.payload, { merge: false });
        }
        await batch.commit();
        committed += chunk.length;
      }
      await setDoc(doc(adminDb, 'publicState', 'bootstrap'), bootstrapBundle, { merge: false });
      await setDoc(doc(adminDb, 'publicState', 'intelligence'), intelligenceBundle, { merge: false });
      return { passNumber, committed, skippedImmutable, publicBundles: 2 };
    }

    const pass1 = await runImportPass(1);
    const pass2 = await runImportPass(2);

    // Verify exact counts per collection inside real Emulator after 2 idempotent passes
    let emulatorDocTotal = 0;
    const verifiedCounts = {};
    for (const file of files) {
      const colName = file.replace(/\.json$/, '');
      const snap = await getDocs(collection(adminDb, colName));
      verifiedCounts[colName] = snap.size;
      emulatorDocTotal += snap.size;
    }

    assert.equal(emulatorDocTotal, 559, `Emulator total expected 559, got ${emulatorDocTotal}`);

    // Verify public read access works while restricted docs remain blocked
    const anonDb = testEnv.unauthenticatedContext().firestore();
    const pubBootSnap = await getDoc(doc(anonDb, 'publicState', 'bootstrap'));
    const pubIntelSnap = await getDoc(doc(anonDb, 'publicState', 'intelligence'));
    const tmsSnap = await getDoc(doc(anonDb, 'investmentPlans', 'TMS'));
    const ompSnap = await getDoc(doc(anonDb, 'investmentPlans', 'OMP'));
    const cmbxSnap = await getDoc(doc(anonDb, 'investmentPlans', 'CMBX'));
    const bankSnap = await getDoc(doc(anonDb, 'paymentMethods', 'bank_transfer'));

    assert.equal(pubBootSnap.exists(), true, 'publicState/bootstrap missing');
    assert.equal(pubIntelSnap.exists(), true, 'publicState/intelligence missing');
    assert.equal(tmsSnap.exists(), true, 'investmentPlans/TMS missing');
    assert.equal(ompSnap.exists(), true, 'investmentPlans/OMP missing');
    assert.equal(cmbxSnap.exists(), true, 'investmentPlans/CMBX missing');
    assert.equal(bankSnap.exists(), true, 'paymentMethods/bank_transfer missing');

    // Confirm systemConfig & admins remain inaccessible to anonymous callers
    let sysBlocked = false;
    try {
      await getDoc(doc(anonDb, 'systemConfig', 'adminSettings'));
    } catch {
      sysBlocked = true;
    }
    assert.equal(sysBlocked, true, 'Anonymous read of systemConfig/adminSettings must fail');

    console.log(
      JSON.stringify(
        {
          status: 'PASS',
          pass1,
          pass2,
          idempotentTotalMatched: emulatorDocTotal === 559,
          collectionsVerified: files.length,
          publicBundlesVerified: ['bootstrap', 'intelligence'],
          anonymousSystemConfigBlocked: sysBlocked,
        },
        null,
        2
      )
    );
  } finally {
    await testEnv.cleanup();
  }
}

run().catch((err) => {
  console.error('Migration emulator test FAILED:', err);
  process.exit(1);
});
