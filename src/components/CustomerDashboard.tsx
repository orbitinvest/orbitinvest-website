import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import {
  LayoutDashboard,
  Briefcase,
  ArrowDownToLine,
  ArrowUpFromLine,
  ReceiptText,
  FileBarChart2,
  PieChart,
  Users,
  Settings,
  HelpCircle,
  LogOut,
  Bell,
  Copy,
  Check,
  Upload,
  Eye,
  Home,
  AlertCircle,
  Clock,
  CheckCircle2,
  XCircle,
  X,
  ShieldCheck,
  Wallet,
  Landmark,
  Layers,
  TrendingUp,
  Menu,
  Download,
  Award,
  Sparkles,
} from 'lucide-react';
import { User } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import {
  BankDepositAccount,
  CombinedAllocationPresetRecord,
  CryptoDepositNetwork,
  CustomerMetrics,
  CustomerNotificationPreferences,
  CustomerPortfolioDetail,
  CustomerRewardTier,
  CustomerSupportTicketRecord,
  CustomerUser,
  DepositCenterCustomerPayload,
  DepositRecord,
  DepositRules,
  IntelligencePayload,
  InvestmentPlan,
  LanguageCode,
  NotificationActionTab,
  NotificationRecord,
  PaymentMethod,
  PlatformSettings,
  StrategyProfileRecord,
  TransactionRecord,
} from '../types';
import { apiRequest, formatCurrency, formatDate, formatDateTime } from '../lib/api';
import { db } from '../lib/firebase';
import { syncVerifiedUserProfileToFirestore } from '../lib/firestoreStore';
import { loadPublicBootstrapState } from '../lib/firestoreBootstrap';
import {
  cancelCustomerOrderRequest,
  CustomerOrderRequestDoc,
  ExtendedInvestmentRecord,
  ExtendedWithdrawalOverview,
  fetchCustomerDashboardSnapshot,
  fetchCustomerDepositCenter,
  fetchCustomerDepositReceiptDataUrl,
  fetchCustomerWithdrawalOverview,
  readDocFresh,
  submitCustomerOrderRequest,
  submitSupportTicketToFirestore,
  timestampToIso,
} from '../lib/firestoreFinancials';
import {
  markAllNotificationsReadInFirestore,
  markNotificationReadInFirestore,
  subscribeToCustomerNotifications,
  triggerBrowserPushNotification,
} from '../lib/notificationService';
import {
  ExtendedTrustPremiumOverview,
  fetchCustomerTrustPremiumOverview,
} from '../lib/firestoreTrustPremium';
import {
  AutoTranslate,
  getLanguageDisplayLabel,
  getLocalizedPlanCopy,
  useI18n,
} from '../lib/i18n';
import { useCms } from '../lib/cmsContext';
import { CmsAnnouncementBanner, CmsCustomSectionBlock } from './CmsBlocks';
import { LanguageDropdown } from './LanguageDropdown';
import { PhoneCountryInput } from './PhoneCountryInput';
import { isValidInternationalPhone, parseInternationalPhone } from '../lib/countryCodes';
import {
  OrbitInvestWordmark,
  SafeAssetImage,
  TeslaLogo,
  SpaceXLogo,
  CmsBackgroundLayer,
} from './BrandMarks';
import { OrderedCategoriesSection } from './OrderedCategoriesSection';
import { IntelligenceHub } from './IntelligenceHub';
import { TrustPremiumCard } from './TrustPremiumCard';
import { DailyCheckInWidget } from './DailyCheckInWidget';
import { TrustPremiumPage } from './TrustPremiumPage';
import { WithdrawalCenterPage } from './WithdrawalCenterPage';
import { CustomerDepositCenter } from './CustomerDepositCenter';
import { NotificationBellDrawer } from './NotificationBellDrawer';
import {
  TrustTierEmblem,
  formatTrustStatusLabel,
  formatTrustTierLabel,
  getTierAccentClasses,
  getTrustStatusTone,
} from './TrustPremiumBadges';

type CustomerTab =
  | 'dashboard'
  | 'investments'
  | 'deposit'
  | 'withdraw'
  | 'transactions'
  | 'reports'
  | 'portfolio'
  | 'trust_premium'
  | 'referrals'
  | 'settings'
  | 'support';

interface DashboardPayload {
  user: CustomerUser;
  metrics: CustomerMetrics;
  deposits: DepositRecord[];
  investments: ExtendedInvestmentRecord[];
  orderRequests: CustomerOrderRequestDoc[];
  transactions: TransactionRecord[];
  notifications: NotificationRecord[];
  supportTickets: CustomerSupportTicketRecord[];
  plans: InvestmentPlan[];
  paymentMethods: PaymentMethod[];
  bankAccounts: BankDepositAccount[];
  cryptoNetworks: CryptoDepositNetwork[];
  btcUsdPrice: number | null;
  depositRules?: DepositRules;
  withdrawalOverview?: ExtendedWithdrawalOverview;
  depositCenter?: DepositCenterCustomerPayload;
  intelligence: IntelligencePayload;
  portfolioDetail?: CustomerPortfolioDetail;
  combinedPresets?: CombinedAllocationPresetRecord[];
  strategyProfiles?: StrategyProfileRecord[];
  trustPremium?: ExtendedTrustPremiumOverview;
}

interface CustomerDashboardProps {
  firebaseUser: User;
  userProfile?: CustomerUser | null;
  settings: PlatformSettings;
  plans?: InvestmentPlan[];
  paymentMethods?: PaymentMethod[];
  bankAccounts?: BankDepositAccount[];
  cryptoNetworks?: CryptoDepositNetwork[];
  combinedPresets?: CombinedAllocationPresetRecord[];
  strategyProfiles?: StrategyProfileRecord[];
  liveIntelligence?: IntelligencePayload | null;
  queuedPlan?: { planCode: string; amount: number } | null;
  isAuthenticatedAdmin?: boolean;
  isSuperAdmin?: boolean;
  onGoAdminPortal?: () => void;
  onClearQueuedPlan: () => void;
  onBackHome: () => void;
  onLogout: () => void;
}

function MiniSparkline({ color, up = true }: { color: string; up?: boolean }) {
  const d = up
    ? 'M2 24 L14 19 L24 22 L36 14 L48 16 L60 9 L72 11 L86 4'
    : 'M2 10 L16 14 L28 11 L42 18 L54 15 L68 21 L86 24';
  return (
    <svg viewBox="0 0 88 28" className="w-20 h-7 shrink-0 overflow-visible" aria-hidden="true">
      <path d={d} fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function CustomerDashboard({
  firebaseUser,
  userProfile: initialUserProfile,
  settings,
  plans: propPlans,
  paymentMethods: propPaymentMethods,
  bankAccounts: propBankAccounts,
  cryptoNetworks: propCryptoNetworks,
  combinedPresets: propCombinedPresets,
  strategyProfiles: propStrategyProfiles,
  liveIntelligence,
  queuedPlan,
  isAuthenticatedAdmin = false,
  isSuperAdmin = false,
  onGoAdminPortal,
  onClearQueuedPlan,
  onBackHome,
  onLogout,
}: CustomerDashboardProps) {
  const { language, setLanguage, applySyncedUserLanguage, t } = useI18n();
  const cms = useCms();
  const resolveCopy = (key: string, fallback: string) => {
    const explicit = cms.getExplicitOverride(key);
    if (explicit !== null) {
      if (explicit === '') return '';
      return key.startsWith('brand.') ? explicit : cms.applyRenames(explicit);
    }
    return key.startsWith('brand.') ? fallback : cms.applyRenames(fallback);
  };
  const [tab, setTab] = useState<CustomerTab>(queuedPlan ? 'deposit' : 'dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifDrawerOpen, setNotifDrawerOpen] = useState(false);
  const notifPrefsRef = useRef<CustomerNotificationPreferences | null>(null);

  const [data, setData] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [perfRange, setPerfRange] = useState<'1D' | '1W' | '1M' | '3M' | '6M' | '1Y' | 'All'>('1M');

  // Deposit Form Pre-fill State
  const [selectedPlan, setSelectedPlan] = useState<string>(queuedPlan?.planCode || 'TMS');
  const [depositAmount, setDepositAmount] = useState<string>(
    queuedPlan?.amount ? String(queuedPlan.amount) : '500'
  );
  const [depositError, setDepositError] = useState('');

  // Support Inquiry State (inside dashboard)
  const [supportSubject, setSupportSubject] = useState('');
  const [supportBody, setSupportBody] = useState('');
  const [supportStatus, setSupportStatus] = useState('');
  const [showOriginalReplyMap, setShowOriginalReplyMap] = useState<Record<string, boolean>>({});

  // Settings / Language feedback
  const [prefSavedMsg, setPrefSavedMsg] = useState('');
  const [referralCopied, setReferralCopied] = useState(false);

  // Receipt Preview Modal
  const [receiptPreview, setReceiptPreview] = useState<{
    url: string;
    mime: string;
    title: string;
  } | null>(null);

  // Interactive Cash-Funded Investment Order State
  const [orderMode, setOrderMode] = useState<'single' | 'combined' | 'strategy'>('combined');
  const [singleCompany, setSingleCompany] = useState<'tesla' | 'spacex'>('tesla');
  const [singleAmount, setSingleAmount] = useState('500');
  const [combinedPreset, setCombinedPreset] = useState('PRESET_50_50');
  const [combinedName, setCombinedName] = useState('');
  const [combinedAmount, setCombinedAmount] = useState('1000');
  const [customTeslaPct, setCustomTeslaPct] = useState('55');
  const [customSpacexPct, setCustomSpacexPct] = useState('45');
  const [stratCode, setStratCode] = useState('STRAT_RECURRING');
  const [stratAmount, setStratAmount] = useState('500');
  const [stratTeslaPct, setStratTeslaPct] = useState('50');
  const [stratSpacexPct, setStratSpacexPct] = useState('50');
  const [stratReservePct, setStratReservePct] = useState('0');
  const [stratCadence, setStratCadence] = useState('Quarterly');
  const [orderSubmitting, setOrderSubmitting] = useState(false);
  const [orderMsg, setOrderMsg] = useState('');
  const [orderErr, setOrderErr] = useState('');
  const [reportDownloading, setReportDownloading] = useState(false);

  const loadDashboard = useCallback(async () => {
    try {
      setLoadError('');
      const hasCatalogProps = Boolean(
        propPlans &&
          propPlans.length > 0 &&
          propPaymentMethods &&
          propPaymentMethods.length > 0 &&
          propBankAccounts &&
          propCryptoNetworks
      );
      const [bootstrapState, intelPayload, userSnapFirst] = await Promise.all([
        hasCatalogProps ? Promise.resolve(null) : loadPublicBootstrapState(),
        liveIntelligence
          ? Promise.resolve(liveIntelligence)
          : apiRequest<IntelligencePayload>('/api/public/intelligence').catch(
              () =>
                ({
                  profiles: [],
                  developments: [],
                  announcements: [],
                  financials: [],
                  majorInvestors: [],
                  spacexValuations: [],
                  researchReports: [],
                  providers: [],
                  teslaMarket: {
                    quote: {
                      configured: false,
                      provider: 'Twelve Data',
                      symbol: 'TSLA',
                      exchange: 'NASDAQ',
                      price: null,
                      open: null,
                      high: null,
                      low: null,
                      previousClose: null,
                      change: null,
                      percentChange: null,
                      volume: null,
                      marketCap: null,
                      marketStatus: 'Closed',
                      isStale: true,
                      fetchedAt: null,
                      note: 'Awaiting live market sync.',
                    },
                    series: [],
                  },
                  teslaSecFilings: {
                    provider: 'U.S. SEC EDGAR',
                    cik: '0001318605',
                    entityName: 'Tesla, Inc.',
                    fetchedAt: null,
                    error: null,
                    filings: [],
                  },
                }) as IntelligencePayload
            ),
        readDocFresh(doc(db, 'users', firebaseUser.uid)).catch(() => null),
      ]);

      let userDocSnap = userSnapFirst;
      if (!userDocSnap?.exists() && firebaseUser.emailVerified) {
        await syncVerifiedUserProfileToFirestore({
          firebaseUser,
          fullName: initialUserProfile?.fullName || firebaseUser.displayName || undefined,
          phone: initialUserProfile?.phone || firebaseUser.phoneNumber || undefined,
        });
        userDocSnap = await readDocFresh(doc(db, 'users', firebaseUser.uid)).catch(() => null);
      }

      const rawUser = userDocSnap?.exists() ? userDocSnap.data() : null;
      const resolvedUser: CustomerUser = {
        id: Number(rawUser?.legacyUserId || initialUserProfile?.id || 1),
        fullName: String(
          rawUser?.fullName ||
            initialUserProfile?.fullName ||
            firebaseUser.displayName ||
            firebaseUser.email?.split('@')[0] ||
            'Investor'
        ),
        email: String(rawUser?.email || initialUserProfile?.email || firebaseUser.email || ''),
        phone: String(rawUser?.phone || initialUserProfile?.phone || firebaseUser.phoneNumber || ''),
        emailVerified: Boolean(
          firebaseUser.emailVerified ||
            rawUser?.emailVerified === true ||
            (typeof rawUser?.emailVerificationProof === 'string' &&
              /^v1\.[0-9a-f]{64}$/.test(rawUser.emailVerificationProof)) ||
            initialUserProfile?.emailVerified === true
        ),
        status: rawUser?.status === 'suspended' ? 'suspended' : 'active',
        preferredLanguage: (rawUser?.preferredLanguage ||
          initialUserProfile?.preferredLanguage ||
          'en') as LanguageCode,
        withdrawalAccessApproved: rawUser?.withdrawalAccessApproved === true,
        withdrawalApprovedAt:
          rawUser?.withdrawalAccessApproved === true && rawUser?.withdrawalAccessUpdatedAt
            ? timestampToIso(rawUser.withdrawalAccessUpdatedAt)
            : null,
        withdrawalApprovedBy:
          rawUser?.withdrawalAccessApproved === true &&
          typeof rawUser?.withdrawalAccessUpdatedBy === 'string'
            ? rawUser.withdrawalAccessUpdatedBy
            : null,
        withdrawalAccessUpdatedAt: rawUser?.withdrawalAccessUpdatedAt
          ? timestampToIso(rawUser.withdrawalAccessUpdatedAt)
          : null,
        withdrawalAccessUpdatedBy:
          typeof rawUser?.withdrawalAccessUpdatedBy === 'string'
            ? rawUser.withdrawalAccessUpdatedBy
            : null,
        withdrawalAccessNote:
          typeof rawUser?.withdrawalAccessNote === 'string' ? rawUser.withdrawalAccessNote : null,
        createdAt: rawUser?.createdAt
          ? timestampToIso(rawUser.createdAt)
          : String(initialUserProfile?.createdAt || new Date().toISOString()),
      };

      const plans = propPlans && propPlans.length > 0 ? propPlans : bootstrapState?.plans || [];
      const paymentMethods =
        propPaymentMethods && propPaymentMethods.length > 0
          ? propPaymentMethods
          : bootstrapState?.paymentMethods || [];
      const bankAccounts = propBankAccounts || bootstrapState?.bankAccounts || [];
      const cryptoNetworks = propCryptoNetworks || bootstrapState?.cryptoNetworks || [];
      const combinedPresets = propCombinedPresets || bootstrapState?.combinedPresets || [];
      const strategyProfiles = propStrategyProfiles || bootstrapState?.strategyProfiles || [];

      const tslaQuote = intelPayload.teslaMarket?.quote;
      const tslaPriceUsd =
        tslaQuote && typeof tslaQuote.price === 'number' && tslaQuote.price > 0
          ? tslaQuote.price
          : null;

      const [snapshot, depositCenter, trustPremium] = await Promise.all([
        fetchCustomerDashboardSnapshot({
          uid: firebaseUser.uid,
          plans,
          tslaPriceUsd,
        }),
        fetchCustomerDepositCenter({
          uid: firebaseUser.uid,
          paymentMethods,
          bankAccounts,
          cryptoNetworks,
          btcUsdPrice: null,
        }),
        fetchCustomerTrustPremiumOverview(firebaseUser.uid),
      ]);

      const withdrawalOverview = await fetchCustomerWithdrawalOverview({
        uid: firebaseUser.uid,
        emailVerified: resolvedUser.emailVerified,
        accountStatus: resolvedUser.status,
        withdrawalAccessApproved: resolvedUser.withdrawalAccessApproved === true,
        investments: snapshot.investments,
        paymentMethods,
      });

      setData({
        user: resolvedUser,
        metrics: snapshot.metrics,
        deposits: snapshot.deposits,
        investments: snapshot.investments,
        orderRequests: snapshot.orderRequests,
        transactions: snapshot.transactions,
        notifications: snapshot.notifications,
        supportTickets: snapshot.supportTickets,
        plans,
        paymentMethods,
        bankAccounts,
        cryptoNetworks,
        btcUsdPrice: null,
        depositRules: depositCenter.rules,
        withdrawalOverview,
        depositCenter,
        intelligence: intelPayload,
        portfolioDetail: snapshot.portfolioDetail,
        combinedPresets,
        strategyProfiles,
        trustPremium,
      });

      if (resolvedUser.preferredLanguage) {
        applySyncedUserLanguage(resolvedUser.preferredLanguage);
      }

      const validPlans = plans.filter(
        (p) =>
          p.category_group === 'tesla' ||
          p.category_group === 'spacex' ||
          p.category_group === 'combined' ||
          p.category_group === 'strategy'
      );
      if (validPlans.length > 0) {
        setSelectedPlan((prev) =>
          prev === 'CASH' || validPlans.some((p) => p.code === prev) ? prev : validPlans[0].code
        );
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load dashboard.');
    } finally {
      setLoading(false);
    }
  }, [
    firebaseUser,
    initialUserProfile,
    propPlans,
    propPaymentMethods,
    propBankAccounts,
    propCryptoNetworks,
    propCombinedPresets,
    propStrategyProfiles,
    liveIntelligence,
    setLanguage,
  ]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  // Real-time authoritative sync for users/{uid} so Super Admin withdrawal approval / revocation
  // propagates immediately without requiring customer logout/login.
  useEffect(() => {
    const uid = firebaseUser?.uid;
    if (!uid) return;
    const unsubscribe = onSnapshot(
      doc(db, 'users', uid),
      (snap) => {
        if (!snap.exists()) return;
        const raw = snap.data();
        const approved = raw?.withdrawalAccessApproved === true;
        const updatedAtIso = raw?.withdrawalAccessUpdatedAt
          ? timestampToIso(raw.withdrawalAccessUpdatedAt)
          : null;
        const updatedBy =
          typeof raw?.withdrawalAccessUpdatedBy === 'string'
            ? raw.withdrawalAccessUpdatedBy
            : null;
        const accessNote =
          typeof raw?.withdrawalAccessNote === 'string' ? raw.withdrawalAccessNote : null;
        const nextStatus: 'active' | 'suspended' =
          raw?.status === 'suspended' ? 'suspended' : 'active';

        setData((prev) => {
          if (!prev) return prev;
          if (
            prev.user.withdrawalAccessApproved === approved &&
            prev.user.withdrawalAccessUpdatedAt === updatedAtIso &&
            prev.user.withdrawalAccessUpdatedBy === updatedBy &&
            prev.user.withdrawalAccessNote === accessNote &&
            prev.user.status === nextStatus
          ) {
            return prev;
          }
          return {
            ...prev,
            user: {
              ...prev.user,
              status: nextStatus,
              withdrawalAccessApproved: approved,
              withdrawalApprovedAt: approved ? updatedAtIso : null,
              withdrawalApprovedBy: approved ? updatedBy : null,
              withdrawalAccessUpdatedAt: updatedAtIso,
              withdrawalAccessUpdatedBy: updatedBy,
              withdrawalAccessNote: accessNote,
            },
          };
        });
      },
      (err) => {
        console.warn('Live user profile listener warning:', err.message);
      }
    );
    return () => unsubscribe();
  }, [firebaseUser?.uid]);

  // Real-time authoritative sync for customerRewardsConfig/default & trustPremiumMemberships/{uid}
  // so Super Admin tier changes or tier-reward configuration updates propagate automatically.
  useEffect(() => {
    const uid = firebaseUser?.uid;
    if (!uid) return;
    let initialConfigFired = false;
    let initialMembershipFired = false;
    let isMounted = true;

    const refreshTrustOverview = () => {
      fetchCustomerTrustPremiumOverview(uid)
        .then((nextOverview) => {
          if (isMounted) {
            setData((prev) => (prev ? { ...prev, trustPremium: nextOverview } : prev));
          }
        })
        .catch(() => {
          // Non-fatal background refresh
        });
    };

    const unsubConfig = onSnapshot(
      doc(db, 'customerRewardsConfig', 'default'),
      () => {
        if (!initialConfigFired) {
          initialConfigFired = true;
          return;
        }
        refreshTrustOverview();
      },
      (err) => {
        console.warn('Live customerRewardsConfig listener warning:', err.message);
      },
    );

    const unsubMembership = onSnapshot(
      doc(db, 'trustPremiumMemberships', uid),
      () => {
        if (!initialMembershipFired) {
          initialMembershipFired = true;
          return;
        }
        refreshTrustOverview();
      },
      (err) => {
        console.warn('Live trustPremiumMemberships listener warning:', err.message);
      },
    );

    return () => {
      isMounted = false;
      unsubConfig();
      unsubMembership();
    };
  }, [firebaseUser?.uid]);

  const activeCustomerRewardTier: CustomerRewardTier = useMemo(() => {
    const rawTier = data?.trustPremium?.membership?.current_tier;
    if (rawTier === 'BRONZE' || rawTier === 'SILVER' || rawTier === 'GOLD') {
      return rawTier;
    }
    return 'REGULAR';
  }, [data?.trustPremium?.membership?.current_tier]);

  // Real-time Firestore notification stream (personal + targeted platform announcements + legacy bridge)
  useEffect(() => {
    const uid = firebaseUser?.uid;
    if (!uid) return;
    let isMounted = true;

    const unsubscribe = subscribeToCustomerNotifications({
      uid,
      customerTier: activeCustomerRewardTier,
      onUpdate: (liveNotifications) => {
        if (!isMounted) return;
        setData((prev) => (prev ? { ...prev, notifications: liveNotifications } : prev));
      },
      onNewUnread: (newItem) => {
        if (!isMounted) return;
        if (notifPrefsRef.current?.pushEnabled) {
          triggerBrowserPushNotification(newItem);
        }
      },
      onError: (err) => {
        console.warn('Live notifications listener warning:', err.message);
      },
    });

    return () => {
      isMounted = false;
      unsubscribe();
    };
  }, [firebaseUser?.uid, activeCustomerRewardTier]);

  useEffect(() => {
    if (queuedPlan) {
      setSelectedPlan(queuedPlan.planCode);
      setDepositAmount(String(queuedPlan.amount));
      setTab('deposit');
      onClearQueuedPlan();
    }
  }, [queuedPlan, onClearQueuedPlan]);

  const [profileFullName, setProfileFullName] = useState(initialUserProfile?.fullName || '');
  const [profilePhone, setProfilePhone] = useState(initialUserProfile?.phone || '');
  const [profileCountryCode, setProfileCountryCode] = useState<string>(
    () => parseInternationalPhone(initialUserProfile?.phone || '').country.code
  );
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileErr, setProfileErr] = useState('');

  useEffect(() => {
    if (!data?.user) return;
    setProfileFullName(data.user.fullName || '');
    setProfilePhone(data.user.phone || '');
    setProfileCountryCode(parseInternationalPhone(data.user.phone || '').country.code);
  }, [data?.user?.fullName, data?.user?.phone]);

  const handleSaveProfileDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileErr('');
    const nextName = profileFullName.trim();
    const nextPhone = profilePhone.trim();
    if (nextName.length < 2) {
      setProfileErr('Please enter your full name (at least 2 characters).');
      return;
    }
    if (nextPhone && !isValidInternationalPhone(nextPhone)) {
      setProfileErr('Please enter a valid international phone number with country dialing code.');
      return;
    }
    setProfileSaving(true);
    try {
      await syncVerifiedUserProfileToFirestore({
        firebaseUser,
        fullName: nextName,
        phone: nextPhone || undefined,
      });
      setData((prev) =>
        prev
          ? {
              ...prev,
              user: {
                ...prev.user,
                fullName: nextName,
                phone: nextPhone || prev.user.phone,
              },
            }
          : prev
      );
      setPrefSavedMsg('Profile & international contact settings saved.');
      setTimeout(() => setPrefSavedMsg(''), 3000);
    } catch (err) {
      setProfileErr(err instanceof Error ? err.message : 'Unable to save profile changes.');
    } finally {
      setProfileSaving(false);
    }
  };

  const handleLanguageChange = async (lang: LanguageCode) => {
    setLanguage(lang, { skipRemoteSync: true });
    try {
      await syncVerifiedUserProfileToFirestore({
        firebaseUser,
        preferredLanguage: lang,
      });
      setPrefSavedMsg(t('languageSavedMsg'));
      setTimeout(() => setPrefSavedMsg(''), 2500);
    } catch {
      // keep active language locally even if network hiccups
    }
  };

  const handleViewReceipt = async (deposit: DepositRecord) => {
    try {
      const receiptId = deposit.receipt_filename || deposit.deposit_reference;
      if (!receiptId) {
        throw new Error('No receipt stored for this deposit.');
      }
      const res = await fetchCustomerDepositReceiptDataUrl(receiptId);
      setReceiptPreview({
        url: res.dataUrl,
        mime: res.mimeType,
        title: `${deposit.transaction_ref} — ${res.originalName}`,
      });
    } catch (err) {
      setDepositError(err instanceof Error ? err.message : 'Unable to load receipt preview.');
    }
  };

  const closeReceiptPreview = () => {
    setReceiptPreview(null);
  };

  const handleMarkNotificationRead = async (notif: NotificationRecord) => {
    await markNotificationReadInFirestore(notif).catch(() => {});
    const nowIso = new Date().toISOString();
    setData((prev) =>
      prev
        ? {
            ...prev,
            notifications: prev.notifications.map((n) =>
              (n.docId && notif.docId ? n.docId === notif.docId : n.id === notif.id)
                ? { ...n, is_read: 1, read_at: nowIso }
                : n,
            ),
          }
        : prev,
    );
  };

  const handleMarkAllNotificationsRead = async () => {
    if (!data) return;
    await markAllNotificationsReadInFirestore(data.notifications).catch(() => {});
    const nowIso = new Date().toISOString();
    setData((prev) =>
      prev
        ? {
            ...prev,
            notifications: prev.notifications.map((n) =>
              !n.is_broadcast ? { ...n, is_read: 1, read_at: n.read_at || nowIso } : n,
            ),
          }
        : prev,
    );
  };

  const handleNavigateFromNotification = useCallback((actionTab: NotificationActionTab) => {
    const tabMap: Record<NotificationActionTab, CustomerTab> = {
      overview: 'dashboard',
      deposit: 'deposit',
      withdrawals: 'withdraw',
      investments: 'investments',
      transactions: 'transactions',
      trust_premium: 'trust_premium',
      support: 'support',
    };
    setTab(tabMap[actionTab] || 'dashboard');
    setNotifDrawerOpen(false);
  }, []);

  useEffect(() => {
    if (!notifDrawerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setNotifDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [notifDrawerOpen]);

  const handleSupportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!data) return;
    setSupportStatus('');
    try {
      await submitSupportTicketToFirestore({
        userId: firebaseUser.uid,
        name: data.user.fullName,
        email: data.user.email,
        phone: data.user.phone,
        subject: supportSubject,
        message: supportBody,
        customerLanguage: language,
      });
      setSupportStatus('Your support inquiry has been logged for ORBITINVEST compliance review.');
      setSupportSubject('');
      setSupportBody('');
      void loadDashboard();
    } catch (err) {
      setSupportStatus(err instanceof Error ? err.message : 'Unable to submit inquiry.');
    }
  };

  const handleExportCsv = () => {
    if (!data) return;
    const headers = ['Timestamp', 'Type', 'Plan', 'Reference', 'Description', 'Status', 'Direction', 'Amount'];
    const rows = data.transactions.map((tx) => [
      tx.created_at,
      tx.type,
      tx.plan_code || '',
      tx.reference,
      `"${(tx.description || '').replace(/"/g, '""')}"`,
      tx.status,
      tx.direction,
      String(tx.amount),
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `orbitinvest-statement-${firebaseUser.uid.slice(0, 8)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadFullReport = async (format: 'csv' | 'json') => {
    if (!data) return;
    setReportDownloading(true);
    try {
      if (format === 'csv') {
        handleExportCsv();
      } else {
        const auditPayload = {
          generatedAt: new Date().toISOString(),
          platform: 'ORBITINVEST',
          accountHolder: {
            uid: firebaseUser.uid,
            fullName: data.user.fullName,
            email: data.user.email,
            status: data.user.status,
          },
          metrics: data.metrics,
          investments: data.investments,
          deposits: data.deposits,
          transactions: data.transactions,
        };
        const blob = new Blob([JSON.stringify(auditPayload, null, 2)], {
          type: 'application/json;charset=utf-8;',
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `orbitinvest-portfolio-statement-${firebaseUser.uid.slice(0, 8)}.json`;
        a.click();
        URL.revokeObjectURL(url);
      }
    } finally {
      setReportDownloading(false);
    }
  };

  const handlePlaceSingleOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setOrderErr('');
    setOrderMsg('');
    setOrderSubmitting(true);
    try {
      const amountUsd = Number(singleAmount);
      if (!Number.isFinite(amountUsd) || amountUsd < 1) {
        throw new Error('Enter a valid allocation amount in USD.');
      }
      if ((data?.metrics.withdrawableCash ?? 0) < amountUsd) {
        throw new Error('Insufficient unreserved cash balance. Deposit and verify funds first.');
      }
      const planCode = singleCompany === 'tesla' ? 'TMS' : 'OMP';
      const res = await submitCustomerOrderRequest({
        firebaseUser,
        planCode,
        orderKind: 'single',
        companyId: singleCompany,
        amountUsd,
      });
      setOrderMsg(
        `Order ${res.orderId} submitted for ${singleCompany === 'tesla' ? 'Tesla (TSLA)' : 'SpaceX (NASDAQ: SPCX)'} (${formatCurrency(amountUsd)}) — Status: Pending Super Admin Execution.`
      );
      await loadDashboard();
    } catch (err) {
      setOrderErr(err instanceof Error ? err.message : 'Unable to submit allocation order.');
    } finally {
      setOrderSubmitting(false);
    }
  };

  const handleCreateCombinedOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setOrderErr('');
    setOrderMsg('');
    const isCustom = combinedPreset === 'CUSTOM';
    let teslaPct = 50;
    let spacexPct = 50;
    if (isCustom) {
      teslaPct = Number(customTeslaPct);
      spacexPct = Number(customSpacexPct);
      if (Math.abs(teslaPct + spacexPct - 100) > 0.01) {
        setOrderErr('Custom Tesla + SpaceX weights must equal 100%.');
        return;
      }
    } else {
      const preset = (data?.combinedPresets || data?.intelligence?.combinedPresets || []).find(
        (p) => p.code === combinedPreset
      );
      if (preset) {
        teslaPct = preset.tesla_bps / 100;
        spacexPct = preset.spacex_bps / 100;
      } else if (combinedPreset === 'PRESET_60_40') {
        teslaPct = 60;
        spacexPct = 40;
      } else if (combinedPreset === 'PRESET_70_30') {
        teslaPct = 70;
        spacexPct = 30;
      }
    }
    setOrderSubmitting(true);
    try {
      const amountUsd = Number(combinedAmount);
      if (!Number.isFinite(amountUsd) || amountUsd < 1) {
        throw new Error('Enter a valid combined allocation amount.');
      }
      if ((data?.metrics.withdrawableCash ?? 0) < amountUsd) {
        throw new Error('Insufficient unreserved cash balance. Deposit and verify funds first.');
      }
      const portfolioName = combinedName.trim() || `Dual Equity (${teslaPct}/${spacexPct})`;
      const res = await submitCustomerOrderRequest({
        firebaseUser,
        planCode: 'CMBX',
        orderKind: 'combined',
        companyId: 'dual',
        amountUsd,
        presetCode: combinedPreset,
        portfolioName,
        teslaBps: Math.round(teslaPct * 100),
        spacexBps: Math.round(spacexPct * 100),
        cashReserveBps: 0,
      });
      setOrderMsg(
        `Combined Portfolio request "${portfolioName}" (${res.orderId}) submitted (${teslaPct}% TSLA / ${spacexPct}% SpaceX) — Pending Super Admin Execution.`
      );
      setCombinedName('');
      await loadDashboard();
    } catch (err) {
      setOrderErr(err instanceof Error ? err.message : 'Unable to submit combined portfolio order.');
    } finally {
      setOrderSubmitting(false);
    }
  };

  const handleSubscribeStrategy = async (e: React.FormEvent) => {
    e.preventDefault();
    setOrderErr('');
    setOrderMsg('');
    const totalPct = Number(stratTeslaPct) + Number(stratSpacexPct) + Number(stratReservePct);
    if (Math.abs(totalPct - 100) > 0.01) {
      setOrderErr('Strategy Tesla + SpaceX + Reserve weights must equal 100%.');
      return;
    }
    setOrderSubmitting(true);
    try {
      const amountUsd = Number(stratAmount);
      if (!Number.isFinite(amountUsd) || amountUsd < 1) {
        throw new Error('Enter a valid strategy allocation amount.');
      }
      if ((data?.metrics.withdrawableCash ?? 0) < amountUsd) {
        throw new Error('Insufficient unreserved cash balance. Deposit and verify funds first.');
      }
      const res = await submitCustomerOrderRequest({
        firebaseUser,
        planCode: stratCode,
        orderKind: 'strategy',
        companyId: 'dual',
        amountUsd,
        teslaBps: Math.round(Number(stratTeslaPct) * 100),
        spacexBps: Math.round(Number(stratSpacexPct) * 100),
        cashReserveBps: Math.round(Number(stratReservePct) * 100),
        cadence: stratCadence,
      });
      setOrderMsg(
        `Strategy mandate order ${res.orderId} submitted for ${stratCode} (${formatCurrency(amountUsd)}) — Pending Super Admin Execution.`
      );
      await loadDashboard();
    } catch (err) {
      setOrderErr(err instanceof Error ? err.message : 'Unable to submit strategy order.');
    } finally {
      setOrderSubmitting(false);
    }
  };

  const handleCancelOrder = async (orderId: string) => {
    setOrderErr('');
    try {
      await cancelCustomerOrderRequest(orderId);
      setOrderMsg(`Cancelled pending order ${orderId}.`);
      await loadDashboard();
    } catch (err) {
      setOrderErr(err instanceof Error ? err.message : 'Unable to cancel order.');
    }
  };

  // Real ledger-driven performance history (never fabricated!)
  const performancePoints = useMemo(() => {
    if (!data) return [];
    const completed = [...data.transactions]
      .filter((tx) => tx.status === 'completed')
      .reverse();
    if (completed.length === 0) return [];
    let running = 0;
    const pts = completed.map((tx) => {
      running += tx.direction === 'credit' ? tx.amount : -tx.amount;
      return {
        label: formatDate(tx.created_at),
        value: Math.max(0, running),
        ts: new Date(tx.created_at.includes('T') ? tx.created_at : `${tx.created_at.replace(' ', 'T')}Z`).getTime(),
      };
    });
    const now = Date.now();
    const cutoffs: Record<typeof perfRange, number> = {
      '1D': now - 86400000,
      '1W': now - 7 * 86400000,
      '1M': now - 30 * 86400000,
      '3M': now - 90 * 86400000,
      '6M': now - 180 * 86400000,
      '1Y': now - 365 * 86400000,
      All: 0,
    };
    const filtered = pts.filter((p) => Number.isNaN(p.ts) || p.ts >= cutoffs[perfRange]);
    return filtered.length > 0 ? filtered : pts;
  }, [data, perfRange]);

  // Real asset allocation breakdown across Tesla, SpaceX, Combined, and Eight Strategies
  const allocationSlices = useMemo(() => {
    if (!data) return [];
    const totals = {
      tesla: 0,
      spacex: 0,
      combined: 0,
      strategy: 0,
    };
    data.investments
      .filter((inv) => inv.status === 'active' || inv.status === 'matured')
      .forEach((inv) => {
        const val = Math.max(0, inv.principal_amount + inv.accrued_profit);
        if (inv.plan_code === 'TMS' || inv.category_group === 'tesla') totals.tesla += val;
        else if (inv.plan_code === 'OMP' || inv.category_group === 'spacex') totals.spacex += val;
        else if (inv.plan_code === 'CMBX' || inv.category_group === 'combined') totals.combined += val;
        else totals.strategy += val;
      });
    const grandTotal = totals.tesla + totals.spacex + totals.combined + totals.strategy;
    return [
      { key: 'tesla', label: 'Tesla (TSLA)', value: totals.tesla, color: '#38BDF8', pct: grandTotal ? (totals.tesla / grandTotal) * 100 : 0 },
      { key: 'spacex', label: 'SpaceX (SPCX)', value: totals.spacex, color: '#EF4444', pct: grandTotal ? (totals.spacex / grandTotal) * 100 : 0 },
      { key: 'combined', label: 'Combined (CMBX)', value: totals.combined, color: '#10B981', pct: grandTotal ? (totals.combined / grandTotal) * 100 : 0 },
      { key: 'strategy', label: t('eightStrategiesLabel'), value: totals.strategy, color: '#F59E0B', pct: grandTotal ? (totals.strategy / grandTotal) * 100 : 0 },
    ];
  }, [data, t]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#060D1F] flex flex-col items-center justify-center gap-4 p-6 text-slate-300 text-sm">
        <OrbitInvestWordmark
          slotKey="logo_customer_dashboard"
          companyName={settings.company_name || 'ORBITINVEST'}
          size="xl"
        />
        <span>{t('loadingDashboard')}</span>
      </div>
    );
  }

  if (loadError || !data) {
    return (
      <div className="min-h-screen bg-[#060D1F] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-[#0B152C] border border-[#1E3158] rounded-xl p-6 text-center space-y-4">
          <p className="text-sm text-red-400">{loadError || 'Unable to load portfolio.'}</p>
          <button
            type="button"
            onClick={onLogout}
            className="px-4 py-2 rounded-lg bg-amber-500 text-[#060D1F] text-sm font-bold cursor-pointer"
          >
            {t('backToSignIn')}
          </button>
        </div>
      </div>
    );
  }

  const sortedPlans = [...data.plans]
    .filter(
      (p) =>
        p.category_group === 'tesla' ||
        p.category_group === 'spacex' ||
        p.category_group === 'combined' ||
        p.category_group === 'strategy'
    )
    .sort((a, b) => a.sort_order - b.sort_order);
  const unreadCount = data.notifications.filter((n) => !n.is_broadcast && n.is_read === 0).length;
  const availableWithdrawBalance =
    data.metrics.withdrawableCash ??
    Math.max(0, (data.metrics.availableCash ?? 0) - data.metrics.pendingWithdrawals);

  const brandName = resolveCopy('brand.company.name', settings.company_name || 'ORBITINVEST');
  const brandTagline = resolveCopy('brand.company.tagline', t('tagline'));
  const shortTrustName = cms.getText('brand.trust_premium.short_name', 'Trust Premium');
  const customerSections = cms.getSections('customer');
  const languageSwitcherEnabled = cms.isBlockVisible('feature.language_switcher', true);
  const marketIntelligenceEnabled = cms.isBlockVisible('feature.market_intelligence', true);
  const trustPremiumEnabled = cms.isBlockVisible('feature.trust_premium', true);
  const showSidebarResearchCard = cms.isBlockVisible('cwidget.sidebar_research_card', true);

  const rawSidebarItems: Array<{
    id: string;
    tabId: CustomerTab;
    cmsKey: string;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'ctab.dashboard', tabId: 'dashboard', cmsKey: 'customer.nav.dashboard', label: resolveCopy('customer.nav.dashboard', t('sideDashboard')), icon: LayoutDashboard },
    { id: 'ctab.investments', tabId: 'investments', cmsKey: 'customer.nav.investments', label: resolveCopy('customer.nav.investments', t('sideInvestments')), icon: Briefcase },
    { id: 'ctab.deposit', tabId: 'deposit', cmsKey: 'customer.nav.deposit', label: resolveCopy('customer.nav.deposit', t('sideDeposit')).trim() || t('sideDeposit') || 'Deposit', icon: ArrowDownToLine },
    { id: 'ctab.withdraw', tabId: 'withdraw', cmsKey: 'customer.nav.withdraw', label: resolveCopy('customer.nav.withdraw', t('sideWithdraw')).trim() || t('sideWithdraw') || 'Withdraw', icon: ArrowUpFromLine },
    { id: 'ctab.transactions', tabId: 'transactions', cmsKey: 'customer.nav.transactions', label: resolveCopy('customer.nav.transactions', t('sideTransactions')), icon: ReceiptText },
    { id: 'ctab.reports', tabId: 'reports', cmsKey: 'customer.nav.reports', label: resolveCopy('customer.nav.reports', t('sideReports')), icon: FileBarChart2 },
    { id: 'ctab.portfolio', tabId: 'portfolio', cmsKey: 'customer.nav.portfolio', label: resolveCopy('customer.nav.portfolio', t('sidePortfolio')), icon: PieChart },
    { id: 'ctab.trust_premium', tabId: 'trust_premium', cmsKey: 'customer.nav.trust_premium', label: resolveCopy('customer.nav.trust_premium', shortTrustName), icon: Award },
    { id: 'ctab.referrals', tabId: 'referrals', cmsKey: 'customer.nav.referrals', label: resolveCopy('customer.nav.referrals', t('sideReferrals')), icon: Users },
    { id: 'ctab.settings', tabId: 'settings', cmsKey: 'customer.nav.settings', label: resolveCopy('customer.nav.settings', t('sideSettings')), icon: Settings },
    { id: 'ctab.support', tabId: 'support', cmsKey: 'customer.nav.support', label: resolveCopy('customer.nav.support', t('sideSupport')), icon: HelpCircle },
  ];

  const sidebarItems = cms
    .getOrderedBlocks('customer_sidebar_tabs', rawSidebarItems)
    .filter(
      (item) =>
        (item.id === 'ctab.withdraw' || cms.isBlockVisible(item.id, true)) &&
        item.label.trim().length > 0
    );

  const activeTab: CustomerTab = sidebarItems.some((item) => item.tabId === tab)
    ? tab
    : (sidebarItems[0]?.tabId || 'dashboard');

  const welcomeEyebrow = cms.getExplicitOverride('customer.dashboard.welcome_eyebrow');
  const welcomeSubtitle = resolveCopy(
    'customer.dashboard.welcome_subtitle',
    t('financialFutureSubtitle')
  );

  // Donut SVG math
  const donutTotal = allocationSlices.reduce((acc, s) => acc + s.value, 0);
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  let runningOffset = 0;

  return (
    <div className="min-h-screen bg-[#060D1F] text-slate-100 flex flex-col lg:flex-row">
      {/* LEFT SIDEBAR (Matches reference screenshot midnight-navy + metallic gold active pill) */}
      <aside
        className={`${
          mobileMenuOpen ? 'flex' : 'hidden'
        } lg:flex w-full lg:w-64 bg-[#071024] border-b lg:border-b-0 lg:border-e border-[#1A2B4F] flex-col shrink-0`}
      >
        <div className="px-5 py-5 flex items-center justify-between border-b border-[#152445]">
          <button
            type="button"
            onClick={onBackHome}
            className="text-start cursor-pointer"
          >
            <OrbitInvestWordmark
              slotKey="logo_customer_dashboard"
              companyName={brandName}
              subtitle={brandTagline}
              showSubtitle={brandTagline.trim().length > 0}
              size="lg"
            />
          </button>
        </div>

        <nav className="p-3 space-y-1 flex-1 overflow-y-auto">
          {sidebarItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.tabId;
            return (
              <button
                key={item.id}
                type="button"
                data-cms-key={item.cmsKey}
                onClick={() => {
                  setTab(item.tabId);
                  setMobileMenuOpen(false);
                }}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-gradient-to-r from-amber-500 via-amber-400 to-yellow-300 text-[#060D1F] font-bold shadow-sm'
                    : 'text-slate-300 hover:bg-[#0E1B38] hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}

          {isAuthenticatedAdmin && onGoAdminPortal && (
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                onGoAdminPortal();
              }}
              className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-xs font-bold border border-amber-400/50 bg-amber-400/15 text-amber-300 hover:bg-amber-400/25 transition-colors cursor-pointer mt-2"
            >
              <ShieldCheck className="h-4 w-4 shrink-0 text-amber-300" />
              <span className="truncate">
                {isSuperAdmin ? 'Super Admin Portal' : t('adminConsole')}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              onBackHome();
            }}
            className="md:hidden w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-xs font-medium text-slate-300 hover:bg-[#0E1B38] hover:text-white transition-colors cursor-pointer"
          >
            <Home className="h-4 w-4 shrink-0 text-amber-400" />
            <span>{t('backHomepage')}</span>
          </button>

          <button
            type="button"
            onClick={onLogout}
            className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-xs font-medium text-red-300 hover:bg-[#0E1B38] hover:text-red-200 transition-colors cursor-pointer mt-2"
          >
            <LogOut className="h-4 w-4 shrink-0" />
            <span>{t('sideLogout')}</span>
          </button>
        </nav>

        {/* Bottom Sidebar Research Card */}
        {showSidebarResearchCard && (
          <div className="hidden lg:block p-3.5">
            <div className="relative rounded-xl overflow-hidden border border-[#24385E] bg-[#0B152C]">
              <SafeAssetImage
                slotKey="img_customer_sidebar_card"
                src="/assets/images/plan_spacex_aerospace.jpg"
                alt="ORBITINVEST Aerospace and Equity Research"
                fallbackType="spacex"
                className="w-full h-24 object-cover opacity-55"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#071024] via-[#071024]/75 to-transparent" />
              <div className="relative p-3.5 -mt-10 space-y-2">
                <h4 className="font-display text-sm font-bold text-white leading-snug">
                  {t('buildingWealthTitle')}
                </h4>
                <p className="text-[11px] text-slate-300 leading-snug">
                  {t('verifiedFilingsDesc')}
                </p>
                <button
                  type="button"
                  onClick={() => setTab('portfolio')}
                  className="w-full py-1.5 px-3 rounded-md bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 hover:to-yellow-300 text-[#060D1F] text-xs font-bold cursor-pointer"
                >
                  {t('researchHubBtn')} →
                </button>
              </div>
            </div>
          </div>
        )}
      </aside>

      {/* MAIN VIEWPORT */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* TOP HEADER BAR */}
        <header className="relative bg-[#0B152C] border-b border-[#1A2B4F] px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-4">
          <div className="pointer-events-none absolute inset-0 overflow-hidden">
            <CmsBackgroundLayer slotKey="bg_customer_dashboard" />
          </div>
          <div className="relative z-10 flex items-center gap-3.5 min-w-0">
            <button
              type="button"
              aria-label="Toggle sidebar menu"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="lg:hidden h-10 w-10 rounded-lg border border-[#24385E] inline-flex items-center justify-center text-slate-200 cursor-pointer"
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>

            <button
              type="button"
              onClick={onBackHome}
              className="lg:hidden shrink-0 cursor-pointer"
              aria-label={brandName}
            >
              <OrbitInvestWordmark
                slotKey="logo_customer_dashboard"
                companyName={brandName}
                size="sm"
              />
            </button>

            <div className="min-w-0">
              {welcomeEyebrow && welcomeEyebrow.trim() && (
                <p data-cms-key="customer.dashboard.welcome_eyebrow" className="text-[10px] font-bold uppercase tracking-[0.16em] text-amber-400">
                  {cms.applyRenames(welcomeEyebrow)}
                </p>
              )}
              <h1 className="font-display text-base sm:text-xl font-bold text-white truncate">
                {t('welcomeBack')},{' '}
                <span className="text-amber-400">{data.user.fullName}</span>
              </h1>
              {welcomeSubtitle.trim() && (
                <p data-cms-key="customer.dashboard.welcome_subtitle" className="text-xs text-slate-400 truncate">
                  {welcomeSubtitle}
                </p>
              )}
            </div>
          </div>

          <div className="relative z-10 flex flex-wrap items-center gap-2.5 shrink-0">
            {data.user.emailVerified && (
              <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/10">
                <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" />
                <div className="leading-tight">
                  <span className="block text-xs font-semibold text-emerald-300">
                    {t('accountVerified')}
                  </span>
                  <span className="block text-[10px] text-emerald-400/80">
                    {t('fullyProtected')}
                  </span>
                </div>
              </div>
            )}

            {languageSwitcherEnabled && (
              <LanguageDropdown value={language} onChange={handleLanguageChange} variant="dark" />
            )}

            <div className="relative">
              <button
                type="button"
                aria-label="Notifications"
                aria-expanded={notifDrawerOpen}
                onClick={() => setNotifDrawerOpen((v) => !v)}
                className={`relative h-9 w-9 rounded-lg border inline-flex items-center justify-center transition-colors cursor-pointer ${
                  notifDrawerOpen
                    ? 'border-amber-400/70 bg-amber-400/15 text-amber-300'
                    : 'border-[#24385E] bg-[#081125] hover:border-amber-400/60 text-slate-200'
                }`}
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -end-1 h-4 min-w-[16px] px-1 rounded-full bg-red-600 text-[10px] font-bold text-white flex items-center justify-center">
                    {unreadCount}
                  </span>
                )}
              </button>
            </div>

            {isAuthenticatedAdmin && onGoAdminPortal && (
              <button
                type="button"
                onClick={onGoAdminPortal}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-400/60 bg-amber-400/15 hover:bg-amber-400/25 text-xs font-bold text-amber-300 cursor-pointer"
              >
                <ShieldCheck className="h-3.5 w-3.5 text-amber-300 shrink-0" />
                <span>{isSuperAdmin ? 'Super Admin Portal' : t('adminConsole')}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onBackHome}
              className="hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#24385E] bg-[#081125] hover:border-amber-400/60 text-xs font-medium text-slate-200 cursor-pointer"
            >
              <Home className="h-3.5 w-3.5 text-amber-400" />
              {t('backHomepage')}
            </button>
          </div>
        </header>

        {/* WORKSPACE BODY */}
        <main className="flex-1 p-4 sm:p-6 max-w-[1400px] w-full mx-auto space-y-6">
          {/* Global CMS Customer Announcement Banner */}
          <CmsAnnouncementBanner surface="customer" compact />

          {/* Rejection Alert Banner if any deposit rejected */}
          {data.deposits.some((d) => d.status === 'REJECTED') && activeTab === 'dashboard' && (
            <div className="rounded-xl border border-red-500/40 bg-red-950/35 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <AlertCircle className="h-5 w-5 text-red-400 shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs font-bold text-red-200">{t('rejectionBannerTitle')}</p>
                  <p className="text-xs text-red-300 mt-0.5">
                    {data.deposits.find((d) => d.status === 'REJECTED')?.rejection_reason}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setTab('deposit')}
                className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
              >
                {t('submitAnotherPayment')}
              </button>
            </div>
          )}

          {/* ==================== DASHBOARD OVERVIEW (DYNAMICALLY ORDERED BY SUPER ADMIN) ==================== */}
          {activeTab === 'dashboard' && (
            <>
              {customerSections
                .filter((sec) => sec.visible)
                .map((sec) => {
                  if (sec.kind === 'custom') {
                    return <CmsCustomSectionBlock key={sec.id} section={sec} embedded />;
                  }

                  switch (sec.builtinKey) {
                    case 'kpis': {
                      const kpiPortfolioLabel = resolveCopy('customer.dashboard.kpi_portfolio_value', t('totalPortfolioValue'));
                      const kpiCashLabel = resolveCopy('customer.dashboard.kpi_available_cash', t('availableBalance'));
                      const kpiProfitLabel = resolveCopy('customer.dashboard.kpi_realized_profit', t('totalIncome'));
                      const kpiPendingLabel = resolveCopy('customer.dashboard.kpi_active_principal', t('pendingWithdrawalsKpi'));

                      const visibleKpiCards = cms
                        .getOrderedBlocks('customer_kpi_cards', [
                          {
                            id: 'ckpi.portfolio_value',
                            node: (
                              <div key="ckpi.portfolio_value" className="rounded-xl border border-[#1E3158] bg-gradient-to-br from-[#0E1C3A] to-[#081125] p-4 flex items-center justify-between gap-3">
                                <div className="flex items-center gap-3 min-w-0">
                                  <div className="h-11 w-11 rounded-lg bg-amber-500/15 border border-amber-400/30 flex items-center justify-center shrink-0">
                                    <Wallet className="h-5 w-5 text-amber-400" />
                                  </div>
                                  <div className="min-w-0">
                                    {kpiPortfolioLabel.trim() && (
                                      <p data-cms-key="customer.dashboard.kpi_portfolio_value" className="text-xs text-slate-400 truncate">
                                        {kpiPortfolioLabel}
                                      </p>
                                    )}
                                    <p className="font-mono tabular-nums text-lg sm:text-xl font-bold text-white">
                                      {formatCurrency(data.metrics.currentBalance)}
                                    </p>
                                    <p className="text-[11px] text-emerald-400 font-mono tabular-nums">
                                      {t('depositedLabel')}: {formatCurrency(data.metrics.totalDeposited)}
                                    </p>
                                  </div>
                                </div>
                                <MiniSparkline color="#10B981" up />
                              </div>
                            ),
                          },
                          {
                            id: 'ckpi.available_cash',
                            node: (
                              <div key="ckpi.available_cash" className="rounded-xl border border-[#1E3158] bg-gradient-to-br from-[#0E1C3A] to-[#081125] p-4 flex items-center justify-between gap-3">
                                <div className="flex items-center gap-3 min-w-0">
                                  <div className="h-11 w-11 rounded-lg bg-sky-500/15 border border-sky-400/30 flex items-center justify-center shrink-0">
                                    <Landmark className="h-5 w-5 text-amber-300" />
                                  </div>
                                  <div className="min-w-0">
                                    {kpiCashLabel.trim() && (
                                      <p data-cms-key="customer.dashboard.kpi_available_cash" className="text-xs text-slate-400 truncate">
                                        {kpiCashLabel}
                                      </p>
                                    )}
                                    <p className="font-mono tabular-nums text-lg sm:text-xl font-bold text-white">
                                      {formatCurrency(availableWithdrawBalance)}
                                    </p>
                                    <p className="text-[11px] text-sky-300 font-mono tabular-nums">
                                      {t('investedLabel')}: {formatCurrency(data.metrics.totalInvested)} · Cash: {formatCurrency(data.metrics.availableCash || 0)}
                                    </p>
                                  </div>
                                </div>
                                <MiniSparkline color="#38BDF8" up />
                              </div>
                            ),
                          },
                          {
                            id: 'ckpi.realized_profit',
                            node: (
                              <div key="ckpi.realized_profit" className="rounded-xl border border-[#1E3158] bg-gradient-to-br from-[#0E1C3A] to-[#081125] p-4 flex items-center justify-between gap-3">
                                <div className="flex items-center gap-3 min-w-0">
                                  <div className="h-11 w-11 rounded-lg bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center shrink-0">
                                    <TrendingUp className="h-5 w-5 text-indigo-300" />
                                  </div>
                                  <div className="min-w-0">
                                    {kpiProfitLabel.trim() && (
                                      <p data-cms-key="customer.dashboard.kpi_realized_profit" className="text-xs text-slate-400 truncate">
                                        {kpiProfitLabel}
                                      </p>
                                    )}
                                    <p
                                      className={`font-mono tabular-nums text-lg sm:text-xl font-bold ${
                                        data.metrics.accruedProfit >= 0 ? 'text-emerald-300' : 'text-red-300'
                                      }`}
                                    >
                                      {data.metrics.accruedProfit >= 0 ? '+' : ''}
                                      {formatCurrency(data.metrics.accruedProfit)}
                                    </p>
                                    <p className="text-[11px] text-slate-400">{t('adminVerifiedPnl')}</p>
                                  </div>
                                </div>
                                <MiniSparkline color="#818CF8" up={data.metrics.accruedProfit >= 0} />
                              </div>
                            ),
                          },
                          {
                            id: 'ckpi.pending_withdrawals',
                            node: (
                              <div key="ckpi.pending_withdrawals" className="rounded-xl border border-[#1E3158] bg-gradient-to-br from-[#0E1C3A] to-[#081125] p-4 flex items-center justify-between gap-3">
                                <div className="flex items-center gap-3 min-w-0">
                                  <div className="h-11 w-11 rounded-lg bg-amber-500/15 border border-amber-400/30 flex items-center justify-center shrink-0">
                                    <Clock className="h-5 w-5 text-amber-400" />
                                  </div>
                                  <div className="min-w-0">
                                    {kpiPendingLabel.trim() && (
                                      <p data-cms-key="customer.dashboard.kpi_active_principal" className="text-xs text-slate-400 truncate">
                                        {kpiPendingLabel}
                                      </p>
                                    )}
                                    <p className="font-mono tabular-nums text-lg sm:text-xl font-bold text-white">
                                      {formatCurrency(data.metrics.pendingWithdrawals)}
                                    </p>
                                    <p className="text-[11px] text-slate-400 font-mono tabular-nums">
                                      Pending Deposits: {formatCurrency(data.metrics.pendingDeposits)} · {t('withdrawnLabel')}:{' '}
                                      {formatCurrency(data.metrics.totalWithdrawals)}
                                    </p>
                                  </div>
                                </div>
                                <MiniSparkline color="#F59E0B" up />
                              </div>
                            ),
                          },
                        ])
                        .filter((c) => cms.isBlockVisible(c.id, true));

                      if (visibleKpiCards.length === 0) return null;

                      const kpiGridCls =
                        visibleKpiCards.length === 1
                          ? 'grid-cols-1'
                          : visibleKpiCards.length === 2
                            ? 'grid-cols-1 sm:grid-cols-2'
                            : visibleKpiCards.length === 3
                              ? 'grid-cols-1 sm:grid-cols-3'
                              : 'grid-cols-1 sm:grid-cols-2 xl:grid-cols-4';

                      return (
                        <section key={sec.id} className={`grid ${kpiGridCls} gap-4`}>
                          {visibleKpiCards.map((c) => c.node)}
                        </section>
                      );
                    }

                    case 'performance_allocation': {
                      const showPerfChart = cms.isBlockVisible('cwidget.perf_chart', true);
                      const showAllocDonut = cms.isBlockVisible('cwidget.allocation_donut', true);
                      if (!showPerfChart && !showAllocDonut) return null;

                      return (
                        <section key={sec.id} className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                          {showPerfChart && (
                            <div className={`${showAllocDonut ? 'lg:col-span-8' : 'lg:col-span-12'} rounded-xl border border-[#1E3158] bg-[#0B152C] p-5 flex flex-col justify-between space-y-4`}>
                              <div className="flex flex-wrap items-center justify-between gap-3">
                                <div>
                                  <h2 className="font-display text-base font-bold text-white">
                                    {t('portfolioPerformance')}
                                  </h2>
                                  <p className="font-mono tabular-nums text-xl sm:text-2xl font-bold text-white mt-1">
                                    {formatCurrency(data.metrics.currentBalance)}
                                    <span className="ms-3 text-xs font-medium text-slate-400">
                                      {t('verifiedLedgerCurve')}
                                    </span>
                                  </p>
                                </div>
                                <div className="flex items-center gap-1 p-1 rounded-lg bg-[#060D1F] border border-[#1E3158]">
                                  {(['1D', '1W', '1M', '3M', '6M', '1Y', 'All'] as const).map((r) => (
                                    <button
                                      key={r}
                                      type="button"
                                      onClick={() => setPerfRange(r)}
                                      className={`px-2.5 py-1 rounded text-xs font-medium transition-colors cursor-pointer ${
                                        perfRange === r
                                          ? 'bg-amber-500 text-[#060D1F] font-bold'
                                          : 'text-slate-300 hover:text-white'
                                      }`}
                                    >
                                      {r}
                                    </button>
                                  ))}
                                </div>
                              </div>

                              {performancePoints.length === 0 ? (
                                <div className="h-52 rounded-lg border border-dashed border-[#24385E] bg-[#071022] flex flex-col items-center justify-center p-6 text-center space-y-3">
                                  <p className="text-sm font-medium text-slate-200">
                                    {t('noVerifiedHistoryTitle')}
                                  </p>
                                  <p className="text-xs text-slate-400 max-w-md">
                                    {t('noVerifiedHistoryBody')}
                                  </p>
                                  <button
                                    type="button"
                                    onClick={() => setTab('deposit')}
                                    className="px-4 py-2 rounded-lg bg-amber-500 text-[#060D1F] text-xs font-bold cursor-pointer"
                                  >
                                    {t('depositFunds')}
                                  </button>
                                </div>
                              ) : (
                                (() => {
                                  const vals = performancePoints.map((p) => p.value);
                                  const minV = Math.min(0, ...vals);
                                  const maxV = Math.max(...vals, 1);
                                  const span = maxV - minV || 1;
                                  const w = 680;
                                  const h = 210;
                                  const pts = performancePoints.map((p, idx) => {
                                    const x =
                                      performancePoints.length === 1
                                        ? w / 2
                                        : 14 + (idx / (performancePoints.length - 1)) * (w - 28);
                                    const y = h - 22 - ((p.value - minV) / span) * (h - 44);
                                    return { x, y, ...p };
                                  });
                                  const line = pts
                                    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`)
                                    .join(' ');
                                  const area =
                                    pts.length > 1
                                      ? `${line} L${pts[pts.length - 1].x.toFixed(1)},${h - 14} L${pts[0].x.toFixed(1)},${h - 14} Z`
                                      : '';
                                  return (
                                    <div className="space-y-2">
                                      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-52 overflow-visible">
                                        <defs>
                                          <linearGradient id="custPerfGrad" x1="0" y1="0" x2="0" y2="1">
                                            <stop offset="0%" stopColor="#10B981" stopOpacity="0.35" />
                                            <stop offset="100%" stopColor="#10B981" stopOpacity="0.0" />
                                          </linearGradient>
                                        </defs>
                                        {area && <path d={area} fill="url(#custPerfGrad)" />}
                                        {pts.length > 1 && (
                                          <path d={line} fill="none" stroke="#10B981" strokeWidth="2.5" strokeLinecap="round" />
                                        )}
                                        {pts.map((pt, i) => (
                                          <circle key={i} cx={pt.x} cy={pt.y} r="4" fill="#10B981" stroke="#060D1F" strokeWidth="1.5" />
                                        ))}
                                      </svg>
                                      <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
                                        <span>{performancePoints[0]?.label}</span>
                                        <span>{performancePoints[performancePoints.length - 1]?.label}</span>
                                      </div>
                                    </div>
                                  );
                                })()
                              )}
                            </div>
                          )}

                          {showAllocDonut && (
                            <div className={`${showPerfChart ? 'lg:col-span-4' : 'lg:col-span-12'} rounded-xl border border-[#1E3158] bg-[#0B152C] p-5 flex flex-col justify-between space-y-4`}>
                              <div className="flex items-center justify-between">
                                <h2 className="font-display text-base font-bold text-white">
                                  {t('assetAllocation')}
                                </h2>
                                <span className="text-xs text-slate-400">{t('byCategory')}</span>
                              </div>

                              <div className="flex flex-col sm:flex-row lg:flex-col xl:flex-row items-center gap-5">
                                <div className="relative h-36 w-36 shrink-0 flex items-center justify-center">
                                  <svg viewBox="0 0 132 132" className="h-36 w-36 -rotate-90">
                                    <circle
                                      cx="66"
                                      cy="66"
                                      r={radius}
                                      fill="transparent"
                                      stroke="#162647"
                                      strokeWidth="18"
                                    />
                                    {donutTotal > 0 &&
                                      allocationSlices.map((slice) => {
                                        const dashLen = (slice.value / donutTotal) * circumference;
                                        const offset = -runningOffset;
                                        runningOffset += dashLen;
                                        if (dashLen <= 0) return null;
                                        return (
                                          <circle
                                            key={slice.key}
                                            cx="66"
                                            cy="66"
                                            r={radius}
                                            fill="transparent"
                                            stroke={slice.color}
                                            strokeWidth="18"
                                            strokeDasharray={`${dashLen} ${circumference}`}
                                            strokeDashoffset={offset}
                                          />
                                        );
                                      })}
                                  </svg>
                                  <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-2">
                                    <span className="font-mono tabular-nums text-xs font-bold text-white">
                                      {formatCurrency(donutTotal)}
                                    </span>
                                    <span className="text-[10px] text-slate-400">{t('allocatedLabel')}</span>
                                  </div>
                                </div>

                                <div className="w-full space-y-2.5 text-xs">
                                  {allocationSlices.map((s) => (
                                    <div key={s.key} className="flex items-center justify-between gap-2">
                                      <div className="flex items-center gap-2 min-w-0">
                                        <span
                                          className="h-2.5 w-2.5 rounded-full shrink-0"
                                          style={{ backgroundColor: s.color }}
                                        />
                                        <span className="text-slate-200 truncate">{s.label}</span>
                                      </div>
                                      <div className="font-mono tabular-nums text-end shrink-0">
                                        <span className="text-slate-400 me-2">{s.pct.toFixed(1)}%</span>
                                        <span className="text-white font-semibold">{formatCurrency(s.value)}</span>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            </div>
                          )}
                        </section>
                      );
                    }

                    case 'investments_quick_actions': {
                      const showMyInvGrid = cms.isBlockVisible('cwidget.my_investments_grid', true);
                      const showQuickActions = cms.isBlockVisible('cwidget.quick_actions', true);
                      if (!showMyInvGrid && !showQuickActions) return null;

                      return (
                        <section key={sec.id} className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                          {showMyInvGrid && (
                            <div className={`${showQuickActions ? 'lg:col-span-8' : 'lg:col-span-12'} rounded-xl border border-[#1E3158] bg-[#0B152C] p-5 space-y-4`}>
                              <div className="flex items-center justify-between">
                                <h2 className="font-display text-base font-bold text-white">
                                  {t('myInvestments')}
                                </h2>
                                <button
                                  type="button"
                                  onClick={() => setTab('investments')}
                                  className="text-xs font-semibold text-amber-400 hover:text-amber-300 cursor-pointer"
                                >
                                  {t('viewAll')} →
                                </button>
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
                                {[
                                  {
                                    key: 'tesla',
                                    title: 'Tesla (TSLA)',
                                    subtitle: t('seqTeslaTag'),
                                    value: allocationSlices.find((s) => s.key === 'tesla')?.value || 0,
                                    code: 'TMS',
                                    badge: 'TMS',
                                    spark: '#10B981',
                                    targetTab: 'investments' as CustomerTab,
                                  },
                                  {
                                    key: 'spacex',
                                    title: 'SpaceX',
                                    subtitle: t('seqSpacexTag'),
                                    value: allocationSlices.find((s) => s.key === 'spacex')?.value || 0,
                                    code: 'OMP',
                                    badge: 'OMP',
                                    spark: '#38BDF8',
                                    targetTab: 'investments' as CustomerTab,
                                  },
                                  {
                                    key: 'combined',
                                    title: 'Combined (CMBX)',
                                    subtitle: t('seqCombinedTag'),
                                    value: allocationSlices.find((s) => s.key === 'combined')?.value || 0,
                                    code: 'CMBX',
                                    badge: 'DUAL',
                                    spark: '#10B981',
                                    targetTab: 'investments' as CustomerTab,
                                  },
                                  {
                                    key: 'strategy',
                                    title: t('eightStrategiesLabel'),
                                    subtitle: t('seqStrategiesTag'),
                                    value: allocationSlices.find((s) => s.key === 'strategy')?.value || 0,
                                    code: 'STRAT_RECURRING',
                                    badge: '8 PLANS',
                                    spark: '#818CF8',
                                    targetTab: 'investments' as CustomerTab,
                                  },
                                ].map((card) => (
                                  <button
                                    key={card.key}
                                    type="button"
                                    onClick={() => {
                                      setSelectedPlan(card.code);
                                      setTab(card.targetTab);
                                    }}
                                    className="text-start p-4 rounded-xl border border-[#1E3158] bg-[#081125] hover:border-amber-400/50 transition-colors space-y-2.5 cursor-pointer"
                                  >
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="font-display text-xs font-bold text-white truncate">
                                        {card.title}
                                      </span>
                                      <span className="font-mono text-[10px] text-amber-300 shrink-0">
                                        {card.badge}
                                      </span>
                                    </div>
                                    <p className="text-[11px] text-slate-400 truncate">{card.subtitle}</p>
                                    <div className="flex items-end justify-between gap-2 pt-1">
                                      <span className="font-mono tabular-nums text-base font-bold text-white">
                                        {formatCurrency(card.value)}
                                      </span>
                                      <MiniSparkline color={card.spark} up />
                                    </div>
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}

                          {showQuickActions && (
                            <div className={`${showMyInvGrid ? 'lg:col-span-4' : 'lg:col-span-12'} rounded-xl border border-[#1E3158] bg-[#0B152C] p-5 space-y-3`}>
                              <h2 className="font-display text-base font-bold text-white">
                                {t('quickActions')}
                              </h2>
                              {cms.isBlockVisible('ctab.deposit', true) && (
                                <button
                                  type="button"
                                  onClick={() => setTab('deposit')}
                                  className="w-full py-2.5 px-4 rounded-lg bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 hover:to-yellow-300 text-[#060D1F] text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
                                >
                                  <ArrowDownToLine className="h-4 w-4" />
                                  {t('depositFunds')}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setTab('withdraw')}
                                className="w-full py-2.5 px-4 rounded-lg bg-[#101E3A] hover:bg-[#16284D] border border-[#24385E] text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
                              >
                                <ArrowUpFromLine className="h-4 w-4 text-amber-300" />
                                {t('withdrawFunds')}
                              </button>
                              {cms.isBlockVisible('ctab.investments', true) && (
                                <button
                                  type="button"
                                  onClick={() => setTab('investments')}
                                  className="w-full py-2.5 px-4 rounded-lg bg-[#101E3A] hover:bg-[#16284D] border border-[#24385E] text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
                                >
                                  <TrendingUp className="h-4 w-4 text-sky-300" />
                                  {t('investNow')}
                                </button>
                              )}
                              {cms.isBlockVisible('ctab.reports', true) && (
                                <button
                                  type="button"
                                  onClick={() => setTab('reports')}
                                  className="w-full py-2.5 px-4 rounded-lg bg-[#101E3A] hover:bg-[#16284D] border border-[#24385E] text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
                                >
                                  <FileBarChart2 className="h-4 w-4 text-emerald-300" />
                                  {t('viewReports')}
                                </button>
                              )}
                            </div>
                          )}
                        </section>
                      );
                    }

                    case 'trust_premium_card':
                      if (!trustPremiumEnabled || !data.trustPremium) return null;
                      return (
                        <TrustPremiumCard
                          key={sec.id}
                          overview={data.trustPremium}
                          onExplore={() => setTab('trust_premium')}
                        />
                      );

                    case 'daily_checkin':
                      if (!trustPremiumEnabled || !data.trustPremium) return null;
                      return (
                        <DailyCheckInWidget
                          key={sec.id}
                          uid={firebaseUser.uid}
                          overview={data.trustPremium}
                          summary={data.trustPremium.dailyCheckIn}
                          orbitXpBalance={data.trustPremium.orbitXp.account.balance_xp}
                          accountStatus={data.user.status}
                          onCheckInSuccess={() => loadDashboard()}
                        />
                      );

                    case 'daily_shake':
                      return null;

                    case 'recent_activity': {
                      const showTxCard = cms.isBlockVisible('cwidget.recent_transactions', true);
                      const showSpotCard = cms.isBlockVisible('cwidget.strategy_spotlight', true);
                      const showQuickPlans = cms.isBlockVisible('cwidget.quick_plans_preview', true);
                      const visibleCount = [showTxCard, showSpotCard, showQuickPlans].filter(Boolean).length;
                      if (visibleCount === 0) return null;

                      const rowGridCls =
                        visibleCount === 1
                          ? 'grid-cols-1'
                          : visibleCount === 2
                            ? 'grid-cols-1 lg:grid-cols-2'
                            : 'grid-cols-1 lg:grid-cols-3';

                      return (
                        <section key={sec.id} className={`grid ${rowGridCls} gap-5`}>
                          {showTxCard && (
                            <div className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-5 space-y-4">
                              <div className="flex items-center justify-between">
                                <h2 className="font-display text-sm font-bold text-white">
                                  {t('recentTransactions')}
                                </h2>
                                <button
                                  type="button"
                                  onClick={() => setTab('transactions')}
                                  className="text-xs text-amber-400 hover:underline cursor-pointer"
                                >
                                  {t('viewAll')} →
                                </button>
                              </div>

                              {data.transactions.length === 0 ? (
                                <p className="text-xs text-slate-400 py-6 text-center">
                                  {t('noTransactionsYet')}
                                </p>
                              ) : (
                                <div className="divide-y divide-[#162647]">
                                  {data.transactions.slice(0, 4).map((tx) => (
                                    <div key={tx.id} className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3">
                                      <div className="min-w-0">
                                        <p className="text-xs font-semibold text-white capitalize truncate">
                                          {tx.type} {tx.plan_code ? `(${tx.plan_code})` : ''}
                                        </p>
                                        <p className="text-[11px] text-slate-400 truncate">
                                          {formatDateTime(tx.created_at)}
                                        </p>
                                      </div>
                                      <div className="text-end shrink-0">
                                        <p
                                          className={`font-mono tabular-nums text-xs font-bold ${
                                            tx.direction === 'credit' ? 'text-emerald-400' : 'text-red-300'
                                          }`}
                                        >
                                          {tx.direction === 'credit' ? '+' : '-'}
                                          {formatCurrency(tx.amount)}
                                        </p>
                                        <span
                                          className={`text-[10px] font-semibold capitalize ${
                                            tx.status === 'completed'
                                              ? 'text-emerald-300'
                                              : tx.status === 'pending'
                                                ? 'text-amber-300'
                                                : 'text-red-300'
                                          }`}
                                        >
                                          {tx.status}
                                        </span>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}

                          {showSpotCard && (
                            <div className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-5 flex flex-col justify-between space-y-4">
                              <div className="space-y-2">
                                <p className="text-xs font-semibold text-amber-400">{t('topStrategy')}</p>
                                <h3 className="font-display text-base font-bold text-white">
                                  {t('strategySpotlightTitle')}
                                </h3>
                                <p className="text-xs text-slate-300 leading-relaxed">
                                  {t('strategySpotlightBody')}
                                </p>
                              </div>

                              <div className="flex items-end justify-between gap-3">
                                <button
                                  type="button"
                                  onClick={() => setTab('investments')}
                                  className="px-4 py-2.5 rounded-lg bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 hover:to-yellow-300 text-[#060D1F] text-xs font-bold whitespace-nowrap cursor-pointer"
                                >
                                  {t('investNow')} →
                                </button>
                                <div className="h-16 w-28 rounded-lg overflow-hidden border border-[#24385E] shrink-0">
                                  <SafeAssetImage
                                    slotKey="img_customer_strategy_spotlight"
                                    src="/assets/images/plan_tesla_mobility.jpg"
                                    alt="Tesla Mobility Research"
                                    fallbackType="tesla"
                                    className="w-full h-full object-cover"
                                  />
                                </div>
                              </div>
                            </div>
                          )}

                          {showQuickPlans && (
                            <div className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-5 space-y-3">
                              <div className="flex items-center justify-between">
                                <h2 className="font-display text-sm font-bold text-white">
                                  {t('yourInvestmentPlans')}
                                </h2>
                                <button
                                  type="button"
                                  onClick={() => setTab('investments')}
                                  className="text-xs text-amber-400 hover:underline cursor-pointer"
                                >
                                  {t('viewPlans')} →
                                </button>
                              </div>

                              <div className="grid grid-cols-3 gap-2.5">
                                {[
                                  {
                                    label: '1. Tesla',
                                    sub: 'TMS',
                                    detail: '$500+',
                                    code: 'TMS',
                                  },
                                  {
                                    label: '2. SpaceX',
                                    sub: 'OMP',
                                    detail: '$1,000+',
                                    code: 'OMP',
                                  },
                                  {
                                    label: '3. 8x',
                                    sub: t('eightStrategiesLabel'),
                                    detail: '$250+',
                                    code: 'STRAT_RECURRING',
                                  },
                                ].map((item) => (
                                  <div
                                    key={item.code}
                                    className="p-3 rounded-lg border border-[#1E3158] bg-[#081125] flex flex-col justify-between space-y-2 text-center"
                                  >
                                    <div>
                                      <span className="block text-xs font-bold text-white">{item.label}</span>
                                      <span className="block text-[10px] text-amber-300 mt-0.5 truncate">{item.sub}</span>
                                      <span className="block font-mono text-[10px] text-slate-400 mt-1">
                                        {item.detail}
                                      </span>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        if (item.code === 'STRAT_RECURRING') {
                                          setTab('investments');
                                        } else {
                                          setSelectedPlan(item.code);
                                          setTab('deposit');
                                        }
                                      }}
                                      className="w-full py-1.5 px-2 rounded bg-[#101E3A] hover:bg-amber-500 hover:text-[#060D1F] text-[11px] font-semibold text-slate-200 transition-colors cursor-pointer"
                                    >
                                      {t('chooseBtn')}
                                    </button>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </section>
                      );
                    }

                    default:
                      return null;
                  }
                })}

              {/* Synchronized Tesla, SpaceX & Combined Live Stock Charts */}
              {marketIntelligenceEnabled && (
                <IntelligenceHub
                  intelligence={liveIntelligence || data.intelligence}
                  compact
                  plans={sortedPlans}
                  combinedPresets={data.combinedPresets || data.intelligence?.combinedPresets}
                  customerSubscriptions={data.portfolioDetail?.strategySubscriptions || []}
                  customerInvestments={data.investments || []}
                  onSelectInvest={(planCode, amount) => {
                    onClearQueuedPlan?.();
                    setSelectedPlan(planCode);
                    setDepositAmount(String(amount));
                    setTab('deposit');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                />
              )}
            </>
          )}

          {/* ==================== INVESTMENTS CATALOG (STRICT SEQUENCE) ==================== */}
          {activeTab === 'investments' && (
            <div className="space-y-8">
              <div>
                <h2 className="font-display text-2xl font-bold text-white">
                  {t('plansSectionTitle')}
                </h2>
                <p className="text-sm text-slate-400 mt-1">
                  {t('mandateSequenceValue')} — {t('plansSectionSubtitle')}
                </p>
              </div>

              <OrderedCategoriesSection
                plans={sortedPlans}
                combinedPresets={data.combinedPresets || data.intelligence?.combinedPresets}
                strategyProfiles={data.strategyProfiles || data.intelligence?.strategyProfiles}
                strategyMarkets={liveIntelligence?.strategyMarkets || data.intelligence?.strategyMarkets}
                onSelectInvest={(planCode, amount) => {
                  onClearQueuedPlan?.();
                  setSelectedPlan(planCode);
                  setDepositAmount(String(amount));
                  setTab('deposit');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              />

              {/* Direct Verified-Cash Execution & Custom Portfolio Builder */}
              <section className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1E3158] pb-4">
                  <div>
                    <h3 className="font-display text-lg font-bold text-white">
                      Deploy Verified Cash Reserve Across Tesla, SpaceX, Combined &amp; Strategies
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Available Verified Cash Reserve:{' '}
                      <strong className="font-mono text-amber-300">
                        {formatCurrency(data.metrics.availableCash || 0)}
                      </strong>
                      {(data.metrics.availableCash || 0) <= 0 && (
                        <>
                          {' '}—{' '}
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedPlan('CASH');
                              setTab('deposit');
                            }}
                            className="text-sky-300 underline cursor-pointer"
                          >
                            Deposit to Verified Cash Reserve (CASH)
                          </button>
                        </>
                      )}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 p-1 rounded-lg bg-[#060D1F] border border-[#1E3158] text-xs">
                    {(
                      [
                        { id: 'single', label: 'TSLA / SpaceX Order' },
                        { id: 'combined', label: 'Combined Builder' },
                        { id: 'strategy', label: '8-Strategy Allocator' },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          setOrderMode(m.id);
                          setOrderErr('');
                          setOrderMsg('');
                        }}
                        className={`px-3 py-1.5 rounded-md font-semibold cursor-pointer ${
                          orderMode === m.id ? 'bg-amber-500 text-[#060D1F]' : 'text-slate-300 hover:text-white'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                {data.trustPremium && data.trustPremium.feeDiscounts.isDiscountActive && (
                  <div className="rounded-xl border border-amber-400/35 bg-[#081125] p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-3 min-w-0">
                      <TrustTierEmblem tier={data.trustPremium.membership.current_tier} size={32} />
                      <div className="min-w-0">
                        <p className="font-semibold text-amber-300">
                          {formatTrustTierLabel(data.trustPremium.membership.current_tier)} Verified Platform Fee Discount Active
                        </p>
                        <p className="text-[11px] text-slate-300">
                          OrbitInvest transaction fee discount:{' '}
                          <strong className="font-mono text-emerald-300">
                            {data.trustPremium.feeDiscounts.txFeeDiscountPercent}%
                          </strong>{' '}
                          · Strategy/service fee discount:{' '}
                          <strong className="font-mono text-emerald-300">
                            {data.trustPremium.feeDiscounts.serviceFeeDiscountPercent}%
                          </strong>{' '}
                          (applies only to OrbitInvest platform fees; external fees unaffected).
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setTab('trust_premium')}
                      className="px-3 py-1.5 rounded-lg border border-amber-400/40 bg-amber-500/10 text-amber-200 font-semibold hover:bg-amber-500/20 cursor-pointer shrink-0"
                    >
                      Trust Premium Details
                    </button>
                  </div>
                )}

                {orderErr && (
                  <div className="p-3 rounded-lg bg-red-950/50 border border-red-500/40 text-xs text-red-200">
                    {orderErr}
                  </div>
                )}
                {orderMsg && (
                  <div className="p-3 rounded-lg bg-emerald-950/50 border border-emerald-500/40 text-xs text-emerald-200">
                    {orderMsg}
                  </div>
                )}

                {orderMode === 'single' && (
                  <form onSubmit={handlePlaceSingleOrder} className="grid grid-cols-1 sm:grid-cols-4 gap-4 items-end text-xs">
                    <div>
                      <label className="block text-slate-400 mb-1">Target Company</label>
                      <select
                        value={singleCompany}
                        onChange={(e) => setSingleCompany(e.target.value as 'tesla' | 'spacex')}
                        className="w-full px-3 py-2.5 rounded-lg border border-[#24385E] bg-[#060D1F] text-white"
                      >
                        <option value="tesla">Tesla (NASDAQ: TSLA)</option>
                        <option value="spacex">SpaceX (NASDAQ: SPCX)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-slate-400 mb-1">Allocation Amount (USD)</label>
                      <input
                        type="number"
                        min="1"
                        step="0.01"
                        required
                        value={singleAmount}
                        onChange={(e) => setSingleAmount(e.target.value)}
                        className="w-full px-3 py-2.5 rounded-lg border border-[#24385E] bg-[#060D1F] font-mono text-white"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <button
                        type="submit"
                        disabled={orderSubmitting}
                        className="w-full py-2.5 px-5 rounded-lg bg-gradient-to-r from-amber-500 to-yellow-400 text-[#060D1F] font-bold cursor-pointer disabled:opacity-50"
                      >
                        {orderSubmitting ? 'Submitting Order...' : `Submit ${singleCompany === 'tesla' ? 'TSLA' : 'SPCX'} Order`}
                      </button>
                    </div>
                  </form>
                )}

                {orderMode === 'combined' && (
                  <form onSubmit={handleCreateCombinedOrder} className="grid grid-cols-1 sm:grid-cols-6 gap-3 items-end text-xs">
                    <div className="sm:col-span-2">
                      <label className="block text-slate-400 mb-1">Split Preset</label>
                      <select
                        value={combinedPreset}
                        onChange={(e) => setCombinedPreset(e.target.value)}
                        className="w-full px-3 py-2.5 rounded-lg border border-[#24385E] bg-[#060D1F] text-white"
                      >
                        {(data.combinedPresets || data.intelligence?.combinedPresets || [
                          { code: 'PRESET_50_50', name: 'Balanced 50/50', tesla_bps: 5000, spacex_bps: 5000, is_custom: 0 },
                          { code: 'PRESET_60_40', name: 'Tesla Tilt 60/40', tesla_bps: 6000, spacex_bps: 4000, is_custom: 0 },
                          { code: 'PRESET_70_30', name: 'Mobility Tilt 70/30', tesla_bps: 7000, spacex_bps: 3000, is_custom: 0 },
                          { code: 'CUSTOM', name: 'Custom Ratio', tesla_bps: 5000, spacex_bps: 5000, is_custom: 1 },
                        ]).map((pr) => (
                          <option key={pr.code} value={pr.code}>
                            {pr.name} ({pr.is_custom ? 'Custom %' : `${pr.tesla_bps / 100}/${pr.spacex_bps / 100}`})
                          </option>
                        ))}
                      </select>
                    </div>
                    {combinedPreset === 'CUSTOM' && (
                      <>
                        <div>
                          <label className="block text-slate-400 mb-1">Tesla %</label>
                          <input
                            type="number"
                            min="1"
                            max="99"
                            step="0.5"
                            value={customTeslaPct}
                            onChange={(e) => {
                              setCustomTeslaPct(e.target.value);
                              const rem = Math.max(0, 100 - Number(e.target.value || 0));
                              setCustomSpacexPct(String(rem));
                            }}
                            className="w-full px-3 py-2.5 rounded-lg border border-[#24385E] bg-[#060D1F] font-mono text-white"
                          />
                        </div>
                        <div>
                          <label className="block text-slate-400 mb-1">SpaceX %</label>
                          <input
                            type="number"
                            min="1"
                            max="99"
                            step="0.5"
                            value={customSpacexPct}
                            onChange={(e) => setCustomSpacexPct(e.target.value)}
                            className="w-full px-3 py-2.5 rounded-lg border border-[#24385E] bg-[#060D1F] font-mono text-white"
                          />
                        </div>
                      </>
                    )}
                    <div>
                      <label className="block text-slate-400 mb-1">Portfolio Name</label>
                      <input
                        type="text"
                        value={combinedName}
                        onChange={(e) => setCombinedName(e.target.value)}
                        placeholder="Dual Equity Sleeve"
                        className="w-full px-3 py-2.5 rounded-lg border border-[#24385E] bg-[#060D1F] text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-400 mb-1">Amount (USD)</label>
                      <input
                        type="number"
                        min="1"
                        step="0.01"
                        required
                        value={combinedAmount}
                        onChange={(e) => setCombinedAmount(e.target.value)}
                        className="w-full px-3 py-2.5 rounded-lg border border-[#24385E] bg-[#060D1F] font-mono text-white"
                      />
                    </div>
                    <div className={combinedPreset === 'CUSTOM' ? 'sm:col-span-6 flex justify-end' : 'sm:col-span-2'}>
                      <button
                        type="submit"
                        disabled={orderSubmitting}
                        className="w-full py-2.5 px-5 rounded-lg bg-gradient-to-r from-amber-500 to-yellow-400 text-[#060D1F] font-bold cursor-pointer disabled:opacity-50"
                      >
                        {orderSubmitting ? 'Allocating...' : 'Create Combined Portfolio'}
                      </button>
                    </div>
                  </form>
                )}

                {orderMode === 'strategy' && (
                  <form onSubmit={handleSubscribeStrategy} className="grid grid-cols-1 sm:grid-cols-6 gap-3 items-end text-xs">
                    <div className="sm:col-span-2">
                      <label className="block text-slate-400 mb-1">Strategy Mandate</label>
                      <select
                        value={stratCode}
                        onChange={(e) => setStratCode(e.target.value)}
                        className="w-full px-3 py-2.5 rounded-lg border border-[#24385E] bg-[#060D1F] text-white"
                      >
                        {sortedPlans
                          .filter((p) => p.category_group === 'strategy')
                          .map((p) => (
                            <option key={p.code} value={p.code}>
                              {p.name} ({p.code})
                            </option>
                          ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-slate-400 mb-1">Amount (USD)</label>
                      <input
                        type="number"
                        min="1"
                        step="0.01"
                        required
                        value={stratAmount}
                        onChange={(e) => setStratAmount(e.target.value)}
                        className="w-full px-3 py-2.5 rounded-lg border border-[#24385E] bg-[#060D1F] font-mono text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-400 mb-1">TSLA %</label>
                      <input
                        type="number"
                        min="0"
                        max="100"
                        value={stratTeslaPct}
                        onChange={(e) => setStratTeslaPct(e.target.value)}
                        className="w-full px-3 py-2.5 rounded-lg border border-[#24385E] bg-[#060D1F] font-mono text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-400 mb-1">SpaceX %</label>
                      <input
                        type="number"
                        min="0"
                        max="100"
                        value={stratSpacexPct}
                        onChange={(e) => setStratSpacexPct(e.target.value)}
                        className="w-full px-3 py-2.5 rounded-lg border border-[#24385E] bg-[#060D1F] font-mono text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-400 mb-1">Reserve %</label>
                      <input
                        type="number"
                        min="0"
                        max="100"
                        value={stratReservePct}
                        onChange={(e) => setStratReservePct(e.target.value)}
                        className="w-full px-3 py-2.5 rounded-lg border border-[#24385E] bg-[#060D1F] font-mono text-white"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <label className="block text-slate-400 mb-1">Rebalance Cadence</label>
                      <select
                        value={stratCadence}
                        onChange={(e) => setStratCadence(e.target.value)}
                        className="w-full px-3 py-2.5 rounded-lg border border-[#24385E] bg-[#060D1F] text-white"
                      >
                        <option value="Weekly">Weekly</option>
                        <option value="Monthly">Monthly</option>
                        <option value="Quarterly">Quarterly</option>
                      </select>
                    </div>
                    <div className="sm:col-span-3">
                      <button
                        type="submit"
                        disabled={orderSubmitting}
                        className="w-full py-2.5 px-5 rounded-lg bg-gradient-to-r from-amber-500 to-yellow-400 text-[#060D1F] font-bold cursor-pointer disabled:opacity-50"
                      >
                        {orderSubmitting ? 'Subscribing...' : 'Activate Strategy Subscription'}
                      </button>
                    </div>
                  </form>
                )}
              </section>

              {/* Submitted Order Requests Pending Super Admin Execution */}
              {data.orderRequests.length > 0 && (
                <section className="rounded-xl border border-[#1E3158] bg-[#0B152C] overflow-hidden">
                  <div className="px-6 py-4 border-b border-[#1E3158] flex items-center justify-between">
                    <h3 className="font-display text-base font-bold text-white">
                      Submitted Allocation Orders ({data.orderRequests.length})
                    </h3>
                    <span className="text-[11px] text-slate-400">
                      Orders settle into holdings upon Super Admin custody execution
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-start border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-[#1E3158] bg-[#060D1F] text-slate-400">
                          <th className="py-3 px-4 text-start">Order ID</th>
                          <th className="py-3 px-4 text-start">Plan / Kind</th>
                          <th className="py-3 px-4 text-end">Requested USD</th>
                          <th className="py-3 px-4 text-start">Split</th>
                          <th className="py-3 px-4 text-start">Status</th>
                          <th className="py-3 px-4 text-end">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#162647]">
                        {data.orderRequests.map((ord) => (
                          <tr key={ord.id} className="hover:bg-[#0E1B38]">
                            <td className="py-3 px-4 font-mono text-amber-300">{ord.id}</td>
                            <td className="py-3 px-4">
                              <span className="font-semibold text-white">{ord.planCode}</span>
                              <span className="block text-[11px] text-slate-400 capitalize">{ord.orderKind}</span>
                            </td>
                            <td className="py-3 px-4 text-end font-mono font-bold text-white">
                              {formatCurrency(ord.requestedAmountCents / 100)}
                            </td>
                            <td className="py-3 px-4 font-mono text-slate-300">
                              TSLA {ord.teslaBps / 100}% · SpaceX {ord.spacexBps / 100}%
                              {ord.cashReserveBps > 0 ? ` · Cash ${ord.cashReserveBps / 100}%` : ''}
                            </td>
                            <td className="py-3 px-4 font-mono uppercase text-[11px] text-amber-300">
                              {ord.status.replace('_', ' ')}
                              {ord.rejectionReason && (
                                <span className="block text-red-300 normal-case mt-0.5">
                                  {ord.rejectionReason}
                                </span>
                              )}
                            </td>
                            <td className="py-3 px-4 text-end">
                              {ord.status === 'pending_execution' && (
                                <button
                                  type="button"
                                  onClick={() => void handleCancelOrder(ord.id)}
                                  className="px-2.5 py-1 rounded border border-red-500/40 bg-red-500/10 text-red-200 hover:bg-red-500/20 text-[11px] font-semibold cursor-pointer"
                                >
                                  Cancel
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}

              {/* Verified Holdings, Combined Portfolios & Strategy Subscriptions Ledger */}
              {data.portfolioDetail && (
                <div className="space-y-6">
                  {data.portfolioDetail.combinedPortfolios.length > 0 && (
                    <section className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-6 space-y-4">
                      <h3 className="font-display text-base font-bold text-white">
                        Combined Tesla + SpaceX Portfolios ({data.portfolioDetail.combinedPortfolios.length})
                      </h3>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {data.portfolioDetail.combinedPortfolios.map((cp) => (
                          <div key={cp.id} className="p-4 rounded-xl border border-[#1E3158] bg-[#081125] space-y-3 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-bold text-white text-sm">{cp.portfolio_name}</span>
                              <span className="font-mono text-[11px] text-amber-300 uppercase">
                                {cp.reconciliation_status.replace('_', ' ')}
                              </span>
                            </div>
                            <div className="h-2 rounded-full overflow-hidden bg-[#162647] flex">
                              <div style={{ width: `${cp.tesla_percent}%` }} className="bg-sky-400" />
                              <div style={{ width: `${cp.spacex_percent}%` }} className="bg-emerald-400" />
                            </div>
                            <div className="grid grid-cols-2 gap-3 font-mono tabular-nums">
                              <div>
                                <span className="text-slate-400 block">Tesla ({cp.tesla_percent}%)</span>
                                <span className="text-white font-semibold">
                                  {formatCurrency(cp.tesla_allocated_usd)} · {cp.tesla_shares.toFixed(4)} sh
                                </span>
                              </div>
                              <div>
                                <span className="text-slate-400 block">SpaceX ({cp.spacex_percent}%)</span>
                                <span className="text-white font-semibold">
                                  {formatCurrency(cp.spacex_allocated_usd)} · {cp.spacex_shares.toFixed(4)} sh
                                </span>
                              </div>
                            </div>
                            <div className="flex items-center justify-between pt-2 border-t border-[#162647] text-[11px]">
                              <span className="text-slate-400">Net Basis: {formatCurrency(cp.net_allocated_usd)}</span>
                              <span className="text-emerald-300 font-mono">
                                {cp.verified_market_value_usd !== null
                                  ? `Value: ${formatCurrency(cp.verified_market_value_usd)}`
                                  : 'Pending Live Quote / Custody Fill'}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}

                  {data.portfolioDetail.strategySubscriptions.length > 0 && (
                    <section className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-6 space-y-4">
                      <h3 className="font-display text-base font-bold text-white">
                        Strategy Mandates ({data.portfolioDetail.strategySubscriptions.length})
                      </h3>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {data.portfolioDetail.strategySubscriptions.map((ss) => (
                          <div key={ss.id} className="p-4 rounded-xl border border-[#1E3158] bg-[#081125] space-y-2 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-bold text-white">{ss.strategy_name}</span>
                              <span className="font-mono text-amber-300">{ss.cadence}</span>
                            </div>
                            <p className="font-mono text-slate-300">
                              TSLA {ss.tesla_percent}% · SpaceX {ss.spacex_percent}% · Cash Reserve {ss.cash_reserve_percent}%
                            </p>
                            <div className="flex items-center justify-between text-[11px] pt-1 border-t border-[#162647]">
                              <span className="font-mono text-white">Allocated: {formatCurrency(ss.net_allocated_usd)}</span>
                              <span className="font-mono text-sky-300 uppercase">{ss.reconciliation_status.replace('_', ' ')}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}

                  {data.portfolioDetail.holdings.length > 0 && (
                    <section className="rounded-xl border border-[#1E3158] bg-[#0B152C] overflow-hidden">
                      <div className="px-6 py-4 border-b border-[#1E3158]">
                        <h3 className="font-display text-base font-bold text-white">
                          Custody Share Holdings &amp; Execution Ledger ({data.portfolioDetail.holdings.length})
                        </h3>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-start border-collapse text-xs">
                          <thead>
                            <tr className="border-b border-[#1E3158] bg-[#060D1F] text-slate-400">
                              <th className="py-3 px-4 text-start">Asset / Plan</th>
                              <th className="py-3 px-4 text-end">Shares</th>
                              <th className="py-3 px-4 text-end">Avg Cost</th>
                              <th className="py-3 px-4 text-end">Cost Basis</th>
                              <th className="py-3 px-4 text-end">Market Value</th>
                              <th className="py-3 px-4 text-start">Custody Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#162647]">
                            {data.portfolioDetail.holdings.map((h) => (
                              <tr key={h.id} className="hover:bg-[#0E1B38]">
                                <td className="py-3 px-4">
                                  <span className="font-bold text-white">{h.symbol || h.plan_code}</span>
                                  <span className="block font-mono text-[10px] text-slate-400">{h.custody_ref || h.plan_code}</span>
                                </td>
                                <td className="py-3 px-4 text-end font-mono text-amber-300">
                                  {h.shares > 0 ? h.shares.toFixed(6) : 'Pending Fill'}
                                </td>
                                <td className="py-3 px-4 text-end font-mono text-slate-300">
                                  {h.avg_cost_usd !== null ? formatCurrency(h.avg_cost_usd) : '—'}
                                </td>
                                <td className="py-3 px-4 text-end font-mono font-bold text-white">
                                  {formatCurrency(h.cost_basis_usd)}
                                </td>
                                <td className="py-3 px-4 text-end font-mono text-emerald-300">
                                  {h.market_value_usd !== null ? formatCurrency(h.market_value_usd) : 'Pending Live Quote'}
                                </td>
                                <td className="py-3 px-4 font-mono uppercase text-[11px] text-sky-300">
                                  {h.reconciliation_status.replace('_', ' ')}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </section>
                  )}
                </div>
              )}

              {/* Active Customer Positions Table */}
              <section className="rounded-xl border border-[#1E3158] bg-[#0B152C] overflow-hidden">
                <div className="px-6 py-4 border-b border-[#1E3158] flex items-center justify-between">
                  <div>
                    <h3 className="font-display text-base font-bold text-white">
                      {t('activePositionsTitle')}
                    </h3>
                    <p className="text-xs text-slate-400">
                      {t('activePositionsSub')}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setTab('deposit')}
                    className="px-4 py-2 rounded-lg bg-amber-500 text-[#060D1F] text-xs font-bold cursor-pointer"
                  >
                    {t('newDepositBtn')}
                  </button>
                </div>

                {data.investments.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-400">
                    {t('noActivePositions')}
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-start border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-[#1E3158] bg-[#060D1F] text-slate-400">
                          <th className="py-3 px-4 font-semibold text-start">Category / Plan</th>
                          <th className="py-3 px-4 font-semibold text-start">Started</th>
                          <th className="py-3 px-4 font-semibold text-start">Maturity</th>
                          <th className="py-3 px-4 font-semibold text-start">Status</th>
                          <th className="py-3 px-4 font-semibold text-end">Principal</th>
                          <th className="py-3 px-4 font-semibold text-end">Accrued P&amp;L</th>
                          <th className="py-3 px-4 font-semibold text-end">Current Value</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#162647]">
                        {data.investments.map((inv) => (
                          <tr key={inv.id} className="hover:bg-[#0E1B38]">
                            <td className="py-3 px-4">
                              <span className="font-semibold text-white block">
                                {inv.plan_name || inv.plan_code}
                              </span>
                              <span className="font-mono text-[11px] text-amber-300">
                                {inv.plan_code}
                              </span>
                            </td>
                            <td className="py-3 px-4 text-slate-300">{formatDate(inv.started_at)}</td>
                            <td className="py-3 px-4 text-slate-300">{formatDate(inv.maturity_at)}</td>
                            <td
                              className={`py-3 px-4 capitalize font-semibold ${
                                inv.reconciliation_status === 'pending_custody'
                                  ? 'text-amber-300'
                                  : 'text-emerald-400'
                              }`}
                            >
                              {inv.reconciliation_status === 'pending_custody'
                                ? 'Pending Custody'
                                : inv.status}
                            </td>
                            <td className="py-3 px-4 text-end font-mono tabular-nums text-white">
                              {formatCurrency(inv.principal_amount)}
                            </td>
                            <td
                              className={`py-3 px-4 text-end font-mono tabular-nums font-semibold ${
                                inv.accrued_profit >= 0 ? 'text-emerald-400' : 'text-red-400'
                              }`}
                            >
                              {inv.accrued_profit >= 0 ? '+' : ''}
                              {formatCurrency(inv.accrued_profit)}
                            </td>
                            <td className="py-3 px-4 text-end font-mono tabular-nums font-bold text-white">
                              {formatCurrency(inv.principal_amount + inv.accrued_profit)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
          )}

          {/* ==================== ORBITINVEST DEPOSIT CENTER ==================== */}
          {activeTab === 'deposit' && (
            <div className="space-y-4">
              {depositError && (
                <div className="p-3 rounded-lg bg-red-950/50 border border-red-500/40 text-xs text-red-200 flex items-center justify-between gap-2">
                  <span>{depositError}</span>
                  <button type="button" onClick={() => setDepositError('')} className="cursor-pointer">
                    <X className="h-4 w-4" />
                  </button>
                </div>
              )}
              <CustomerDepositCenter
                firebaseUser={firebaseUser}
                plans={sortedPlans}
                paymentMethods={data.paymentMethods}
                bankAccounts={data.bankAccounts}
                cryptoNetworks={data.cryptoNetworks}
                btcUsdPrice={data.btcUsdPrice}
                initialPayload={data.depositCenter}
                queuedPlan={queuedPlan || { planCode: selectedPlan, amount: Number(depositAmount) || 500 }}
                onClearQueuedPlan={onClearQueuedPlan}
                onRefreshDashboard={loadDashboard}
                onViewReceipt={handleViewReceipt}
              />
            </div>
          )}

          {/* ==================== WITHDRAWAL CENTER TAB ==================== */}
          {activeTab === 'withdraw' && (
            <WithdrawalCenterPage
              firebaseUser={firebaseUser}
              userProfile={data.user}
              investments={data.investments}
              paymentMethods={data.paymentMethods}
              initialOverview={data.withdrawalOverview}
              onRefreshDashboard={loadDashboard}
            />
          )}

          {/* ==================== TRANSACTION HISTORY TAB ==================== */}
          {activeTab === 'transactions' && (
            <section className="rounded-xl border border-[#1E3158] bg-[#0B152C] overflow-hidden">
              <div className="px-6 py-4 border-b border-[#1E3158] flex items-center justify-between">
                <h2 className="font-display text-lg font-bold text-white">
                  {t('completeLedgerTitle')}
                </h2>
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#24385E] bg-[#081125] hover:border-amber-400 text-xs font-semibold text-amber-300 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  {t('exportCsvBtn')}
                </button>
              </div>
              {data.transactions.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-400">
                  {t('noTransactionsYet')}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-start border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[#1E3158] bg-[#060D1F] text-slate-400">
                        <th className="py-3 px-4 font-semibold text-start">Timestamp</th>
                        <th className="py-3 px-4 font-semibold text-start">Type</th>
                        <th className="py-3 px-4 font-semibold text-start">Reference</th>
                        <th className="py-3 px-4 font-semibold text-start">Description</th>
                        <th className="py-3 px-4 font-semibold text-start">Status</th>
                        <th className="py-3 px-4 font-semibold text-end">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#162647]">
                      {data.transactions.map((tx) => (
                        <tr key={tx.id} className="hover:bg-[#0E1B38]">
                          <td className="py-3 px-4 text-slate-300 whitespace-nowrap">
                            {formatDateTime(tx.created_at)}
                          </td>
                          <td className="py-3 px-4 font-semibold text-white capitalize">
                            {tx.type} {tx.plan_code ? `(${tx.plan_code})` : ''}
                          </td>
                          <td className="py-3 px-4 font-mono text-amber-300">{tx.reference}</td>
                          <td className="py-3 px-4 text-slate-300">{tx.description}</td>
                          <td className="py-3 px-4 capitalize font-semibold">
                            <span
                              className={
                                tx.status === 'completed'
                                  ? 'text-emerald-400'
                                  : tx.status === 'pending'
                                    ? 'text-amber-300'
                                    : 'text-red-400'
                              }
                            >
                              {tx.status}
                            </span>
                          </td>
                          <td
                            className={`py-3 px-4 text-end font-mono tabular-nums font-bold ${
                              tx.direction === 'credit' ? 'text-emerald-400' : 'text-white'
                            }`}
                          >
                            {tx.direction === 'credit' ? '+' : '-'}
                            {formatCurrency(tx.amount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {/* ==================== REPORTS TAB ==================== */}
          {activeTab === 'reports' && (
            <div className="space-y-6">
              <div className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-6 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="font-display text-xl font-bold text-white">
                    {t('financialReportingTitle')}
                  </h2>
                  <p className="text-xs text-slate-400 mt-1">
                    {t('accountHolderLabel')}: {data.user.fullName} ({data.user.email})
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    disabled={reportDownloading}
                    onClick={() => handleDownloadFullReport('csv')}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-amber-500 text-[#060D1F] text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    <Download className="h-4 w-4" />
                    {t('downloadStatementCsv')}
                  </button>
                  <button
                    type="button"
                    disabled={reportDownloading}
                    onClick={() => handleDownloadFullReport('json')}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-[#24385E] bg-[#081125] hover:border-amber-400 text-amber-300 text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    <Download className="h-4 w-4" />
                    Export JSON Audit
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {[
                  { label: t('verifiedDepositsLabel'), val: formatCurrency(data.metrics.totalDeposited) },
                  { label: t('investedLabel'), val: formatCurrency(data.metrics.totalInvested) },
                  { label: t('totalPortfolioValue'), val: formatCurrency(data.metrics.currentBalance) },
                  { label: t('totalIncome'), val: formatCurrency(data.metrics.accruedProfit) },
                  { label: t('withdrawnLabel'), val: formatCurrency(data.metrics.totalWithdrawals) },
                  { label: t('pendingWithdrawalsKpi'), val: formatCurrency(data.metrics.pendingDeposits) },
                ].map((row) => (
                  <div key={row.label} className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-5">
                    <span className="text-xs text-slate-400 block">{row.label}</span>
                    <span className="font-mono tabular-nums text-xl font-bold text-white mt-1 block">
                      {row.val}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ==================== PORTFOLIO & CENTRALIZED RESEARCH DB ==================== */}
          {activeTab === 'portfolio' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-5">
                  <TeslaLogo className="h-8" />
                  <p className="font-mono tabular-nums text-2xl font-bold text-white mt-4">
                    {formatCurrency(allocationSlices.find((s) => s.key === 'tesla')?.value || 0)}
                  </p>
                  <p className="text-xs text-slate-400 mt-1">Tesla (TMS)</p>
                </div>
                <div className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-5">
                  <SpaceXLogo className="h-8" />
                  <p className="font-mono tabular-nums text-2xl font-bold text-white mt-4">
                    {formatCurrency(allocationSlices.find((s) => s.key === 'spacex')?.value || 0)}
                  </p>
                  <p className="text-xs text-slate-400 mt-1">SpaceX (OMP)</p>
                </div>
                <div className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-5">
                  <div className="h-8 flex items-center gap-2 text-amber-400">
                    <Layers className="h-6 w-6" />
                    <span className="font-display text-sm font-bold text-white">
                      {t('eightStrategiesLabel')}
                    </span>
                  </div>
                  <p className="font-mono tabular-nums text-2xl font-bold text-white mt-4">
                    {formatCurrency(allocationSlices.find((s) => s.key === 'strategy')?.value || 0)}
                  </p>
                  <p className="text-xs text-slate-400 mt-1">{t('seqStrategiesTag')}</p>
                </div>
              </div>

              <IntelligenceHub
                intelligence={liveIntelligence || data.intelligence}
                plans={sortedPlans}
                combinedPresets={data.combinedPresets || data.intelligence?.combinedPresets}
                customerSubscriptions={data.portfolioDetail?.strategySubscriptions || []}
                customerInvestments={data.investments || []}
                onSelectStrategyForAction={(strategyCode) => {
                  onClearQueuedPlan?.();
                  setSelectedPlan(strategyCode);
                  setTab('deposit');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                onSelectInvest={(planCode, amount) => {
                  onClearQueuedPlan?.();
                  setSelectedPlan(planCode);
                  setDepositAmount(String(amount));
                  setTab('deposit');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              />
            </div>
          )}

          {/* ==================== ORBITINVEST TRUST PREMIUM ==================== */}
          {activeTab === 'trust_premium' && data.trustPremium && (
            <TrustPremiumPage
              uid={firebaseUser.uid}
              email={data.user.email}
              overview={data.trustPremium}
              accountStatus={data.user.status}
              onRefresh={() => loadDashboard()}
              onNavigateTab={(target) => setTab(target)}
            />
          )}

          {/* ==================== REFERRAL PROGRAM ==================== */}
          {activeTab === 'referrals' && (
            <section className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-6 space-y-5 max-w-3xl">
              <h2 className="font-display text-xl font-bold text-white">
                {t('referralProgramTitle')}
              </h2>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                {t('referralProgramDesc')}
              </p>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                <div className="flex-1 px-4 py-3 rounded-lg border border-[#24385E] bg-[#060D1F] font-mono text-sm text-amber-300">
                  ORBIT-{String(data.user.id).padStart(5, '0')}
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await navigator.clipboard
                      .writeText(`ORBIT-${String(data.user.id).padStart(5, '0')}`)
                      .catch(() => {});
                    setReferralCopied(true);
                    setTimeout(() => setReferralCopied(false), 2000);
                  }}
                  className="px-5 py-3 rounded-lg bg-amber-500 text-[#060D1F] text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  {referralCopied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                  {referralCopied ? t('copiedCode') : t('copyReferralCode')}
                </button>
              </div>
            </section>
          )}

          {/* ==================== SETTINGS ==================== */}
          {activeTab === 'settings' && (
            <section className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-6 space-y-6 max-w-3xl">
              <div>
                <h2 className="font-display text-xl font-bold text-white">
                  {t('accountLanguageSettingsTitle')}
                </h2>
                <p className="text-xs text-slate-400 mt-1">
                  {t('accountLanguageSettingsDesc')}
                </p>
              </div>

              {prefSavedMsg && (
                <div className="p-3 rounded-lg bg-emerald-950/50 border border-emerald-500/40 text-xs text-emerald-200">
                  {prefSavedMsg}
                </div>
              )}

              <div className="space-y-2">
                <label className="block text-xs font-semibold text-amber-300">
                  {t('interfaceLanguageImmediate')}
                </label>
                <LanguageDropdown value={language} onChange={handleLanguageChange} variant="dark" />
              </div>

              <form
                onSubmit={handleSaveProfileDetails}
                className="space-y-4 pt-4 border-t border-[#1E3158]"
              >
                {profileErr && (
                  <div className="p-3 rounded-lg bg-red-950/50 border border-red-500/40 text-xs text-red-200">
                    {profileErr}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                  <div>
                    <label className="block text-slate-400 mb-1">{t('fullNameLabel')}</label>
                    <input
                      type="text"
                      required
                      value={profileFullName}
                      onChange={(e) => setProfileFullName(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-lg border border-[#24385E] bg-[#060D1F] text-sm text-white focus:outline-none focus:ring-2 focus:ring-amber-400"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">{t('emailAddressLabel')}</label>
                    <div className="px-3 py-2.5 rounded-lg border border-[#1E3158] bg-[#081125] text-sm text-slate-300 font-medium truncate">
                      {data.user.email}
                    </div>
                  </div>
                </div>

                <div className="text-xs">
                  <label className="block text-slate-400 mb-1">{t('phoneEncryptedLabel')}</label>
                  <PhoneCountryInput
                    value={profilePhone}
                    onChange={setProfilePhone}
                    countryCode={profileCountryCode}
                    onCountryChange={setProfileCountryCode}
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="text-xs">
                    <span className="text-slate-400">{t('verificationStatusLabel')}: </span>
                    <span className="text-emerald-300 font-semibold">
                      {data.user.emailVerified
                        ? t('verifiedInvestorAccount')
                        : t('pendingVerificationLabel')}
                    </span>
                  </div>
                  <button
                    type="submit"
                    disabled={profileSaving}
                    className="min-h-[40px] px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-[#060D1F] text-xs font-bold cursor-pointer"
                  >
                    {profileSaving ? 'Saving...' : 'Save Contact Details'}
                  </button>
                </div>
              </form>

              {data.trustPremium && (() => {
                const tp = data.trustPremium;
                const accent = getTierAccentClasses(tp.membership.current_tier);
                return (
                  <div className={`p-4 rounded-xl border ${accent.border} bg-[#081125] flex flex-wrap items-center justify-between gap-4`}>
                    <div className="flex items-center gap-3 min-w-0">
                      <TrustTierEmblem tier={tp.membership.current_tier} size={40} />
                      <div className="min-w-0">
                        <p className="text-[11px] uppercase tracking-wider text-amber-400 font-bold">
                          ORBITINVEST TRUST PREMIUM
                        </p>
                        <p className={`text-sm font-bold ${accent.title}`}>
                          {formatTrustTierLabel(tp.membership.current_tier)} ·{' '}
                          <span className={getTrustStatusTone(tp.membership.status)}>
                            {formatTrustStatusLabel(tp.membership.status)}
                          </span>
                        </p>
                        <p className="text-[11px] text-slate-400">
                          ORBIT XP Balance:{' '}
                          <strong className="font-mono text-white">
                            {tp.orbitXp.account.balance_xp.toLocaleString()} XP
                          </strong>{' '}
                          · Tx Fee Discount:{' '}
                          <strong className="font-mono text-emerald-300">
                            {tp.feeDiscounts.txFeeDiscountPercent}%
                          </strong>
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setTab('trust_premium')}
                      className="min-h-[40px] px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#060D1F] text-xs font-bold cursor-pointer"
                    >
                      Open Trust Premium Hub
                    </button>
                  </div>
                );
              })()}
            </section>
          )}

          {/* ==================== SUPPORT ==================== */}
          {activeTab === 'support' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-5 rounded-xl border border-[#1E3158] bg-[#0B152C] p-6 space-y-4">
                <h2 className="font-display text-xl font-bold text-white">{t('supportDeskTitle')}</h2>
                <p className="text-xs text-slate-300 leading-relaxed">
                  {t('supportDeskDesc')}
                </p>
                <dl className="space-y-3 pt-3 border-t border-[#1E3158] text-xs">
                  <div>
                    <dt className="text-slate-400">{t('supportEmailLabel')}</dt>
                    <dd className="text-amber-300 font-semibold mt-0.5">{settings.support_email}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-400">{t('supportPhoneLabel')}</dt>
                    <dd className="font-mono text-white mt-0.5">{settings.support_phone}</dd>
                  </div>
                </dl>
              </div>

              <form
                onSubmit={handleSupportSubmit}
                className="lg:col-span-7 rounded-xl border border-[#1E3158] bg-[#0B152C] p-6 space-y-4"
              >
                <h3 className="font-display text-base font-bold text-white">
                  {t('sendDirectSupportMsg')}
                </h3>
                {supportStatus && (
                  <div className="p-3 rounded-lg bg-emerald-950/50 border border-emerald-500/40 text-xs text-emerald-200">
                    {supportStatus}
                  </div>
                )}
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    {t('subjectLabel')}
                  </label>
                  <input
                    type="text"
                    required
                    value={supportSubject}
                    onChange={(e) => setSupportSubject(e.target.value)}
                    placeholder="Deposit verification or account inquiry"
                    className="w-full px-3.5 py-2.5 rounded-lg border border-[#24385E] bg-[#060D1F] text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    {t('messageLabel')}
                  </label>
                  <textarea
                    rows={4}
                    required
                    value={supportBody}
                    onChange={(e) => setSupportBody(e.target.value)}
                    placeholder="..."
                    className="w-full px-3.5 py-2.5 rounded-lg border border-[#24385E] bg-[#060D1F] text-sm text-white"
                  />
                </div>
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-lg bg-amber-500 text-[#060D1F] text-xs font-bold cursor-pointer"
                >
                  {t('submitSupportTicket')}
                </button>
              </form>

              {/* Customer Support Tickets & Auto-Translated Replies */}
              <div className="lg:col-span-12 rounded-xl border border-[#1E3158] bg-[#0B152C] p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-display text-base font-bold text-white">
                      Your Support Inquiries &amp; Replies
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Replies from ORBITINVEST Support are automatically delivered in your selected language ({getLanguageDisplayLabel(language)}).
                    </p>
                  </div>
                </div>
                {data.supportTickets.length === 0 ? (
                  <p className="text-xs text-slate-400">
                    You have not submitted any support inquiries yet.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {data.supportTickets.map((ticket) => {
                      const showOriginal = Boolean(showOriginalReplyMap[ticket.docId]);
                      const hasDistinctOriginal =
                        Boolean(ticket.adminReplyOriginal) &&
                        ticket.adminReplyOriginal !== ticket.adminReply;
                      const replyMatchesCurrentLang = ticket.adminReplyLanguage === language;
                      return (
                        <div
                          key={ticket.docId}
                          className="rounded-xl border border-[#1E3158] bg-[#060D1F] p-4 space-y-2.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="text-sm font-bold text-white">{ticket.subject}</div>
                            <div className="flex items-center gap-2">
                              <span
                                className={`px-2.5 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                                  ticket.status === 'resolved'
                                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                                    : ticket.status === 'in_progress'
                                      ? 'bg-sky-500/15 text-sky-300 border border-sky-500/30'
                                      : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                                }`}
                              >
                                {ticket.status.replace('_', ' ')}
                              </span>
                              {ticket.createdAt && (
                                <span className="text-[11px] font-mono text-slate-400">
                                  {formatDateTime(ticket.createdAt)}
                                </span>
                              )}
                            </div>
                          </div>
                          <p className="text-xs text-slate-300 leading-relaxed whitespace-pre-wrap">
                            {ticket.message}
                          </p>
                          {ticket.adminReply && (
                            <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/25 p-3.5 space-y-2">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-[11px] font-bold text-emerald-300">
                                  ORBITINVEST Support Response
                                </span>
                                <div className="flex items-center gap-2">
                                  {ticket.adminReplyLanguage && (
                                    <span className="text-[10px] font-mono text-slate-300 bg-[#0B152C] border border-[#24385E] px-2 py-0.5 rounded">
                                      {getLanguageDisplayLabel(
                                        showOriginal ? 'en' : language
                                      )}
                                    </span>
                                  )}
                                  {hasDistinctOriginal && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setShowOriginalReplyMap((prev) => ({
                                          ...prev,
                                          [ticket.docId]: !prev[ticket.docId],
                                        }))
                                      }
                                      className="text-[11px] font-semibold text-amber-300 hover:underline cursor-pointer"
                                    >
                                      {showOriginal ? 'View Translated' : 'View Original'}
                                    </button>
                                  )}
                                </div>
                              </div>
                              <p className="text-xs text-emerald-100 leading-relaxed whitespace-pre-wrap">
                                {showOriginal && ticket.adminReplyOriginal ? (
                                  ticket.adminReplyOriginal
                                ) : replyMatchesCurrentLang ? (
                                  ticket.adminReply
                                ) : (
                                  <AutoTranslate
                                    text={ticket.adminReplyOriginal || ticket.adminReply}
                                    context="support"
                                  />
                                )}
                              </p>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Centralized Real-Time Notification Bell Drawer (All / Unread / Financial / Security + Details + Preferences) */}
      <NotificationBellDrawer
        open={notifDrawerOpen}
        uid={firebaseUser.uid}
        language={language}
        notifications={data.notifications}
        onClose={() => setNotifDrawerOpen(false)}
        onMarkRead={handleMarkNotificationRead}
        onMarkAllRead={handleMarkAllNotificationsRead}
        onNavigateTab={handleNavigateFromNotification}
        onPreferencesChange={(prefs) => {
          notifPrefsRef.current = prefs;
        }}
      />

      {/* Receipt Preview Modal */}
      {receiptPreview && (
        <div className="fixed inset-0 z-50 bg-[#060D1F]/85 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#0B152C] rounded-xl max-w-2xl w-full overflow-hidden border border-[#24385E] shadow-2xl">
            <div className="px-5 py-3.5 bg-[#081125] border-b border-[#1E3158] text-white flex items-center justify-between">
              <span className="text-xs font-medium truncate">{receiptPreview.title}</span>
              <button
                type="button"
                onClick={closeReceiptPreview}
                className="text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="p-4 bg-[#060D1F] flex items-center justify-center max-h-[75vh] overflow-auto">
              {receiptPreview.mime === 'application/pdf' ? (
                <iframe
                  src={receiptPreview.url}
                  title="Payment Receipt PDF"
                  className="w-full h-[65vh] rounded border border-[#24385E]"
                />
              ) : (
                <img
                  src={receiptPreview.url}
                  alt="Uploaded payment receipt"
                  className="max-h-[65vh] w-auto object-contain rounded"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
