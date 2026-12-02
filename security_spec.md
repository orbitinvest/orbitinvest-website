# ORBITINVEST — Firestore Security Specification (Phase 0 TDD)

## 1. Core Data Invariants
1. **Default-Deny Baseline:** Every Firestore path is denied unless explicitly matched and validated.
2. **Customer Balance & Ledger Immutability:** Customers can **never** create, modify, or delete `customerCashAccounts`, `investments`, `customerHoldings`, `combinedPortfolios`, `strategySubscriptions`, `transactions`, `investmentTransactions`, `idempotencyRecords`, or `auditLogs`. Only verified Administrators may write those collections via atomic `runTransaction()` operations.
3. **Deposit & Order State Separation:**
   - Customers may create `deposits` **only** with `status == "PENDING"`, `reconciliationStatus == "pending_verification"`, `userId == request.auth.uid`, positive integer `amountCents`, and no `reviewedAt`.
   - Customers may create `orderRequests` **only** with `status == "pending_execution"`, `userId == request.auth.uid`, valid basis points (`teslaBps + spacexBps + cashReserveBps == 10000`), and no `reviewedAt`.
   - Customers may create `withdrawals` **only** with `status == "pending"`, `reconciliationStatus == "pending"`, `userId == request.auth.uid`, and no `reviewedAt` or `adminNote`.
   - Customers cannot transition any of those documents to `APPROVED`, `executed`, `completed`, or `rejected`.
4. **PII & Receipt Isolation:** Customer profiles (`users/{uid}`) and uploaded receipts (`depositReceipts/{receiptId}`) are readable **only** by the owning verified customer (`request.auth.uid == userId`) or an Administrator. Unauthenticated or cross-user reads and queries return `PERMISSION_DENIED`.
5. **Spark File Size Caps:** `depositReceipts` and `publicLogos` enforce strict `sizeBytes <= 550000` and `dataBase64.size() <= 750000` checks so documents stay safely below Firestore's 1 MiB limit without requiring Firebase Storage (Blaze).
6. **Temporal Integrity & Path Hardening:** All document IDs match `^[a-zA-Z0-9_-]{1,128}$`, and all `createdAt` / `updatedAt` timestamps on client writes must equal `request.time` (except admin migration/sync writes where explicitly allowed during verified server-time or migration).

---

## 2. Adversarial "Dirty Dozen" Test Payloads (Expected: `PERMISSION_DENIED`)

1. **Identity Spoofing (Deposit Forgery):** Customer A (`uid_A`) creates `/deposits/dep_1` with `{ userId: "uid_B", status: "PENDING", ... }` -> **DENIED** (`data.userId == request.auth.uid` fails).
2. **Direct Balance Tampering:** Customer A writes `/customerCashAccounts/uid_A` setting `availableCents: 99999999` -> **DENIED** (customer write forbidden).
3. **State Shortcutting (Self-Approved Deposit):** Customer A creates `/deposits/dep_2` with `{ userId: "uid_A", status: "APPROVED", reconciliationStatus: "reconciled", ... }` -> **DENIED**.
4. **Pending Order Self-Execution:** Customer A updates `/orderRequests/ord_1` changing `status: "pending_execution"` to `"executed"` -> **DENIED** (only Admin can settle `orderRequests`).
5. **Shadow / Ghost Field Injection:** Customer A updates `/users/uid_A` adding `{ fullName: "Alice", status: "active", role: "admin" }` or `{ emailVerified: true }` -> **DENIED** (`affectedKeys().hasOnly(['fullName', 'phone', 'preferredLanguage', 'updatedAt'])` rejects ghost keys).
6. **Privilege Escalation (`admins` collection):** Customer A attempts to create `/admins/uid_A` with `{ role: "super_admin", ... }` -> **DENIED** (only existing verified Admin can manage `/admins`).
7. **Unverified Email Spoofing:** User signs up with Email/Password (`email_verified: false`), attempts to create a deposit or update profile -> **DENIED** (`request.auth.token.email_verified == true` required).
8. **Cross-User PII Read & List Scraping:** Customer A attempts `get(/users/uid_B)` or `list(/deposits)` without filtering `where("userId", "==", "uid_A")` -> **DENIED**.
9. **Receipt Oversize / Resource Poisoning:** Customer A submits `/depositReceipts/rec_big` with `dataBase64` exceeding 750,000 chars or invalid `mimeType: "text/html"` -> **DENIED**.
10. **ID Poisoning:** Client requests `create` on `/deposits/` with a 500-char ID containing `/` or spaces -> **DENIED** (`isValidId` fails).
11. **Terminal State Mutation by Customer:** Customer A attempts to alter a `REJECTED` or `APPROVED` deposit or `completed` withdrawal -> **DENIED**.
12. **Client Timestamp Forgery:** Customer A creates `/orderRequests/ord_backdated` with `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time` -> **DENIED**.
