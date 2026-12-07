import type {
  CustomerNotificationPreferences,
  NotificationActionTab,
  NotificationCategory,
  NotificationEventType,
  NotificationRecord,
  NotificationSettingsRecord,
  NotificationTemplateRecord,
} from '../types';

/**
 * Strict RBAC split:
 * - CUSTOMER_SELF_EMITTABLE_EVENT_TYPES: non-authoritative receipt or security events
 *   that a verified customer may emit ONLY for their own uid and ONLY tied to a real
 *   authoritative source record (never financial approvals, credits, or upgrades).
 * - ADMIN_ONLY_AUTHORITATIVE_EVENT_TYPES: financial approvals, balance credits,
 *   withdrawal access authorizations, investment executions, reward credits, membership
 *   upgrades, account adjustments, support replies, and platform announcements.
 *   Enforced identically in firestore.rules so customers can NEVER forge them.
 */
export const CUSTOMER_SELF_EMITTABLE_EVENT_TYPES: ReadonlyArray<NotificationEventType> = [
  'account_registered',
  'email_verified',
  'deposit_submitted',
  'withdrawal_requested',
  'investment_created',
  'reward_claimed',
  'membership_payment_submitted',
  'support_ticket_created',
  'security_alert',
  'password_reset',
];

export const ADMIN_ONLY_AUTHORITATIVE_EVENT_TYPES: ReadonlyArray<NotificationEventType> = [
  'deposit_approved',
  'deposit_rejected',
  'balance_credited',
  'withdrawal_access_approved',
  'withdrawal_access_revoked',
  'withdrawal_approved',
  'withdrawal_completed',
  'withdrawal_rejected',
  'investment_approved',
  'investment_completed',
  'investment_rejected',
  'reward_credited',
  'reward_declined',
  'membership_upgraded',
  'membership_rejected',
  'account_adjustment',
  'account_status_changed',
  'platform_announcement',
  'support_reply',
];

export const ALL_NOTIFICATION_EVENT_TYPES: ReadonlyArray<NotificationEventType> = [
  ...CUSTOMER_SELF_EMITTABLE_EVENT_TYPES,
  ...ADMIN_ONLY_AUTHORITATIVE_EVENT_TYPES,
];

export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettingsRecord = {
  id: 'default',
  inAppEnabled: true,
  emailEnabled: true,
  pushEnabled: true,
  maxEmailRetries: 3,
  financialEnabled: true,
  securityEnabled: true,
  rewardsEnabled: true,
  investmentsEnabled: true,
  supportEnabled: true,
  accountEnabled: true,
  announcementsEnabled: true,
  updatedBy: 'system',
  updatedAt: null,
};

export const DEFAULT_CUSTOMER_NOTIFICATION_PREFERENCES: Omit<
  CustomerNotificationPreferences,
  'userId'
> = {
  inAppEnabled: true,
  emailEnabled: true,
  pushEnabled: false,
  financialAlerts: true,
  securityAlerts: true,
  rewardAlerts: true,
  marketingAnnouncements: true,
  updatedAt: null,
};

export const DEFAULT_NOTIFICATION_TEMPLATES: NotificationTemplateRecord[] = [
  {
    id: 'account_registered',
    eventType: 'account_registered',
    label: 'Account Registration',
    category: 'account',
    severity: 'info',
    titleTemplate: 'Welcome to ORBITINVEST',
    messageTemplate:
      'Your ORBITINVEST investor account has been created. Complete email verification to unlock deposits, portfolio allocations, and tier rewards.',
    actionTab: 'overview',
    inAppEnabled: true,
    emailEnabled: true,
    pushEnabled: false,
    isEnabled: true,
  },
  {
    id: 'email_verified',
    eventType: 'email_verified',
    label: 'Email Verification Completed',
    category: 'security',
    severity: 'success',
    titleTemplate: 'Email Address Verified',
    messageTemplate:
      'Your registered email address has been verified. Your account now has full access to funding, investments, and security alerts.',
    actionTab: 'overview',
    inAppEnabled: true,
    emailEnabled: true,
    pushEnabled: false,
    isEnabled: true,
  },
  {
    id: 'deposit_submitted',
    eventType: 'deposit_submitted',
    label: 'Deposit Request Submitted',
    category: 'financial',
    severity: 'info',
    titleTemplate: 'Deposit Submitted — {{amount}}',
    messageTemplate:
      'Your deposit request ({{reference}}) for {{amount}} via {{method}} has been recorded and is pending verification by the treasury team.',
    actionTab: 'deposit',
    inAppEnabled: true,
    emailEnabled: true,
    pushEnabled: true,
    isEnabled: true,
  },
  {
    id: 'deposit_approved',
    eventType: 'deposit_approved',
    label: 'Deposit Approved & Credited',
    category: 'financial',
    severity: 'success',
    titleTemplate: 'Deposit Approved & Credited',
    messageTemplate:
      'Your deposit ({{reference}}) of {{amount}} has been verified and credited to your available cash balance.',
    actionTab: 'deposit',
    inAppEnabled: true,
    emailEnabled: true,
    pushEnabled: true,
    isEnabled: true,
  },
  {
    id: 'deposit_rejected',
    eventType: 'deposit_rejected',
    label: 'Deposit Request Rejected',
    category: 'financial',
    severity: 'error',
    titleTemplate: 'Deposit Request Rejected',
    messageTemplate:
      'Your deposit request ({{reference}}) could not be verified. Reason: {{reason}}',
    actionTab: 'deposit',
    inAppEnabled: true,
    emailEnabled: true,
    pushEnabled: true,
    isEnabled: true,
  },
  {
    id: 'balance_credited',
    eventType: 'balance_credited',
    label: 'Account Balance Credited',
    category: 'financial',
    severity: 'success',
    titleTemplate: 'Account Balance Credited',
    messageTemplate:
      '{{amount}} has been credited to your ORBITINVEST cash ledger ({{reference}}). {{reason}}',
    actionTab: 'transactions',
    inAppEnabled: true,
    emailEnabled: true,
    pushEnabled: true,
    isEnabled: true,
  },
  {
    id: 'withdrawal_requested',
    eventType: 'withdrawal_requested',
    label: 'Withdrawal Request Submitted',
    category: 'financial',
    severity: 'info',
    titleTemplate: 'Withdrawal Request Submitted',
    messageTemplate:
      'Your withdrawal request ({{reference}}) for {{amount}} has been submitted and queued for Super Admin review.',
    actionTab: 'withdrawals',
    inAppEnabled: true,
    emailEnabled: true,
    pushEnabled: true,
    isEnabled: true,
  },
  {
    id: 'withdrawal_access_approved',
    eventType: 'withdrawal_access_approved',
    label: 'Withdrawal Access Approved',
    category: 'financial',
    severity: 'success',
    titleTemplate: 'Withdrawal Access Approved',
    messageTemplate:
      'Your withdrawal eligibility has been approved by ORBITINVEST administration. You may now submit withdrawal requests from the Withdrawals dashboard.',
    actionTab: 'withdrawals',
    inAppEnabled: true,
    emailEnabled: true,
    pushEnabled: true,
    isEnabled: true,
  },
  {
    id: 'withdrawal_access_revoked',
    eventType: 'withdrawal_access_revoked',
    label: 'Withdrawal Access Restricted',
    category: 'security',
    severity: 'warning',
    titleTemplate: 'Withdrawal Access Restricted',
    messageTemplate:
      'Withdrawal access on your account has been paused or reset pending review. {{reason}}',
    actionTab: 'withdrawals',
    inAppEnabled: true,
    emailEnabled: true,
    pushEnabled: true,
    isEnabled: true,
  },
  {
    id: 'withdrawal_approved',
    eventType: 'withdrawal_approved',
    label: 'Withdrawal Approved',
    category: 'financial',
    severity: 'success',
    titleTemplate: 'Withdrawal Approved — {{amount}}',
    messageTemplate:
      'Your withdrawal request ({{reference}}) for {{amount}} has been approved and is being dispatched to your designated payout destination.',
    actionTab: 'withdrawals',
    inAppEnabled: true,
    emailEnabled: true,
    pushEnabled: true,
    isEnabled: true,
  },
  {
    id: 'withdrawal_completed',
    eventType: 'withdrawal_completed',
    label: 'Withdrawal Completed',
    category: 'financial',
    severity: 'success',
    titleTemplate: 'Withdrawal Completed — {{amount}}',
    messageTemplate:
      'Your withdrawal ({{reference}}) of {{amount}} has been completed and settled from your ORBITINVEST account.',
    actionTab: 'withdrawals',
    inAppEnabled: true,
    emailEnabled: true,
    pushEnabled: true,
    isEnabled: true,
  },
  {
    id: 'withdrawal_rejected',
    eventType: 'withdrawal_rejected',
    label: 'Withdrawal Request Rejected',
    category: 'financial',
    severity: 'error',
    titleTemplate: 'Withdrawal Request Rejected',
    messageTemplate:
      'Your withdrawal request ({{reference}}) was declined and reserved funds have been returned. Reason: {{reason}}',
    actionTab: 'withdrawals',
    inAppEnabled: true,
    emailEnabled: true,
    pushEnabled: true,
    isEnabled: true,
  },
  {
    id: 'investment_created',
    eventType: 'investment_created',
    label: 'Investment Allocation Submitted',
    category: 'investments',
    severity: 'info',
    titleTemplate: 'Investment Order Submitted',
    messageTemplate:
      'Your investment allocation order ({{reference}}) for {{amount}} in {{planName}} has been received for execution review.',
    actionTab: 'investments',
    inAppEnabled: true,
    emailEnabled: true,
    pushEnabled: true,
    isEnabled: true,
  },
  {
    id: 'investment_approved',
    eventType: 'investment_approved',
    label: 'Investment Approved & Active',
    category: 'investments',
    severity: 'success',
    titleTemplate: 'Investment Approved & Active',
    messageTemplate:
      'Your {{amount}} allocation into {{planName}} ({{reference}}) has been executed and is now active in your portfolio.',
    actionTab: 'investments',
    inAppEnabled: true,
    emailEnabled: true,
    pushEnabled: true,
    isEnabled: true,
  },
  {
    id: 'investment_completed',
    eventType: 'investment_completed',
    label: 'Investment Matured & Completed',
    category: 'investments',
    severity: 'success',
    titleTemplate: 'Investment Matured & Settled',
    messageTemplate:
      'Your {{planName}} position ({{reference}}) has reached maturity. Total settlement of {{amount}} has been reconciled.',
    actionTab: 'investments',
    inAppEnabled: true,
    emailEnabled: true,
    pushEnabled: true,
    isEnabled: true,
  },
  {
    id: 'investment_rejected',
    eventType: 'investment_rejected',
    label: 'Investment Order Declined',
    category: 'investments',
    severity: 'error',
    titleTemplate: 'Investment Order Declined',
    messageTemplate:
      'Your investment order ({{reference}}) could not be executed. Reserved funds have been restored. Reason: {{reason}}',
    actionTab: 'investments',
    inAppEnabled: true,
    emailEnabled: true,
    pushEnabled: true,
    isEnabled: true,
  },
  {
    id: 'reward_claimed',
    eventType: 'reward_claimed',
    label: 'Customer Reward Claimed',
    category: 'rewards',
    severity: 'info',
    titleTemplate: 'Tier Reward Claim Recorded',
    messageTemplate:
      'Your {{tier}} tier reward ({{amount}} · Ref {{reference}}) has been recorded and queued for treasury authorization.',
    actionTab: 'trust_premium',
    inAppEnabled: true,
    emailEnabled: true,
    pushEnabled: true,
    isEnabled: true,
  },
  {
    id: 'reward_credited',
    eventType: 'reward_credited',
    label: 'Reward Credited to Cash Balance',
    category: 'rewards',
    severity: 'success',
    titleTemplate: 'Reward Credited — {{amount}}',
    messageTemplate:
      'Your {{tier}} customer reward ({{amount}} · Ref {{reference}}) has been authorized and credited to your available cash balance.',
    actionTab: 'trust_premium',
    inAppEnabled: true,
    emailEnabled: true,
    pushEnabled: true,
    isEnabled: true,
  },
  {
    id: 'reward_declined',
    eventType: 'reward_declined',
    label: 'Reward Claim Declined',
    category: 'rewards',
    severity: 'warning',
    titleTemplate: 'Reward Authorization Declined',
    messageTemplate:
      'Your reward claim ({{reference}}) was declined during review. Reason: {{reason}}',
    actionTab: 'trust_premium',
    inAppEnabled: true,
    emailEnabled: true,
    pushEnabled: false,
    isEnabled: true,
  },
  {
    id: 'membership_payment_submitted',
    eventType: 'membership_payment_submitted',
    label: 'Membership Payment Submitted',
    category: 'rewards',
    severity: 'info',
    titleTemplate: 'Trust Premium Payment Submitted',
    messageTemplate:
      'Your Trust Premium qualification payment for {{tier}} ({{amount}} · Ref {{reference}}) is awaiting Super Admin verification.',
    actionTab: 'trust_premium',
    inAppEnabled: true,
    emailEnabled: true,
    pushEnabled: false,
    isEnabled: true,
  },
  {
    id: 'membership_upgraded',
    eventType: 'membership_upgraded',
    label: 'Trust Premium Tier Upgraded',
    category: 'rewards',
    severity: 'success',
    titleTemplate: 'Trust Premium Upgraded to {{tier}}',
    messageTemplate:
      'Your ORBITINVEST membership status is now {{tier}}. Updated tier reward rates and privileges are active immediately.',
    actionTab: 'trust_premium',
    inAppEnabled: true,
    emailEnabled: true,
    pushEnabled: true,
    isEnabled: true,
  },
  {
    id: 'membership_rejected',
    eventType: 'membership_rejected',
    label: 'Membership Payment Declined',
    category: 'rewards',
    severity: 'error',
    titleTemplate: 'Trust Premium Payment Declined',
    messageTemplate:
      'Your Trust Premium qualification submission ({{reference}}) was declined. Reason: {{reason}}',
    actionTab: 'trust_premium',
    inAppEnabled: true,
    emailEnabled: true,
    pushEnabled: false,
    isEnabled: true,
  },
  {
    id: 'account_adjustment',
    eventType: 'account_adjustment',
    label: 'Account Balance Adjustment',
    category: 'financial',
    severity: 'info',
    titleTemplate: 'Account Ledger Adjustment',
    messageTemplate:
      'An authorized ledger adjustment ({{amount}} · Ref {{reference}}) has been posted to your ORBITINVEST cash balance. {{reason}}',
    actionTab: 'transactions',
    inAppEnabled: true,
    emailEnabled: true,
    pushEnabled: true,
    isEnabled: true,
  },
  {
    id: 'account_status_changed',
    eventType: 'account_status_changed',
    label: 'Account Status Changed',
    category: 'security',
    severity: 'warning',
    titleTemplate: 'Account Status Updated',
    messageTemplate:
      'Your ORBITINVEST account status has been updated to {{status}}. {{reason}}',
    actionTab: 'overview',
    inAppEnabled: true,
    emailEnabled: true,
    pushEnabled: true,
    isEnabled: true,
  },
  {
    id: 'security_alert',
    eventType: 'security_alert',
    label: 'Security Alert',
    category: 'security',
    severity: 'warning',
    titleTemplate: 'Account Security Alert',
    messageTemplate:
      'A security event was recorded on your ORBITINVEST account: {{reason}} If you did not initiate this action, contact support immediately.',
    actionTab: 'support',
    inAppEnabled: true,
    emailEnabled: true,
    pushEnabled: true,
    isEnabled: true,
  },
  {
    id: 'password_reset',
    eventType: 'password_reset',
    label: 'Password Reset Activity',
    category: 'security',
    severity: 'warning',
    titleTemplate: 'Password Reset Requested',
    messageTemplate:
      'A password reset security verification was triggered for your ORBITINVEST account. If this was not you, secure your account immediately.',
    actionTab: 'support',
    inAppEnabled: true,
    emailEnabled: true,
    pushEnabled: true,
    isEnabled: true,
  },
  {
    id: 'platform_announcement',
    eventType: 'platform_announcement',
    label: 'Platform Announcement',
    category: 'announcement',
    severity: 'info',
    titleTemplate: '{{title}}',
    messageTemplate: '{{message}}',
    actionTab: 'overview',
    inAppEnabled: true,
    emailEnabled: false,
    pushEnabled: false,
    isEnabled: true,
  },
  {
    id: 'support_ticket_created',
    eventType: 'support_ticket_created',
    label: 'Support Ticket Received',
    category: 'support',
    severity: 'info',
    titleTemplate: 'Support Request Received',
    messageTemplate:
      'Your support ticket ({{reference}}) has been logged. An ORBITINVEST specialist will respond shortly.',
    actionTab: 'support',
    inAppEnabled: true,
    emailEnabled: false,
    pushEnabled: false,
    isEnabled: true,
  },
  {
    id: 'support_reply',
    eventType: 'support_reply',
    label: 'Customer Support Response',
    category: 'support',
    severity: 'info',
    titleTemplate: 'Support Response Received',
    messageTemplate:
      'ORBITINVEST Support has responded to your inquiry ({{reference}}). Open the Support Desk to view the full reply.',
    actionTab: 'support',
    inAppEnabled: true,
    emailEnabled: true,
    pushEnabled: true,
    isEnabled: true,
  },
];

export const DEFAULT_NOTIFICATION_TEMPLATE_MAP: Record<
  NotificationEventType,
  NotificationTemplateRecord
> = DEFAULT_NOTIFICATION_TEMPLATES.reduce(
  (acc, item) => {
    acc[item.eventType] = item;
    return acc;
  },
  {} as Record<NotificationEventType, NotificationTemplateRecord>,
);

/**
 * Generates a deterministic Firestore-safe notification document ID (`^[a-zA-Z0-9_-]+$`, <= 120 chars)
 * so repeated triggers for the same underlying event cannot create duplicate notifications.
 */
export function buildDeterministicNotificationId(
  eventType: NotificationEventType,
  entityId: string,
  userScope?: string | null,
): string {
  const cleanEvent = String(eventType || 'event')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '_')
    .slice(0, 36);
  const cleanEntity = String(entityId || 'evt')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 56);
  const cleanScope = userScope
    ? `_${String(userScope)
        .trim()
        .replace(/[^a-zA-Z0-9_-]/g, '')
        .slice(0, 16)}`
    : '';
  const combined = `ntf_${cleanEvent}_${cleanEntity}${cleanScope}`;
  return combined.slice(0, 120);
}

/**
 * Strips raw HTML tags and masks any accidentally passed sensitive patterns
 * (e.g., bearer tokens, private API keys, raw 16-digit card numbers, password key=value pairs)
 * so notifications never expose sensitive customer credentials or secrets.
 */
export function sanitizeNotificationText(input: string, maxLen = 1900): string {
  let out = String(input || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\b(Bearer\s+[A-Za-z0-9._-]{16,})\b/gi, '[REDACTED_TOKEN]')
    .replace(/\b(re_[A-Za-z0-9_]{16,}|sk-[A-Za-z0-9_-]{16,}|AIza[0-9A-Za-z_-]{20,})\b/g, '[REDACTED_KEY]')
    .replace(/\b(password|passwd|passcode|pin|secret|private[_ -]?key)\s*[:=]\s*\S+/gi, '$1: [REDACTED]')
    .replace(/\b(?:\d[ -]*?){13,19}\b/g, (match) => {
      const digits = match.replace(/\D/g, '');
      if (digits.length >= 13 && digits.length <= 19) {
        return `••••${digits.slice(-4)}`;
      }
      return match;
    })
    .replace(/\s+/g, ' ')
    .trim();

  if (out.length > maxLen) {
    out = `${out.slice(0, Math.max(1, maxLen - 1)).trim()}…`;
  }
  return out;
}

export function renderNotificationTemplate(
  template: string,
  variables: Record<string, string | number | null | undefined>,
  maxLen = 1900,
): string {
  const rendered = String(template || '').replace(
    /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g,
    (_m, key: string) => {
      const val = variables[key];
      if (val === null || val === undefined) return '';
      return String(val);
    },
  );
  return sanitizeNotificationText(rendered, maxLen);
}

export function inferNotificationCategory(notif: Partial<NotificationRecord>): NotificationCategory {
  if (notif.category) return notif.category;
  const eventType = notif.event_type;
  if (eventType && DEFAULT_NOTIFICATION_TEMPLATE_MAP[eventType]) {
    return DEFAULT_NOTIFICATION_TEMPLATE_MAP[eventType].category;
  }
  const haystack = `${notif.title || ''} ${notif.message || ''}`.toLowerCase();
  if (
    /security|password|verif|otp|suspend|restrict|login|2fa|two-factor|unauthoriz|revoke/.test(
      haystack,
    )
  ) {
    return 'security';
  }
  if (/deposit|withdraw|balance|credit|debit|ledger|payout|refund|settlement|transfer/.test(haystack)) {
    return 'financial';
  }
  if (/invest|allocation|portfolio|matur|tesla|spacex|strategy|order/.test(haystack)) {
    return 'investments';
  }
  if (/reward|tier|bronze|silver|gold|trust premium|check-in|shake|membership/.test(haystack)) {
    return 'rewards';
  }
  if (/support|ticket|inquiry|specialist|reply/.test(haystack)) {
    return 'support';
  }
  if (notif.is_broadcast) {
    return 'announcement';
  }
  return 'account';
}

export function inferNotificationActionTab(
  notif: Partial<NotificationRecord>,
): NotificationActionTab {
  if (notif.action_tab) return notif.action_tab;
  const eventType = notif.event_type;
  if (eventType && DEFAULT_NOTIFICATION_TEMPLATE_MAP[eventType]) {
    return DEFAULT_NOTIFICATION_TEMPLATE_MAP[eventType].actionTab;
  }
  const haystack = `${notif.title || ''} ${notif.message || ''}`.toLowerCase();
  if (/withdraw/.test(haystack)) return 'withdrawals';
  if (/deposit/.test(haystack)) return 'deposit';
  if (/invest|allocation|portfolio|order|matur|strategy/.test(haystack)) return 'investments';
  if (/reward|tier|trust premium|bronze|silver|gold|shake|check-in|membership/.test(haystack)) {
    return 'trust_premium';
  }
  if (/support|ticket|reply/.test(haystack)) return 'support';
  if (/balance|credit|debit|adjustment|ledger|transaction/.test(haystack)) return 'transactions';
  return 'overview';
}

export type NotificationFilterTab = 'all' | 'unread' | 'financial' | 'security';

export function matchesNotificationFilter(
  notif: NotificationRecord,
  filter: NotificationFilterTab,
): boolean {
  if (filter === 'all') return true;
  if (filter === 'unread') return !notif.is_read && !notif.is_broadcast;
  const category = inferNotificationCategory(notif);
  if (filter === 'financial') {
    return category === 'financial' || category === 'investments' || category === 'rewards';
  }
  if (filter === 'security') {
    return category === 'security' || category === 'account';
  }
  return true;
}

export function isCategoryEnabledInSettings(
  category: NotificationCategory,
  settings: NotificationSettingsRecord,
): boolean {
  switch (category) {
    case 'financial':
      return settings.financialEnabled;
    case 'security':
      return settings.securityEnabled;
    case 'rewards':
      return settings.rewardsEnabled;
    case 'investments':
      return settings.investmentsEnabled;
    case 'support':
      return settings.supportEnabled;
    case 'account':
      return settings.accountEnabled;
    case 'announcement':
      return settings.announcementsEnabled;
    default:
      return true;
  }
}

export function mapNotificationEventToCustomerEmailType(
  eventType: NotificationEventType,
):
  | 'deposit_submitted'
  | 'deposit_approved'
  | 'deposit_rejected'
  | 'withdrawal_update'
  | 'investment_notification'
  | 'support_reply' {
  switch (eventType) {
    case 'deposit_submitted':
      return 'deposit_submitted';
    case 'deposit_approved':
    case 'balance_credited':
    case 'reward_credited':
      return 'deposit_approved';
    case 'deposit_rejected':
      return 'deposit_rejected';
    case 'withdrawal_requested':
    case 'withdrawal_access_approved':
    case 'withdrawal_access_revoked':
    case 'withdrawal_approved':
    case 'withdrawal_completed':
    case 'withdrawal_rejected':
      return 'withdrawal_update';
    case 'support_reply':
    case 'support_ticket_created':
      return 'support_reply';
    default:
      return 'investment_notification';
  }
}
