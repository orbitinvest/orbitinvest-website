import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowUpFromLine,
  Award,
  Bell,
  Bot,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  Eye,
  FileCheck2,
  FileText,
  Globe2,
  Home,
  Image as ImageIcon,
  KeyRound,
  Languages,
  Layers,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  MousePointer2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { User } from 'firebase/auth';
import { collection, doc, getDocs, setDoc } from 'firebase/firestore';
import {
  CombinedAllocationPresetRecord,
  DepositRecord,
  IntelligencePayload,
  InvestmentPlan,
  PlatformSettings,
  SpaceXClassificationCode,
  StrategyProfileRecord,
  VerificationStatus,
} from '../types';
import { apiRequest, formatCurrency, formatDateTime } from '../lib/api';
import { db, FIREBASE_PROJECT_ID, FIRESTORE_DATABASE_ID } from '../lib/firebase';
import { useCms } from '../lib/cmsContext';
import { CmsAnnouncementBanner, CmsCustomSectionBlock } from './CmsBlocks';
import {
  firebaseSignInWithEmail,
  firebaseSignInWithGoogle,
  firebaseSignOut,
  getFirebaseIdToken,
  getFirebaseMfaStatus,
  mapFirebaseAuthError,
} from '../lib/firebaseAuth';
import {
  bootstrapSuperAdminAllowlist,
  FirebaseAdminCheckResult,
  verifyFirebaseAdminAccess,
} from '../lib/firestoreStore';
import {
  loadPublicBootstrapState,
  seedPlatformDefaultsIfSuperAdmin,
  SuperAdminBootstrapSyncReport,
} from '../lib/firestoreBootstrap';
import {
  AdminInvestmentDoc,
  AdminUserDoc,
  AdminWorkspaceSnapshot,
  adminResolveSupportTicket,
  fetchAdminSecondaryWorkspaceData,
  fetchAdminWorkspaceSnapshot,
  fetchDepositReceiptDataUrl,
  superAdminCompleteMaturedInvestment,
  superAdminCreateInvestmentForCustomer,
  superAdminDeleteCombinedPreset,
  superAdminDeleteInvestmentPlan,
  superAdminDeletePlatformLogo,
  superAdminDeleteResearchRecord,
  superAdminDeleteStrategyProfile,
  superAdminDeleteSupportTicket,
  superAdminExecuteOrderRequest,
  superAdminRecordInvestmentProfitOrLoss,
  superAdminRejectOrderRequest,
  superAdminSendBroadcastNotification,
  superAdminSetCustomerWithdrawalAccess,
  superAdminSetUserStatus,
  superAdminUpdateCombinedPreset,
  superAdminUpdateInvestmentPlan,
  superAdminUpdatePlatformSettings,
  superAdminUpdateStrategyProfile,
  superAdminUploadPlatformLogo,
} from '../lib/firestoreAdmin';
import { evaluateCustomerWithdrawalAccessGate } from '../lib/withdrawalGovernance';
import { generateSafeFirestoreId } from '../lib/firestoreFinancials';
import { centsToDollars } from '../lib/orbitMath';
import { OrbitInvestWordmark, SafeAssetImage } from './BrandMarks';
import { AdminDepositManagementPanel } from './AdminDepositManagementPanel';
import { AdminWithdrawalPanel } from './AdminWithdrawalPanel';
import { AdminTrustPremiumPanel } from './AdminTrustPremiumPanel';
import { SiteEditorPanel } from './SiteEditorPanel';
import { AdminAICommandCentre } from './AdminAICommandCentre';
import { AdminMediaBrandingManager } from './AdminMediaBrandingManager';
import { AdminTranslationManager } from './AdminTranslationManager';
import { AdminMarketIntelligenceManager } from './AdminMarketIntelligenceManager';
import { AdminNotificationCentre } from './AdminNotificationCentre';
import { LanguageDropdown } from './LanguageDropdown';
import { getLanguageDisplayLabel, getLanguageOption } from '../lib/i18n';

interface AdminPortalProps {
  firebaseUser: User | null;
  initialAdminCheck?: FirebaseAdminCheckResult | null;
  initialSettings?: PlatformSettings | null;
  initialPlans?: InvestmentPlan[];
  initialPresets?: CombinedAllocationPresetRecord[];
  initialStrategies?: StrategyProfileRecord[];
  initialIntelligence?: IntelligencePayload | null;
  onLogout: () => void;
  onBackHome: () => void;
  onRefreshPublic: () => void;
  onAdminVerified?: (check: FirebaseAdminCheckResult) => void;
  onToggleVisualEditor: () => void;
  onOpenCopilot: () => void;
}

type AdminTab =
  | 'overview'
  | 'payments'
  | 'withdrawals'
  | 'customers'
  | 'plans'
  | 'trust_premium'
  | 'notifications'
  | 'media_branding'
  | 'market_centre'
  | 'languages'
  | 'cms'
  | 'settings';

type CmsSubTab = 'site_editor' | 'ai_command' | 'research_registry';

interface ValuationCmsRow {
  id: string;
  classificationCode: SpaceXClassificationCode;
  classificationLabel: string;
  title: string;
  valuationDisplay: string;
  sharePriceDisplay: string;
  valuationDate: string;
  roundName: string;
  notes: string;
  sourceName: string;
  sourceUrl: string;
  verificationStatus: VerificationStatus;
  publicationStatus: 'published' | 'draft';
}

interface ReportCmsRow {
  id: string;
  companyId: 'tesla' | 'spacex';
  title: string;
  reportType: string;
  publicationDate: string;
  summary: string;
  sourceName: string;
  sourceUrl: string;
  verificationStatus: VerificationStatus;
  publicationStatus: 'published' | 'draft';
}

interface InvestorCmsRow {
  id: string;
  companyId: 'tesla' | 'spacex';
  investorName: string;
  investorType: string;
  ownershipPercent: string;
  shareholdingOrValue: string;
  reportingDate: string;
  sourceName: string;
  sourceUrl: string;
  verificationStatus: VerificationStatus;
  publicationStatus: 'published' | 'draft';
  sortOrder: number;
}

export function AdminPortal({
  firebaseUser,
  initialAdminCheck,
  initialSettings,
  initialPlans,
  initialPresets,
  initialStrategies,
  initialIntelligence,
  onLogout,
  onBackHome,
  onRefreshPublic,
  onAdminVerified,
  onToggleVisualEditor,
  onOpenCopilot,
}: AdminPortalProps) {
  const cms = useCms();
  const hasMatchingInitialAdmin = Boolean(
    firebaseUser &&
      initialAdminCheck &&
      initialAdminCheck.uid === firebaseUser.uid &&
      initialAdminCheck.isAuthorizedAdmin
  );
  const [adminCheck, setAdminCheck] = useState<FirebaseAdminCheckResult | null>(
    hasMatchingInitialAdmin ? initialAdminCheck ?? null : null
  );
  const [checkingAuth, setCheckingAuth] = useState(!hasMatchingInitialAdmin && Boolean(firebaseUser));
  const [authError, setAuthError] = useState('');
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [authBusy, setAuthBusy] = useState(false);

  const onAdminVerifiedRef = useRef(onAdminVerified);
  onAdminVerifiedRef.current = onAdminVerified;
  const verifiedUidRef = useRef<string | null>(
    hasMatchingInitialAdmin && firebaseUser ? firebaseUser.uid : null
  );
  const initialAdminCheckRef = useRef(initialAdminCheck);
  initialAdminCheckRef.current = initialAdminCheck;
  const loadGenRef = useRef(0);
  const hasStartedLoadRef = useRef(false);

  const [tab, setTab] = useState<AdminTab>('overview');
  const [cmsSubTab, setCmsSubTab] = useState<CmsSubTab>('site_editor');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [snapshot, setSnapshot] = useState<AdminWorkspaceSnapshot | null>(null);
  const [intelligence, setIntelligence] = useState<IntelligencePayload | null>(
    initialIntelligence ?? null
  );
  const [plans, setPlans] = useState<InvestmentPlan[]>(initialPlans ?? []);
  const [presets, setPresets] = useState<CombinedAllocationPresetRecord[]>(initialPresets ?? []);
  const [strategies, setStrategies] = useState<StrategyProfileRecord[]>(initialStrategies ?? []);
  const [settingsDraft, setSettingsDraft] = useState<PlatformSettings | null>(
    initialSettings ?? null
  );
  const [logoDataUrl, setLogoDataUrl] = useState<string | null>(
    initialSettings?.logo_filename && initialSettings.logo_filename.startsWith('data:')
      ? initialSettings.logo_filename
      : null
  );

  const [valuationsCms, setValuationsCms] = useState<ValuationCmsRow[]>([]);
  const [reportsCms, setReportsCms] = useState<ReportCmsRow[]>([]);
  const [investorsCms, setInvestorsCms] = useState<InvestorCmsRow[]>([]);

  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [okMsg, setOkMsg] = useState('');
  const [errMsg, setErrMsg] = useState('');
  const [bootstrapSyncReport, setBootstrapSyncReport] = useState<SuperAdminBootstrapSyncReport | null>(null);
  const [syncingBootstrap, setSyncingBootstrap] = useState(false);
  const [exportingZip, setExportingZip] = useState(false);

  const handleDownloadGitHubZip = async () => {
    if (!firebaseUser) return;
    setExportingZip(true);
    setErrMsg('');
    try {
      const idToken = await firebaseUser.getIdToken();
      const res = await fetch('/api/admin/export-github-zip', {
        method: 'GET',
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (!res.ok) {
        const errJson = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(errJson?.error || `Export failed (HTTP ${res.status})`);
      }
      const blob = await res.blob();
      const fileCount = res.headers.get('X-Export-File-Count') || '';
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = 'orbitinvest-github-production.zip';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
      setOkMsg(
        `Downloaded clean GitHub deployment ZIP${fileCount ? ` (${fileCount} verified files, zero secrets)` : ''}.`
      );
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Unable to download GitHub deployment ZIP.');
    } finally {
      setExportingZip(false);
    }
  };

  // Receipt modal
  const [receiptPreview, setReceiptPreview] = useState<{
    depositRef: string;
    originalName: string;
    mimeType: string;
    dataUrl: string;
  } | null>(null);

  // Customer management drawer / modals
  const [customerSearch, setCustomerSearch] = useState('');
  const [selectedCustomer, setSelectedCustomer] = useState<AdminUserDoc | null>(null);
  const [newInvForm, setNewInvForm] = useState({
    userId: '',
    planCode: 'TMS',
    principalUsd: '1000',
    durationDays: '90',
    initialProfitUsd: '0',
    note: '',
  });
  const [pnlTargetInv, setPnlTargetInv] = useState<AdminInvestmentDoc | null>(null);
  const [pnlDeltaUsd, setPnlDeltaUsd] = useState('150');
  const [pnlReason, setPnlReason] = useState('');
  const [rejectOrderTarget, setRejectOrderTarget] = useState<string | null>(null);
  const [rejectOrderReason, setRejectOrderReason] = useState('');

  // Plan edit modal
  const [editingPlan, setEditingPlan] = useState<InvestmentPlan | null>(null);
  const [isCreatingPlan, setIsCreatingPlan] = useState(false);
  const [editingPreset, setEditingPreset] = useState<CombinedAllocationPresetRecord | null>(null);
  const [editingStrategy, setEditingStrategy] = useState<StrategyProfileRecord | null>(null);
  const [modalError, setModalError] = useState('');
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);

  // CMS create forms
  const [newValuation, setNewValuation] = useState({
    classificationCode: 'A' as SpaceXClassificationCode,
    title: '',
    valuationDisplay: '',
    sharePriceDisplay: '',
    valuationDate: new Date().toISOString().slice(0, 10),
    roundName: '',
    notes: '',
    sourceName: 'Official Company Disclosure',
    sourceUrl: 'https://www.spacex.com',
  });
  const [newReport, setNewReport] = useState({
    companyId: 'tesla' as 'tesla' | 'spacex',
    title: '',
    reportType: 'SEC & Fundamentals Research',
    publicationDate: new Date().toISOString().slice(0, 10),
    summary: '',
    sourceName: 'SEC EDGAR / Official Filing',
    sourceUrl: 'https://www.sec.gov/edgar/browse/?CIK=0001318605',
  });
  const [newInvestor, setNewInvestor] = useState({
    companyId: 'tesla' as 'tesla' | 'spacex',
    investorName: '',
    investorType: 'Institutional Asset Manager',
    ownershipPercent: '',
    shareholdingOrValue: '',
    reportingDate: new Date().toISOString().slice(0, 10),
    sourceName: 'SEC Form 13G / 13F / DEF 14A',
    sourceUrl: 'https://www.sec.gov/edgar/browse/?CIK=0001318605',
  });

  // Broadcast notification & support ticket
  const [broadcastForm, setBroadcastForm] = useState({
    title: '',
    message: '',
    severity: 'info' as 'info' | 'success' | 'warning' | 'error',
    userId: '',
  });
  const [ticketReplyMap, setTicketReplyMap] = useState<Record<string, string>>({});

  const loadAll = useCallback(async () => {
    hasStartedLoadRef.current = true;
    const gen = ++loadGenRef.current;
    setLoading(true);
    setErrMsg('');
    try {
      // Phase 1: Fast core financial, customer, deposit, order, investment & withdrawal snapshot
      const coreWs = await fetchAdminWorkspaceSnapshot({ includeCmsAndAi: false });
      if (gen !== loadGenRef.current) return;
      setSnapshot((prev) => ({
        ...coreWs,
        // Preserve previously hydrated secondary data until Phase 2 refreshes it
        siteContent: prev?.siteContent ?? [],
        siteFeatures: prev?.siteFeatures ?? [],
        siteRevisions: prev?.siteRevisions ?? [],
        siteMedia: prev?.siteMedia ?? [],
        aiAssistants: prev?.aiAssistants ?? [],
        aiVersions: prev?.aiVersions ?? [],
        aiAuditLogs: prev?.aiAuditLogs ?? [],
      }));
      setLoading(false);

      // Phase 2: Hydrate secondary CMS, media, AI governance, catalog & research registries in background
      const [secondary, boot, intel, valSnap, repSnap, invSnap] = await Promise.all([
        fetchAdminSecondaryWorkspaceData().catch(() => null),
        loadPublicBootstrapState().catch(() => null),
        apiRequest<IntelligencePayload>('/api/public/intelligence').catch(() => null),
        getDocs(collection(db, 'spacexValuations')).catch(() => null),
        getDocs(collection(db, 'researchReports')).catch(() => null),
        getDocs(collection(db, 'majorInvestors')).catch(() => null),
      ]);
      if (gen !== loadGenRef.current) return;

      if (secondary) {
        setSnapshot((prev) => (prev ? { ...prev, ...secondary } : prev));
      }
      if (boot) {
        setPlans(boot.plans);
        setPresets(boot.combinedPresets);
        setStrategies(boot.strategyProfiles);
        setSettingsDraft(boot.settings);
        setLogoDataUrl(boot.logoDataUrl);
      }
      if (intel) setIntelligence(intel);

      setValuationsCms(
        (valSnap?.docs || []).map((d) => {
          const v = d.data();
          return {
            id: String(v.id || d.id),
            classificationCode: (v.classificationCode || 'A') as SpaceXClassificationCode,
            classificationLabel: String(v.classificationLabel || ''),
            title: String(v.title || ''),
            valuationDisplay: String(v.valuationDisplay || ''),
            sharePriceDisplay: String(v.sharePriceDisplay || ''),
            valuationDate: String(v.valuationDate || ''),
            roundName: String(v.roundName || ''),
            notes: String(v.notes || ''),
            sourceName: String(v.sourceName || ''),
            sourceUrl: String(v.sourceUrl || ''),
            verificationStatus: (v.verificationStatus || 'reported') as VerificationStatus,
            publicationStatus: (v.publicationStatus === 'draft' ? 'draft' : 'published'),
          };
        })
      );

      setReportsCms(
        (repSnap?.docs || []).map((d) => {
          const r = d.data();
          return {
            id: String(r.id || d.id),
            companyId: (r.companyId === 'spacex' ? 'spacex' : 'tesla'),
            title: String(r.title || ''),
            reportType: String(r.reportType || ''),
            publicationDate: String(r.publicationDate || ''),
            summary: String(r.summary || ''),
            sourceName: String(r.sourceName || ''),
            sourceUrl: String(r.sourceUrl || ''),
            verificationStatus: (r.verificationStatus || 'verified') as VerificationStatus,
            publicationStatus: (r.publicationStatus === 'draft' ? 'draft' : 'published'),
          };
        })
      );

      setInvestorsCms(
        (invSnap?.docs || []).map((d) => {
          const x = d.data();
          return {
            id: String(x.id || d.id),
            companyId: (x.companyId === 'spacex' ? 'spacex' : 'tesla'),
            investorName: String(x.investorName || ''),
            investorType: String(x.investorType || ''),
            ownershipPercent: String(x.ownershipPercent || ''),
            shareholdingOrValue: String(x.shareholdingOrValue || ''),
            reportingDate: String(x.reportingDate || ''),
            sourceName: String(x.sourceName || ''),
            sourceUrl: String(x.sourceUrl || ''),
            verificationStatus: (x.verificationStatus || 'reported') as VerificationStatus,
            publicationStatus: (x.publicationStatus === 'draft' ? 'draft' : 'published'),
            sortOrder: Number(x.sortOrder || 0),
          };
        })
      );
    } catch (e) {
      if (gen === loadGenRef.current) {
        setErrMsg(e instanceof Error ? e.message : 'Unable to load admin workspace from Firestore.');
      }
    } finally {
      if (gen === loadGenRef.current) {
        setLoading(false);
      }
    }
  }, []);

  const runSuperAdminBootstrapSync = useCallback(
    async (uid: string, options?: { force?: boolean }) => {
      setSyncingBootstrap(true);
      try {
        const report = await seedPlatformDefaultsIfSuperAdmin(uid, options);
        setBootstrapSyncReport(report);
        if (report.errors.length > 0) {
          setErrMsg(
            `Firestore baseline synchronization completed with ${report.errors.length} error(s). Review the Super Admin Sync Diagnostics banner below.`
          );
        }
        return report;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unexpected Firestore baseline synchronization failure.';
        setBootstrapSyncReport({
          projectId: FIREBASE_PROJECT_ID,
          databaseId: FIRESTORE_DATABASE_ID,
          succeededSections: [],
          writtenCount: 0,
          errors: [{ section: 'bootstrap', message }],
          completedAt: new Date().toISOString(),
        });
        setErrMsg(`Firestore baseline synchronization failed: ${message}`);
        return null;
      } finally {
        setSyncingBootstrap(false);
      }
    },
    []
  );

  const launchAuthorizedWorkspace = useCallback(
    (uid: string, isSuper: boolean) => {
      verifiedUidRef.current = uid;
      setAuthError('');
      setCheckingAuth(false);
      void loadAll();
      if (isSuper) {
        void runSuperAdminBootstrapSync(uid).then((report) => {
          if (report && report.writtenCount > 0) {
            void loadAll();
          }
        });
      }
    },
    [loadAll, runSuperAdminBootstrapSync]
  );

  const currentUid = firebaseUser?.uid ?? null;

  useEffect(() => {
    let active = true;
    const check = async () => {
      if (!firebaseUser) {
        verifiedUidRef.current = null;
        hasStartedLoadRef.current = false;
        if (active) {
          setAdminCheck(null);
          setBootstrapSyncReport(null);
          setCheckingAuth(false);
        }
        return;
      }

      // Already verified and launched for this exact UID (e.g., via login handler or initialAdminCheck)
      if (verifiedUidRef.current === firebaseUser.uid) {
        if (active) {
          setCheckingAuth(false);
          if (!hasStartedLoadRef.current) {
            void loadAll();
            if (adminCheck?.isSuperAdmin) {
              void runSuperAdminBootstrapSync(firebaseUser.uid).then((report) => {
                if (report && report.writtenCount > 0) {
                  void loadAll();
                }
              });
            }
          }
        }
        return;
      }

      // Fast path: App.tsx already verified this exact Firebase UID
      const cachedInitial = initialAdminCheckRef.current;
      if (
        cachedInitial &&
        cachedInitial.uid === firebaseUser.uid &&
        cachedInitial.isAuthorizedAdmin
      ) {
        if (active) {
          setAdminCheck(cachedInitial);
          launchAuthorizedWorkspace(firebaseUser.uid, cachedInitial.isSuperAdmin);
        }
        return;
      }

      setCheckingAuth(true);
      try {
        let res = await verifyFirebaseAdminAccess(firebaseUser);
        if (!active) return;

        // If the verified designated Super Admin owner hits HTTP 404 (document not yet present in named DB),
        // automatically activate admins/{uid} via strict create-only Firestore Security Rules.
        if (res.isBootstrapCandidate && res.httpStatus === 404 && !res.adminDocExists) {
          try {
            res = await bootstrapSuperAdminAllowlist(firebaseUser);
            if (!active) return;
          } catch (bootstrapErr) {
            if (active) {
              setAuthError(
                bootstrapErr instanceof Error
                  ? bootstrapErr.message
                  : 'Automatic Super Admin activation failed. Click "Activate Super Admin Access" below.'
              );
            }
          }
        }

        setAdminCheck(res);
        onAdminVerifiedRef.current?.(res);
        if (res.isAuthorizedAdmin) {
          launchAuthorizedWorkspace(firebaseUser.uid, res.isSuperAdmin);
        } else {
          if (res.lookupError) {
            setAuthError(`Firestore lookup error while verifying admins/${firebaseUser.uid}: ${res.lookupError}`);
          }
          setCheckingAuth(false);
        }
      } catch (err) {
        if (active) {
          setAuthError(err instanceof Error ? err.message : 'Admin verification failed.');
          setCheckingAuth(false);
        }
      }
    };
    void check();
    return () => {
      active = false;
    };
  }, [currentUid, firebaseUser, launchAuthorizedWorkspace, loadAll]);

  const isSuperAdmin = Boolean(adminCheck?.isSuperAdmin);
  const mfaStatus = useMemo(() => getFirebaseMfaStatus(firebaseUser), [firebaseUser]);
  const [copiedUid, setCopiedUid] = useState(false);

  const buildBlockedReason = (check: FirebaseAdminCheckResult): string => {
    if (check.permissionDenied) {
      return `Firestore denied read access (HTTP 403 PERMISSION_DENIED) to ${check.adminDocPath} in database "${check.firestoreDatabaseId}". Ensure your live Firestore Security Rules match firestore.rules.`;
    }
    if (check.lookupError) {
      return `Unable to reach Firestore database "${check.firestoreDatabaseId}" while reading ${check.adminDocPath}: ${check.lookupError}`;
    }
    if (!check.emailVerified) {
      return `Your Firebase account (${check.email || check.uid}) email is not verified yet. Please verify your email and re-check.`;
    }
    if (check.adminDocExists && !check.adminDocUidMatches) {
      return `Document ${check.adminDocPath} exists, but its internal uid field ("${check.adminDocUid}") does not match your signed-in Firebase Auth UID ("${check.uid}").`;
    }
    if (check.adminDocExists && check.adminDocStatus !== 'active') {
      return `Document ${check.adminDocPath} exists, but its status is "${check.adminDocStatus || 'missing'}" instead of "active".`;
    }
    if (check.adminDocExists && check.allowlistRole !== 'super_admin' && check.allowlistRole !== 'admin') {
      return `Document ${check.adminDocPath} exists, but its role is "${check.allowlistRole || 'missing'}" instead of "super_admin" or "admin".`;
    }
    if (check.httpStatus === 404) {
      return `Firestore returned HTTP 404 (${check.verificationSource}) for ${check.adminDocPath} in database "${check.firestoreDatabaseId}".${
        check.firestoreErrorMessage ? ` Response: ${check.firestoreErrorMessage}` : ''
      }`;
    }
    return `Unable to verify ${check.adminDocPath} in Firestore database "${check.firestoreDatabaseId}" (${
      check.httpStatus ? `HTTP ${check.httpStatus}` : 'no response'
    }).`;
  };

  const handleActivateSuperAdminAccess = async () => {
    if (!firebaseUser) return;
    setAuthBusy(true);
    setAuthError('');
    try {
      const check = await bootstrapSuperAdminAllowlist(firebaseUser);
      setAdminCheck(check);
      onAdminVerifiedRef.current?.(check);
      if (check.isAuthorizedAdmin) {
        launchAuthorizedWorkspace(firebaseUser.uid, check.isSuperAdmin);
      } else {
        setAuthError(buildBlockedReason(check));
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to activate Super Admin access.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleRecheckAdminAccess = async () => {
    if (!firebaseUser) return;
    setAuthBusy(true);
    setAuthError('');
    try {
      let check = await verifyFirebaseAdminAccess(firebaseUser, { forceRefresh: true });
      if (check.isBootstrapCandidate && check.httpStatus === 404 && !check.adminDocExists) {
        check = await bootstrapSuperAdminAllowlist(firebaseUser);
      }
      setAdminCheck(check);
      onAdminVerifiedRef.current?.(check);
      if (check.isAuthorizedAdmin) {
        launchAuthorizedWorkspace(firebaseUser.uid, check.isSuperAdmin);
      } else {
        setAuthError(buildBlockedReason(check));
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to re-check administrator access.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleCopyUid = async (uid: string) => {
    try {
      await navigator.clipboard.writeText(uid);
      setCopiedUid(true);
      window.setTimeout(() => setCopiedUid(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleEmailAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    setAuthError('');
    try {
      const result = await firebaseSignInWithEmail({ email: loginEmail, password: loginPassword });
      let check = await verifyFirebaseAdminAccess(result.user);
      if (check.isBootstrapCandidate && check.httpStatus === 404 && !check.adminDocExists) {
        check = await bootstrapSuperAdminAllowlist(result.user);
      }
      setAdminCheck(check);
      onAdminVerifiedRef.current?.(check);
      if (!check.isAuthorizedAdmin) {
        setAuthError(buildBlockedReason(check));
        return;
      }
      launchAuthorizedWorkspace(result.user.uid, check.isSuperAdmin);
    } catch (err) {
      setAuthError(mapFirebaseAuthError(err).message);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleGoogleAdminLogin = async () => {
    setAuthBusy(true);
    setAuthError('');
    try {
      const result = await firebaseSignInWithGoogle();
      let check = await verifyFirebaseAdminAccess(result.user);
      if (check.isBootstrapCandidate && check.httpStatus === 404 && !check.adminDocExists) {
        check = await bootstrapSuperAdminAllowlist(result.user);
      }
      setAdminCheck(check);
      onAdminVerifiedRef.current?.(check);
      if (!check.isAuthorizedAdmin) {
        setAuthError(buildBlockedReason(check));
        return;
      }
      launchAuthorizedWorkspace(result.user.uid, check.isSuperAdmin);
    } catch (err) {
      setAuthError(mapFirebaseAuthError(err).message);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleOpenReceipt = async (dep: DepositRecord) => {
    const rid = dep.receipt_filename;
    if (!rid) {
      setErrMsg('No receipt document ID is attached to this deposit.');
      return;
    }
    try {
      const file = await fetchDepositReceiptDataUrl(rid);
      if (!file) {
        setErrMsg('Receipt payload not found in Firestore depositReceipts collection.');
        return;
      }
      setReceiptPreview({
        depositRef: dep.deposit_reference || rid,
        originalName: file.originalName,
        mimeType: file.mimeType,
        dataUrl: file.dataUrl,
      });
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : 'Unable to load payment receipt.');
    }
  };

  const requireSuper = (): boolean => {
    if (!isSuperAdmin) {
      setErrMsg('Super Admin privileges are required for this action.');
      return false;
    }
    return true;
  };

  const handleExecuteOrder = async (orderDocId: string) => {
    if (!firebaseUser || !requireSuper()) return;
    setBusy(true);
    setErrMsg('');
    setOkMsg('');
    try {
      const res = await superAdminExecuteOrderRequest({ adminUid: firebaseUser.uid, orderDocId });
      setOkMsg(`Executed investment order (${res.investmentId}).`);
      await loadAll();
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : 'Unable to execute order.');
    } finally {
      setBusy(false);
    }
  };

  const handleRejectOrder = async () => {
    if (!firebaseUser || !rejectOrderTarget || !requireSuper()) return;
    setBusy(true);
    setErrMsg('');
    setOkMsg('');
    try {
      await superAdminRejectOrderRequest({
        adminUid: firebaseUser.uid,
        orderDocId: rejectOrderTarget,
        reason: rejectOrderReason,
      });
      setOkMsg('Order request rejected.');
      setRejectOrderTarget(null);
      setRejectOrderReason('');
      await loadAll();
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : 'Unable to reject order.');
    } finally {
      setBusy(false);
    }
  };

  const handleCompleteInvestment = async (invDocId: string) => {
    if (!firebaseUser || !requireSuper()) return;
    setBusy(true);
    setErrMsg('');
    setOkMsg('');
    try {
      await superAdminCompleteMaturedInvestment({ adminUid: firebaseUser.uid, investmentDocId: invDocId });
      setOkMsg('Matured investment marked Completed — principal & accrued profit released to withdrawable balance.');
      await loadAll();
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : 'Unable to complete investment.');
    } finally {
      setBusy(false);
    }
  };

  const handleSyncMarket = async () => {
    setBusy(true);
    setErrMsg('');
    setOkMsg('');
    try {
      const idToken = await getFirebaseIdToken(true);
      await apiRequest('/api/public/market/sync', { method: 'POST', token: idToken || undefined });
      setOkMsg('Triggered market & SEC EDGAR intelligence synchronization.');
      await loadAll();
      onRefreshPublic();
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : 'Market synchronization warning.');
    } finally {
      setBusy(false);
    }
  };

  const filteredCustomers = useMemo(() => {
    if (!snapshot) return [];
    const q = customerSearch.trim().toLowerCase();
    return snapshot.users.filter(
      (u) =>
        !q ||
        u.fullName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.phone.toLowerCase().includes(q)
    );
  }, [snapshot, customerSearch]);

  // AUTH GATE UI
  if (checkingAuth) {
    return (
      <div className="min-h-screen bg-[#060D1F] text-slate-200 flex items-center justify-center p-6">
        <div className="rounded-2xl border border-[#1E3158] bg-[#0B152C] p-6 text-xs text-amber-300">
          Verifying Firebase Administrator credentials & role claims...
        </div>
      </div>
    );
  }

  if (!firebaseUser || !adminCheck?.isAuthorizedAdmin) {
    const showSignedInBlockedInfo = Boolean(firebaseUser && adminCheck && !adminCheck.isAuthorizedAdmin);
    const currentHost = typeof window !== 'undefined' ? window.location.hostname : '';
    const firestoreConsoleUrl = `https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/firestore/databases/${encodeURIComponent(
      FIRESTORE_DATABASE_ID
    )}/data`;

    return (
      <div className="min-h-screen bg-[#060D1F] text-slate-100 flex items-center justify-center p-4">
        <div
          className={`w-full ${
            showSignedInBlockedInfo ? 'max-w-xl' : 'max-w-md'
          } rounded-2xl border border-[#1E3158] bg-[#0B152C] p-7 space-y-5 shadow-2xl`}
        >
          <div className="flex items-center justify-between">
            <OrbitInvestWordmark
              slotKey="logo_admin_portal"
              companyName={cms.getText('brand.company.name', 'ORBITINVEST')}
              size="lg"
            />
            <button
              type="button"
              onClick={onBackHome}
              className="text-xs text-slate-400 hover:text-white inline-flex items-center gap-1"
            >
              <Home className="h-3.5 w-3.5" /> Public Site
            </button>
          </div>
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/30 bg-amber-400/10 px-3 py-1 text-[11px] font-semibold text-amber-300">
              <ShieldCheck className="h-3.5 w-3.5" /> Firebase Admin Security Gate
            </div>
            <h1 data-cms-key="admin.gate.title" className="text-xl font-bold text-white mt-3">
              {cms.getText('admin.gate.title', 'ORBITINVEST Administrator Portal')}
            </h1>
            <p data-cms-key="admin.gate.subtitle" className="text-xs text-slate-400 mt-1">
              {cms.getText(
                'admin.gate.subtitle',
                'Sign in with your verified administrator Firebase account. Financial ledger approvals require Super Admin authorization in Firestore.'
              )}
            </p>
          </div>

          {authError && (
            <div className="rounded-xl border border-rose-400/40 bg-rose-500/10 p-3 text-xs text-rose-200">
              {authError}
            </div>
          )}

          {showSignedInBlockedInfo && firebaseUser ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-amber-400/35 bg-[#060D1F] p-4 space-y-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-amber-300">
                    {adminCheck?.isBootstrapCandidate
                      ? 'Super Admin Allowlist Setup Required'
                      : 'Administrator Allowlist Entry Not Found'}
                  </span>
                  <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-300 border border-emerald-400/30">
                    {firebaseUser.emailVerified ? 'Email Verified' : 'Email Unverified'}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                  <div className="rounded-lg border border-[#1E3158] bg-[#0B152C] p-2.5">
                    <div className="text-slate-400">Signed-In Account & Provider</div>
                    <div className="text-white font-medium break-all mt-0.5">
                      {firebaseUser.email}
                      {adminCheck?.signInProvider ? (
                        <span className="text-slate-400 font-normal"> ({adminCheck.signInProvider})</span>
                      ) : null}
                    </div>
                  </div>
                  <div className="rounded-lg border border-[#1E3158] bg-[#0B152C] p-2.5">
                    <div className="text-slate-400">
                      Signed-In Firebase Auth UID ({firebaseUser.uid.length} chars)
                    </div>
                    <div className="flex items-center justify-between gap-2 mt-0.5">
                      <code className="text-amber-300 font-mono text-[11px] break-all">{firebaseUser.uid}</code>
                      <button
                        type="button"
                        onClick={() => void handleCopyUid(firebaseUser.uid)}
                        className="shrink-0 inline-flex items-center gap-1 rounded border border-[#24385E] px-2 py-1 text-[10px] text-slate-200 hover:bg-white/5"
                      >
                        {copiedUid ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                        {copiedUid ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                  </div>
                  <div className="rounded-lg border border-[#1E3158] bg-[#0B152C] p-2.5">
                    <div className="text-slate-400">Firestore Target Database</div>
                    <div className="text-slate-200 font-mono text-[10px] break-all mt-0.5">
                      {FIREBASE_PROJECT_ID} / {FIRESTORE_DATABASE_ID}
                    </div>
                  </div>
                  <div className="rounded-lg border border-[#1E3158] bg-[#0B152C] p-2.5">
                    <div className="text-slate-400">
                      Document Check ({adminCheck?.adminDocPath} · {adminCheck?.verificationSource || 'pending'})
                    </div>
                    <div className="text-slate-200 text-[11px] mt-0.5 break-all">
                      {adminCheck?.permissionDenied
                        ? 'HTTP 403 · PERMISSION_DENIED'
                        : adminCheck?.lookupError
                          ? `Lookup Error${adminCheck.httpStatus ? ` (HTTP ${adminCheck.httpStatus})` : ''}: ${adminCheck.lookupError}`
                          : adminCheck?.adminDocExists
                            ? `HTTP 200 · role=${adminCheck.allowlistRole || 'none'} · status=${adminCheck.adminDocStatus || 'none'} · uid=${adminCheck.adminDocUidMatches ? 'match' : 'mismatch'}`
                            : adminCheck?.httpStatus === 404
                              ? `HTTP 404 · ${adminCheck.firestoreErrorMessage || 'Document not found'}`
                              : 'Verification unavailable (no HTTP response)'}
                    </div>
                  </div>
                </div>

                <div className="rounded-lg border border-[#1E3158] bg-[#0B152C] p-3 space-y-2 text-[11px] text-slate-300">
                  <div className="font-semibold text-white">
                    {adminCheck?.lookupError
                      ? 'Transient Firestore connection issue detected:'
                      : adminCheck?.adminDocExists
                        ? 'Your admin document exists, but a field check did not pass:'
                        : 'Verification checklist (do not create duplicate admin accounts):'}
                  </div>
                  <ol className="list-decimal list-inside space-y-1.5 text-slate-300">
                    {adminCheck?.lookupError ? (
                      <li>
                        Click <strong>Re-check Admin Access</strong> below once your network connection stabilizes.
                      </li>
                    ) : adminCheck?.adminDocExists ? (
                      <li>
                        Verify in Firestore database <code className="text-amber-300">{FIRESTORE_DATABASE_ID}</code> that{' '}
                        <code className="text-amber-300">{adminCheck.adminDocPath}</code> has{' '}
                        <code className="text-emerald-300">uid: &quot;{firebaseUser.uid}&quot;</code>,{' '}
                        <code className="text-emerald-300">role: &quot;super_admin&quot;</code>, and{' '}
                        <code className="text-emerald-300">status: &quot;active&quot;</code>.
                      </li>
                    ) : (
                      <>
                        <li>
                          Confirm you signed in using the exact Firebase Auth provider (Google vs Email/Password) tied to your existing{' '}
                          <code className="text-amber-300">admins/{'{uid}'}</code> document.
                        </li>
                        <li>
                          Confirm the document exists inside Firestore database{' '}
                          <code className="text-amber-300">{FIRESTORE_DATABASE_ID}</code> in project{' '}
                          <code className="text-amber-300">{FIREBASE_PROJECT_ID}</code> with Document ID matching{' '}
                          <code className="text-amber-300">{firebaseUser.uid}</code>.
                        </li>
                      </>
                    )}
                    {currentHost && (
                      <li>
                        Ensure <code className="text-amber-300">{currentHost}</code> is listed in Firebase Authentication → Settings → Authorized domains.
                      </li>
                    )}
                  </ol>
                  <div className="pt-1 flex flex-wrap gap-2">
                    <a
                      href={firestoreConsoleUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-400/10 px-3 py-1.5 text-[11px] font-semibold text-amber-300 hover:bg-amber-400/20"
                    >
                      Open Firestore Database in Console <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5">
                {adminCheck?.isBootstrapCandidate && !adminCheck.adminDocExists && (
                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={() => void handleActivateSuperAdminAccess()}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-400 py-2.5 px-4 text-xs font-bold text-[#060D1F] hover:bg-emerald-300 disabled:opacity-50"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    {authBusy ? 'Activating Super Admin...' : 'Activate Super Admin Access'}
                  </button>
                )}
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={() => void handleRecheckAdminAccess()}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-amber-400 py-2.5 px-4 text-xs font-bold text-[#060D1F] hover:bg-amber-300 disabled:opacity-50"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  {authBusy ? 'Checking Firestore...' : 'Re-check Admin Access'}
                </button>
                <button
                  type="button"
                  onClick={onLogout}
                  className="rounded-lg border border-rose-500/30 py-2.5 px-4 text-xs text-rose-300 hover:bg-rose-500/10"
                >
                  Sign Out ({firebaseUser.email})
                </button>
              </div>
            </div>
          ) : (
            <>
              <form onSubmit={handleEmailAdminLogin} className="space-y-3 text-xs">
                <div>
                  <label className="block text-slate-400 mb-1">Administrator Email</label>
                  <input
                    type="email"
                    required
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    placeholder="admin@orbitinvest.online"
                    className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2.5 text-white"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Password</label>
                  <input
                    type="password"
                    required
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2.5 text-white"
                  />
                </div>
                <button
                  type="submit"
                  disabled={authBusy}
                  className="w-full rounded-lg bg-amber-400 py-2.5 font-bold text-[#060D1F] hover:bg-amber-300 disabled:opacity-50"
                >
                  {authBusy ? 'Verifying Credentials...' : 'Sign In as Administrator'}
                </button>
              </form>

              <button
                type="button"
                disabled={authBusy}
                onClick={() => void handleGoogleAdminLogin()}
                className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] py-2.5 text-xs font-semibold text-white hover:bg-white/5 disabled:opacity-50"
              >
                Continue with Google Workspace Admin
              </button>
            </>
          )}
        </div>
      </div>
    );
  }

  const adminCustomSections = cms
    .getSections('admin')
    .filter((s) => s.kind === 'custom' && s.visible);

  const navItems: Array<{
    id: AdminTab;
    cmsKey: string;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'overview', cmsKey: 'admin.nav.overview', label: cms.getText('admin.nav.overview', 'Overview'), icon: LayoutDashboard },
    { id: 'payments', cmsKey: 'admin.nav.payments', label: cms.getText('admin.nav.payments', 'Deposits & Orders'), icon: CreditCard },
    { id: 'withdrawals', cmsKey: 'admin.nav.withdrawals', label: cms.getText('admin.nav.withdrawals', 'Withdrawals'), icon: ArrowUpFromLine },
    { id: 'customers', cmsKey: 'admin.nav.customers', label: cms.getText('admin.nav.customers', 'Customers'), icon: Users },
    { id: 'plans', cmsKey: 'admin.nav.plans', label: cms.getText('admin.nav.plans', 'Plans & Strategies'), icon: Layers },
    { id: 'trust_premium', cmsKey: 'admin.nav.trust_premium', label: cms.getText('admin.nav.trust_premium', 'Trust Premium & XP'), icon: Award },
    { id: 'notifications', cmsKey: 'admin.nav.notifications', label: cms.getText('admin.nav.notifications', 'Notifications'), icon: Bell },
    { id: 'media_branding', cmsKey: 'admin.nav.media_branding', label: cms.getText('admin.nav.media_branding', 'Media & Branding Manager'), icon: ImageIcon },
    { id: 'market_centre', cmsKey: 'admin.nav.market_centre', label: cms.getText('admin.nav.market_centre', 'Market Intelligence Centre'), icon: Activity },
    { id: 'languages', cmsKey: 'admin.nav.languages', label: cms.getText('admin.nav.languages', 'Languages & Translation'), icon: Languages },
    { id: 'cms', cmsKey: 'admin.nav.cms', label: cms.getText('admin.nav.cms', 'Global CMS & AI'), icon: Globe2 },
    { id: 'settings', cmsKey: 'admin.nav.settings', label: cms.getText('admin.nav.settings', 'Settings & Support'), icon: Settings },
  ];

  return (
    <div className="min-h-screen bg-[#060D1F] text-slate-100 flex flex-col">
      {/* Top Header */}
      <header className="sticky top-0 z-30 border-b border-[#1E3158] bg-[#060D1F]/95 backdrop-blur px-4 sm:px-6 py-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            className="lg:hidden rounded-lg border border-[#24385E] p-2 text-slate-300"
          >
            <Menu className="h-4 w-4" />
          </button>
          <OrbitInvestWordmark
            slotKey="logo_admin_portal"
            companyName={cms.getText('brand.company.name', 'ORBITINVEST')}
            size="md"
          />
          <span
            data-cms-key="admin.header.super_badge"
            className={`hidden sm:inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
              isSuperAdmin
                ? 'border border-amber-400/40 bg-amber-400/15 text-amber-300'
                : 'border border-sky-400/40 bg-sky-500/15 text-sky-200'
            }`}
          >
            <ShieldCheck className="h-3 w-3" />
            {isSuperAdmin
              ? cms.getText('admin.header.super_badge', 'Super Administrator')
              : 'Support / Compliance Admin (Read-Only Financials)'}
          </span>
          <span className="hidden md:inline-flex items-center gap-1 rounded-full border border-[#24385E] bg-[#0B152C] px-2.5 py-0.5 text-[10px] text-slate-300">
            <KeyRound className="h-3 w-3 text-emerald-400" />
            MFA: {mfaStatus.enrolledCount > 0 ? `${mfaStatus.enrolledCount} Factor Enrolled` : 'Firebase Verified'}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            data-cms-key="brand.copilot.name"
            onClick={onOpenCopilot}
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-400/10 px-3 py-1.5 text-xs font-semibold text-amber-300 hover:bg-amber-400/20"
          >
            <Bot className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">
              Ask {cms.getText('brand.copilot.name', 'ORBIT Admin Copilot')}
            </span>
          </button>
          {isSuperAdmin && (
            <>
              <button
                type="button"
                disabled={exportingZip}
                onClick={() => void handleDownloadGitHubZip()}
                title="Download clean secret-free ZIP archive ready for GitHub and Render"
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/20 disabled:opacity-50 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                <span className="hidden xl:inline">
                  {exportingZip ? 'Packaging ZIP...' : 'Export GitHub ZIP'}
                </span>
              </button>
              <button
                type="button"
                onClick={onToggleVisualEditor}
                className="hidden md:inline-flex items-center gap-1.5 rounded-lg border border-sky-400/40 bg-sky-500/10 px-3 py-1.5 text-xs font-semibold text-sky-200 hover:bg-sky-500/20"
              >
                <MousePointer2 className="h-3.5 w-3.5" /> Visual Editor
              </button>
            </>
          )}
          <LanguageDropdown variant="dark" compact />
          <button
            type="button"
            onClick={onBackHome}
            className="inline-flex items-center gap-1 rounded-lg border border-[#24385E] px-3 py-1.5 text-xs text-slate-200 hover:bg-white/5"
          >
            <Home className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Live Site</span>
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 px-3 py-1.5 text-xs text-rose-300 hover:bg-rose-500/10"
          >
            <LogOut className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>

      <div className="flex flex-1 max-w-[1600px] w-full mx-auto">
        {/* Sidebar */}
        <aside
          className={`${
            mobileMenuOpen ? 'block fixed inset-y-14 left-0 z-40 w-64' : 'hidden'
          } lg:block lg:w-60 shrink-0 border-r border-[#1E3158] bg-[#081126] p-4 space-y-1.5`}
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-cms-key={item.cmsKey}
                onClick={() => {
                  setTab(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`w-full flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-xs font-semibold transition ${
                  active
                    ? 'bg-amber-400 text-[#060D1F]'
                    : 'text-slate-300 hover:bg-white/5'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {item.label}
              </button>
            );
          })}
          <div className="pt-4 mt-4 border-t border-[#1E3158] text-[10px] text-slate-500 space-y-1 px-2">
            <div>Project: {FIREBASE_PROJECT_ID}</div>
            <div className="truncate">DB: {FIRESTORE_DATABASE_ID}</div>
            <div className="truncate">UID: {firebaseUser.uid}</div>
          </div>
        </aside>

        {/* Main Content */}
        <main className="flex-1 p-4 sm:p-6 space-y-5 overflow-x-hidden">
          <CmsAnnouncementBanner surface="admin" compact />
          {okMsg && (
            <div className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 p-3 text-xs text-emerald-200 flex justify-between">
              <span>{okMsg}</span>
              <button type="button" onClick={() => setOkMsg('')}><X className="h-4 w-4" /></button>
            </div>
          )}
          {errMsg && (
            <div className="rounded-xl border border-rose-400/30 bg-rose-500/10 p-3 text-xs text-rose-200 flex justify-between">
              <span>{errMsg}</span>
              <button type="button" onClick={() => setErrMsg('')}><X className="h-4 w-4" /></button>
            </div>
          )}
          {isSuperAdmin && bootstrapSyncReport && bootstrapSyncReport.errors.length > 0 && (
            <div className="rounded-xl border border-amber-400/50 bg-amber-500/10 p-4 text-xs text-amber-100 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-semibold text-amber-300">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  Super Admin Firestore Sync Diagnostics ({bootstrapSyncReport.errors.length} issue
                  {bootstrapSyncReport.errors.length === 1 ? '' : 's'})
                </div>
                <button
                  type="button"
                  disabled={syncingBootstrap}
                  onClick={async () => {
                    const report = await runSuperAdminBootstrapSync(firebaseUser.uid, { force: true });
                    if (report && report.errors.length === 0) {
                      setOkMsg('Firestore baseline synchronization succeeded with zero errors.');
                      await loadAll();
                      onRefreshPublic();
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/50 bg-amber-400/15 px-3 py-1.5 text-[11px] font-semibold text-amber-200 hover:bg-amber-400/25 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${syncingBootstrap ? 'animate-spin' : ''}`} />
                  {syncingBootstrap ? 'Retrying Sync...' : 'Retry Baseline Sync'}
                </button>
              </div>
              <p className="text-[11px] text-amber-200/80 font-mono">
                Project: {bootstrapSyncReport.projectId} · DB: {bootstrapSyncReport.databaseId}
              </p>
              <ul className="space-y-1 text-[11px] list-disc pl-4 text-rose-200">
                {bootstrapSyncReport.errors.map((item, idx) => (
                  <li key={`${item.section}-${idx}`}>
                    <span className="font-mono font-semibold text-amber-200">{item.section}</span>: {item.message}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {loading && !snapshot && (
            <div className="rounded-2xl border border-[#1E3158] bg-[#0B152C] p-6 text-xs text-slate-400">
              Synchronizing Firestore administrative workspace...
            </div>
          )}

          {/* TAB: OVERVIEW */}
          {tab === 'overview' && snapshot && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 data-cms-key="admin.overview.title" className="text-xl font-bold text-white">
                    {cms.getText('admin.overview.title', 'Executive Financial Overview')}
                  </h2>
                  <p data-cms-key="admin.overview.subtitle" className="text-xs text-slate-400">
                    {cms.getText(
                      'admin.overview.subtitle',
                      'Real-time authoritative Firestore ledgers across deposits, active & completed investments, cash, and payouts.'
                    )}
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleSyncMarket()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-400/10 px-3.5 py-2 text-xs font-semibold text-amber-300 hover:bg-amber-400/20"
                  >
                    <RefreshCw className="h-3.5 w-3.5" /> Sync Market & SEC EDGAR
                  </button>
                  <button
                    type="button"
                    onClick={() => void loadAll()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#24385E] px-3.5 py-2 text-xs text-slate-200 hover:bg-white/5"
                  >
                    Refresh Ledger
                  </button>
                </div>
              </div>

              <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {[
                  { label: 'Total Verified Deposits', val: formatCurrency(snapshot.metrics.verifiedDepositsUsd), sub: `${snapshot.metrics.pendingDepositsCount} Pending ($${snapshot.metrics.pendingDepositsUsd.toFixed(0)})`, color: 'text-emerald-300' },
                  { label: 'Active Investments', val: formatCurrency(snapshot.metrics.activeInvestmentsUsd), sub: `${snapshot.metrics.completedInvestmentsCount} Completed Post-Maturity`, color: 'text-amber-300' },
                  { label: 'Customer Cash Balances', val: formatCurrency(snapshot.metrics.totalCustomerCashUsd), sub: `${snapshot.metrics.totalCustomers} Registered Customers`, color: 'text-white' },
                  { label: 'Total Withdrawals & P&L', val: formatCurrency(snapshot.metrics.totalWithdrawalsUsd), sub: `${snapshot.metrics.pendingWithdrawalsCount} Pending · Realized P&L ${formatCurrency(snapshot.metrics.totalRealizedPnlUsd)}`, color: 'text-sky-300' },
                ].map((c) => (
                  <div key={c.label} className="rounded-2xl border border-[#1E3158] bg-[#0B152C] p-5">
                    <div className="text-[11px] uppercase tracking-wider text-slate-400">{c.label}</div>
                    <div className={`text-2xl font-bold mt-1.5 ${c.color}`}>{c.val}</div>
                    <div className="text-xs text-slate-400 mt-1">{c.sub}</div>
                  </div>
                ))}
              </div>

              {adminCustomSections.map((sec) => (
                <CmsCustomSectionBlock key={sec.id} section={sec} embedded />
              ))}

              <div className="grid lg:grid-cols-2 gap-5">
                <div className="rounded-2xl border border-[#1E3158] bg-[#0B152C] p-5 space-y-3">
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <Activity className="h-4 w-4 text-amber-400" /> External Market & SEC Provider Telemetry
                  </h3>
                  <div className="space-y-2 text-xs">
                    {(intelligence?.providers || []).map((p) => (
                      <div key={p.id} className="rounded-xl border border-[#1E3158] bg-[#060D1F] p-3 flex items-center justify-between">
                        <div>
                          <div className="font-semibold text-white">{p.name}</div>
                          <div className="text-[11px] text-slate-400">{p.category} · Limit {p.rate_limit_per_min}/min</div>
                        </div>
                        <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${p.status === 'active' ? 'bg-emerald-500/15 text-emerald-300' : 'bg-amber-500/15 text-amber-300'}`}>
                          {p.status}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="rounded-2xl border border-[#1E3158] bg-[#0B152C] p-5 space-y-3">
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <FileCheck2 className="h-4 w-4 text-sky-400" /> Immutable Administrative Audit Trail
                  </h3>
                  <div className="space-y-2 max-h-72 overflow-y-auto text-xs">
                    {snapshot.auditLogs.length === 0 ? (
                      <div className="text-slate-400">No audit logs recorded yet.</div>
                    ) : (
                      snapshot.auditLogs.slice(0, 20).map((a) => (
                        <div key={a.docId} className="rounded-xl border border-[#1E3158] bg-[#060D1F] p-3">
                          <div className="flex justify-between font-semibold text-white">
                            <span>{a.action}</span>
                            <span className="text-slate-400 font-normal">{formatDateTime(a.createdAt)}</span>
                          </div>
                          <div className="text-slate-300 mt-1">{a.details}</div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB: PAYMENTS, ORDERS & INVESTMENT MATURITY */}
          {tab === 'payments' && snapshot && (
            <div className="space-y-8">
              <AdminDepositManagementPanel
                adminUid={firebaseUser.uid}
                isSuperAdmin={isSuperAdmin}
                onRefreshParent={loadAll}
                onViewReceipt={handleOpenReceipt}
              />

              {/* Pending Customer Order Execution Queue */}
              <div className="rounded-2xl border border-[#1E3158] bg-[#0B152C] p-5 space-y-4">
                <div>
                  <h3 className="text-base font-bold text-white">Customer Allocation Order Execution Queue</h3>
                  <p className="text-xs text-slate-400">
                    Customers submit allocation requests from verified available cash; Super Admin atomically executes or declines orders.
                  </p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#0E1B36] text-slate-400">
                      <tr>
                        <th className="px-4 py-3">Order / Date</th>
                        <th className="px-4 py-3">Plan / Type</th>
                        <th className="px-4 py-3">Requested Amount</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3 text-right">Super Admin Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1E3158]">
                      {snapshot.orders.length === 0 ? (
                        <tr><td colSpan={5} className="px-4 py-6 text-center text-slate-400">No allocation orders found.</td></tr>
                      ) : (
                        snapshot.orders.map((ord) => (
                          <tr key={ord.docId}>
                            <td className="px-4 py-3">
                              <div className="font-mono font-bold text-white">{ord.docId}</div>
                              <div className="text-[11px] text-slate-400">{formatDateTime(ord.createdAt)}</div>
                            </td>
                            <td className="px-4 py-3">
                              <div className="font-semibold text-white">{ord.planCode} ({ord.orderKind})</div>
                              {ord.portfolioName && <div className="text-[11px] text-slate-400">{ord.portfolioName}</div>}
                            </td>
                            <td className="px-4 py-3 font-bold text-amber-300">
                              {formatCurrency(centsToDollars(ord.requestedAmountCents))}
                            </td>
                            <td className="px-4 py-3 uppercase font-semibold">{ord.status}</td>
                            <td className="px-4 py-3 text-right space-x-2">
                              {ord.status === 'pending_execution' && isSuperAdmin && (
                                <>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void handleExecuteOrder(ord.docId)}
                                    className="rounded-lg bg-emerald-500 px-3 py-1.5 font-bold text-[#060D1F] hover:bg-emerald-400"
                                  >
                                    Execute Allocation
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => {
                                      setRejectOrderTarget(ord.docId);
                                      setRejectOrderReason('');
                                    }}
                                    className="rounded-lg bg-rose-500 px-3 py-1.5 font-bold text-white hover:bg-rose-400"
                                  >
                                    Decline
                                  </button>
                                </>
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Investment Maturity & Post-Maturity Completion Table */}
              <div className="rounded-2xl border border-[#1E3158] bg-[#0B152C] p-5 space-y-4">
                <div>
                  <h3 className="text-base font-bold text-white">Investment Lifecycle & Post-Maturity Withdrawal Gate</h3>
                  <p className="text-xs text-slate-400">
                    Withdrawals stay locked until maturity date passes AND Super Admin explicitly verifies the position as Completed.
                  </p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#0E1B36] text-slate-400">
                      <tr>
                        <th className="px-4 py-3">Position / Plan</th>
                        <th className="px-4 py-3">Principal / Accrued P&L</th>
                        <th className="px-4 py-3">Started / Maturity</th>
                        <th className="px-4 py-3">Status & Gate</th>
                        <th className="px-4 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1E3158]">
                      {snapshot.investments.map((inv) => (
                        <tr key={inv.docId}>
                          <td className="px-4 py-3">
                            <div className="font-mono font-bold text-white">{inv.planCode}</div>
                            <div className="text-[11px] text-slate-400">User: {inv.userId}</div>
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-bold text-white">{formatCurrency(centsToDollars(inv.principalCents))}</div>
                            <div className={`text-[11px] font-semibold ${inv.accruedProfitCents >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>
                              P&L: {inv.accruedProfitCents >= 0 ? '+' : ''}{formatCurrency(centsToDollars(inv.accruedProfitCents))}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-slate-300">
                            <div>Start: {inv.startedAt.slice(0, 10)}</div>
                            <div>Mature: {inv.maturityAt ? inv.maturityAt.slice(0, 10) : '—'}</div>
                          </td>
                          <td className="px-4 py-3">
                            <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                              inv.status === 'completed'
                                ? 'bg-emerald-500/15 text-emerald-300'
                                : 'bg-amber-500/15 text-amber-300'
                            }`}>
                              {inv.status}
                            </span>
                            {inv.completionBlockReason && inv.status !== 'completed' && (
                              <div className="text-[11px] text-slate-400 mt-1">{inv.completionBlockReason}</div>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right space-x-2">
                            {isSuperAdmin && inv.status !== 'completed' && inv.status !== 'closed' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setPnlTargetInv(inv);
                                  setPnlDeltaUsd('100');
                                  setPnlReason('');
                                }}
                                className="rounded-lg border border-[#24385E] px-2.5 py-1.5 text-[11px] text-slate-200 hover:bg-white/5"
                              >
                                Record P&L
                              </button>
                            )}
                            {isSuperAdmin && inv.canSuperAdminCompleteNow && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleCompleteInvestment(inv.docId)}
                                className="rounded-lg bg-emerald-500 px-3 py-1.5 text-[11px] font-bold text-[#060D1F] hover:bg-emerald-400"
                              >
                                Verify Completed & Unlock Withdrawal
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB: WITHDRAWALS */}
          {tab === 'withdrawals' && (
            <AdminWithdrawalPanel
              adminUid={firebaseUser.uid}
              isSuperAdmin={isSuperAdmin}
              onRefreshOverview={loadAll}
              onNotifyOk={(m) => setOkMsg(m)}
              onNotifyErr={(e) => setErrMsg(e)}
            />
          )}

          {/* TAB: CUSTOMERS */}
          {tab === 'customers' && snapshot && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="relative w-full sm:w-80">
                  <Search className="h-4 w-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={customerSearch}
                    onChange={(e) => setCustomerSearch(e.target.value)}
                    placeholder="Search customers by name, email, phone..."
                    className="w-full rounded-lg border border-[#24385E] bg-[#0B152C] pl-9 pr-3 py-2 text-xs text-white"
                  />
                </div>
              </div>

              <div className="rounded-2xl border border-[#1E3158] bg-[#0B152C] overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#0E1B36] text-slate-400">
                      <tr>
                        <th className="px-4 py-3">Customer</th>
                        <th className="px-4 py-3">Phone / Status</th>
                        <th className="px-4 py-3">Maturity & Withdrawal Access</th>
                        <th className="px-4 py-3">Available Cash</th>
                        <th className="px-4 py-3">Total Deposited</th>
                        <th className="px-4 py-3">Total Withdrawn</th>
                        <th className="px-4 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1E3158]">
                      {filteredCustomers.map((u) => {
                        const custInvs = (snapshot?.investments || [])
                          .filter((inv) => inv.userId === u.uid)
                          .map((inv) => ({
                            id: inv.docId,
                            planCode: inv.planCode,
                            principalCents: inv.principalCents,
                            accruedProfitCents: inv.accruedProfitCents,
                            status: inv.status,
                            startedAt: inv.startedAt,
                            maturityAt: inv.maturityAt,
                            completedAt: inv.completedAt,
                            superAdminCompletedBy: inv.superAdminCompletedBy,
                          }));
                        const gate = evaluateCustomerWithdrawalAccessGate({
                          investments: custInvs,
                          withdrawalAccessApproved: u.withdrawalAccessApproved,
                          withdrawalApprovedAt: u.withdrawalApprovedAt,
                          withdrawalApprovedBy: u.withdrawalApprovedBy,
                        });
                        const approverLabel = u.withdrawalAccessUpdatedBy
                          ? firebaseUser?.uid === u.withdrawalAccessUpdatedBy && firebaseUser.email
                            ? firebaseUser.email
                            : u.withdrawalAccessUpdatedBy
                          : null;
                        return (
                          <tr key={u.uid}>
                            <td className="px-4 py-3">
                              <div className="font-semibold text-white">{u.fullName}</div>
                              <div className="text-[11px] text-slate-400">{u.email}</div>
                            </td>
                            <td className="px-4 py-3">
                              <div className="text-slate-300">{u.phone || '—'}</div>
                              <span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${u.status === 'active' ? 'bg-emerald-500/15 text-emerald-300' : 'bg-rose-500/15 text-rose-300'}`}>
                                {u.status}
                              </span>
                            </td>
                            <td className="px-4 py-3">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                  className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                                    gate.gateStatus === 'eligible'
                                      ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                                      : gate.gateStatus === 'approved_awaiting_maturity'
                                        ? 'bg-sky-500/15 text-sky-300 border border-sky-400/30'
                                        : gate.gateStatus === 'matured_awaiting_admin_approval'
                                          ? 'bg-amber-400/15 text-amber-300 border border-amber-400/30'
                                          : 'bg-slate-700/60 text-slate-300 border border-slate-600/50'
                                  }`}
                                >
                                  {gate.gateStatus === 'eligible'
                                    ? 'Eligible · Unlocked'
                                    : gate.gateStatus === 'approved_awaiting_maturity'
                                      ? 'Approved · Awaiting Maturity'
                                      : gate.gateStatus === 'matured_awaiting_admin_approval'
                                        ? 'Matured · Awaiting Approval'
                                        : 'Not Approved · Not Matured'}
                                </span>
                              </div>
                              <div className="mt-1 text-[10px] text-slate-400">
                                {gate.maturedInvestments.length} matured · {gate.activeUnmaturedInvestments.length} active · Admin:{' '}
                                <span className={u.withdrawalAccessApproved ? 'text-emerald-300 font-semibold' : 'text-slate-300'}>
                                  {u.withdrawalAccessApproved ? 'Approved' : 'Not Approved'}
                                </span>
                                {gate.nextMaturityAt ? ` · Next maturity ${formatDateTime(gate.nextMaturityAt)}` : ''}
                              </div>
                              {u.withdrawalAccessUpdatedAt && (
                                <div className="mt-0.5 text-[10px] text-slate-500">
                                  {u.withdrawalAccessApproved ? 'Approved' : 'Updated'} {formatDateTime(u.withdrawalAccessUpdatedAt)}
                                  {approverLabel ? ` by ${approverLabel}` : ''}
                                </div>
                              )}
                              <div className="mt-0.5 text-[10px] text-slate-400 max-w-xs leading-snug">
                                {gate.eligibilityReason}
                              </div>
                            </td>
                            <td className="px-4 py-3 font-bold text-emerald-300">{formatCurrency(centsToDollars(u.availableCents))}</td>
                            <td className="px-4 py-3 text-white">{formatCurrency(centsToDollars(u.totalDepositedCents))}</td>
                            <td className="px-4 py-3 text-slate-300">{formatCurrency(centsToDollars(u.totalWithdrawnCents))}</td>
                            <td className="px-4 py-3 text-right">
                              <div className="inline-flex flex-wrap justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setSelectedCustomer(u)}
                                  className="rounded-lg border border-[#24385E] px-2.5 py-1.5 text-[11px] text-slate-200 hover:bg-white/5"
                                >
                                  Profile & History
                                </button>
                                {isSuperAdmin && (
                                  <>
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={async () => {
                                        if (!firebaseUser) return;
                                        setBusy(true);
                                        setErrMsg('');
                                        try {
                                          const nextApproved = !u.withdrawalAccessApproved;
                                          const result = await superAdminSetCustomerWithdrawalAccess({
                                            adminUid: firebaseUser.uid,
                                            userId: u.uid,
                                            approved: nextApproved,
                                          });
                                          setOkMsg(
                                            nextApproved
                                              ? result.eligibilityStatus === 'eligible'
                                                ? `Withdrawal access approved and unlocked for ${u.email}.`
                                                : `Withdrawal access approved for ${u.email}. Customer will see "Withdrawal Access Approved — Awaiting Investment Maturity" until maturity.`
                                              : `Withdrawal approval revoked for ${u.email}.`
                                          );
                                          await loadAll();
                                        } catch (err) {
                                          setErrMsg(
                                            err instanceof Error
                                              ? err.message
                                              : 'Unable to update customer withdrawal access.'
                                          );
                                        } finally {
                                          setBusy(false);
                                        }
                                      }}
                                      className={`rounded-lg px-2.5 py-1.5 text-[11px] font-bold disabled:opacity-50 ${
                                        u.withdrawalAccessApproved
                                          ? 'bg-amber-500/20 text-amber-200 hover:bg-amber-500/30 border border-amber-400/30'
                                          : 'bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30 border border-emerald-400/30'
                                      }`}
                                    >
                                      {u.withdrawalAccessApproved ? 'Revoke Approval' : 'Approve Withdrawal'}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setNewInvForm({ ...newInvForm, userId: u.uid })}
                                      className="rounded-lg border border-amber-400/40 px-2.5 py-1.5 text-[11px] text-amber-300 hover:bg-amber-400/10"
                                    >
                                      + Investment
                                    </button>
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={async () => {
                                        await superAdminSetUserStatus(u.uid, u.status === 'active' ? 'suspended' : 'active');
                                        setOkMsg(`Customer ${u.email} is now ${u.status === 'active' ? 'suspended' : 'active'}.`);
                                        await loadAll();
                                      }}
                                      className={`rounded-lg px-2.5 py-1.5 text-[11px] font-bold ${
                                        u.status === 'active'
                                          ? 'bg-rose-500/20 text-rose-200 hover:bg-rose-500/30'
                                          : 'bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30'
                                      }`}
                                    >
                                      {u.status === 'active' ? 'Suspend' : 'Reactivate'}
                                    </button>
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {isSuperAdmin && newInvForm.userId && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setBusy(true);
                    try {
                      await superAdminCreateInvestmentForCustomer({
                        adminUid: firebaseUser.uid,
                        userId: newInvForm.userId,
                        planCode: newInvForm.planCode,
                        principalUsd: Number(newInvForm.principalUsd),
                        durationDays: Number(newInvForm.durationDays),
                        initialProfitUsd: Number(newInvForm.initialProfitUsd || 0),
                        note: newInvForm.note,
                      });
                      setOkMsg('Recorded customer investment position in Firestore.');
                      setNewInvForm({ ...newInvForm, userId: '' });
                      await loadAll();
                    } catch (err) {
                      setErrMsg(err instanceof Error ? err.message : 'Unable to create investment.');
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="rounded-2xl border border-amber-400/40 bg-[#0B152C] p-5 space-y-3 text-xs"
                >
                  <div className="flex justify-between items-center">
                    <h3 className="font-bold text-white text-sm">Record Investment Position for Customer ({newInvForm.userId})</h3>
                    <button type="button" onClick={() => setNewInvForm({ ...newInvForm, userId: '' })}><X className="h-4 w-4" /></button>
                  </div>
                  <div className="grid sm:grid-cols-4 gap-3">
                    <select value={newInvForm.planCode} onChange={(e) => setNewInvForm({ ...newInvForm, planCode: e.target.value })} className="rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white">
                      {plans.map((p) => (
                        <option key={p.code} value={p.code}>{p.code} — {p.name}</option>
                      ))}
                    </select>
                    <input type="number" required value={newInvForm.principalUsd} onChange={(e) => setNewInvForm({ ...newInvForm, principalUsd: e.target.value })} placeholder="Principal USD" className="rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white" />
                    <input type="number" required value={newInvForm.durationDays} onChange={(e) => setNewInvForm({ ...newInvForm, durationDays: e.target.value })} placeholder="Duration Days" className="rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white" />
                    <input type="number" value={newInvForm.initialProfitUsd} onChange={(e) => setNewInvForm({ ...newInvForm, initialProfitUsd: e.target.value })} placeholder="Initial Profit USD" className="rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white" />
                  </div>
                  <input value={newInvForm.note} onChange={(e) => setNewInvForm({ ...newInvForm, note: e.target.value })} placeholder="Admin execution note..." className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white" />
                  <button type="submit" disabled={busy} className="rounded-lg bg-amber-400 px-4 py-2 font-bold text-[#060D1F]">Create Investment Record</button>
                </form>
              )}
            </div>
          )}

          {/* TAB: PLANS, PRESETS & STRATEGIES */}
          {tab === 'plans' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-white">Investment Plans (Tesla NASDAQ: TSLA, SpaceX NASDAQ: SPCX &amp; 8 Strategies)</h2>
                  <p className="text-xs text-slate-400">
                    Manage plan descriptions, limits, cycle durations, and management fees synced live to Homepage & Customer Dashboard.
                  </p>
                </div>
                {isSuperAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      setModalError('');
                      setIsCreatingPlan(true);
                      setEditingPlan({
                        id: 0,
                        code: '',
                        name: '',
                        subtitle: '',
                        category_group: 'strategy',
                        sort_order: plans.length + 1,
                        description: '',
                        objective: '',
                        explanation: '',
                        min_amount: 500,
                        max_amount: 500000,
                        duration_days: 90,
                        duration_label: '90 Days',
                        fee_percent: 1.5,
                        risk_level: 'High',
                        risk_disclosure: 'All investments carry market and liquidity risk.',
                        terms_summary: 'Subject to verified deposit settlement and maturity rules.',
                        is_active: 1,
                      });
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-amber-400 px-3.5 py-2 text-xs font-bold text-[#060D1F] hover:bg-amber-300 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add New Plan
                  </button>
                )}
              </div>
              <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
                {plans.map((p) => {
                  const delKey = `plan:${p.code}`;
                  return (
                    <div key={p.code} className="rounded-2xl border border-[#1E3158] bg-[#0B152C] p-5 space-y-2 text-xs">
                      <div className="flex justify-between items-center">
                        <span className="font-mono font-bold text-amber-300">{p.code}</span>
                        <span className={p.is_active === 1 ? 'text-emerald-300' : 'text-slate-500'}>
                          {p.is_active === 1 ? 'Active' : 'Paused'}
                        </span>
                      </div>
                      <div className="text-sm font-bold text-white">{p.name}</div>
                      <div className="text-slate-400 line-clamp-2">{p.description}</div>
                      <div className="text-[11px] text-slate-300 pt-1">
                        Limits: {formatCurrency(p.min_amount)} – {formatCurrency(p.max_amount)} · {p.duration_label} · {p.fee_percent}% fee
                      </div>
                      {isSuperAdmin && (
                        <div className="flex flex-wrap items-center gap-2 pt-2">
                          <button
                            type="button"
                            onClick={() => {
                              setModalError('');
                              setIsCreatingPlan(false);
                              setEditingPlan({ ...p });
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#24385E] px-3 py-1.5 text-slate-200 hover:bg-white/5 cursor-pointer"
                          >
                            <Pencil className="h-3 w-3" /> Edit Plan
                          </button>
                          {confirmDeleteKey === delKey ? (
                            <>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={async () => {
                                  setBusy(true);
                                  setErrMsg('');
                                  setOkMsg('');
                                  try {
                                    await superAdminDeleteInvestmentPlan(p.code);
                                    setConfirmDeleteKey(null);
                                    setOkMsg(`Deleted investment plan ${p.code}.`);
                                    await loadAll();
                                    onRefreshPublic();
                                  } catch (err) {
                                    setErrMsg(err instanceof Error ? err.message : 'Unable to delete plan.');
                                  } finally {
                                    setBusy(false);
                                  }
                                }}
                                className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1.5 font-bold text-white hover:bg-rose-500 cursor-pointer"
                              >
                                Confirm Delete
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteKey(null)}
                                className="rounded-lg border border-[#24385E] px-2.5 py-1.5 text-slate-300 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => setConfirmDeleteKey(delKey)}
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-500/35 px-2.5 py-1.5 text-rose-300 hover:bg-rose-500/10 cursor-pointer"
                            >
                              <Trash2 className="h-3 w-3" /> Delete
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Combined Allocation Presets */}
              <div className="rounded-2xl border border-[#1E3158] bg-[#0B152C] p-5 space-y-3">
                <h3 className="text-sm font-bold text-white">Combined Allocation Presets (NASDAQ: TSLA + NASDAQ: SPCX)</h3>
                <div className="grid md:grid-cols-2 gap-3 text-xs">
                  {presets.map((pr) => {
                    const delKey = `preset:${pr.code}`;
                    return (
                      <div key={pr.code} className="rounded-xl border border-[#1E3158] bg-[#060D1F] p-4 flex justify-between items-start gap-3">
                        <div>
                          <div className="font-bold text-white">{pr.name} ({pr.code})</div>
                          <div className="text-amber-300 mt-0.5">
                            TSLA {(pr.tesla_bps / 100).toFixed(0)}% / SPCX {(pr.spacex_bps / 100).toFixed(0)}%
                          </div>
                          <div className="text-slate-400 mt-1">{pr.description}</div>
                        </div>
                        {isSuperAdmin && (
                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setModalError('');
                                setEditingPreset({ ...pr });
                              }}
                              className="rounded-lg border border-[#24385E] px-2.5 py-1 text-slate-200 hover:bg-white/5 cursor-pointer"
                            >
                              Edit
                            </button>
                            {confirmDeleteKey === delKey ? (
                              <>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={async () => {
                                    setBusy(true);
                                    setErrMsg('');
                                    setOkMsg('');
                                    try {
                                      await superAdminDeleteCombinedPreset(pr.code);
                                      setConfirmDeleteKey(null);
                                      setOkMsg(`Deleted combined preset ${pr.code}.`);
                                      await loadAll();
                                      onRefreshPublic();
                                    } catch (err) {
                                      setErrMsg(err instanceof Error ? err.message : 'Unable to delete preset.');
                                    } finally {
                                      setBusy(false);
                                    }
                                  }}
                                  className="rounded-lg bg-rose-600 px-2.5 py-1 font-bold text-white cursor-pointer"
                                >
                                  Confirm
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteKey(null)}
                                  className="rounded-lg border border-[#24385E] px-2 py-1 text-slate-300 cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => setConfirmDeleteKey(delKey)}
                                className="inline-flex items-center gap-1 rounded-lg border border-rose-500/35 px-2 py-1 text-rose-300 hover:bg-rose-500/10 cursor-pointer"
                              >
                                <Trash2 className="h-3 w-3" /> Delete
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Strategy Profiles */}
              <div className="rounded-2xl border border-[#1E3158] bg-[#0B152C] p-5 space-y-3">
                <h3 className="text-sm font-bold text-white">8 Strategy Execution Profiles</h3>
                <div className="grid md:grid-cols-2 gap-3 text-xs">
                  {strategies.map((st) => {
                    const delKey = `strategy:${st.plan_code}`;
                    return (
                      <div key={st.plan_code} className="rounded-xl border border-[#1E3158] bg-[#060D1F] p-4 flex justify-between items-start gap-3">
                        <div>
                          <div className="font-bold text-white">{st.plan_code} · #{st.strategy_number} {st.strategy_type}</div>
                          <div className="text-slate-400 mt-0.5">{st.objective_summary}</div>
                          <div className="text-[11px] text-amber-300 mt-1">Cadence: {st.rebalance_cadence}</div>
                        </div>
                        {isSuperAdmin && (
                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setModalError('');
                                setEditingStrategy({ ...st });
                              }}
                              className="rounded-lg border border-[#24385E] px-2.5 py-1 text-slate-200 hover:bg-white/5 cursor-pointer"
                            >
                              Edit
                            </button>
                            {confirmDeleteKey === delKey ? (
                              <>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={async () => {
                                    setBusy(true);
                                    setErrMsg('');
                                    setOkMsg('');
                                    try {
                                      await superAdminDeleteStrategyProfile(st.plan_code);
                                      setConfirmDeleteKey(null);
                                      setOkMsg(`Deleted strategy profile ${st.plan_code}.`);
                                      await loadAll();
                                      onRefreshPublic();
                                    } catch (err) {
                                      setErrMsg(err instanceof Error ? err.message : 'Unable to delete strategy.');
                                    } finally {
                                      setBusy(false);
                                    }
                                  }}
                                  className="rounded-lg bg-rose-600 px-2.5 py-1 font-bold text-white cursor-pointer"
                                >
                                  Confirm
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteKey(null)}
                                  className="rounded-lg border border-[#24385E] px-2 py-1 text-slate-300 cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => setConfirmDeleteKey(delKey)}
                                className="inline-flex items-center gap-1 rounded-lg border border-rose-500/35 px-2 py-1 text-rose-300 hover:bg-rose-500/10 cursor-pointer"
                              >
                                <Trash2 className="h-3 w-3" /> Delete
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* TAB: TRUST PREMIUM */}
          {tab === 'trust_premium' && (
            <AdminTrustPremiumPanel adminUid={firebaseUser.uid} isSuperAdmin={isSuperAdmin} />
          )}

          {/* TAB: NOTIFICATIONS MANAGEMENT CENTRE */}
          {tab === 'notifications' && (
            <AdminNotificationCentre
              adminEmail={firebaseUser.email || firebaseUser.uid}
              isSuperAdmin={isSuperAdmin}
              customers={(snapshot?.users || []).map((u) => ({
                uid: u.uid,
                fullName: u.fullName,
                email: u.email,
                preferredLanguage: u.preferredLanguage,
              }))}
            />
          )}

          {/* TAB: MEDIA & BRANDING MANAGER */}
          {tab === 'media_branding' && (
            <AdminMediaBrandingManager
              adminUid={firebaseUser.uid}
              isSuperAdmin={isSuperAdmin}
              onRefreshPlatform={onRefreshPublic}
              onJumpToPublicSite={onBackHome}
            />
          )}

          {/* TAB: MARKET INTELLIGENCE CENTRE CONTROLS */}
          {tab === 'market_centre' && (
            <AdminMarketIntelligenceManager
              adminActor={firebaseUser.email || firebaseUser.uid}
            />
          )}

          {/* TAB: LANGUAGES & TRANSLATION CONTROL CENTER */}
          {tab === 'languages' && (
            <AdminTranslationManager
              adminUid={firebaseUser.uid}
              isSuperAdmin={isSuperAdmin}
              tickets={snapshot?.tickets || []}
            />
          )}

          {/* TAB: CMS, SITE EDITOR & AI */}
          {tab === 'cms' && snapshot && (
            <div className="space-y-5">
              <div className="flex flex-wrap gap-2 border-b border-[#1E3158] pb-3">
                <button
                  type="button"
                  onClick={() => setCmsSubTab('site_editor')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold ${
                    cmsSubTab === 'site_editor' ? 'bg-amber-400 text-[#060D1F]' : 'border border-[#24385E] bg-[#0B152C] text-slate-300'
                  }`}
                >
                  <Globe2 className="h-3.5 w-3.5" /> Global Site Editor CMS
                </button>
                <button
                  type="button"
                  onClick={() => setTab('media_branding')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-500/10 px-4 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500/20"
                >
                  <ImageIcon className="h-3.5 w-3.5" /> Media &amp; Branding Manager
                </button>
                <button
                  type="button"
                  onClick={() => setCmsSubTab('ai_command')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold ${
                    cmsSubTab === 'ai_command' ? 'bg-amber-400 text-[#060D1F]' : 'border border-[#24385E] bg-[#0B152C] text-slate-300'
                  }`}
                >
                  <Bot className="h-3.5 w-3.5" /> Admin Copilot Governance
                </button>
                <button
                  type="button"
                  onClick={() => setCmsSubTab('research_registry')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold ${
                    cmsSubTab === 'research_registry' ? 'bg-amber-400 text-[#060D1F]' : 'border border-[#24385E] bg-[#0B152C] text-slate-300'
                  }`}
                >
                  <Sparkles className="h-3.5 w-3.5" /> Tesla (TSLA) &amp; SpaceX (SPCX) Registry
                </button>
              </div>

              {cmsSubTab === 'site_editor' && (
                <SiteEditorPanel
                  adminUid={firebaseUser.uid}
                  isSuperAdmin={isSuperAdmin}
                  siteContent={snapshot.siteContent}
                  siteFeatures={snapshot.siteFeatures}
                  siteRevisions={snapshot.siteRevisions}
                  siteMedia={snapshot.siteMedia}
                  plans={plans}
                  strategyProfiles={strategies}
                  onEnableVisualEditing={onToggleVisualEditor}
                  onRefresh={loadAll}
                  onRefreshPublic={onRefreshPublic}
                />
              )}

              {cmsSubTab === 'ai_command' && (
                <AdminAICommandCentre
                  adminUid={firebaseUser.uid}
                  isSuperAdmin={isSuperAdmin}
                  assistants={snapshot.aiAssistants}
                  versions={snapshot.aiVersions}
                  auditLogs={snapshot.aiAuditLogs}
                  onRefresh={loadAll}
                />
              )}

              {cmsSubTab === 'research_registry' && (
                <div className="space-y-6 text-xs">
                  <div className="rounded-2xl border border-emerald-400/30 bg-emerald-500/10 p-4 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="font-bold text-white">Verified Corporate Status Policy</div>
                      <div className="text-slate-300 mt-0.5">
                        Tesla, Inc. trades publicly on <span className="font-mono text-emerald-300">NASDAQ: TSLA</span> (CIK 0001318605). SpaceX became publicly traded on June 12, 2026 on <span className="font-mono text-amber-300">NASDAQ: SPCX (Nasdaq-100)</span>, offering Class A shares while Elon Musk retains roughly 82% of voting power via super-voting Class B shares (SEC CIK 0001181412), with 2026 updates covering its acquisition of xAI, upcoming lockup share releases, and reported merger discussions involving Tesla.
                      </div>
                    </div>
                  </div>

                  {/* SpaceX Class A-E Valuation Form */}
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      setBusy(true);
                      try {
                        const id = generateSafeFirestoreId('spxv');
                        await setDoc(doc(db, 'spacexValuations', id), {
                          id,
                          companyId: 'spacex',
                          classificationCode: newValuation.classificationCode,
                          classificationLabel: `Classification ${newValuation.classificationCode}`,
                          title: newValuation.title.trim(),
                          valuationDisplay: newValuation.valuationDisplay.trim(),
                          sharePriceDisplay: newValuation.sharePriceDisplay.trim() || 'NASDAQ: SPCX',
                          valuationDate: newValuation.valuationDate,
                          roundName: newValuation.roundName.trim(),
                          notes: newValuation.notes.trim(),
                          sourceName: newValuation.sourceName.trim(),
                          sourceUrl: newValuation.sourceUrl.trim(),
                          verificationStatus: 'reported',
                          publicationStatus: 'published',
                          isManualOverride: true,
                        });
                        setOkMsg('SpaceX (NASDAQ: SPCX) valuation milestone published to Firestore.');
                        setNewValuation({ ...newValuation, title: '', valuationDisplay: '', roundName: '', notes: '' });
                        await loadAll();
                      } catch (err) {
                        setErrMsg(err instanceof Error ? err.message : 'Unable to save SpaceX valuation.');
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="rounded-2xl border border-[#1E3158] bg-[#0B152C] p-5 space-y-3"
                  >
                    <h3 className="text-sm font-bold text-white">Add SpaceX (NASDAQ: SPCX) Valuation &amp; IPO Milestone (Classifications A–E)</h3>
                    <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      <select value={newValuation.classificationCode} onChange={(e) => setNewValuation({ ...newValuation, classificationCode: e.target.value as SpaceXClassificationCode })} className="rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white">
                        {(['A', 'B', 'C', 'D', 'E'] as const).map((c) => <option key={c} value={c}>Classification {c}</option>)}
                      </select>
                      <input required value={newValuation.title} onChange={(e) => setNewValuation({ ...newValuation, title: e.target.value })} placeholder="Milestone Title" className="rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white" />
                      <input required value={newValuation.valuationDisplay} onChange={(e) => setNewValuation({ ...newValuation, valuationDisplay: e.target.value })} placeholder="Implied Valuation (e.g. $350B)" className="rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white" />
                      <input required value={newValuation.roundName} onChange={(e) => setNewValuation({ ...newValuation, roundName: e.target.value })} placeholder="Tender / Financing Round" className="rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white" />
                    </div>
                    <div className="grid sm:grid-cols-3 gap-3">
                      <input value={newValuation.sharePriceDisplay} onChange={(e) => setNewValuation({ ...newValuation, sharePriceDisplay: e.target.value })} placeholder="Secondary / Tender Price Display" className="rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white" />
                      <input required value={newValuation.sourceName} onChange={(e) => setNewValuation({ ...newValuation, sourceName: e.target.value })} placeholder="Source Name" className="rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white" />
                      <input required value={newValuation.sourceUrl} onChange={(e) => setNewValuation({ ...newValuation, sourceUrl: e.target.value })} placeholder="Source URL" className="rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white" />
                    </div>
                    <textarea required rows={2} value={newValuation.notes} onChange={(e) => setNewValuation({ ...newValuation, notes: e.target.value })} placeholder="Disclosure notes..." className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white" />
                    <button type="submit" disabled={busy} className="rounded-lg bg-amber-400 px-4 py-2 font-bold text-[#060D1F] cursor-pointer">Publish SpaceX Valuation</button>
                    {valuationsCms.length > 0 && (
                      <div className="pt-2 space-y-1.5">
                        {valuationsCms.map((v) => {
                          const delKey = `val:${v.id}`;
                          return (
                            <div key={v.id} className="rounded-lg border border-[#1E3158] bg-[#060D1F] px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <span className="text-white font-semibold">Class {v.classificationCode}: {v.title} ({v.valuationDisplay})</span>
                                <span className="text-slate-400 ml-2">{v.valuationDate}</span>
                              </div>
                              <div className="flex items-center gap-1.5">
                                {confirmDeleteKey === delKey ? (
                                  <>
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={async () => {
                                        setBusy(true);
                                        setErrMsg('');
                                        setOkMsg('');
                                        try {
                                          await superAdminDeleteResearchRecord('spacexValuations', v.id);
                                          setConfirmDeleteKey(null);
                                          setOkMsg(`Deleted valuation milestone "${v.title}".`);
                                          await loadAll();
                                          onRefreshPublic();
                                        } catch (err) {
                                          setErrMsg(err instanceof Error ? err.message : 'Unable to delete valuation.');
                                        } finally {
                                          setBusy(false);
                                        }
                                      }}
                                      className="rounded bg-rose-600 px-2 py-1 text-[11px] font-bold text-white cursor-pointer"
                                    >
                                      Confirm Delete
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteKey(null)}
                                      className="rounded border border-[#24385E] px-2 py-1 text-[11px] text-slate-300 cursor-pointer"
                                    >
                                      Cancel
                                    </button>
                                  </>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => setConfirmDeleteKey(delKey)}
                                    className="inline-flex items-center gap-1 rounded border border-rose-500/35 px-2 py-1 text-[11px] text-rose-300 hover:bg-rose-500/10 cursor-pointer"
                                  >
                                    <Trash2 className="h-3 w-3" /> Delete
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </form>

                  {/* Research Reports + Major Investors */}
                  <div className="grid lg:grid-cols-2 gap-5">
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        setBusy(true);
                        setErrMsg('');
                        setOkMsg('');
                        try {
                          const id = generateSafeFirestoreId('rep');
                          await setDoc(doc(db, 'researchReports', id), {
                            id,
                            companyId: newReport.companyId,
                            title: newReport.title.trim().slice(0, 240),
                            reportType: newReport.reportType.trim().slice(0, 100),
                            publicationDate: newReport.publicationDate,
                            summary: newReport.summary.trim().slice(0, 2000),
                            sourceName: newReport.sourceName.trim().slice(0, 160),
                            sourceUrl: newReport.sourceUrl.trim().slice(0, 500),
                            verificationStatus: 'verified',
                            publicationStatus: 'published',
                            isManualOverride: true,
                          });
                          setOkMsg('Research report published to Firestore.');
                          setNewReport({ ...newReport, title: '', summary: '' });
                          await loadAll();
                          onRefreshPublic();
                        } catch (err) {
                          setErrMsg(err instanceof Error ? err.message : 'Unable to save report.');
                        } finally {
                          setBusy(false);
                        }
                      }}
                      className="rounded-2xl border border-[#1E3158] bg-[#0B152C] p-5 space-y-3"
                    >
                      <h3 className="text-sm font-bold text-white">Publish Research Report ({reportsCms.length} in Firestore)</h3>
                      <div className="grid grid-cols-2 gap-2">
                        <select value={newReport.companyId} onChange={(e) => setNewReport({ ...newReport, companyId: e.target.value as 'tesla' | 'spacex' })} className="rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white">
                          <option value="tesla">Tesla (NASDAQ: TSLA)</option>
                          <option value="spacex">SpaceX (NASDAQ: SPCX)</option>
                        </select>
                        <input type="date" value={newReport.publicationDate} onChange={(e) => setNewReport({ ...newReport, publicationDate: e.target.value })} className="rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white" />
                      </div>
                      <input required value={newReport.title} onChange={(e) => setNewReport({ ...newReport, title: e.target.value })} placeholder="Report Title" className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white" />
                      <textarea required rows={2} value={newReport.summary} onChange={(e) => setNewReport({ ...newReport, summary: e.target.value })} placeholder="Executive summary..." className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white" />
                      <button type="submit" disabled={busy} className="rounded-lg bg-amber-400 px-4 py-2 font-bold text-[#060D1F] cursor-pointer">Publish Report</button>
                      {reportsCms.length > 0 && (
                        <div className="pt-2 space-y-1.5 max-h-56 overflow-y-auto">
                          {reportsCms.map((r) => {
                            const delKey = `rep:${r.id}`;
                            return (
                              <div key={r.id} className="rounded-lg border border-[#1E3158] bg-[#060D1F] px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="text-white font-semibold truncate">{r.title}</div>
                                  <div className="text-[10px] text-slate-400 uppercase">{r.companyId} · {r.publicationDate}</div>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  {confirmDeleteKey === delKey ? (
                                    <>
                                      <button
                                        type="button"
                                        disabled={busy}
                                        onClick={async () => {
                                          setBusy(true);
                                          setErrMsg('');
                                          setOkMsg('');
                                          try {
                                            await superAdminDeleteResearchRecord('researchReports', r.id);
                                            setConfirmDeleteKey(null);
                                            setOkMsg(`Deleted research report "${r.title}".`);
                                            await loadAll();
                                            onRefreshPublic();
                                          } catch (err) {
                                            setErrMsg(err instanceof Error ? err.message : 'Unable to delete report.');
                                          } finally {
                                            setBusy(false);
                                          }
                                        }}
                                        className="rounded bg-rose-600 px-2 py-1 text-[11px] font-bold text-white cursor-pointer"
                                      >
                                        Confirm
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteKey(null)}
                                        className="rounded border border-[#24385E] px-2 py-1 text-[11px] text-slate-300 cursor-pointer"
                                      >
                                        Cancel
                                      </button>
                                    </>
                                  ) : (
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={() => setConfirmDeleteKey(delKey)}
                                      className="inline-flex items-center gap-1 rounded border border-rose-500/35 px-2 py-1 text-[11px] text-rose-300 hover:bg-rose-500/10 cursor-pointer"
                                    >
                                      <Trash2 className="h-3 w-3" /> Delete
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </form>

                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        setBusy(true);
                        setErrMsg('');
                        setOkMsg('');
                        try {
                          const id = generateSafeFirestoreId('invst');
                          await setDoc(doc(db, 'majorInvestors', id), {
                            id,
                            companyId: newInvestor.companyId,
                            investorName: newInvestor.investorName.trim().slice(0, 180),
                            investorType: newInvestor.investorType.trim().slice(0, 100),
                            ownershipPercent: newInvestor.ownershipPercent.trim().slice(0, 60),
                            shareholdingOrValue: newInvestor.shareholdingOrValue.trim().slice(0, 160),
                            reportingDate: newInvestor.reportingDate,
                            sourceName: newInvestor.sourceName.trim().slice(0, 160),
                            sourceUrl: newInvestor.sourceUrl.trim().slice(0, 500),
                            verificationStatus: 'reported',
                            publicationStatus: 'published',
                            sortOrder: investorsCms.length + 1,
                          });
                          setOkMsg('Investor registry entry saved.');
                          setNewInvestor({ ...newInvestor, investorName: '', ownershipPercent: '', shareholdingOrValue: '' });
                          await loadAll();
                          onRefreshPublic();
                        } catch (err) {
                          setErrMsg(err instanceof Error ? err.message : 'Unable to save investor.');
                        } finally {
                          setBusy(false);
                        }
                      }}
                      className="rounded-2xl border border-[#1E3158] bg-[#0B152C] p-5 space-y-3"
                    >
                      <h3 className="text-sm font-bold text-white">Add Verified Shareholder / Investor ({investorsCms.length} in Firestore)</h3>
                      <div className="grid grid-cols-2 gap-2">
                        <select value={newInvestor.companyId} onChange={(e) => setNewInvestor({ ...newInvestor, companyId: e.target.value as 'tesla' | 'spacex' })} className="rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white">
                          <option value="tesla">Tesla (NASDAQ: TSLA)</option>
                          <option value="spacex">SpaceX (NASDAQ: SPCX)</option>
                        </select>
                        <input required value={newInvestor.investorName} onChange={(e) => setNewInvestor({ ...newInvestor, investorName: e.target.value })} placeholder="Institution / Beneficial Owner" className="rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white" />
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <input required value={newInvestor.ownershipPercent} onChange={(e) => setNewInvestor({ ...newInvestor, ownershipPercent: e.target.value })} placeholder="Ownership % (e.g. 7.1%)" className="rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white" />
                        <input required value={newInvestor.shareholdingOrValue} onChange={(e) => setNewInvestor({ ...newInvestor, shareholdingOrValue: e.target.value })} placeholder="Shares / Reported Filing Note" className="rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white" />
                      </div>
                      <button type="submit" disabled={busy} className="rounded-lg bg-amber-400 px-4 py-2 font-bold text-[#060D1F] cursor-pointer">Save Investor Entry</button>
                      {investorsCms.length > 0 && (
                        <div className="pt-2 space-y-1.5 max-h-56 overflow-y-auto">
                          {investorsCms.map((inv) => {
                            const delKey = `invst:${inv.id}`;
                            return (
                              <div key={inv.id} className="rounded-lg border border-[#1E3158] bg-[#060D1F] px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="text-white font-semibold truncate">{inv.investorName} ({inv.ownershipPercent})</div>
                                  <div className="text-[10px] text-slate-400 uppercase">{inv.companyId} · {inv.shareholdingOrValue}</div>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  {confirmDeleteKey === delKey ? (
                                    <>
                                      <button
                                        type="button"
                                        disabled={busy}
                                        onClick={async () => {
                                          setBusy(true);
                                          setErrMsg('');
                                          setOkMsg('');
                                          try {
                                            await superAdminDeleteResearchRecord('majorInvestors', inv.id);
                                            setConfirmDeleteKey(null);
                                            setOkMsg(`Deleted investor entry "${inv.investorName}".`);
                                            await loadAll();
                                            onRefreshPublic();
                                          } catch (err) {
                                            setErrMsg(err instanceof Error ? err.message : 'Unable to delete investor.');
                                          } finally {
                                            setBusy(false);
                                          }
                                        }}
                                        className="rounded bg-rose-600 px-2 py-1 text-[11px] font-bold text-white cursor-pointer"
                                      >
                                        Confirm
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteKey(null)}
                                        className="rounded border border-[#24385E] px-2 py-1 text-[11px] text-slate-300 cursor-pointer"
                                      >
                                        Cancel
                                      </button>
                                    </>
                                  ) : (
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={() => setConfirmDeleteKey(delKey)}
                                      className="inline-flex items-center gap-1 rounded border border-rose-500/35 px-2 py-1 text-[11px] text-rose-300 hover:bg-rose-500/10 cursor-pointer"
                                    >
                                      <Trash2 className="h-3 w-3" /> Delete
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </form>
                  </div>

                  {/* Live SEC EDGAR feed read-only display */}
                  {intelligence?.teslaSecFilings && (
                    <div className="rounded-2xl border border-[#1E3158] bg-[#0B152C] p-5 space-y-2">
                      <h3 className="text-sm font-bold text-white">Live SEC EDGAR Filings — {intelligence.teslaSecFilings.entityName} (CIK {intelligence.teslaSecFilings.cik})</h3>
                      <div className="grid md:grid-cols-2 gap-2">
                        {intelligence.teslaSecFilings.filings.slice(0, 6).map((f) => (
                          <div key={f.accessionNumber} className="rounded-lg border border-[#1E3158] bg-[#060D1F] p-3 flex justify-between items-center">
                            <div>
                              <div className="font-semibold text-white">{f.form} · {f.filingDate}</div>
                              <div className="text-slate-400 truncate max-w-xs">{f.description}</div>
                            </div>
                            <span className="text-[11px] text-emerald-300 inline-flex items-center gap-1">
                              <ExternalLink className="h-3 w-3" /> SEC EDGAR
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* TAB: SETTINGS & SUPPORT */}
          {tab === 'settings' && snapshot && settingsDraft && (
            <div className="space-y-6 text-xs">
              <div className="grid lg:grid-cols-3 gap-6">
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!requireSuper()) return;
                    setBusy(true);
                    setErrMsg('');
                    setOkMsg('');
                    try {
                      await superAdminUpdatePlatformSettings(settingsDraft);
                      setOkMsg('Platform settings saved and published to Firestore.');
                      await loadAll();
                      onRefreshPublic();
                    } catch (err) {
                      setErrMsg(err instanceof Error ? err.message : 'Unable to save settings.');
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="lg:col-span-2 rounded-2xl border border-[#1E3158] bg-[#0B152C] p-6 space-y-4"
                >
                  <h3 className="text-base font-bold text-white">Platform Branding, Homepage Copy & Support Details</h3>
                  <div className="grid sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-slate-400 mb-1">Company Name</label>
                      <input value={settingsDraft.company_name} onChange={(e) => setSettingsDraft({ ...settingsDraft, company_name: e.target.value })} disabled={!isSuperAdmin} className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white" />
                    </div>
                    <div>
                      <label className="block text-slate-400 mb-1">Tagline</label>
                      <input value={settingsDraft.tagline} onChange={(e) => setSettingsDraft({ ...settingsDraft, tagline: e.target.value })} disabled={!isSuperAdmin} className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white" />
                    </div>
                    <div>
                      <label className="block text-slate-400 mb-1">Support Email</label>
                      <input value={settingsDraft.support_email} onChange={(e) => setSettingsDraft({ ...settingsDraft, support_email: e.target.value })} disabled={!isSuperAdmin} className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white" />
                    </div>
                    <div>
                      <label className="block text-slate-400 mb-1">Support Phone</label>
                      <input value={settingsDraft.support_phone} onChange={(e) => setSettingsDraft({ ...settingsDraft, support_phone: e.target.value })} disabled={!isSuperAdmin} className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white" />
                    </div>
                    <div>
                      <label className="block text-slate-400 mb-1">Support Hours</label>
                      <input value={settingsDraft.support_hours} onChange={(e) => setSettingsDraft({ ...settingsDraft, support_hours: e.target.value })} disabled={!isSuperAdmin} className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white" />
                    </div>
                    <div>
                      <label className="block text-slate-400 mb-1">Office Address</label>
                      <input value={settingsDraft.office_address} onChange={(e) => setSettingsDraft({ ...settingsDraft, office_address: e.target.value })} disabled={!isSuperAdmin} className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white" />
                    </div>
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Hero Title</label>
                    <input value={settingsDraft.hero_title} onChange={(e) => setSettingsDraft({ ...settingsDraft, hero_title: e.target.value })} disabled={!isSuperAdmin} className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white" />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Hero Subtitle</label>
                    <textarea rows={2} value={settingsDraft.hero_subtitle} onChange={(e) => setSettingsDraft({ ...settingsDraft, hero_subtitle: e.target.value })} disabled={!isSuperAdmin} className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white" />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">About Us Body</label>
                    <textarea rows={3} value={settingsDraft.about_body} onChange={(e) => setSettingsDraft({ ...settingsDraft, about_body: e.target.value })} disabled={!isSuperAdmin} className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white" />
                  </div>
                  {isSuperAdmin && (
                    <button type="submit" disabled={busy} className="rounded-lg bg-amber-400 px-5 py-2 font-bold text-[#060D1F] hover:bg-amber-300">
                      Save Platform Settings
                    </button>
                  )}
                </form>

                {/* Logo Upload + Broadcast Notification */}
                <div className="space-y-5">
                  <div className="rounded-2xl border border-[#1E3158] bg-[#0B152C] p-5 space-y-3">
                    <h4 className="text-sm font-bold text-white">Company Logo (Official Asset)</h4>
                    <div className="rounded-xl bg-[#060D1F] border border-[#1E3158] p-3 flex justify-center">
                      <OrbitInvestWordmark
                        slotKey="logo_main"
                        companyName={cms.getText('brand.company.name', 'ORBITINVEST')}
                        size="lg"
                      />
                    </div>
                    {isSuperAdmin && (
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="inline-flex items-center gap-2 rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 cursor-pointer hover:bg-white/5">
                          <Upload className="h-4 w-4 text-amber-400" />
                          Upload PNG / JPEG / WEBP Logo
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            className="hidden"
                            onChange={async (e) => {
                              const file = e.target.files?.[0];
                              if (!file) return;
                              setBusy(true);
                              setErrMsg('');
                              setOkMsg('');
                              try {
                                await superAdminUploadPlatformLogo({
                                  adminUid: firebaseUser.uid,
                                  file,
                                  currentSettings: settingsDraft,
                                });
                                setOkMsg('Company logo uploaded to Firestore publicLogos and activated.');
                                await loadAll();
                                onRefreshPublic();
                              } catch (err) {
                                setErrMsg(err instanceof Error ? err.message : 'Logo upload failed.');
                              } finally {
                                setBusy(false);
                              }
                            }}
                          />
                        </label>
                        {logoDataUrl && (
                          confirmDeleteKey === 'platform_logo' ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={async () => {
                                  setBusy(true);
                                  setErrMsg('');
                                  setOkMsg('');
                                  try {
                                    await superAdminDeletePlatformLogo(settingsDraft);
                                    setLogoDataUrl(null);
                                    setConfirmDeleteKey(null);
                                    setOkMsg('Company logo deleted from Firestore.');
                                    await loadAll();
                                    onRefreshPublic();
                                  } catch (err) {
                                    setErrMsg(err instanceof Error ? err.message : 'Unable to delete logo.');
                                  } finally {
                                    setBusy(false);
                                  }
                                }}
                                className="rounded-lg bg-rose-600 px-3 py-2 font-bold text-white cursor-pointer"
                              >
                                Confirm Delete
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteKey(null)}
                                className="rounded-lg border border-[#24385E] px-2.5 py-2 text-slate-300 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => setConfirmDeleteKey('platform_logo')}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/35 px-3 py-2 text-rose-300 hover:bg-rose-500/10 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" /> Delete Logo
                            </button>
                          )
                        )}
                      </div>
                    )}
                  </div>

                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!requireSuper()) return;
                      setBusy(true);
                      try {
                        await superAdminSendBroadcastNotification({
                          adminUid: firebaseUser.uid,
                          title: broadcastForm.title,
                          message: broadcastForm.message,
                          severity: broadcastForm.severity,
                          userId: broadcastForm.userId.trim() || null,
                        });
                        setOkMsg('Notification translated (for targeted customer language) and dispatched via Firestore.');
                        setBroadcastForm({ title: '', message: '', severity: 'info', userId: '' });
                      } catch (err) {
                        setErrMsg(err instanceof Error ? err.message : 'Unable to send notification.');
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="rounded-2xl border border-[#1E3158] bg-[#0B152C] p-5 space-y-3"
                  >
                    <h4 className="text-sm font-bold text-white flex items-center gap-2">
                      <Bell className="h-4 w-4 text-amber-400" /> Send Notification
                    </h4>
                    <input required value={broadcastForm.title} onChange={(e) => setBroadcastForm({ ...broadcastForm, title: e.target.value })} placeholder="Notification title" disabled={!isSuperAdmin} className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white" />
                    <textarea required rows={2} value={broadcastForm.message} onChange={(e) => setBroadcastForm({ ...broadcastForm, message: e.target.value })} placeholder="Message body..." disabled={!isSuperAdmin} className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white" />
                    <div className="grid grid-cols-2 gap-2">
                      <select value={broadcastForm.severity} onChange={(e) => setBroadcastForm({ ...broadcastForm, severity: e.target.value as 'info' | 'success' | 'warning' | 'error' })} disabled={!isSuperAdmin} className="rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white">
                        <option value="info">Info</option>
                        <option value="success">Success</option>
                        <option value="warning">Warning</option>
                        <option value="error">Error</option>
                      </select>
                      <input value={broadcastForm.userId} onChange={(e) => setBroadcastForm({ ...broadcastForm, userId: e.target.value })} placeholder="UID (blank = broadcast)" disabled={!isSuperAdmin} className="rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white" />
                    </div>
                    {isSuperAdmin && (
                      <button type="submit" disabled={busy} className="w-full rounded-lg bg-amber-400 py-2 font-bold text-[#060D1F]">Send Notification</button>
                    )}
                  </form>
                </div>
              </div>

              {/* Support Tickets Inbox (Ordinary Admin & Super Admin can resolve) */}
              <div className="rounded-2xl border border-[#1E3158] bg-[#0B152C] p-6 space-y-4">
                <h3 className="text-base font-bold text-white">Customer Support Ticket Inbox</h3>
                <div className="space-y-3">
                  {snapshot.tickets.length === 0 ? (
                    <div className="text-slate-400">No support tickets submitted yet.</div>
                  ) : (
                    snapshot.tickets.map((tkt) => (
                      <div key={tkt.docId} className="rounded-xl border border-[#1E3158] bg-[#060D1F] p-4 space-y-2.5">
                        <div className="flex flex-wrap justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold text-white">{tkt.subject}</span>
                            <span className="text-slate-400">from {tkt.name} ({tkt.email})</span>
                            {tkt.customerLanguage && (
                              <span className="rounded bg-amber-500/15 border border-amber-500/30 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                                Customer Language: {getLanguageDisplayLabel(tkt.customerLanguage)}
                              </span>
                            )}
                          </div>
                          <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${tkt.status === 'resolved' ? 'bg-emerald-500/15 text-emerald-300' : 'bg-amber-500/15 text-amber-300'}`}>
                            {tkt.status}
                          </span>
                        </div>
                        <div className="text-slate-300">{tkt.message}</div>
                        {tkt.adminReply && (
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 pt-1">
                            {tkt.adminReplyOriginal && tkt.adminReplyOriginal !== tkt.adminReply ? (
                              <>
                                <div data-no-translate="true" className="rounded-lg bg-[#0B152C] border border-[#1E3158] p-2.5 space-y-1">
                                  <div className="text-[10px] font-bold uppercase text-slate-400">
                                    Original Admin Reply
                                  </div>
                                  <div className="text-slate-200 whitespace-pre-wrap">
                                    {tkt.adminReplyOriginal}
                                  </div>
                                </div>
                                <div data-no-translate="true" className="rounded-lg bg-emerald-950/25 border border-emerald-500/35 p-2.5 space-y-1">
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-[10px] font-bold uppercase text-emerald-300">
                                      Delivered to Customer ({getLanguageDisplayLabel(tkt.adminReplyLanguage || tkt.customerLanguage || 'en')})
                                    </span>
                                    {tkt.financialIntegrityVerified !== false && (
                                      <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[9px] font-bold text-emerald-300">
                                        Figures Verified
                                      </span>
                                    )}
                                  </div>
                                  <div
                                    dir={getLanguageOption(tkt.adminReplyLanguage || tkt.customerLanguage || 'en').rtl ? 'rtl' : 'ltr'}
                                    className="text-emerald-100 whitespace-pre-wrap"
                                  >
                                    {tkt.adminReply}
                                  </div>
                                </div>
                              </>
                            ) : (
                              <div className="md:col-span-2 rounded-lg bg-[#0B152C] border border-[#1E3158] p-2.5 text-emerald-200">
                                Reply: {tkt.adminReply}
                              </div>
                            )}
                          </div>
                        )}
                        <div className="flex gap-2 pt-1">
                          <input
                            value={ticketReplyMap[tkt.docId] ?? tkt.adminReplyOriginal ?? tkt.adminReply ?? ''}
                            onChange={(e) => setTicketReplyMap({ ...ticketReplyMap, [tkt.docId]: e.target.value })}
                            placeholder="Write compliance/support response (auto-translated into customer's language)..."
                            className="flex-1 rounded-lg border border-[#24385E] bg-[#0B152C] px-3 py-1.5 text-white"
                          />
                          <button
                            type="button"
                            disabled={busy}
                            onClick={async () => {
                              setBusy(true);
                              setErrMsg('');
                              setOkMsg('');
                              try {
                                const res = await adminResolveSupportTicket({
                                  adminUid: firebaseUser.uid,
                                  ticketDocId: tkt.docId,
                                  status: 'resolved',
                                  adminReply: ticketReplyMap[tkt.docId] || 'Resolved by ORBITINVEST Support.',
                                });
                                setOkMsg(
                                  `Support ticket resolved & delivered in ${getLanguageDisplayLabel(res.targetLanguage)} (${res.translationStatus}).`
                                );
                                await loadAll();
                              } catch (err) {
                                setErrMsg(err instanceof Error ? err.message : 'Unable to resolve ticket.');
                              } finally {
                                setBusy(false);
                              }
                            }}
                            className="rounded-lg bg-emerald-500 px-3.5 py-1.5 font-bold text-[#060D1F] cursor-pointer"
                          >
                            Resolve &amp; Translate
                          </button>
                          {isSuperAdmin && (
                            confirmDeleteKey === `ticket:${tkt.docId}` ? (
                              <>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={async () => {
                                    setBusy(true);
                                    setErrMsg('');
                                    setOkMsg('');
                                    try {
                                      await superAdminDeleteSupportTicket(tkt.docId);
                                      setConfirmDeleteKey(null);
                                      setOkMsg('Support ticket permanently deleted.');
                                      await loadAll();
                                    } catch (err) {
                                      setErrMsg(err instanceof Error ? err.message : 'Unable to delete ticket.');
                                    } finally {
                                      setBusy(false);
                                    }
                                  }}
                                  className="rounded-lg bg-rose-600 px-3 py-1.5 font-bold text-white cursor-pointer"
                                >
                                  Confirm
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteKey(null)}
                                  className="rounded-lg border border-[#24385E] px-2.5 py-1.5 text-slate-300 cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => setConfirmDeleteKey(`ticket:${tkt.docId}`)}
                                className="inline-flex items-center gap-1 rounded-lg border border-rose-500/35 px-2.5 py-1.5 text-rose-300 hover:bg-rose-500/10 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" /> Delete
                              </button>
                            )
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* RECEIPT PREVIEW MODAL */}
      {receiptPreview && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-2xl rounded-2xl border border-[#24385E] bg-[#0B152C] p-5 space-y-4">
            <div className="flex justify-between items-center">
              <div>
                <div className="text-xs font-bold text-amber-400">Payment Receipt Verification</div>
                <div className="text-sm font-bold text-white">{receiptPreview.depositRef} · {receiptPreview.originalName}</div>
              </div>
              <button type="button" onClick={() => setReceiptPreview(null)}><X className="h-5 w-5" /></button>
            </div>
            {receiptPreview.mimeType === 'application/pdf' ? (
              <iframe src={receiptPreview.dataUrl} title={receiptPreview.originalName} className="w-full h-[65vh] rounded-xl bg-white" />
            ) : (
              <img src={receiptPreview.dataUrl} alt={receiptPreview.originalName} className="max-h-[70vh] mx-auto rounded-xl border border-[#24385E]" />
            )}
          </div>
        </div>
      )}

      {/* CUSTOMER PROFILE DRAWER */}
      {selectedCustomer && snapshot && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-2xl rounded-2xl border border-[#24385E] bg-[#0B152C] p-6 space-y-4 text-xs max-h-[85vh] overflow-y-auto">
            <div className="flex justify-between items-start">
              <div>
                <h3 className="text-lg font-bold text-white">{selectedCustomer.fullName}</h3>
                <div className="text-slate-400">{selectedCustomer.email} · {selectedCustomer.phone}</div>
              </div>
              <button type="button" onClick={() => setSelectedCustomer(null)}><X className="h-5 w-5" /></button>
            </div>
            <div className="grid grid-cols-3 gap-3 bg-[#060D1F] p-3 rounded-xl border border-[#1E3158]">
              <div><div className="text-slate-400">Available Cash</div><div className="font-bold text-emerald-300">{formatCurrency(centsToDollars(selectedCustomer.availableCents))}</div></div>
              <div><div className="text-slate-400">Total Deposited</div><div className="font-bold text-white">{formatCurrency(centsToDollars(selectedCustomer.totalDepositedCents))}</div></div>
              <div><div className="text-slate-400">Total Withdrawn</div><div className="font-bold text-amber-300">{formatCurrency(centsToDollars(selectedCustomer.totalWithdrawnCents))}</div></div>
            </div>
            {(() => {
              const liveCustomer =
                snapshot.users.find((u) => u.uid === selectedCustomer.uid) || selectedCustomer;
              const custInvs = snapshot.investments
                .filter((i) => i.userId === liveCustomer.uid)
                .map((i) => ({
                  id: i.docId,
                  planCode: i.planCode,
                  principalCents: i.principalCents,
                  accruedProfitCents: i.accruedProfitCents,
                  status: i.status,
                  startedAt: i.startedAt,
                  maturityAt: i.maturityAt,
                  completedAt: i.completedAt,
                  superAdminCompletedBy: i.superAdminCompletedBy,
                }));
              const gate = evaluateCustomerWithdrawalAccessGate({
                investments: custInvs,
                withdrawalAccessApproved: liveCustomer.withdrawalAccessApproved,
                withdrawalApprovedAt: liveCustomer.withdrawalApprovedAt,
                withdrawalApprovedBy: liveCustomer.withdrawalApprovedBy,
              });
              const drawerApproverLabel = liveCustomer.withdrawalAccessUpdatedBy
                ? firebaseUser?.uid === liveCustomer.withdrawalAccessUpdatedBy && firebaseUser.email
                  ? firebaseUser.email
                  : liveCustomer.withdrawalAccessUpdatedBy
                : null;
              return (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#24385E] bg-[#060D1F] p-3.5">
                  <div className="space-y-1.5 max-w-xl">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      Individual Withdrawal Access Control
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                          gate.gateStatus === 'eligible'
                            ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                            : gate.gateStatus === 'approved_awaiting_maturity'
                              ? 'bg-sky-500/15 text-sky-300 border border-sky-400/30'
                              : gate.gateStatus === 'matured_awaiting_admin_approval'
                                ? 'bg-amber-400/15 text-amber-300 border border-amber-400/30'
                                : 'bg-slate-700/60 text-slate-300 border border-slate-600/50'
                        }`}
                      >
                        {gate.gateStatus === 'eligible'
                          ? 'Eligible (Matured + Super Admin Approved)'
                          : gate.gateStatus === 'approved_awaiting_maturity'
                            ? 'Approved — Awaiting Investment Maturity'
                            : gate.gateStatus === 'matured_awaiting_admin_approval'
                              ? 'Matured — Awaiting Super Admin Approval'
                              : 'Not Approved & Not Matured'}
                      </span>
                      <span className="text-[11px] text-slate-400">
                        {gate.maturedInvestments.length} matured · {gate.activeUnmaturedInvestments.length} active
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Super Admin Approval:{' '}
                      <strong className={liveCustomer.withdrawalAccessApproved ? 'text-emerald-300' : 'text-amber-300'}>
                        {liveCustomer.withdrawalAccessApproved ? 'Approved' : 'Not Approved'}
                      </strong>
                      {liveCustomer.withdrawalAccessUpdatedAt
                        ? ` · ${liveCustomer.withdrawalAccessApproved ? 'Approved' : 'Updated'} ${formatDateTime(liveCustomer.withdrawalAccessUpdatedAt)}`
                        : ''}
                      {drawerApproverLabel ? ` by ${drawerApproverLabel}` : ''}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Maturity Status:{' '}
                      <strong className={gate.hasMaturedInvestment ? 'text-emerald-300' : 'text-slate-200'}>
                        {gate.hasMaturedInvestment ? 'Matured Investment Available' : 'Not Yet Matured'}
                      </strong>
                      {gate.nextMaturityAt ? ` · Next scheduled maturity: ${formatDateTime(gate.nextMaturityAt)}` : ''}
                    </div>
                    <div className="text-[11px] text-slate-300 leading-relaxed">
                      Reason: {gate.eligibilityReason}
                    </div>
                  </div>
                  {isSuperAdmin && firebaseUser && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        setErrMsg('');
                        try {
                          const nextApproved = !liveCustomer.withdrawalAccessApproved;
                          const result = await superAdminSetCustomerWithdrawalAccess({
                            adminUid: firebaseUser.uid,
                            userId: liveCustomer.uid,
                            approved: nextApproved,
                          });
                          const nowIso = new Date().toISOString();
                          setSelectedCustomer({
                            ...liveCustomer,
                            withdrawalAccessApproved: nextApproved,
                            withdrawalApprovedAt: nextApproved ? nowIso : null,
                            withdrawalApprovedBy: nextApproved ? firebaseUser.uid : null,
                            withdrawalAccessUpdatedAt: nowIso,
                            withdrawalAccessUpdatedBy: firebaseUser.uid,
                          });
                          setOkMsg(
                            nextApproved
                              ? result.eligibilityStatus === 'eligible'
                                ? `Withdrawal access approved and unlocked for ${liveCustomer.email}.`
                                : `Withdrawal access approved for ${liveCustomer.email}. Awaiting investment maturity.`
                              : `Withdrawal approval revoked for ${liveCustomer.email}.`
                          );
                          await loadAll();
                        } catch (err) {
                          setErrMsg(
                            err instanceof Error
                              ? err.message
                              : 'Unable to update withdrawal access.'
                          );
                        } finally {
                          setBusy(false);
                        }
                      }}
                      className={`rounded-lg px-3 py-2 text-xs font-bold disabled:opacity-50 ${
                        liveCustomer.withdrawalAccessApproved
                          ? 'bg-amber-500/20 text-amber-200 hover:bg-amber-500/30 border border-amber-400/30'
                          : 'bg-emerald-500 text-[#060D1F] hover:bg-emerald-400'
                      }`}
                    >
                      {liveCustomer.withdrawalAccessApproved
                        ? 'Revoke Withdrawal Approval'
                        : 'Approve Withdrawal Access'}
                    </button>
                  )}
                </div>
              );
            })()}
            <div>
              <h4 className="font-bold text-white mb-2">Customer Deposits</h4>
              <div className="space-y-1.5">
                {snapshot.deposits.filter((d) => d.userId === selectedCustomer.uid).map((d) => (
                  <div key={d.docId} className="flex justify-between bg-[#060D1F] px-3 py-2 rounded-lg border border-[#1E3158]">
                    <span>{d.depositReference} · {d.paymentMethod}</span>
                    <span className="font-bold text-white">{formatCurrency(d.amountUsd)} ({d.status})</span>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <h4 className="font-bold text-white mb-2">Customer Investments</h4>
              <div className="space-y-1.5">
                {snapshot.investments.filter((i) => i.userId === selectedCustomer.uid).map((i) => (
                  <div key={i.docId} className="flex justify-between bg-[#060D1F] px-3 py-2 rounded-lg border border-[#1E3158]">
                    <span>{i.planCode} ({i.status})</span>
                    <span className="font-bold text-white">{formatCurrency(centsToDollars(i.principalCents))} · P&L {formatCurrency(centsToDollars(i.accruedProfitCents))}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* P&L ENTRY MODAL */}
      {pnlTargetInv && firebaseUser && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              try {
                await superAdminRecordInvestmentProfitOrLoss({
                  adminUid: firebaseUser.uid,
                  investmentDocId: pnlTargetInv.docId,
                  deltaUsd: Number(pnlDeltaUsd),
                  reason: pnlReason,
                });
                setOkMsg('Recorded investment profit/loss entry in Firestore.');
                setPnlTargetInv(null);
                await loadAll();
              } catch (err) {
                setErrMsg(err instanceof Error ? err.message : 'Unable to record P&L.');
              } finally {
                setBusy(false);
              }
            }}
            className="w-full max-w-md rounded-2xl border border-[#24385E] bg-[#0B152C] p-6 space-y-4 text-xs"
          >
            <h3 className="text-base font-bold text-white">Record Profit or Loss ({pnlTargetInv.planCode})</h3>
            <input type="number" step="0.01" required value={pnlDeltaUsd} onChange={(e) => setPnlDeltaUsd(e.target.value)} placeholder="Delta USD (+profit / -loss)" className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white" />
            <textarea required rows={2} value={pnlReason} onChange={(e) => setPnlReason(e.target.value)} placeholder="Audit explanation for customer notification..." className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setPnlTargetInv(null)} className="rounded-lg border border-[#24385E] px-4 py-2 text-slate-300">Cancel</button>
              <button type="submit" disabled={busy} className="rounded-lg bg-amber-400 px-4 py-2 font-bold text-[#060D1F]">Save P&L</button>
            </div>
          </form>
        </div>
      )}

      {/* REJECT ORDER MODAL */}
      {rejectOrderTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-[#24385E] bg-[#0B152C] p-6 space-y-4 text-xs">
            <h3 className="text-base font-bold text-white">Decline Allocation Order</h3>
            <textarea rows={2} value={rejectOrderReason} onChange={(e) => setRejectOrderReason(e.target.value)} placeholder="Reason for declining order..." className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRejectOrderTarget(null)} className="rounded-lg border border-[#24385E] px-4 py-2 text-slate-300">Cancel</button>
              <button type="button" disabled={busy} onClick={() => void handleRejectOrder()} className="rounded-lg bg-rose-500 px-4 py-2 font-bold text-white">Decline Order</button>
            </div>
          </div>
        </div>
      )}

      {/* EDIT / CREATE PLAN MODAL */}
      {editingPlan && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              setModalError('');
              setErrMsg('');
              setOkMsg('');
              try {
                await superAdminUpdateInvestmentPlan(editingPlan);
                setOkMsg(
                  isCreatingPlan
                    ? `Created new investment plan ${editingPlan.code.toUpperCase()}.`
                    : `Updated plan ${editingPlan.code}.`
                );
                setEditingPlan(null);
                setIsCreatingPlan(false);
                await loadAll();
                onRefreshPublic();
              } catch (err) {
                const msg = err instanceof Error ? err.message : 'Unable to save plan.';
                setModalError(msg);
                setErrMsg(msg);
              } finally {
                setBusy(false);
              }
            }}
            className="w-full max-w-lg rounded-2xl border border-[#24385E] bg-[#0B152C] p-6 space-y-3 text-xs max-h-[90vh] overflow-y-auto"
          >
            <h3 className="text-base font-bold text-white">
              {isCreatingPlan ? 'Create New Investment Plan' : `Edit Plan: ${editingPlan.code}`}
            </h3>
            {modalError && (
              <div className="rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-rose-200">
                {modalError}
              </div>
            )}
            {isCreatingPlan && (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-slate-400 mb-1">Plan Code</label>
                  <input
                    required
                    value={editingPlan.code}
                    onChange={(e) => setEditingPlan({ ...editingPlan, code: e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, '') })}
                    placeholder="e.g. CUSTOM_GROWTH"
                    className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 font-mono text-white"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Category</label>
                  <select
                    value={editingPlan.category_group}
                    onChange={(e) => setEditingPlan({ ...editingPlan, category_group: e.target.value as InvestmentPlan['category_group'] })}
                    className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
                  >
                    <option value="tesla">Tesla</option>
                    <option value="spacex">SpaceX</option>
                    <option value="combined">Combined</option>
                    <option value="strategy">Strategy</option>
                  </select>
                </div>
              </div>
            )}
            <div>
              <label className="block text-slate-400 mb-1">Plan Name</label>
              <input required value={editingPlan.name} onChange={(e) => setEditingPlan({ ...editingPlan, name: e.target.value })} placeholder="Plan display name" className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white" />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Subtitle</label>
              <input value={editingPlan.subtitle} onChange={(e) => setEditingPlan({ ...editingPlan, subtitle: e.target.value })} placeholder="Short subtitle" className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white" />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Description</label>
              <textarea rows={3} value={editingPlan.description} onChange={(e) => setEditingPlan({ ...editingPlan, description: e.target.value })} className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-slate-400 mb-1">Min USD</label>
                <input type="number" min={1} value={editingPlan.min_amount} onChange={(e) => setEditingPlan({ ...editingPlan, min_amount: Number(e.target.value) })} className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white" />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Max USD</label>
                <input type="number" min={1} value={editingPlan.max_amount} onChange={(e) => setEditingPlan({ ...editingPlan, max_amount: Number(e.target.value) })} className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white" />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Duration Days</label>
                <input type="number" min={0} value={editingPlan.duration_days} onChange={(e) => setEditingPlan({ ...editingPlan, duration_days: Number(e.target.value) })} className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white" />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Fee %</label>
                <input type="number" min={0} max={100} step="0.01" value={editingPlan.fee_percent} onChange={(e) => setEditingPlan({ ...editingPlan, fee_percent: Number(e.target.value) })} className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white" />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Duration Label</label>
                <input value={editingPlan.duration_label} onChange={(e) => setEditingPlan({ ...editingPlan, duration_label: e.target.value })} placeholder="e.g. 90 Days" className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white" />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Risk Level</label>
                <input value={editingPlan.risk_level} onChange={(e) => setEditingPlan({ ...editingPlan, risk_level: e.target.value })} placeholder="Moderate / High" className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white" />
              </div>
            </div>
            <label className="inline-flex items-center gap-2 text-slate-200">
              <input type="checkbox" checked={editingPlan.is_active === 1} onChange={(e) => setEditingPlan({ ...editingPlan, is_active: e.target.checked ? 1 : 0 })} />
              Active Plan
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => { setEditingPlan(null); setIsCreatingPlan(false); setModalError(''); }} className="rounded-lg border border-[#24385E] px-4 py-2 text-slate-300 cursor-pointer">Cancel</button>
              <button type="submit" disabled={busy} className="rounded-lg bg-amber-400 px-4 py-2 font-bold text-[#060D1F] cursor-pointer disabled:opacity-50">
                {busy ? 'Saving...' : isCreatingPlan ? 'Create Plan' : 'Save Plan'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* EDIT PRESET MODAL */}
      {editingPreset && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              setModalError('');
              setErrMsg('');
              setOkMsg('');
              try {
                await superAdminUpdateCombinedPreset(editingPreset);
                setOkMsg(`Updated combined preset ${editingPreset.code}.`);
                setEditingPreset(null);
                await loadAll();
                onRefreshPublic();
              } catch (err) {
                const msg = err instanceof Error ? err.message : 'Unable to save preset.';
                setModalError(msg);
                setErrMsg(msg);
              } finally {
                setBusy(false);
              }
            }}
            className="w-full max-w-md rounded-2xl border border-[#24385E] bg-[#0B152C] p-6 space-y-3 text-xs"
          >
            <h3 className="text-base font-bold text-white">Edit Combined Preset: {editingPreset.code}</h3>
            {modalError && (
              <div className="rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-rose-200">
                {modalError}
              </div>
            )}
            <input required value={editingPreset.name} onChange={(e) => setEditingPreset({ ...editingPreset, name: e.target.value })} className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white" />
            <div>
              <label className="block text-slate-400 mb-1">Tesla Weight (bps, 10000 = 100%)</label>
              <input type="number" min={0} max={10000} value={editingPreset.tesla_bps} onChange={(e) => setEditingPreset({ ...editingPreset, tesla_bps: Number(e.target.value), spacex_bps: 10000 - Number(e.target.value) })} className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white" />
            </div>
            <textarea rows={2} value={editingPreset.description} onChange={(e) => setEditingPreset({ ...editingPreset, description: e.target.value })} className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => { setEditingPreset(null); setModalError(''); }} className="rounded-lg border border-[#24385E] px-4 py-2 text-slate-300 cursor-pointer">Cancel</button>
              <button type="submit" disabled={busy} className="rounded-lg bg-amber-400 px-4 py-2 font-bold text-[#060D1F] cursor-pointer disabled:opacity-50">
                {busy ? 'Saving...' : 'Save Preset'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* EDIT STRATEGY MODAL */}
      {editingStrategy && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              setModalError('');
              setErrMsg('');
              setOkMsg('');
              try {
                await superAdminUpdateStrategyProfile(editingStrategy);
                setOkMsg(`Updated strategy ${editingStrategy.plan_code}.`);
                setEditingStrategy(null);
                await loadAll();
                onRefreshPublic();
              } catch (err) {
                const msg = err instanceof Error ? err.message : 'Unable to save strategy.';
                setModalError(msg);
                setErrMsg(msg);
              } finally {
                setBusy(false);
              }
            }}
            className="w-full max-w-md rounded-2xl border border-[#24385E] bg-[#0B152C] p-6 space-y-3 text-xs"
          >
            <h3 className="text-base font-bold text-white">Edit Strategy: {editingStrategy.plan_code}</h3>
            {modalError && (
              <div className="rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-rose-200">
                {modalError}
              </div>
            )}
            <input required value={editingStrategy.strategy_type} onChange={(e) => setEditingStrategy({ ...editingStrategy, strategy_type: e.target.value })} className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white" />
            <input required value={editingStrategy.rebalance_cadence} onChange={(e) => setEditingStrategy({ ...editingStrategy, rebalance_cadence: e.target.value })} className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white" />
            <textarea rows={3} value={editingStrategy.objective_summary} onChange={(e) => setEditingStrategy({ ...editingStrategy, objective_summary: e.target.value })} className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => { setEditingStrategy(null); setModalError(''); }} className="rounded-lg border border-[#24385E] px-4 py-2 text-slate-300 cursor-pointer">Cancel</button>
              <button type="submit" disabled={busy} className="rounded-lg bg-amber-400 px-4 py-2 font-bold text-[#060D1F] cursor-pointer disabled:opacity-50">
                {busy ? 'Saving...' : 'Save Strategy'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* FLOATING SAVE / DELETE STATUS TOAST (ALWAYS VISIBLE EVEN WHEN SCROLLED) */}
      {(okMsg || errMsg) && (
        <div className="fixed bottom-4 right-4 z-[60] max-w-md space-y-2">
          {okMsg && (
            <div className="flex items-start gap-2.5 rounded-xl border border-emerald-400/50 bg-[#071A15]/95 px-4 py-3 text-xs text-emerald-100 shadow-2xl backdrop-blur">
              <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
              <span className="flex-1">{okMsg}</span>
              <button type="button" onClick={() => setOkMsg('')} className="text-emerald-300 hover:text-white cursor-pointer">
                <X className="h-4 w-4" />
              </button>
            </div>
          )}
          {errMsg && (
            <div className="flex items-start gap-2.5 rounded-xl border border-rose-400/50 bg-[#1F0911]/95 px-4 py-3 text-xs text-rose-100 shadow-2xl backdrop-blur">
              <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
              <span className="flex-1">{errMsg}</span>
              <button type="button" onClick={() => setErrMsg('')} className="text-rose-300 hover:text-white cursor-pointer">
                <X className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
