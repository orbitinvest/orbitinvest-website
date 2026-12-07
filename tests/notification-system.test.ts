import fs from 'fs';
import path from 'path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ADMIN_ONLY_AUTHORITATIVE_EVENT_TYPES,
  ALL_NOTIFICATION_EVENT_TYPES,
  buildDeterministicNotificationId,
  CUSTOMER_SELF_EMITTABLE_EVENT_TYPES,
  DEFAULT_NOTIFICATION_SETTINGS,
  DEFAULT_NOTIFICATION_TEMPLATE_MAP,
  DEFAULT_NOTIFICATION_TEMPLATES,
  inferNotificationActionTab,
  inferNotificationCategory,
  isCategoryEnabledInSettings,
  matchesNotificationFilter,
  renderNotificationTemplate,
  sanitizeNotificationText,
} from '../src/lib/notificationCatalog';
import { buildServerNotificationCommitWrite } from '../server/notificationService';
import { dispatchRawEmailWithRetry } from '../server/emailService';
import { evaluateCustomerWithdrawalAccessGate } from '../src/lib/withdrawalGovernance';
import type { NotificationRecord } from '../src/types';

function makeSampleNotification(overrides: Partial<NotificationRecord> = {}): NotificationRecord {
  return {
    id: 1,
    docId: 'ntf_sample',
    user_id: 100,
    user_uid: 'user_abc',
    title: 'Sample Notification',
    message: 'Sample body',
    severity: 'info',
    is_read: 0,
    is_broadcast: false,
    created_at: new Date().toISOString(),
    ...overrides,
  };
}

describe('ORBITINVEST Centralized Customer Notification & Activity Management System', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    delete process.env.RESEND_API_KEY;
    delete process.env.SMTP_HOST;
    delete process.env.SMTP_USER;
    delete process.env.SMTP_PASS;
  });

  describe('1. Event Catalog, RBAC Split, Deduplication & Sanitization', () => {
    it('defines all 29 authoritative event types with zero overlap between customer-emittable and admin-only sets', () => {
      expect(ALL_NOTIFICATION_EVENT_TYPES.length).toBe(29);
      expect(DEFAULT_NOTIFICATION_TEMPLATES.length).toBe(29);

      const customerSet = new Set(CUSTOMER_SELF_EMITTABLE_EVENT_TYPES);
      const adminSet = new Set(ADMIN_ONLY_AUTHORITATIVE_EVENT_TYPES);

      for (const ev of customerSet) {
        expect(adminSet.has(ev)).toBe(false);
      }
      for (const ev of ALL_NOTIFICATION_EVENT_TYPES) {
        expect(DEFAULT_NOTIFICATION_TEMPLATE_MAP[ev]).toBeDefined();
        expect(DEFAULT_NOTIFICATION_TEMPLATE_MAP[ev].titleTemplate.length).toBeGreaterThan(3);
        expect(DEFAULT_NOTIFICATION_TEMPLATE_MAP[ev].messageTemplate.length).toBeGreaterThan(10);
      }

      // Critical financial approvals MUST be admin-only
      const criticalAdminOnly = [
        'deposit_approved',
        'balance_credited',
        'withdrawal_access_approved',
        'withdrawal_completed',
        'investment_approved',
        'investment_completed',
        'reward_credited',
        'membership_upgraded',
        'account_adjustment',
        'platform_announcement',
        'support_reply',
      ] as const;

      for (const ev of criticalAdminOnly) {
        expect(adminSet.has(ev)).toBe(true);
        expect(customerSet.has(ev)).toBe(false);
      }
    });

    it('generates deterministic, Firestore-safe notification IDs that prevent duplicates for the same event', () => {
      const idA = buildDeterministicNotificationId('deposit_approved', 'dep_12345', 'uid_customer_1');
      const idB = buildDeterministicNotificationId('deposit_approved', 'dep_12345', 'uid_customer_1');
      const idDifferentEvent = buildDeterministicNotificationId('deposit_submitted', 'dep_12345', 'uid_customer_1');
      const idDifferentEntity = buildDeterministicNotificationId('deposit_approved', 'dep_99999', 'uid_customer_1');

      expect(idA).toBe(idB);
      expect(idA).not.toBe(idDifferentEvent);
      expect(idA).not.toBe(idDifferentEntity);
      expect(idA).toMatch(/^[a-zA-Z0-9_-]{8,128}$/);
    });

    it('sanitizes sensitive credentials, API tokens, passwords, card numbers, and HTML markup from notification copy', () => {
      const dirty =
        '<script>alert(1)</script>Deposit OK. Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.aaa.bbb re_SecretResendKey1234567890 password=SuperSecret99! card 4532-1111-2222-3333';
      const cleaned = sanitizeNotificationText(dirty, 500);

      expect(cleaned).not.toContain('<script>');
      expect(cleaned).not.toContain('eyJhbGciOiJIUzI1Ni');
      expect(cleaned).not.toContain('re_SecretResendKey1234567890');
      expect(cleaned).not.toContain('SuperSecret99');
      expect(cleaned).not.toContain('4532-1111-2222-3333');
      expect(cleaned).toContain('[REDACTED_TOKEN]');
      expect(cleaned).toContain('[REDACTED_KEY]');
      expect(cleaned).toContain('[REDACTED]');
      expect(cleaned).toContain('••••3333');
    });

    it('renders notification templates with variable substitution and strips unresolved placeholders', () => {
      const title = renderNotificationTemplate('Deposit Approved — {{amount}}', {
        amount: '$2,500.00',
        reference: 'DEP-2026-009',
      });
      const message = renderNotificationTemplate(
        'Your deposit of {{amount}} (Ref: {{reference}}) was credited. Extra {{missing_token}}',
        { amount: '$2,500.00', reference: 'DEP-2026-009' },
      );

      expect(title).toBe('Deposit Approved — $2,500.00');
      expect(message).toContain('$2,500.00');
      expect(message).toContain('DEP-2026-009');
      expect(message).not.toContain('{{missing_token}}');
    });
  });

  describe('2. Filtering (All / Unread / Financial / Security), Deep-Link Tabs & Category Toggles', () => {
    it('accurately filters notifications across all, unread, financial, and security tabs', () => {
      const unreadFinancial = makeSampleNotification({
        id: 1,
        event_type: 'deposit_approved',
        category: 'financial',
        is_read: 0,
      });
      const readSecurity = makeSampleNotification({
        id: 2,
        event_type: 'email_verified',
        category: 'security',
        is_read: 1,
      });
      const unreadReward = makeSampleNotification({
        id: 3,
        event_type: 'reward_credited',
        category: 'rewards',
        is_read: 0,
      });
      const broadcastAnnouncement = makeSampleNotification({
        id: 4,
        user_id: null,
        user_uid: null,
        is_broadcast: true,
        event_type: 'platform_announcement',
        category: 'announcement',
        is_read: 0,
      });

      expect(matchesNotificationFilter(unreadFinancial, 'all')).toBe(true);
      expect(matchesNotificationFilter(unreadFinancial, 'unread')).toBe(true);
      expect(matchesNotificationFilter(unreadFinancial, 'financial')).toBe(true);
      expect(matchesNotificationFilter(unreadFinancial, 'security')).toBe(false);

      expect(matchesNotificationFilter(readSecurity, 'unread')).toBe(false);
      expect(matchesNotificationFilter(readSecurity, 'security')).toBe(true);
      expect(matchesNotificationFilter(readSecurity, 'financial')).toBe(false);

      // Rewards & investments are grouped under financial filter for customer activity auditing
      expect(matchesNotificationFilter(unreadReward, 'financial')).toBe(true);
      expect(matchesNotificationFilter(unreadReward, 'unread')).toBe(true);

      // Broadcasts appear in All, not personal Unread
      expect(matchesNotificationFilter(broadcastAnnouncement, 'all')).toBe(true);
      expect(matchesNotificationFilter(broadcastAnnouncement, 'unread')).toBe(false);
    });

    it('infers categories and navigation tabs for legacy notifications without explicit metadata', () => {
      const legacyWithdrawal = makeSampleNotification({
        title: 'Withdrawal Access Approved',
        message: 'Your withdrawal eligibility is now active.',
      });
      expect(inferNotificationCategory(legacyWithdrawal)).toBe('financial');
      expect(inferNotificationActionTab(legacyWithdrawal)).toBe('withdrawals');

      const legacySecurity = makeSampleNotification({
        title: 'Password Reset Alert',
        message: 'Security verification code requested.',
      });
      expect(inferNotificationCategory(legacySecurity)).toBe('security');
      expect(inferNotificationActionTab(legacySecurity)).toBe('overview');

      const legacySupport = makeSampleNotification({
        title: 'Support Desk Reply',
        message: 'An advisor replied to your inquiry.',
      });
      expect(inferNotificationCategory(legacySupport)).toBe('support');
      expect(inferNotificationActionTab(legacySupport)).toBe('support');
    });

    it('respects Super Admin notification category toggles', () => {
      const mutedAnnouncements = { ...DEFAULT_NOTIFICATION_SETTINGS, announcementsEnabled: false };
      expect(isCategoryEnabledInSettings('announcement', mutedAnnouncements)).toBe(false);
      expect(isCategoryEnabledInSettings('financial', mutedAnnouncements)).toBe(true);
      expect(isCategoryEnabledInSettings('security', mutedAnnouncements)).toBe(true);
    });
  });

  describe('3. Atomic Server Notification Commit Write', () => {
    it('constructs an atomic Firestore REST write with currentDocument.exists=false and REQUEST_TIME', () => {
      const built = buildServerNotificationCommitWrite({
        userId: 'uid_tier_member_1',
        eventType: 'reward_claimed',
        relatedEntityType: 'tierRewardClaims',
        relatedEntityId: 'trc_abc123',
        title: 'Gold Tier Reward Claimed',
        message: 'Claimed $250.00 Gold reward.',
        amountCents: 25000,
        currency: 'USD',
        transactionReference: 'TRC-ABC123',
      });

      expect(built.eventId).toMatch(/^ntf_/);
      expect(built.write.currentDocument).toEqual({ exists: false });

      const update = built.write.update as {
        name: string;
        fields: Record<string, { stringValue?: string; booleanValue?: boolean; integerValue?: string }>;
      };
      expect(update.name).toContain(`/documents/notifications/${built.eventId}`);
      expect(update.fields.userId.stringValue).toBe('uid_tier_member_1');
      expect(update.fields.eventId.stringValue).toBe(built.eventId);
      expect(update.fields.eventType.stringValue).toBe('reward_claimed');
      expect(update.fields.isBroadcast.booleanValue).toBe(false);
      expect(update.fields.isRead.booleanValue).toBe(false);
      expect(update.fields.amountCents.integerValue).toBe('25000');

      const transforms = built.write.updateTransforms as Array<{
        fieldPath: string;
        setToServerValue: string;
      }>;
      expect(transforms).toEqual([{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }]);
    });
  });

  describe('4. Email Delivery Retry & Honest Status Reporting', () => {
    it('retries transient 503 Resend errors and succeeds on the 3rd attempt', async () => {
      process.env.RESEND_API_KEY = 're_test_valid_key_placeholder';
      let calls = 0;
      vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
        calls += 1;
        if (calls < 3) {
          return new Response(JSON.stringify({ message: 'Temporary upstream overload' }), {
            status: 503,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({ id: 'email_123' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      });

      const result = await dispatchRawEmailWithRetry({
        to: 'investor@example.com',
        subject: 'ORBITINVEST Deposit Approved',
        text: 'Your deposit was approved.',
        html: '<p>Your deposit was approved.</p>',
        maxAttempts: 3,
        baseDelayMs: 0,
      });

      expect(calls).toBe(3);
      expect(result.sent).toBe(true);
      expect(result.deliveredVia).toBe('resend');
      expect(result.attempts).toBe(3);
    });

    it('does NOT retry permanent 403 errors and honestly reports delivery failure', async () => {
      process.env.RESEND_API_KEY = 're_test_invalid_key_placeholder';
      let calls = 0;
      vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
        calls += 1;
        return new Response(JSON.stringify({ message: 'Invalid API key' }), {
          status: 403,
          headers: { 'Content-Type': 'application/json' },
        });
      });

      const result = await dispatchRawEmailWithRetry({
        to: 'investor@example.com',
        subject: 'ORBITINVEST Test',
        text: 'Body',
        html: '<p>Body</p>',
        maxAttempts: 3,
        baseDelayMs: 0,
      });

      expect(calls).toBe(1);
      expect(result.sent).toBe(false);
      expect(result.deliveredVia).toBe('none');
      expect(result.attempts).toBe(1);
      expect(result.reason).toContain('403');
    });

    it('honestly reports unconfigured email transport without claiming delivery', async () => {
      const result = await dispatchRawEmailWithRetry({
        to: 'investor@example.com',
        subject: 'ORBITINVEST Test',
        text: 'Body',
        html: '<p>Body</p>',
        maxAttempts: 3,
        baseDelayMs: 0,
      });

      expect(result.sent).toBe(false);
      expect(result.deliveredVia).toBe('none');
      expect(result.attempts).toBe(0);
      expect(result.reason).toBe('email_transport_not_configured');
    });
  });

  describe('5. Withdrawal Access Approval Synchronization Integrity', () => {
    it('keeps withdrawal eligibility synchronized with Super Admin approval records', () => {
      const approvedGate = evaluateCustomerWithdrawalAccessGate({
        investments: [
          {
            id: 'inv_matured_1',
            status: 'completed',
            maturityAt: '2026-10-01T00:00:00.000Z',
            completedAt: '2026-10-02T00:00:00.000Z',
            superAdminCompletedBy: 'kingsleyajayi112@gmail.com',
          },
        ],
        withdrawalAccessApproved: true,
        withdrawalApprovedAt: '2026-12-06T00:00:00.000Z',
        withdrawalApprovedBy: 'kingsleyajayi112@gmail.com',
      });

      expect(approvedGate.withdrawalAccessApproved).toBe(true);
      expect(approvedGate.canAccessWithdrawalDashboard).toBe(true);
      expect(approvedGate.withdrawalEligibilityStatus).toBe('eligible');
    });
  });

  describe('6. Firebase Security Rules & Blueprint Audit', () => {
    const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
    const blueprintPath = path.resolve(process.cwd(), 'firebase-blueprint.json');
    const rulesContent = fs.readFileSync(rulesPath, 'utf8');
    const blueprintContent = fs.readFileSync(blueprintPath, 'utf8');
    const blueprintJson = JSON.parse(blueprintContent);

    it('enforces customer self-emittable notification boundaries and blocks all approval/credit spoofing in firestore.rules', () => {
      expect(rulesContent).toContain('function isCustomerSelfEmittableNotification(data, notifId)');
      expect(rulesContent).toContain('data.eventId == notifId');
      expect(rulesContent).toContain('data.createdAt == request.time');
      expect(rulesContent).toContain('data.isBroadcast == false');

      // Extract the function body to ensure NO admin-authoritative event type can be created by customers
      const fnStart = rulesContent.indexOf('function isCustomerSelfEmittableNotification(data, notifId)');
      const fnEnd = rulesContent.indexOf('function isValidNotificationTemplate(data, templateId)');
      expect(fnStart).toBeGreaterThan(-1);
      expect(fnEnd).toBeGreaterThan(fnStart);
      const selfEmitBlock = rulesContent.slice(fnStart, fnEnd);

      const forbiddenInCustomerRule = [
        'deposit_approved',
        'balance_credited',
        'withdrawal_access_approved',
        'withdrawal_completed',
        'investment_approved',
        'investment_completed',
        'reward_credited',
        'membership_upgraded',
        'account_adjustment',
        'platform_announcement',
        'support_reply',
      ];
      for (const forbidden of forbiddenInCustomerRule) {
        expect(selfEmitBlock).not.toContain(`'${forbidden}'`);
      }

      // Must verify real authoritative source records via existsAfter/getAfter
      expect(selfEmitBlock).toContain('existsAfter(/databases/$(database)/documents/deposits/');
      expect(selfEmitBlock).toContain('existsAfter(/databases/$(database)/documents/withdrawalRequests/');
      expect(selfEmitBlock).toContain('existsAfter(/databases/$(database)/documents/orderRequests/');
      expect(selfEmitBlock).toContain('existsAfter(/databases/$(database)/documents/supportTickets/');
    });

    it('restricts customer notification updates strictly to isRead/readAt and prevents deletion of financial notification history', () => {
      const notifMatchStart = rulesContent.indexOf('match /notifications/{notificationId}');
      const notifMatchEnd = rulesContent.indexOf('match /supportTickets/{ticketId}');
      expect(notifMatchStart).toBeGreaterThan(-1);
      expect(notifMatchEnd).toBeGreaterThan(notifMatchStart);
      const notifMatchBlock = rulesContent.slice(notifMatchStart, notifMatchEnd);

      expect(notifMatchBlock).toContain("hasOnly(['isRead', 'readAt'])");
      expect(notifMatchBlock).toContain('incoming().isRead == true');
      // Deletion allowed only for Super Admin broadcast notices so financial audit trails are preserved
      expect(notifMatchBlock).toContain('allow delete: if isValidId(notificationId) && isAdmin() && isSuperAdmin() && existing().isBroadcast == true;');
    });

    it('registers notificationTemplates, notificationSettings, notificationPreferences, and notificationDeliveryLogs in both rules and blueprint', () => {
      expect(rulesContent).toContain('match /notificationTemplates/{templateId}');
      expect(rulesContent).toContain('match /notificationSettings/{settingsId}');
      expect(rulesContent).toContain('match /notificationPreferences/{userId}');
      expect(rulesContent).toContain('match /notificationDeliveryLogs/{logId}');

      expect(blueprintJson.entities.NotificationTemplate).toBeDefined();
      expect(blueprintJson.entities.NotificationSettings).toBeDefined();
      expect(blueprintJson.entities.NotificationPreference).toBeDefined();
      expect(blueprintJson.entities.NotificationDeliveryLog).toBeDefined();
      expect(blueprintJson.firestore['/notificationTemplates/{templateId}']).toBeDefined();
      expect(blueprintJson.firestore['/notificationSettings/{settingsId}']).toBeDefined();
      expect(blueprintJson.firestore['/notificationPreferences/{userId}']).toBeDefined();
      expect(blueprintJson.firestore['/notificationDeliveryLogs/{logId}']).toBeDefined();
    });
  });
});
