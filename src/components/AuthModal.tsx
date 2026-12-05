import React, { useState } from 'react';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  updateProfile,
  User,
} from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { X, Mail, Lock, User as UserIcon, Phone, ShieldCheck, Loader2 } from 'lucide-react';
import { auth, db } from '../lib/firebase';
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
  const [mode, setMode] = useState<'login' | 'register' | 'reset'>(initialMode || 'login');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const buildCustomerUser = async (fbUser: User, fallbackName?: string, fallbackPhone?: string): Promise<CustomerUser> => {
    const userRef = doc(db, 'users', fbUser.uid);
    const snap = await getDoc(userRef);
    const data = snap.exists() ? snap.data() : {};
    const nowIso = new Date().toISOString();

    const customer: CustomerUser = {
      id: typeof data?.legacyUserId === 'number' ? data.legacyUserId : 1,
      fullName: String(data?.fullName || fallbackName || fbUser.displayName || fbUser.email?.split('@')[0] || 'Investor'),
      email: (fbUser.email || email).toLowerCase(),
      phone: String(data?.phone || fallbackPhone || fbUser.phoneNumber || ''),
      emailVerified: Boolean(fbUser.emailVerified || data?.emailVerified),
      status: data?.status === 'suspended' ? 'suspended' : 'active',
      preferredLanguage: (typeof data?.preferredLanguage === 'string' ? data.preferredLanguage : 'en') as CustomerUser['preferredLanguage'],
      createdAt: typeof data?.createdAt === 'string' ? data.createdAt : nowIso,
    };

    if (!snap.exists()) {
      await setDoc(
        userRef,
        {
          uid: fbUser.uid,
          fullName: customer.fullName,
          email: customer.email,
          phone: customer.phone,
          emailVerified: customer.emailVerified,
          status: customer.status,
          preferredLanguage: customer.preferredLanguage,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    }

    return customer;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setLoading(true);

    try {
      const cleanEmail = email.trim().toLowerCase();

      if (mode === 'reset') {
        await sendPasswordResetEmail(auth, cleanEmail);
        setNotice('Password reset instructions have been sent to your email address.');
        setLoading(false);
        return;
      }

      if (mode === 'register') {
        const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
        if (fullName.trim()) {
          await updateProfile(cred.user, { displayName: fullName.trim() });
        }
        try {
          await sendEmailVerification(cred.user);
        } catch {
          // non-blocking if verification email throttled
        }
        const custUser = await buildCustomerUser(cred.user, fullName.trim(), phone.trim());
        onAuthenticated(cred.user, custUser);
        return;
      }

      const cred = await signInWithEmailAndPassword(auth, cleanEmail, password);
      const custUser = await buildCustomerUser(cred.user);
      if (custUser.status === 'suspended') {
        setError('This investor account is currently suspended. Please contact support.');
        setLoading(false);
        return;
      }
      onAuthenticated(cred.user, custUser);
    } catch (err: any) {
      const msg = String(err?.message || 'Authentication failed.');
      if (msg.includes('auth/invalid-credential') || msg.includes('auth/wrong-password') || msg.includes('auth/user-not-found')) {
        setError('Invalid email or password. Please check your credentials and try again.');
      } else if (msg.includes('auth/email-already-in-use')) {
        setError('An account with this email already exists. Please sign in instead.');
      } else if (msg.includes('auth/weak-password')) {
        setError('Password must be at least 6 characters long.');
      } else {
        setError(msg.replace(/^Firebase:\s*/i, ''));
      }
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
          aria-label="Close modal"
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
            {mode === 'login' && 'Investor Sign In'}
            {mode === 'register' && 'Create Investor Account'}
            {mode === 'reset' && 'Reset Account Password'}
          </h2>
          <p className="text-xs text-slate-400">
            {mode === 'login' && 'Access your portfolio dashboard, holdings, and allocations.'}
            {mode === 'register' && 'Register to start managing your portfolio with institutional security.'}
            {mode === 'reset' && 'Enter your registered email to receive a password reset link.'}
          </p>
        </div>

        {mode !== 'reset' && (
          <div className="grid grid-cols-2 rounded-lg bg-[#060D1F] p-1 border border-slate-800 text-xs font-semibold">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError('');
                setNotice('');
              }}
              className={`py-2 rounded-md transition ${
                mode === 'login' ? 'bg-amber-500 text-slate-950' : 'text-slate-400 hover:text-white'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError('');
                setNotice('');
              }}
              className={`py-2 rounded-md transition ${
                mode === 'register' ? 'bg-amber-500 text-slate-950' : 'text-slate-400 hover:text-white'
              }`}
            >
              Create Account
            </button>
          </div>
        )}

        {error && (
          <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-200">
            {error}
          </div>
        )}

        {notice && (
          <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-200">
            {notice}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {mode === 'register' && (
            <>
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-300">Full Name</label>
                <div className="relative">
                  <UserIcon className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Alex Morgan"
                    className="w-full rounded-lg border border-slate-700 bg-[#060D1F] pl-9 pr-3 py-2 text-xs text-white placeholder-slate-500 focus:border-amber-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-300">Phone Number (Optional)</label>
                <div className="relative">
                  <Phone className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+1 555 019 2834"
                    className="w-full rounded-lg border border-slate-700 bg-[#060D1F] pl-9 pr-3 py-2 text-xs text-white placeholder-slate-500 focus:border-amber-500 focus:outline-none"
                  />
                </div>
              </div>
            </>
          )}

          <div className="space-y-1">
            <label className="text-xs font-medium text-slate-300">Email Address</label>
            <div className="relative">
              <Mail className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="investor@domain.com"
                className="w-full rounded-lg border border-slate-700 bg-[#060D1F] pl-9 pr-3 py-2 text-xs text-white placeholder-slate-500 focus:border-amber-500 focus:outline-none"
              />
            </div>
          </div>

          {mode !== 'reset' && (
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-slate-300">Password</label>
                {mode === 'login' && (
                  <button
                    type="button"
                    onClick={() => {
                      setMode('reset');
                      setError('');
                      setNotice('');
                    }}
                    className="text-[11px] text-amber-400 hover:underline"
                  >
                    Forgot password?
                  </button>
                )}
              </div>
              <div className="relative">
                <Lock className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-lg border border-slate-700 bg-[#060D1F] pl-9 pr-3 py-2 text-xs text-white placeholder-slate-500 focus:border-amber-500 focus:outline-none"
                />
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-60 py-2.5 text-xs font-bold text-slate-950 transition"
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            {mode === 'login' && 'Sign In to Dashboard'}
            {mode === 'register' && 'Create Investor Account'}
            {mode === 'reset' && 'Send Reset Link'}
          </button>
        </form>

        <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between text-[11px] text-slate-400">
          {mode === 'reset' ? (
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError('');
                setNotice('');
              }}
              className="text-amber-400 hover:underline"
            >
              Back to Sign In
            </button>
          ) : (
            <span>256-bit TLS Encrypted Session</span>
          )}
          {onSwitchToAdmin && (
            <button
              type="button"
              onClick={onSwitchToAdmin}
              className="text-slate-400 hover:text-amber-400 transition"
            >
              Admin Portal
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export default AuthModal;
