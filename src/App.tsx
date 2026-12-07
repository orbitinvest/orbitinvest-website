import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import {
  BankDepositAccount,
  CombinedAllocationPresetRecord,
  CryptoDepositNetwork,
  CustomerUser,
  IntelligencePayload,
  InvestmentPlan,
  LanguageCode,
  PaymentMethod,
  PlatformSettings,
  SiteContentRecord,
  SiteFeatureRecord,
  StrategyProfileRecord,
} from './types';
import { apiRequest } from './lib/api';
import { auth, db, testConnection } from './lib/firebase';
import { firebaseSignOut, isFirebaseUserVerifiedForApp } from './lib/firebaseAuth';
import {
  clearSuperAdminBootstrapSyncCache,
  DEFAULT_COMBINED_PRESETS,
  DEFAULT_PLATFORM_SETTINGS,
  DEFAULT_PLANS,
  loadPublicBootstrapState,
  seedPlatformDefaultsIfSuperAdmin,
  subscribeSiteContentAndFeatures,
} from './lib/firestoreBootstrap';
import {
  FirebaseAdminCheckResult,
  syncVerifiedUserProfileToFirestore,
  verifyFirebaseAdminAccess,
} from './lib/firestoreStore';
import { Sparkles } from 'lucide-react';
import { Homepage } from './components/Homepage';
import { GlobalVisualEditor } from './components/GlobalVisualEditor';
import { AssistantKey, OrbitAssistantDrawer } from './components/OrbitAssistantDrawer';
import { CmsProvider } from './lib/cmsContext';
import { SiteMediaSlotConfig } from './lib/mediaRegistry';
import { useI18n } from './lib/i18n';
import { AutoDomTranslator } from './components/AutoDomTranslator';

import { OrbitInvestWordmark } from './components/BrandMarks';

const AuthModal = React.lazy(() =>
  import('./components/AuthModal').then((m) => ({ default: m.AuthModal }))
);
const CustomerDashboard = React.lazy(() =>
  import('./components/CustomerDashboard').then((m) => ({ default: m.CustomerDashboard }))
);
const AdminPortal = React.lazy(() =>
  import('./components/AdminPortal').then((m) => ({ default: m.AdminPortal }))
);

function PortalLoadingFallback() {
  return (
    <div className="min-h-screen bg-[#060D1F] text-slate-200 flex items-center justify-center p-6">
      <div className="rounded-xl border border-[#1E3158] bg-[#0B152C] px-8 py-6 flex flex-col items-center gap-4 text-xs font-medium text-amber-300">
        <OrbitInvestWordmark slotKey="logo_main" size="xl" />
        <span>Loading ORBITINVEST workspace...</span>
      </div>
    </div>
  );
}

type AppView = 'home' | 'customer' | 'admin';

function mapFirestoreUserDoc(
  uid: string,
  user: User,
  data: Record<string, unknown> | undefined,
  verifiedOverride?: boolean
): CustomerUser {
  const createdRaw = data?.createdAt;
  let createdAtIso = new Date().toISOString();
  if (typeof createdRaw === 'string') {
    createdAtIso = createdRaw;
  } else if (createdRaw && typeof (createdRaw as { toDate?: () => Date }).toDate === 'function') {
    createdAtIso = (createdRaw as { toDate: () => Date }).toDate().toISOString();
  }
  return {
    id: typeof data?.legacyUserId === 'number' ? data.legacyUserId : 1,
    fullName: String(data?.fullName || user.displayName || user.email?.split('@')[0] || 'Investor'),
    email: String(data?.email || user.email || '').toLowerCase(),
    phone: String(data?.phone || user.phoneNumber || ''),
    emailVerified: Boolean(verifiedOverride ?? (user.emailVerified || data?.emailVerified)),
    status: data?.status === 'suspended' ? 'suspended' : 'active',
    preferredLanguage: (typeof data?.preferredLanguage === 'string'
      ? data.preferredLanguage
      : 'en') as LanguageCode,
    createdAt: createdAtIso,
  };
}

function resolveViewFromLocation(): AppView {
  if (typeof window !== 'undefined') {
    const path = window.location.pathname.replace(/\/+$/, '').toLowerCase();
    const hash = window.location.hash.replace(/^#\/?/, '').toLowerCase();
    if (path === '/admin' || hash === 'admin') {
      return 'admin';
    }
    if (path === '/dashboard' || hash === 'dashboard') {
      return 'customer';
    }
  }
  return 'home';
}

export default function App() {
  const [view, setView] = useState<AppView>(resolveViewFromLocation);
  const [settings, setSettings] = useState<PlatformSettings>(DEFAULT_PLATFORM_SETTINGS);
  const [plans, setPlans] = useState<InvestmentPlan[]>(DEFAULT_PLANS);
  const [combinedPresets, setCombinedPresets] =
    useState<CombinedAllocationPresetRecord[]>(DEFAULT_COMBINED_PRESETS);
  const [strategyProfiles, setStrategyProfiles] = useState<StrategyProfileRecord[]>([]);
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>([]);
  const [bankAccounts, setBankAccounts] = useState<BankDepositAccount[]>([]);
  const [cryptoNetworks, setCryptoNetworks] = useState<CryptoDepositNetwork[]>([]);
  const [siteContent, setSiteContent] = useState<Record<string, SiteContentRecord>>({});
  const [siteFeatures, setSiteFeatures] = useState<Record<string, SiteFeatureRecord>>({});
  const [siteMediaSlots, setSiteMediaSlots] = useState<Record<string, SiteMediaSlotConfig>>({});
  const [intelligence, setIntelligence] = useState<IntelligencePayload | null>(null);
  const [emailDeliveryConfigured, setEmailDeliveryConfigured] = useState<boolean>(false);

  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [customerProfile, setCustomerProfile] = useState<CustomerUser | null>(null);
  const [adminCheck, setAdminCheck] = useState<FirebaseAdminCheckResult | null>(null);
  const [isAdminAuthorized, setIsAdminAuthorized] = useState(false);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const explicitLogoutRef = useRef(false);

  const [authModalMode, setAuthModalMode] = useState<'login' | 'register' | null>(null);
  const [queuedPlan, setQueuedPlan] = useState<{ planCode: string; amount: number } | null>(null);

  const [visualEditorOpen, setVisualEditorOpen] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [assistantInitialKey, setAssistantInitialKey] = useState<AssistantKey>('orbit_ai');
  const { language, applySyncedUserLanguage, registerLanguagePersistHandler } = useI18n();
  const languageRef = useRef<LanguageCode>(language);
  useEffect(() => {
    languageRef.current = language;
  }, [language]);

  const navigateView = useCallback((nextView: AppView) => {
    setView(nextView);
    if (typeof window !== 'undefined') {
      const targetHash = nextView === 'admin' ? '#admin' : nextView === 'customer' ? '#dashboard' : '';
      if (targetHash && window.location.hash !== targetHash) {
        window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}${targetHash}`);
      } else if (!targetHash && (window.location.hash === '#admin' || window.location.hash === '#dashboard')) {
        window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
      }
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncFromUrl = () => {
      setView(resolveViewFromLocation());
    };
    window.addEventListener('hashchange', syncFromUrl);
    window.addEventListener('popstate', syncFromUrl);
    return () => {
      window.removeEventListener('hashchange', syncFromUrl);
      window.removeEventListener('popstate', syncFromUrl);
    };
  }, []);

  const applyIntelligenceUpdate = useCallback((incoming: IntelligencePayload | null | undefined) => {
    if (!incoming) return;
    setIntelligence((prev) => {
      if (!prev) return incoming;
      const incomingTslaPrice = incoming.teslaMarket?.quote?.price;
      const prevTslaPrice = prev.teslaMarket?.quote?.price;
      const keepPrevTesla =
        (typeof incomingTslaPrice !== 'number' || !Number.isFinite(incomingTslaPrice) || incomingTslaPrice <= 0) &&
        typeof prevTslaPrice === 'number' &&
        Number.isFinite(prevTslaPrice) &&
        prevTslaPrice > 0;

      const incomingSpcxPrice = incoming.spacexMarket?.quote?.price;
      const prevSpcxPrice = prev.spacexMarket?.quote?.price;
      const keepPrevSpacex =
        (typeof incomingSpcxPrice !== 'number' || !Number.isFinite(incomingSpcxPrice) || incomingSpcxPrice <= 0) &&
        typeof prevSpcxPrice === 'number' &&
        Number.isFinite(prevSpcxPrice) &&
        prevSpcxPrice > 0;

      return {
        ...prev,
        ...incoming,
        majorInvestors: Array.isArray(incoming.majorInvestors)
          ? incoming.majorInvestors
          : prev.majorInvestors || [],
        investorOwnershipHistory: Array.isArray(incoming.investorOwnershipHistory)
          ? incoming.investorOwnershipHistory
          : prev.investorOwnershipHistory || [],
        profiles: Array.isArray(incoming.profiles) ? incoming.profiles : prev.profiles || [],
        currencyRates: Array.isArray(incoming.currencyRates)
          ? incoming.currencyRates
          : prev.currencyRates || [],
        teslaMarket: keepPrevTesla ? prev.teslaMarket : incoming.teslaMarket || prev.teslaMarket,
        spacexMarket: keepPrevSpacex ? prev.spacexMarket : incoming.spacexMarket || prev.spacexMarket,
      };
    });
  }, []);

  const fetchPublicBootstrap = useCallback(async () => {
    const [bootResult, intelResult, authStatusResult] = await Promise.allSettled([
      loadPublicBootstrapState(),
      apiRequest<IntelligencePayload>('/api/public/intelligence'),
      apiRequest<{ emailDeliveryConfigured?: boolean }>('/api/auth/status'),
    ]);

    if (bootResult.status === 'fulfilled') {
      const b = bootResult.value;
      setSettings({
        ...b.settings,
        logo_filename: null,
      });
      if (b.plans.length > 0) setPlans(b.plans);
      if (b.combinedPresets.length > 0) setCombinedPresets(b.combinedPresets);
      setStrategyProfiles(b.strategyProfiles);
      setPaymentMethods(b.paymentMethods);
      setBankAccounts(b.bankAccounts);
      setCryptoNetworks(b.cryptoNetworks);
      setSiteContent(b.siteContent);
      setSiteFeatures(b.siteFeatures);
      setSiteMediaSlots(b.siteMediaSlots);
    }

    if (intelResult.status === 'fulfilled' && intelResult.value) {
      applyIntelligenceUpdate(intelResult.value);
    }

    if (authStatusResult.status === 'fulfilled' && typeof authStatusResult.value?.emailDeliveryConfigured === 'boolean') {
      setEmailDeliveryConfigured(authStatusResult.value.emailDeliveryConfigured);
    }
  }, [applyIntelligenceUpdate]);

  useEffect(() => {
    void testConnection();
    void fetchPublicBootstrap();
  }, [fetchPublicBootstrap]);

  // Live Firestore subscription for Global Website Editor, feature toggles, and Media & Branding slots
  useEffect(() => {
    const unsubscribe = subscribeSiteContentAndFeatures({
      onContent: (nextContent) => setSiteContent(nextContent),
      onFeatures: (nextFeatures) => setSiteFeatures(nextFeatures),
      onMediaSlots: (nextSlots) => setSiteMediaSlots(nextSlots),
    });
    return () => unsubscribe();
  }, []);

  // Real-time Server-Sent Events synchronization stream + 60s fallback polling + fast startup retry for Tesla & SpaceX market prices
  useEffect(() => {
    let cancelled = false;
    let retryTimer: number | null = null;
    let source: EventSource | null = null;

    if (typeof EventSource !== 'undefined') {
      try {
        source = new EventSource('/api/public/market/stream');
        source.addEventListener('intelligence', (evt) => {
          try {
            const parsed = JSON.parse((evt as MessageEvent).data) as IntelligencePayload & {
              intelligence?: IntelligencePayload;
            };
            if (parsed.intelligence) {
              applyIntelligenceUpdate(parsed.intelligence);
            } else if (parsed.teslaMarket || parsed.profiles) {
              applyIntelligenceUpdate(parsed);
            }
          } catch {
            // ignore malformed SSE chunk
          }
        });
      } catch {
        // fallback safely to polling
      }
    }

    const refreshVerifiedQuotes = async (attempt = 0) => {
      try {
        const latest = await apiRequest<IntelligencePayload>('/api/public/intelligence');
        if (cancelled) return;
        applyIntelligenceUpdate(latest);
        const tslaOk =
          typeof latest?.teslaMarket?.quote?.price === 'number' &&
          Number.isFinite(latest.teslaMarket.quote.price) &&
          latest.teslaMarket.quote.price > 0;
        const spcxOk =
          typeof latest?.spacexMarket?.quote?.price === 'number' &&
          Number.isFinite(latest.spacexMarket.quote.price) &&
          latest.spacexMarket.quote.price > 0;
        if ((!tslaOk || !spcxOk) && attempt < 2) {
          retryTimer = window.setTimeout(() => void refreshVerifiedQuotes(attempt + 1), 3500);
        }
      } catch {
        if (!cancelled && attempt < 2) {
          retryTimer = window.setTimeout(() => void refreshVerifiedQuotes(attempt + 1), 3500);
        }
      }
    };

    // Bounded fast startup check in case the initial bootstrap call raced backend cache warmup
    retryTimer = window.setTimeout(() => {
      if (!cancelled) void refreshVerifiedQuotes(0);
    }, 3000);

    const pollInterval = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void apiRequest<IntelligencePayload>('/api/public/intelligence')
        .then((latest) => {
          if (!cancelled) applyIntelligenceUpdate(latest);
        })
        .catch(() => {
          // retain last verified cached market quote on transient network error
        });
    }, 60_000);

    return () => {
      cancelled = true;
      source?.close();
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      window.clearInterval(pollInterval);
    };
  }, [applyIntelligenceUpdate]);

  const handleAdminVerified = useCallback((check: FirebaseAdminCheckResult) => {
    setAdminCheck(check);
    setIsAdminAuthorized(check.isAuthorizedAdmin);
    setIsSuperAdmin(check.isSuperAdmin);
  }, []);

  const evaluateAndApplyAdminAccess = useCallback(
    async (user: User, allowRetry = true) => {
      try {
        const result = await verifyFirebaseAdminAccess(user);
        if (explicitLogoutRef.current || auth.currentUser?.uid !== user.uid) {
          return result;
        }
        setAdminCheck(result);
        setIsAdminAuthorized(result.isAuthorizedAdmin);
        setIsSuperAdmin(result.isSuperAdmin);
        if (result.isSuperAdmin) {
          void seedPlatformDefaultsIfSuperAdmin(user.uid)
            .then((report) => {
              if (report.errors.length > 0) {
                console.warn(
                  '[ORBITINVEST] Super Admin baseline synchronization reported errors:',
                  report.errors
                );
              }
              if (report.writtenCount > 0) {
                return fetchPublicBootstrap();
              }
              return undefined;
            })
            .catch((err) => {
              console.warn(
                '[ORBITINVEST] Super Admin baseline synchronization failed:',
                err instanceof Error ? err.message : String(err)
              );
            });
        } else if (result.lookupError && allowRetry) {
          window.setTimeout(() => {
            if (!explicitLogoutRef.current && auth.currentUser?.uid === user.uid) {
              void evaluateAndApplyAdminAccess(user, false);
            }
          }, 1500);
        }
        return result;
      } catch (err) {
        console.warn(
          '[ORBITINVEST] Admin access check error:',
          err instanceof Error ? err.message : String(err)
        );
        if (allowRetry) {
          window.setTimeout(() => {
            if (!explicitLogoutRef.current && auth.currentUser?.uid === user.uid) {
              void evaluateAndApplyAdminAccess(user, false);
            }
          }, 1500);
        } else {
          setAdminCheck(null);
          setIsAdminAuthorized(false);
          setIsSuperAdmin(false);
        }
        return null;
      }
    },
    [fetchPublicBootstrap]
  );

  // Persistent Firebase Authentication listener (Customer + Admin RBAC)
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (!user) {
        explicitLogoutRef.current = false;
        clearSuperAdminBootstrapSyncCache();
        setCustomerProfile(null);
        setAdminCheck(null);
        setIsAdminAuthorized(false);
        setIsSuperAdmin(false);
        setVisualEditorOpen(false);
        return;
      }

      if (explicitLogoutRef.current) {
        return;
      }

      const loadCustomerProfile = async () => {
        try {
          const isEmailVerified = await isFirebaseUserVerifiedForApp(user);

          if (!isEmailVerified) {
            setCustomerProfile(null);
            return;
          }

          let snap = await getDoc(doc(db, 'users', user.uid)).catch(() => null);

          if ((!snap || !snap.exists()) && user.emailVerified) {
            await syncVerifiedUserProfileToFirestore({
              firebaseUser: user,
              preferredLanguage: languageRef.current,
            });
            snap = await getDoc(doc(db, 'users', user.uid)).catch(() => null);
          }

          if (!explicitLogoutRef.current) {
            const mapped = mapFirestoreUserDoc(
              user.uid,
              user,
              snap?.exists() ? (snap.data() as Record<string, unknown>) : undefined,
              true
            );
            setCustomerProfile(mapped);
            if (mapped.preferredLanguage) {
              applySyncedUserLanguage(mapped.preferredLanguage);
            }
          }
        } catch {
          // Keep user unpopulated cleanly if profile read fails
        }
      };

      await Promise.allSettled([
        loadCustomerProfile(),
        evaluateAndApplyAdminAccess(user, true),
      ]);
    });
    return () => unsubscribe();
  }, [evaluateAndApplyAdminAccess, applySyncedUserLanguage]);

  const isCustomerEmailVerified = Boolean(
    firebaseUser && (firebaseUser.emailVerified || customerProfile?.emailVerified === true)
  );

  // Persist customer language switches from anywhere in the app directly to Firestore users/{uid}
  useEffect(() => {
    if (!firebaseUser || !isCustomerEmailVerified) {
      registerLanguagePersistHandler(null);
      return;
    }
    registerLanguagePersistHandler((nextLang) => {
      setCustomerProfile((prev) => (prev ? { ...prev, preferredLanguage: nextLang } : prev));
      void syncVerifiedUserProfileToFirestore({
        firebaseUser,
        preferredLanguage: nextLang,
      });
    });
    return () => registerLanguagePersistHandler(null);
  }, [firebaseUser, isCustomerEmailVerified, registerLanguagePersistHandler]);

  const handleCustomerLogout = useCallback(() => {
    explicitLogoutRef.current = true;
    clearSuperAdminBootstrapSyncCache();
    setCustomerProfile(null);
    setAdminCheck(null);
    setIsAdminAuthorized(false);
    setIsSuperAdmin(false);
    setVisualEditorOpen(false);
    navigateView('home');
    void firebaseSignOut();
  }, [navigateView]);

  const handleAdminLogout = useCallback(() => {
    explicitLogoutRef.current = true;
    clearSuperAdminBootstrapSyncCache();
    setCustomerProfile(null);
    setAdminCheck(null);
    setIsAdminAuthorized(false);
    setIsSuperAdmin(false);
    setVisualEditorOpen(false);
    navigateView('home');
    void firebaseSignOut();
  }, [navigateView]);

  const isAuthenticatedCustomer = Boolean(
    firebaseUser && isCustomerEmailVerified && customerProfile && customerProfile.status !== 'suspended'
  );

  return (
    <CmsProvider siteContent={siteContent} siteFeatures={siteFeatures} mediaSlots={siteMediaSlots}>
      <AutoDomTranslator enabled={!visualEditorOpen} />
      {view === 'home' && (
        <Homepage
          settings={settings}
          plans={plans}
          intelligence={intelligence}
          siteContent={siteContent}
          siteFeatures={siteFeatures}
          isAuthenticatedCustomer={isAuthenticatedCustomer}
          isAuthenticatedAdmin={isAdminAuthorized}
          onOpenAuth={(mode, plan) => {
            if (plan) setQueuedPlan(plan);
            setAuthModalMode(mode);
          }}
          onGoCustomerDashboard={(plan) => {
            if (plan) setQueuedPlan(plan);
            if (firebaseUser && isCustomerEmailVerified) {
              navigateView('customer');
            } else {
              setAuthModalMode('login');
            }
          }}
          onGoAdminPortal={() => navigateView('admin')}
        />
      )}

      {view === 'customer' && firebaseUser && isCustomerEmailVerified && (
        <Suspense fallback={<PortalLoadingFallback />}>
          <CustomerDashboard
            firebaseUser={firebaseUser}
            userProfile={customerProfile}
            settings={settings}
            plans={plans}
            paymentMethods={paymentMethods}
            bankAccounts={bankAccounts}
            cryptoNetworks={cryptoNetworks}
            combinedPresets={combinedPresets}
            strategyProfiles={strategyProfiles}
            liveIntelligence={intelligence}
            queuedPlan={queuedPlan}
            isAuthenticatedAdmin={isAdminAuthorized}
            isSuperAdmin={isSuperAdmin}
            onGoAdminPortal={() => navigateView('admin')}
            onClearQueuedPlan={() => setQueuedPlan(null)}
            onBackHome={() => {
              void fetchPublicBootstrap();
              navigateView('home');
            }}
            onLogout={handleCustomerLogout}
          />
        </Suspense>
      )}

      {view === 'customer' && (!firebaseUser || !isCustomerEmailVerified) && (
        <div className="min-h-screen bg-[#060D1F] text-slate-200 flex flex-col items-center justify-center p-6 gap-4 text-center">
          <div className="rounded-xl border border-[#1E3158] bg-[#0B152C] px-6 py-5 max-w-md space-y-3">
            <h2 className="font-display text-base font-bold text-white">
              Verified Investor Sign-In Required
            </h2>
            <p className="text-xs text-slate-400">
              Please sign in with your verified ORBITINVEST account to access your portfolio dashboard.
            </p>
            <div className="flex items-center justify-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => setAuthModalMode('login')}
                className="px-4 py-2 rounded-lg bg-amber-500 text-[#060D1F] text-xs font-bold cursor-pointer"
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => navigateView('home')}
                className="px-4 py-2 rounded-lg border border-[#24385E] text-slate-200 text-xs font-semibold cursor-pointer"
              >
                Return Home
              </button>
            </div>
          </div>
        </div>
      )}

      {view === 'admin' && (
        <Suspense fallback={<PortalLoadingFallback />}>
          <AdminPortal
            firebaseUser={firebaseUser}
            initialAdminCheck={adminCheck}
            initialSettings={settings}
            initialPlans={plans}
            initialPresets={combinedPresets}
            initialStrategies={strategyProfiles}
            initialIntelligence={intelligence}
            onLogout={handleAdminLogout}
            onBackHome={() => {
              void fetchPublicBootstrap();
              navigateView('home');
            }}
            onRefreshPublic={() => {
              void fetchPublicBootstrap();
            }}
            onAdminVerified={handleAdminVerified}
            onToggleVisualEditor={() => {
              navigateView('home');
              setVisualEditorOpen(true);
            }}
            onOpenCopilot={() => {
              setAssistantInitialKey('orbit_admin_copilot');
              setAssistantOpen(true);
            }}
          />
        </Suspense>
      )}

      {authModalMode && (
        <Suspense fallback={null}>
          <AuthModal
            initialMode={authModalMode}
            companyName={settings.company_name || 'ORBITINVEST'}
            emailDeliveryConfigured={emailDeliveryConfigured}
            onClose={() => setAuthModalMode(null)}
            onAuthenticated={(fbUser, custUser) => {
              explicitLogoutRef.current = false;
              setFirebaseUser(fbUser);
              setCustomerProfile(custUser);
              if (custUser.preferredLanguage) {
                applySyncedUserLanguage(custUser.preferredLanguage);
              }
              setAuthModalMode(null);
              void evaluateAndApplyAdminAccess(fbUser, true);
              navigateView('customer');
            }}
            onSwitchToAdmin={() => {
              setAuthModalMode(null);
              navigateView('admin');
            }}
          />
        </Suspense>
      )}

      {visualEditorOpen && isSuperAdmin && firebaseUser && (
        <GlobalVisualEditor
          adminUid={firebaseUser.uid}
          activeView={view}
          onNavigateView={navigateView}
          onSaved={fetchPublicBootstrap}
          onClose={() => setVisualEditorOpen(false)}
        />
      )}

      {!assistantOpen && view !== 'admin' && (
        <button
          type="button"
          onClick={() => {
            setAssistantInitialKey(view === 'customer' ? 'orbit_intelligence' : 'orbit_ai');
            setAssistantOpen(true);
          }}
          aria-label="Open ORBIT AI Assistant"
          className="fixed bottom-5 end-5 z-40 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 hover:to-yellow-300 text-[#060D1F] text-xs font-bold shadow-lg shadow-amber-500/20 border border-amber-300/60 cursor-pointer"
        >
          <Sparkles className="h-4 w-4" />
          <span>{view === 'customer' ? 'ORBIT AI & Research' : 'ORBIT AI Guide'}</span>
        </button>
      )}

      <OrbitAssistantDrawer
        isOpen={assistantOpen}
        initialAssistant={assistantInitialKey}
        canUseIntelligence={Boolean(firebaseUser)}
        canUseAdminCopilot={isAdminAuthorized && isSuperAdmin}
        pageContext={{
          view,
          language,
          isAuthenticated: Boolean(firebaseUser),
          isAdminAuthorized,
          isSuperAdmin,
        }}
        onClose={() => setAssistantOpen(false)}
      />
    </CmsProvider>
  );
}
