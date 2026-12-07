import React, { useEffect, useState } from 'react';
import {
  X,
  ShieldCheck,
  KeyRound,
  MailCheck,
  ArrowLeft,
  AlertTriangle,
  RefreshCw,
} from 'lucide-react';
import { User } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { apiRequest } from '../lib/api';
import { db } from '../lib/firebase';
import { CustomerUser, LanguageCode } from '../types';
import { useI18n } from '../lib/i18n';
import { LanguageDropdown } from './LanguageDropdown';
import { PhoneCountryInput } from './PhoneCountryInput';
import { DEFAULT_COUNTRY_CODE, isValidInternationalPhone } from '../lib/countryCodes';
import { CmsBackgroundLayer, OrbitInvestWordmark } from './BrandMarks';
import {
  firebaseRegisterWithEmail,
  firebaseSendPasswordReset,
  firebaseSignInWithEmail,
  firebaseSignInWithGoogle,
  firebaseSignOut,
  getFirebaseIdToken,
  isFirebaseUserVerifiedForApp,
  mapFirebaseAuthError,
} from '../lib/firebaseAuth';
import { auth } from '../lib/firebase';
import { syncVerifiedUserProfileToFirestore } from '../lib/firestoreStore';
import { emitIdempotentNotification } from '../lib/notificationService';

type AuthView = 'login' | 'register' | 'verify' | 'forgot' | 'reset';

interface AuthModalProps {
  initialMode: 'login' | 'register';
  companyName: string;
  emailDeliveryConfigured?: boolean;
  onClose: () => void;
  onAuthenticated: (firebaseUser: User, user: CustomerUser) => void;
  onSwitchToAdmin: () => void;
}

export function AuthModal({
  initialMode,
  companyName,
  emailDeliveryConfigured: initialEmailConfigured,
  onClose,
  onAuthenticated,
  onSwitchToAdmin,
}: AuthModalProps) {
  const { language, setLanguage, t } = useI18n();
  const [view, setView] = useState<AuthView>(initialMode);
  const [loading, setLoading] = useState(false);
  const [oauthBusy, setOauthBusy] = useState<'google' | null>(null);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [emailConfigured, setEmailConfigured] = useState<boolean>(
    initialEmailConfigured ?? false
  );

  // Form fields
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [phoneCountryCode, setPhoneCountryCode] = useState<string>(DEFAULT_COUNTRY_CODE);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [code, setCode] = useState('');
  const [otpChallengeToken, setOtpChallengeToken] = useState('');
  const [otpExpiresInSec, setOtpExpiresInSec] = useState<number>(0);
  const [resendCooldownSec, setResendCooldownSec] = useState<number>(0);
  const [attemptsRemaining, setAttemptsRemaining] = useState<number | null>(null);
  const [otpMaxAttempts, setOtpMaxAttempts] = useState<number>(5);

  useEffect(() => {
    let active = true;
    apiRequest<{ emailDeliveryConfigured: boolean; otpMaxAttempts?: number }>('/api/auth/status')
      .then((res) => {
        if (!active) return;
        if (typeof res.emailDeliveryConfigured === 'boolean') {
          setEmailConfigured(res.emailDeliveryConfigured);
        }
        if (typeof res.otpMaxAttempts === 'number') {
          setOtpMaxAttempts(res.otpMaxAttempts);
        }
      })
      .catch(() => {
        // Ignore transient status fetch failure
      });
    return () => {
      active = false;
    };
  }, []);

  // Countdown timers for OTP expiry and resend cooldown while on the verify view
  useEffect(() => {
    if (view !== 'verify' && view !== 'reset') return;
    if (otpExpiresInSec <= 0 && resendCooldownSec <= 0) return;
    const interval = window.setInterval(() => {
      setOtpExpiresInSec((prev) => (prev > 0 ? prev - 1 : 0));
      setResendCooldownSec((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(interval);
  }, [view, otpExpiresInSec > 0, resendCooldownSec > 0]);

  const formatCountdown = (seconds: number): string => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  const finalizeAuthenticatedFirebaseUser = async (params: {
    firebaseUser: User;
    fullNameOverride?: string;
    phoneOverride?: string;
    otpVerifiedOverride?: boolean;
  }) => {
    const { firebaseUser } = params;
    await syncVerifiedUserProfileToFirestore({
      firebaseUser,
      fullName: params.fullNameOverride || firebaseUser.displayName || undefined,
      phone: params.phoneOverride || firebaseUser.phoneNumber || undefined,
      preferredLanguage: language,
    });

    const userSnap = await getDoc(doc(db, 'users', firebaseUser.uid)).catch(() => null);
    const data = userSnap?.exists() ? userSnap.data() : null;

    if (data?.status === 'suspended') {
      await firebaseSignOut().catch(() => {});
      throw new Error('This account has been suspended by administration. Contact support.');
    }

    const isVerified = Boolean(
      params.otpVerifiedOverride || (await isFirebaseUserVerifiedForApp(firebaseUser))
    );
    if (!isVerified) {
      throw new Error('Email verification is required before entering your ORBITINVEST dashboard.');
    }

    const profileLang = (data?.preferredLanguage || language || 'en') as LanguageCode;
    if (profileLang !== language && data?.preferredLanguage) {
      setLanguage(profileLang);
    }

    const customerProfile: CustomerUser = {
      id: 1,
      fullName: String(
        data?.fullName ||
          params.fullNameOverride ||
          firebaseUser.displayName ||
          firebaseUser.email?.split('@')[0] ||
          'Investor'
      ),
      email: String(data?.email || firebaseUser.email || '').toLowerCase(),
      phone: String(data?.phone || params.phoneOverride || firebaseUser.phoneNumber || ''),
      status: (data?.status === 'suspended' ? 'suspended' : 'active') as 'active' | 'suspended',
      emailVerified: true,
      preferredLanguage: profileLang,
      createdAt:
        typeof data?.createdAt?.toDate === 'function'
          ? data.createdAt.toDate().toISOString()
          : new Date().toISOString(),
    };

    onAuthenticated(firebaseUser, customerProfile);
  };

  const handleGoogleSignIn = async () => {
    setError('');
    setInfo('');
    setOauthBusy('google');
    try {
      const authRes = await firebaseSignInWithGoogle();
      await finalizeAuthenticatedFirebaseUser({
        firebaseUser: authRes.user,
      });
    } catch (err) {
      await firebaseSignOut().catch(() => {});
      const mapped = mapFirebaseAuthError(err);
      setError(mapped.message);
    } finally {
      setOauthBusy(null);
    }
  };

  const dispatchVerificationOtp = async (params: {
    targetEmail: string;
    targetName?: string;
    idToken?: string | null;
  }) => {
    const token = params.idToken ?? (await getFirebaseIdToken());
    const res = await apiRequest<{
      sent: boolean;
      challengeToken: string;
      expiresInSeconds?: number;
      resendCooldownSeconds?: number;
      maxAttempts?: number;
      message: string;
    }>('/api/auth/send-verification-otp', {
      method: 'POST',
      token: token || undefined,
      body: {
        email: params.targetEmail.trim().toLowerCase(),
        fullName: params.targetName?.trim() || undefined,
        language,
      },
    });
    setOtpChallengeToken(res.challengeToken);
    setOtpExpiresInSec(res.expiresInSeconds ?? 900);
    setResendCooldownSec(res.resendCooldownSeconds ?? 30);
    setOtpMaxAttempts(res.maxAttempts ?? 5);
    setAttemptsRemaining(res.maxAttempts ?? 5);
    setCode('');
    return res;
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    if (!isValidInternationalPhone(phone)) {
      setError('Please enter a valid international phone number including your country dialing code.');
      return;
    }
    if (password !== confirmPassword) {
      setError(t('passwordMismatchErr'));
      return;
    }
    setLoading(true);
    try {
      const reg = await firebaseRegisterWithEmail({
        fullName,
        email,
        password,
      });
      setOtpChallengeToken('');
      setCode('');
      setView('verify');
      try {
        const otpRes = await dispatchVerificationOtp({
          targetEmail: email,
          targetName: fullName,
          idToken: reg.idToken,
        });
        setInfo(
          otpRes.message ||
            'Your account has been created. Enter the 6-digit verification code sent from ORBITINVEST to your email inbox.'
        );
      } catch (otpErr) {
        setError(
          otpErr instanceof Error
            ? otpErr.message
            : 'Account created, but we could not send the 6-digit verification code. Click "Resend 6-Digit Code" to try again.'
        );
      }
    } catch (fbErr) {
      setError(mapFirebaseAuthError(fbErr).message);
    } finally {
      setLoading(false);
    }
  };

  const handleResendOtp = async () => {
    if (resendCooldownSec > 0 || loading) return;
    setError('');
    setInfo('');
    setLoading(true);
    try {
      const otpRes = await dispatchVerificationOtp({
        targetEmail: email,
        targetName: fullName || auth.currentUser?.displayName || undefined,
      });
      setInfo(otpRes.message || 'A new 6-digit verification code has been sent to your email.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send 6-digit verification code.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtpCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    if (!otpChallengeToken) {
      setError('No active verification code session. Click "Resend 6-Digit Code" to request a fresh code.');
      return;
    }
    if (!/^\d{6}$/.test(code.trim())) {
      setError('Enter the 6-digit verification code sent to your email.');
      return;
    }
    setLoading(true);
    try {
      const activeUser = auth.currentUser;
      const token = await getFirebaseIdToken(true);
      if (!activeUser || !token) {
        throw new Error('Your registration session expired. Please sign in to request a new 6-digit code.');
      }

      const response = await fetch('/api/auth/verify-otp', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          code: code.trim(),
          challengeToken: otpChallengeToken,
          fullName: fullName || activeUser.displayName || undefined,
          phone: phone || undefined,
          language,
        }),
      });
      const rawText = await response.text();
      let payload: {
        verified?: boolean;
        message?: string;
        error?: string;
        attemptsRemaining?: number;
        maxAttempts?: number;
        expired?: boolean;
        locked?: boolean;
      } = {};
      try {
        payload = rawText ? (JSON.parse(rawText) as typeof payload) : {};
      } catch {
        payload = { error: `Verification request failed (HTTP ${response.status}).` };
      }

      if (!response.ok || !payload.verified) {
        if (typeof payload.attemptsRemaining === 'number') {
          setAttemptsRemaining(payload.attemptsRemaining);
        }
        if (typeof payload.maxAttempts === 'number') {
          setOtpMaxAttempts(payload.maxAttempts);
        }
        if (payload.expired || payload.locked) {
          setOtpExpiresInSec(0);
        }
        throw new Error(payload.error || '6-digit verification code could not be verified.');
      }

      await finalizeAuthenticatedFirebaseUser({
        firebaseUser: activeUser,
        fullNameOverride: fullName || activeUser.displayName || undefined,
        phoneOverride: phone || undefined,
        otpVerifiedOverride: true,
      });

      void emitIdempotentNotification({
        userId: activeUser.uid,
        eventType: 'email_verified',
        entityId: activeUser.uid,
        title: 'Email Address Verified',
        message:
          'Your registered email address has been verified via 6-digit security code. Your ORBITINVEST account now has full access to deposits, investments, and real-time notifications.',
        severity: 'success',
        category: 'security',
        actionTab: 'overview',
        recipientEmail: email.trim().toLowerCase(),
        recipientName: fullName || activeUser.displayName || undefined,
        targetLanguage: language,
        sendEmail: false,
      }).catch(() => {});
    } catch (err) {
      setError(err instanceof Error ? err.message : '6-digit code verification failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setLoading(true);
    try {
      const fbAuth = await firebaseSignInWithEmail({ email, password });
      await finalizeAuthenticatedFirebaseUser({
        firebaseUser: fbAuth.user,
      });
    } catch (fbErr) {
      const errObj = fbErr as Error & { requiresOtpVerification?: boolean };
      if (errObj.requiresOtpVerification) {
        setView('verify');
        try {
          const otpRes = await dispatchVerificationOtp({
            targetEmail: email,
            targetName: auth.currentUser?.displayName || undefined,
          });
          setInfo(
            otpRes.message ||
              'Your email is not yet verified. Enter the 6-digit verification code sent from ORBITINVEST to continue.'
          );
        } catch (otpErr) {
          setError(
            otpErr instanceof Error
              ? otpErr.message
              : 'Your email is not yet verified. Click "Resend 6-Digit Code" to receive your verification code.'
          );
        }
      } else {
        setError(mapFirebaseAuthError(fbErr).message);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setLoading(true);
    try {
      await firebaseSendPasswordReset(email);
      if (emailConfigured) {
        const otpRes = await apiRequest<{ challengeToken: string; message: string }>(
          '/api/auth/forgot-password-otp',
          {
            method: 'POST',
            body: { email, language },
          }
        ).catch(() => null);
        if (otpRes?.challengeToken) {
          setOtpChallengeToken(otpRes.challengeToken);
          setCode('');
          setInfo(
            'A Firebase password reset link and a 6-digit recovery confirmation code have been dispatched to your email.'
          );
          setView('reset');
          setLoading(false);
          return;
        }
      }
      setInfo(
        'If an account matches that email in Firebase Authentication, a password reset link has been sent to your inbox.'
      );
      setView('login');
    } catch (fbErr) {
      setError(mapFirebaseAuthError(fbErr).message);
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyResetOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setLoading(true);
    try {
      const res = await apiRequest<{ message: string }>('/api/auth/reset-password-verify', {
        method: 'POST',
        body: { email, code, challengeToken: otpChallengeToken },
      });
      setInfo(
        `${res.message} Complete your new password using the Firebase reset link sent to your inbox, then sign in.`
      );
      setView('login');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Recovery verification failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#060D1F]/85 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className="w-full max-w-md bg-[#0B152C] rounded-xl border border-[#24385E] shadow-2xl overflow-hidden my-8 text-slate-100">
        <div className="relative overflow-hidden bg-[#081125] px-6 py-5 flex items-center justify-between border-b border-[#1E3158]">
          <CmsBackgroundLayer slotKey="bg_auth_modal" />
          <div className="relative z-10 space-y-2">
            <OrbitInvestWordmark
              slotKey={view === 'register' ? 'logo_auth_signup' : 'logo_auth_login'}
              companyName={companyName || 'ORBITINVEST'}
              size="lg"
            />
            <h2 className="font-display text-lg font-bold text-white">
              {view === 'login' && t('signInTitle')}
              {view === 'register' && t('createAccountTitle')}
              {view === 'verify' && t('verifyEmailTitle')}
              {view === 'forgot' && t('passwordRecoveryTitle')}
              {view === 'reset' && t('setNewPasswordTitle')}
            </h2>
          </div>
          <button
            type="button"
            aria-label="Close modal"
            onClick={onClose}
            className="relative z-10 h-9 w-9 inline-flex items-center justify-center rounded-lg text-slate-300 hover:text-white hover:bg-[#101E3A] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-6">
          <div className="mb-4 flex items-center justify-between gap-2">
            <span className="text-xs text-slate-400">{t('chooseLanguage')}</span>
            <LanguageDropdown value={language} onChange={setLanguage} variant="dark" />
          </div>

          {(view === 'login' || view === 'register') && (
            <>
              <div className="grid grid-cols-2 gap-1 p-1 bg-[#060D1F] border border-[#1E3158] rounded-lg mb-4">
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setInfo('');
                    setView('login');
                  }}
                  className={`py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                    view === 'login'
                      ? 'bg-amber-500 text-[#060D1F]'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {t('signInBtn')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setInfo('');
                    setView('register');
                  }}
                  className={`py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                    view === 'register'
                      ? 'bg-amber-500 text-[#060D1F]'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {t('registerBtn')}
                </button>
              </div>

              <div className="mb-4">
                <button
                  type="button"
                  onClick={handleGoogleSignIn}
                  disabled={loading || oauthBusy !== null}
                  className="w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg border border-[#24385E] bg-[#060D1F] hover:border-amber-400 text-xs font-semibold text-white transition-colors cursor-pointer disabled:opacity-60"
                >
                  <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#EA4335"
                      d="M12 10.2v3.9h5.5c-.2 1.3-1.5 3.9-5.5 3.9-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.9 1.5l2.7-2.6C16.9 3.3 14.7 2.4 12 2.4 6.7 2.4 2.4 6.7 2.4 12s4.3 9.6 9.6 9.6c5.5 0 9.2-3.9 9.2-9.4 0-.6-.1-1.1-.2-1.6H12z"
                    />
                  </svg>
                  <span>{oauthBusy === 'google' ? 'Connecting...' : 'Continue with Google'}</span>
                </button>
              </div>

              <div className="relative flex items-center justify-center my-4">
                <span className="w-full border-t border-[#1E3158]" />
                <span className="px-3 bg-[#0B152C] text-[11px] uppercase tracking-wider text-slate-400 shrink-0">
                  Or with Email
                </span>
                <span className="w-full border-t border-[#1E3158]" />
              </div>
            </>
          )}

          {error && (
            <div className="mb-4 p-3 rounded-lg bg-red-950/50 border border-red-500/40 text-xs text-red-200 flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-red-400" />
              <span>{error}</span>
            </div>
          )}
          {info && (
            <div className="mb-4 p-3 rounded-lg bg-emerald-950/50 border border-emerald-500/40 text-xs text-emerald-200">
              {info}
            </div>
          )}

          {view === 'register' && (
            <form onSubmit={handleRegister} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  {t('fullNameLabel')}
                </label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Elena Vance"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-[#24385E] bg-[#060D1F] text-sm text-white focus:outline-none focus:ring-2 focus:ring-amber-400"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  {t('emailAddressLabel')}
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="elena@example.com"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-[#24385E] bg-[#060D1F] text-sm text-white focus:outline-none focus:ring-2 focus:ring-amber-400"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  {t('phoneLabel')}
                </label>
                <PhoneCountryInput
                  value={phone}
                  onChange={setPhone}
                  countryCode={phoneCountryCode}
                  onCountryChange={setPhoneCountryCode}
                  required
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    {t('passwordLabel')}
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full px-3.5 py-2.5 rounded-lg border border-[#24385E] bg-[#060D1F] text-sm text-white focus:outline-none focus:ring-2 focus:ring-amber-400"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    {t('confirmPasswordLabel')}
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full px-3.5 py-2.5 rounded-lg border border-[#24385E] bg-[#060D1F] text-sm text-white focus:outline-none focus:ring-2 focus:ring-amber-400"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={loading || oauthBusy !== null}
                className="w-full py-2.5 px-4 rounded-lg bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 hover:to-yellow-300 disabled:opacity-60 text-[#060D1F] text-sm font-bold transition-colors cursor-pointer"
              >
                {loading ? t('creatingAccountBtn') : t('registerVerifyBtn')}
              </button>
            </form>
          )}

          {view === 'login' && (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  {t('emailAddressLabel')}
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="investor@example.com"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-[#24385E] bg-[#060D1F] text-sm text-white focus:outline-none focus:ring-2 focus:ring-amber-400"
                />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-medium text-slate-300">
                    {t('passwordLabel')}
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setError('');
                      setInfo('');
                      setView('forgot');
                    }}
                    className="text-xs text-amber-400 hover:underline font-medium cursor-pointer"
                  >
                    {t('forgotPasswordLink')}
                  </button>
                </div>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-[#24385E] bg-[#060D1F] text-sm text-white focus:outline-none focus:ring-2 focus:ring-amber-400"
                />
              </div>
              <button
                type="submit"
                disabled={loading || oauthBusy !== null}
                className="w-full py-2.5 px-4 rounded-lg bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 hover:to-yellow-300 disabled:opacity-60 text-[#060D1F] text-sm font-bold transition-colors cursor-pointer"
              >
                {loading ? t('signingInBtn') : t('signInDashboardBtn')}
              </button>
            </form>
          )}

          {view === 'verify' && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-xs text-slate-300">
                <MailCheck className="h-4 w-4 text-amber-400 shrink-0" />
                <span>
                  {t('verifyingAccountLabel')}: <strong className="text-white">{email}</strong>
                </span>
              </div>

              <p className="text-xs text-slate-300 leading-relaxed bg-[#060D1F] p-3.5 rounded-lg border border-[#1E3158]">
                Enter the 6-digit verification code sent from <strong className="text-white">ORBITINVEST</strong> to your email address. Account access remains locked until verification is complete.
              </p>

              <form onSubmit={handleVerifyOtpCode} className="space-y-3">
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-medium text-slate-300">
                      6-Digit Verification Code
                    </label>
                    {otpExpiresInSec > 0 ? (
                      <span className="font-mono text-[11px] text-amber-300">
                        Expires in {formatCountdown(otpExpiresInSec)}
                      </span>
                    ) : otpChallengeToken ? (
                      <span className="font-mono text-[11px] text-red-300">
                        Code expired — request a new code
                      </span>
                    ) : null}
                  </div>
                  <input
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    required
                    maxLength={6}
                    pattern="\d{6}"
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="000000"
                    className="w-full px-3.5 py-3 rounded-lg border border-[#24385E] bg-[#060D1F] font-mono text-center text-xl tracking-[0.5em] text-white focus:outline-none focus:ring-2 focus:ring-amber-400"
                  />
                  {attemptsRemaining !== null && attemptsRemaining < otpMaxAttempts && (
                    <p className="mt-1.5 text-[11px] text-amber-300">
                      {attemptsRemaining > 0
                        ? `${attemptsRemaining} of ${otpMaxAttempts} verification attempt${attemptsRemaining === 1 ? '' : 's'} remaining.`
                        : 'Maximum verification attempts reached. Request a new 6-digit code below.'}
                    </p>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={
                    loading ||
                    code.length !== 6 ||
                    !otpChallengeToken ||
                    otpExpiresInSec === 0 ||
                    attemptsRemaining === 0
                  }
                  className="w-full py-2.5 px-4 rounded-lg bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 hover:to-yellow-300 disabled:opacity-60 text-[#060D1F] text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <ShieldCheck className="h-4 w-4" />
                  {loading ? t('verifyingBtn') : 'Verify Email & Enter Dashboard'}
                </button>
              </form>

              <button
                type="button"
                disabled={loading || resendCooldownSec > 0}
                onClick={handleResendOtp}
                className="w-full py-2 px-3 rounded-lg border border-[#1E3158] bg-[#081125] hover:border-amber-400/50 disabled:opacity-60 text-xs font-semibold text-slate-200 hover:text-white inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                {resendCooldownSec > 0
                  ? `Resend 6-Digit Code (${resendCooldownSec}s)`
                  : otpChallengeToken
                    ? 'Resend 6-Digit Code'
                    : 'Send 6-Digit Code'}
              </button>

              <button
                type="button"
                onClick={() => {
                  setError('');
                  setInfo('');
                  setView('login');
                }}
                className="inline-flex items-center gap-1.5 text-xs text-slate-300 hover:text-white cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" /> {t('backToSignIn')}
              </button>
            </div>
          )}

          {view === 'forgot' && (
            <form onSubmit={handleForgotPassword} className="space-y-4">
              <p className="text-xs text-slate-300">{t('recoveryIntro')}</p>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  {t('emailAddressLabel')}
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="investor@example.com"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-[#24385E] bg-[#060D1F] text-sm text-white focus:outline-none focus:ring-2 focus:ring-amber-400"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-[#060D1F] text-sm font-bold cursor-pointer"
              >
                {loading ? t('sendingCodeBtn') : t('requestRecoveryBtn')}
              </button>
              <button
                type="button"
                onClick={() => setView('login')}
                className="inline-flex items-center gap-1.5 text-xs text-slate-300 hover:text-white cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" /> {t('backToSignIn')}
              </button>
            </form>
          )}

          {view === 'reset' && (
            <form onSubmit={handleVerifyResetOtp} className="space-y-4">
              <p className="text-xs text-slate-300">
                Enter the 6-digit recovery code sent to your inbox, and open the Firebase password
                reset link to set your new password.
              </p>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  {t('recoveryCodeLabel')}
                </label>
                <input
                  type="text"
                  required
                  maxLength={6}
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="000000"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-[#24385E] bg-[#060D1F] font-mono text-center text-base tracking-widest text-white"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-[#060D1F] text-sm font-bold cursor-pointer"
              >
                {loading ? t('verifyingBtn') : 'Confirm Recovery Code'}
              </button>
              <button
                type="button"
                onClick={() => setView('login')}
                className="inline-flex items-center gap-1.5 text-xs text-slate-300 hover:text-white cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" /> {t('backToSignIn')}
              </button>
            </form>
          )}

          <div className="mt-6 pt-4 border-t border-[#1E3158] flex items-center justify-between text-xs text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 text-amber-400" />
              {t('encryptedSession')}
            </span>
            <button
              type="button"
              onClick={onSwitchToAdmin}
              className="inline-flex items-center gap-1 text-amber-400 hover:text-amber-300 font-medium cursor-pointer"
            >
              <KeyRound className="h-3.5 w-3.5" />
              {t('adminPortal')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
