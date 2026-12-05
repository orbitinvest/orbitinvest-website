import React, { useState } from 'react';
import { User } from 'firebase/auth';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { X, Mail, Lock, User as UserIcon, Phone, ShieldCheck, Loader2, KeyRound } from 'lucide-react';
import {
  firebaseRegisterWithEmail,
  firebaseSignInWithEmail,
  firebaseReloadAndCheckVerified,
} from '../lib/firebaseAuth';
import { db } from '../lib/firebase';
import { CustomerUser } from '../types';

export interface AuthModalProps {
  initialMode: 'login' | 'register';
  companyName?: string;
  emailDeliveryConfigured?: boolean;
  onClose: () => void;
  onAuthenticated: (fbUser: User, custUser: CustomerUser) => void;
  onSwitchToAdmin?: () => void;
}

export function AuthModal({
  initialMode,
  companyName = 'ORBITINVEST',
  onClose,
  onAuthenticated,
  onSwitchToAdmin,
}: AuthModalProps) {
  const [step, setStep] = useState<'login' | 'register' | 'verify' | 'reset'>(initialMode || 'login');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [challengeToken, setChallengeToken] = useState('');
  const [pendingUser, setPendingUser] = useState<{ fbUser: User; custUser: CustomerUser } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const resolveCustomerProfile = async (
    fbUser: User,
    fallback?: { fullName?: string; phone?: string; emailVerified?: boolean }
  ): Promise<CustomerUser> => {
    try {
      const snap = await getDoc(doc(db, 'users', fbUser.uid));
      if (snap.exists()) {
        return {
          uid: fbUser.uid,
          email: fbUser.email || '',
          fullName: fbUser.displayName || fallback?.fullName || '',
          ...snap.data(),
        } as CustomerUser;
      }
    } catch {
      // Fall back to basic user profile if Firestore read is unavailable
    }

    return {
      uid: fbUser.uid,
      email: fbUser.email || '',
      fullName: fbUser.displayName || fallback?.fullName || '',
      phone: fallback?.phone || '',
      emailVerified: fallback?.emailVerified ?? fbUser.emailVerified,
    } as CustomerUser;
  };

  const sendVerificationOtp = async (targetEmail: string, name?: string) => {
    const res = await fetch('/api/auth/send-verification-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: targetEmail, fullName: name }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error || 'Could not send 6-digit verification code.');
    setChallengeToken(data.challengeToken || '');
    setNotice(data.message || `6-digit verification code sent to ${targetEmail}.`);
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setLoading(true);
    const cleanEmail = (email || '').trim().toLowerCase();
    const cleanName = (fullName || '').trim();
    const cleanPhone = (phone || '').trim();

    try {
      if (step === 'register') {
        const result = await firebaseRegisterWithEmail({
          fullName: cleanName,
          email: cleanEmail,
          password,
        });

        await setDoc(
          doc(db, 'users', result.user.uid),
          {
            uid: result.user.uid,
            fullName: cleanName,
            email: cleanEmail,
            phone: cleanPhone,
            emailVerified: false,
            createdAt: new Date().toISOString(),
          },
          { merge: true }
        ).catch(() => {});

        const custUser = await resolveCustomerProfile(result.user, {
          fullName: cleanName,
          phone: cleanPhone,
          emailVerified: false,
        });

        setPendingUser({ fbUser: result.user, custUser });
        await sendVerificationOtp(cleanEmail, cleanName);
        setStep('verify');
        return;
      }

      if (step === 'login') {
        const result = await firebaseSignInWithEmail({
          email: cleanEmail,
          password,
        });
        const custUser = await resolveCustomerProfile(result.user, { emailVerified: true });
        onAuthenticated(result.user, custUser);
        return;
      }

      if (step === 'reset') {
        const res = await fetch('/api/auth/forgot-password-otp', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: cleanEmail }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error || 'Could not send recovery code.');
        setChallengeToken(data.challengeToken || '');
        setNotice(data.message || `Recovery code sent to ${cleanEmail}.`);
      }
    } catch (err: any) {
      if (err?.code === 'auth/email-not-verified' || err?.requiresOtpVerification) {
        if (err?.user || (err?.firebaseUser && err?.customer)) {
          const fbUser = err.user || err.firebaseUser;
          const custUser =
            err.customer || (await resolveCustomerProfile(fbUser, { fullName: cleanName, emailVerified: false }));
          setPendingUser({ fbUser, custUser });
        }
        try {
          await sendVerificationOtp(cleanEmail, err?.customer?.fullName || cleanName);
          setStep('verify');
        } catch (otpErr: any) {
          setError(otpErr?.message || 'Verification required, but email delivery failed.');
          setStep('verify');
        }
      } else {
        setError(String(err?.message || 'Authentication failed.').replace(/^Firebase:\s*/i, ''));
      }
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setLoading(true);
    const cleanEmail = (email || '').trim().toLowerCase();

    try {
      const res = await fetch('/api/auth/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challengeToken,
          code: (otpCode || '').trim(),
          email: cleanEmail,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.verified) {
        throw new Error(data?.error || 'Invalid 6-digit verification code.');
      }

      if (pendingUser) {
        await setDoc(
          doc(db, 'users', pendingUser.fbUser.uid),
          { emailVerified: true },
          { merge: true }
        ).catch(() => {});

        onAuthenticated(pendingUser.fbUser, { ...pendingUser.custUser, emailVerified: true });
      } else {
        const checked = await firebaseReloadAndCheckVerified();
        if (checked.verified && checked.user) {
          const custUser = await resolveCustomerProfile(checked.user, { emailVerified: true });
          onAuthenticated(checked.user, custUser);
        } else {
          setStep('login');
          setNotice('Email verified! Please sign in with your password.');
        }
      }
    } catch (err: any) {
      setError(err?.message || 'Verification failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 text-slate-100">
      <div className="relative w-full max-w-md rounded-2xl border border-slate-800 bg-[#0B1426] p-6 shadow-2xl space-y-5">
        <button
          type="button"
          onClick={onClose}
          className="absolute right-4 top-4 rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-amber-400">
            <ShieldCheck className="h-4 w-4" />
            <span>{companyName} Portal</span>
          </div>
          <h2 className="font-display text-xl font-bold text-white">
            {step === 'login' && 'Investor Sign In'}
            {step === 'register' && 'Create Investor Account'}
            {step === 'verify' && 'Enter 6-Digit Verification Code'}
            {step === 'reset' && 'Reset Account Password'}
          </h2>
        </div>

        {(step === 'login' || step === 'register') && (
          <div className="grid grid-cols-2 rounded-lg bg-[#060D1F] p-1 border border-slate-800 text-xs font-semibold">
            <button
              type="button"
              onClick={() => {
                setStep('login');
                setError('');
                setNotice('');
              }}
              className={`py-2 rounded-md ${step === 'login' ? 'bg-amber-500 text-slate-950' : 'text-slate-400'}`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setStep('register');
                setError('');
                setNotice('');
              }}
              className={`py-2 rounded-md ${step === 'register' ? 'bg-amber-500 text-slate-950' : 'text-slate-400'}`}
            >
              Create Account
            </button>
          </div>
        )}

        {error && (
          <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-200">{error}</div>
        )}
        {notice && (
          <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-200">
            {notice}
          </div>
        )}

        {step === 'verify' ? (
          <form onSubmit={handleVerifyOtp} className="space-y-4">
            <p className="text-xs text-slate-300">
              Enter the 6-digit code sent to <strong className="text-white">{email}</strong>.
            </p>
            <div className="relative">
              <KeyRound className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                required
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="123456"
                className="w-full rounded-lg border border-slate-700 bg-[#060D1F] pl-9 pr-3 py-2.5 text-center tracking-[0.5em] font-mono text-base text-amber-400 focus:border-amber-500 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={loading || otpCode.length !== 6}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-60 py-2.5 text-xs font-bold text-slate-950"
            >
              {loading && <Loader2 className="h-4 w-4 animate-spin" />}
              Verify 6-Digit Code
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() =>
                sendVerificationOtp((email || '').trim().toLowerCase(), (fullName || '').trim()).catch((e) =>
                  setError(e.message)
                )
              }
              className="w-full text-xs text-amber-400 hover:underline"
            >
              Resend 6-Digit Code
            </button>
          </form>
        ) : (
          <form onSubmit={handleAuthSubmit} className="space-y-3.5">
            {step === 'register' && (
              <>
                <div className="relative">
                  <UserIcon className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Full Name"
                    className="w-full rounded-lg border border-slate-700 bg-[#060D1F] pl-9 pr-3 py-2 text-xs text-white focus:border-amber-500 focus:outline-none"
                  />
                </div>
                <div className="relative">
                  <Phone className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="Phone Number (Optional)"
                    className="w-full rounded-lg border border-slate-700 bg-[#060D1F] pl-9 pr-3 py-2 text-xs text-white focus:border-amber-500 focus:outline-none"
                  />
                </div>
              </>
            )}

            <div className="relative">
              <Mail className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Email Address"
                className="w-full rounded-lg border border-slate-700 bg-[#060D1F] pl-9 pr-3 py-2 text-xs text-white focus:border-amber-500 focus:outline-none"
              />
            </div>

            {step !== 'reset' && (
              <div className="relative">
                <Lock className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Password"
                  className="w-full rounded-lg border border-slate-700 bg-[#060D1F] pl-9 pr-3 py-2 text-xs text-white focus:border-amber-500 focus:outline-none"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-60 py-2.5 text-xs font-bold text-slate-950"
            >
              {loading && <Loader2 className="h-4 w-4 animate-spin" />}
              {step === 'login' && 'Sign In'}
              {step === 'register' && 'Create Account & Send 6-Digit Code'}
              {step === 'reset' && 'Send Recovery Code'}
            </button>
          </form>
        )}

        <div className="pt-2 border-t border-slate-800 flex items-center justify-between text-[11px] text-slate-400">
          {step === 'login' ? (
            <button type="button" onClick={() => setStep('reset')} className="text-amber-400 hover:underline">
              Forgot password?
            </button>
          ) : (
            <button type="button" onClick={() => setStep('login')} className="text-amber-400 hover:underline">
              Back to Sign In
            </button>
          )}
          {onSwitchToAdmin && (
            <button type="button" onClick={onSwitchToAdmin} className="hover:text-amber-400">
              Admin Portal
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export default AuthModal;
          
