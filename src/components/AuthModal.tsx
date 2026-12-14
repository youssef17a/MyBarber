import { FormEvent, useEffect, useState } from 'react';
import { X, ShieldCheck, KeyRound, ArrowLeft, Mail, RefreshCw } from 'lucide-react';
import { AuthUser, LegalDocType } from '../types';
import { apiFetch, setAuthToken } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { BrandIcon } from './BrandIcon';

interface AuthModalProps {
  isOpen: boolean;
  inviteToken?: string | null;
  initialMode?: 'login' | 'register' | null;
  initialRole?: 'client' | 'independent_pro' | 'barbershop_admin' | null;
  onClearInvite?: () => void;
  onClose: () => void;
  onOpenLegal?: (doc: LegalDocType) => void;
  onSuccess: (user: AuthUser) => void;
}

interface InviteDetails {
  email: string;
  role: 'client' | 'independent_pro' | 'barbershop_admin';
  customMessage?: string;
}

interface RegEmailStep {
  regTicket: string;
  email: string;
}

interface PendingApprovalNotice {
  email: string;
  emailSent: boolean;
  emailError: string | null;
}

export function AuthModal({ isOpen, inviteToken, initialMode, initialRole, onClearInvite, onClose, onOpenLegal, onSuccess }: AuthModalProps) {
  const { t } = useI18n();
  const [mode, setMode] = useState<'login' | 'register' | 'claim' | 'forgot'>('login');
  const [inviteDetails, setInviteDetails] = useState<InviteDetails | null>(null);
  const [superadminClaimed, setSuperadminClaimed] = useState<boolean>(true);
  const [hasEnvPasscode, setHasEnvPasscode] = useState<boolean>(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<'client' | 'independent_pro' | 'barbershop_admin'>('client');
  const [shopName, setShopName] = useState('');
  const [city, setCity] = useState('Madrid');
  const [addressLine, setAddressLine] = useState('');
  const [acceptPrivacy, setAcceptPrivacy] = useState(false);
  const [marketingConsent, setMarketingConsent] = useState(false);

  // Optional Login MFA state (only if user enabled MFA in dashboard)
  const [mfaTicket, setMfaTicket] = useState<string | null>(null);
  const [mfaHintName, setMfaHintName] = useState('');
  const [mfaCode, setMfaCode] = useState('');

  // Registration email verification state
  const [regEmailStep, setRegEmailStep] = useState<RegEmailStep | null>(null);
  const [regEmailCode, setRegEmailCode] = useState('');
  const [resendOkMsg, setResendOkMsg] = useState('');
  const [pendingNotice, setPendingNotice] = useState<PendingApprovalNotice | null>(null);

  // Forgot password state (email OTP default + optional MFA fallback)
  const [forgotMethod, setForgotMethod] = useState<'email' | 'mfa'>('email');
  const [forgotCodeSent, setForgotCodeSent] = useState(false);
  const [forgotCode, setForgotCode] = useState('');
  const [forgotNewPassword, setForgotNewPassword] = useState('');
  const [forgotConfirmPassword, setForgotConfirmPassword] = useState('');
  const [forgotSuccessMsg, setForgotSuccessMsg] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) {
      setMfaTicket(null);
      setMfaCode('');
      setRegEmailStep(null);
      setRegEmailCode('');
      setResendOkMsg('');
      setPendingNotice(null);
      setForgotMethod('email');
      setForgotCodeSent(false);
      setForgotCode('');
      setForgotNewPassword('');
      setForgotConfirmPassword('');
      setForgotSuccessMsg('');
      setAcceptPrivacy(false);
      setMarketingConsent(false);
      setError('');
      setMode((prev) => (prev === 'forgot' ? 'login' : prev));
      return;
    }
    apiFetch<{ superadminClaimed: boolean; hasEnvPasscode?: boolean }>('/auth/bootstrap-status')
      .then((res) => {
        setSuperadminClaimed(res.superadminClaimed);
        setHasEnvPasscode(Boolean(res.hasEnvPasscode));
      })
      .catch(() => {});

    if (inviteToken) {
      apiFetch<{ valid: boolean; email: string; role: InviteDetails['role']; customMessage?: string }>(
        `/auth/invitation/${encodeURIComponent(inviteToken)}`
      )
        .then((inv) => {
          if (inv.valid) {
            setInviteDetails({ email: inv.email, role: inv.role, customMessage: inv.customMessage });
            setEmail(inv.email);
            setRole(inv.role);
            setMode('register');
            setError('');
          }
        })
        .catch((err) => {
          setInviteDetails(null);
          setMode('register');
          setError((err as Error).message);
          onClearInvite?.();
        });
    } else {
      setInviteDetails(null);
      if (initialMode === 'register') {
        setMode('register');
        if (initialRole) setRole(initialRole);
      }
    }
  }, [isOpen, inviteToken, initialMode, initialRole]);

  if (!isOpen) return null;

  const switchTab = (nextMode: 'login' | 'register' | 'claim' | 'forgot') => {
    setMode(nextMode);
    setError('');
    setForgotSuccessMsg('');
    setForgotMethod('email');
    setForgotCodeSent(false);
    setForgotCode('');
    setRegEmailStep(null);
    setRegEmailCode('');
    setResendOkMsg('');
    setPendingNotice(null);
    setAcceptPrivacy(false);
    setMarketingConsent(false);
    if (nextMode !== 'register' && inviteDetails) {
      setInviteDetails(null);
      onClearInvite?.();
    }
  };

  const handleMfaSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!mfaTicket) return;
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: AuthUser }>('/auth/mfa/challenge', {
        method: 'POST',
        body: JSON.stringify({ mfaTicket, code: mfaCode.trim() }),
      });
      setAuthToken(res.token);
      setMfaTicket(null);
      setMfaCode('');
      onSuccess(res.user);
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const handleRegEmailVerify = async (e: FormEvent) => {
    e.preventDefault();
    if (!regEmailStep) return;
    setError('');
    setResendOkMsg('');
    setLoading(true);
    try {
      const res = await apiFetch<{
        token?: string;
        user: AuthUser;
        pendingApproval?: boolean;
        emailSent?: boolean;
        emailError?: string | null;
      }>('/auth/register/verify-email', {
        method: 'POST',
        body: JSON.stringify({ regTicket: regEmailStep.regTicket, code: regEmailCode.trim() }),
      });
      setRegEmailStep(null);
      setRegEmailCode('');
      if (res.pendingApproval || !res.token) {
        setPendingNotice({
          email: res.user.email,
          emailSent: Boolean(res.emailSent),
          emailError: res.emailError || null,
        });
        return;
      }
      setAuthToken(res.token);
      onSuccess(res.user);
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const handleRegResendCode = async () => {
    if (!regEmailStep) return;
    setError('');
    setResendOkMsg('');
    setLoading(true);
    try {
      const res = await apiFetch<{ ok: boolean; email: string }>('/auth/register/resend-code', {
        method: 'POST',
        body: JSON.stringify({ regTicket: regEmailStep.regTicket }),
      });
      setResendOkMsg(t('auth.regEmailResentOk', { email: res.email || regEmailStep.email }));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const handleForgotRequestEmailCode = async (e?: FormEvent) => {
    if (e) e.preventDefault();
    setError('');
    setResendOkMsg('');
    setLoading(true);
    try {
      await apiFetch<{ ok: boolean; message: string }>('/auth/forgot-password/request', {
        method: 'POST',
        body: JSON.stringify({ email: email.trim() }),
      });
      setForgotCodeSent(true);
      setResendOkMsg(t('auth.regEmailResentOk', { email: email.trim() }));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const handleForgotSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setForgotSuccessMsg('');
    if (forgotNewPassword !== forgotConfirmPassword) {
      setError(t('auth.passwordMismatch'));
      return;
    }
    setLoading(true);
    try {
      const endpoint =
        forgotMethod === 'mfa' ? '/auth/forgot-password/mfa-reset' : '/auth/forgot-password/confirm';
      const res = await apiFetch<{ ok: boolean; message: string }>(endpoint, {
        method: 'POST',
        body: JSON.stringify({
          email: email.trim(),
          code: forgotCode.trim(),
          newPassword: forgotNewPassword,
        }),
      });
      setForgotCode('');
      setForgotNewPassword('');
      setForgotConfirmPassword('');
      setForgotCodeSent(false);
      setPassword('');
      setMode('login');
      setForgotSuccessMsg(res.message);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setForgotSuccessMsg('');
    setLoading(true);
    try {
      if (mode === 'login') {
        const res = await apiFetch<{
          token?: string;
          user?: AuthUser;
          mfaRequired?: boolean;
          mfaTicket?: string;
          userHint?: { fullName?: string; email?: string };
        }>('/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        });
        if (res.mfaRequired && res.mfaTicket) {
          setMfaTicket(res.mfaTicket);
          setMfaHintName(res.userHint?.fullName || res.userHint?.email || email);
          setMfaCode('');
          return;
        }
        if (res.token && res.user) {
          setAuthToken(res.token);
          onSuccess(res.user);
          onClose();
        }
      } else if (mode === 'claim') {
        const res = await apiFetch<{ token: string; user: AuthUser }>('/auth/claim-superadmin', {
          method: 'POST',
          body: JSON.stringify({ email, password, fullName }),
        });
        setAuthToken(res.token);
        setSuperadminClaimed(true);
        onSuccess(res.user);
        onClose();
      } else if (mode === 'register') {
        const needsPhone = role === 'barbershop_admin' || role === 'independent_pro';
        if (needsPhone && phone.replace(/\D/g, '').length < 6) {
          setError(t('auth.phoneMissingErr'));
          setLoading(false);
          return;
        }
        if (!acceptPrivacy) {
          setError(t('auth.acceptPrivacyErr'));
          setLoading(false);
          return;
        }
        const res = await apiFetch<{
          emailVerificationRequired?: boolean;
          regTicket?: string;
          email?: string;
          token?: string;
          user?: AuthUser;
        }>('/auth/register', {
          method: 'POST',
          body: JSON.stringify({
            email,
            password,
            fullName,
            phone,
            role,
            shopName,
            city,
            addressLine,
            acceptPrivacy,
            marketingConsent,
            inviteToken: inviteDetails && inviteToken ? inviteToken : undefined,
          }),
        });
        if (res.emailVerificationRequired && res.regTicket) {
          setRegEmailStep({
            regTicket: res.regTicket,
            email: res.email || email,
          });
          setRegEmailCode('');
          setResendOkMsg('');
          return;
        }
        if (res.token && res.user) {
          setAuthToken(res.token);
          onSuccess(res.user);
          onClose();
        }
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const headerTitle = mfaTicket
    ? t('auth.mfaTitle')
    : pendingNotice
    ? t('auth.pendingTitle')
    : regEmailStep
    ? t('auth.regEmailTitle')
    : mode === 'forgot'
    ? t('auth.forgotTitle')
    : mode === 'login'
    ? t('auth.loginTitle')
    : mode === 'claim'
    ? t('auth.claimTitle')
    : t('auth.registerTitle');

  return (
    <div className="fixed inset-0 z-[70] bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div className="bg-white border border-[#E6E5E1] rounded-xl w-full max-w-md max-h-[90vh] overflow-y-auto shadow-xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#E6E5E1] sticky top-0 bg-white z-10">
          <div className="flex items-center gap-2.5 min-w-0">
            <BrandIcon className="w-6 h-6 shrink-0" />
            <h2 className="font-display text-lg font-semibold text-[#121316] truncate">{headerTitle}</h2>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 text-[#525866] hover:text-[#121316] rounded-lg" aria-label="Close">
            <X className="w-5 h-5" />
          </button>
        </div>

        {mfaTicket ? (
          <form onSubmit={handleMfaSubmit} className="p-6 space-y-4">
            <div className="p-3 bg-[#FAF7F2] border border-[#E8DFD1] rounded-lg text-xs text-[#525866] flex items-start gap-2.5">
              <KeyRound className="w-4 h-4 text-[#9A6B2F] shrink-0 mt-0.5" />
              <span>{t('auth.mfaHint', { name: mfaHintName })}</span>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#525866] mb-1">{t('auth.mfaCodeLabel')}</label>
              <input
                type="text"
                required
                autoFocus
                value={mfaCode}
                onChange={(e) => setMfaCode(e.target.value.toUpperCase())}
                placeholder="123456 / XXXX-XXXX"
                className="w-full px-3 py-2.5 text-center font-mono-num text-base tracking-widest border border-[#D8D7D2] rounded-lg focus:outline-none focus:border-[#121316]"
              />
            </div>

            {error && <p className="text-xs text-[#DC2626] font-medium">{error}</p>}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setMfaTicket(null);
                  setMfaCode('');
                  setError('');
                }}
                className="inline-flex items-center gap-1 px-3 py-2.5 text-xs font-medium border border-[#D8D7D2] text-[#525866] rounded-lg hover:text-[#121316] cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> {t('auth.back')}
              </button>
              <button
                type="submit"
                disabled={loading}
                className="flex-1 py-2.5 px-4 bg-[#121316] text-white text-sm font-medium rounded-lg hover:bg-[#272A30] transition-colors disabled:opacity-60 cursor-pointer"
              >
                {loading ? t('auth.verifying') : t('auth.verifyEnter')}
              </button>
            </div>
          </form>
        ) : pendingNotice ? (
          <div className="p-6 space-y-4">
            <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 space-y-2">
              <p className="font-semibold text-sm text-[#121316]">{t('auth.pendingTitle')}</p>
              <p>{t('auth.pendingDesc')}</p>
              {pendingNotice.emailSent ? (
                <p className="text-[#15803D] font-medium flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5 shrink-0" />
                  {t('auth.pendingEmailSent', { email: pendingNotice.email })}
                </p>
              ) : (
                pendingNotice.emailError && (
                  <p className="text-[11px] text-amber-800">{pendingNotice.emailError}</p>
                )
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                setPendingNotice(null);
                setMode('login');
                onClose();
              }}
              className="w-full py-2.5 px-4 bg-[#121316] text-white text-sm font-medium rounded-lg hover:bg-[#272A30] transition-colors cursor-pointer"
            >
              {t('auth.pendingCloseBtn')}
            </button>
          </div>
        ) : regEmailStep ? (
          <form onSubmit={handleRegEmailVerify} className="p-6 space-y-4">
            <div className="p-3.5 bg-[#FAF7F2] border border-[#E8DFD1] rounded-lg text-xs text-[#525866] flex items-start gap-2.5">
              <Mail className="w-4 h-4 text-[#9A6B2F] shrink-0 mt-0.5" />
              <span>{t('auth.regEmailHint', { email: regEmailStep.email })}</span>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#525866] mb-1">{t('auth.regEmailCodeLabel')}</label>
              <input
                type="text"
                inputMode="numeric"
                required
                autoFocus
                maxLength={6}
                value={regEmailCode}
                onChange={(e) => setRegEmailCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="123456"
                className="w-full px-3 py-2.5 text-center font-mono-num text-lg tracking-[0.35em] border border-[#D8D7D2] rounded-lg focus:outline-none focus:border-[#121316]"
              />
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                disabled={loading}
                onClick={handleRegResendCode}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#525866] hover:text-[#121316] underline cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className="w-3 h-3" /> {t('auth.regEmailResend')}
              </button>
            </div>

            {resendOkMsg && (
              <p className="text-xs text-[#15803D] font-medium">{resendOkMsg}</p>
            )}
            {error && <p className="text-xs text-[#DC2626] font-medium">{error}</p>}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setRegEmailStep(null);
                  setRegEmailCode('');
                  setResendOkMsg('');
                  setError('');
                }}
                className="inline-flex items-center gap-1 px-3 py-2.5 text-xs font-medium border border-[#D8D7D2] text-[#525866] rounded-lg hover:text-[#121316] cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> {t('auth.back')}
              </button>
              <button
                type="submit"
                disabled={loading || regEmailCode.length < 6}
                className="flex-1 py-2.5 px-4 bg-[#121316] text-white text-sm font-medium rounded-lg hover:bg-[#272A30] transition-colors disabled:opacity-60 cursor-pointer"
              >
                {loading ? t('auth.verifying') : t('auth.regEmailBtn')}
              </button>
            </div>
          </form>
        ) : mode === 'forgot' ? (
          forgotMethod === 'email' && !forgotCodeSent ? (
            <form onSubmit={handleForgotRequestEmailCode} className="p-6 space-y-4">
              <div className="p-3 bg-[#FAF7F2] border border-[#E8DFD1] rounded-lg text-xs text-[#525866] flex items-start gap-2.5">
                <Mail className="w-4 h-4 text-[#9A6B2F] shrink-0 mt-0.5" />
                <span>{t('auth.forgotRequestHint')}</span>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#525866] mb-1">{t('auth.email')}</label>
                <input
                  type="email"
                  required
                  autoFocus
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="w-full px-3 py-2 text-sm border border-[#D8D7D2] rounded-lg focus:outline-none focus:border-[#121316]"
                />
              </div>

              {error && <p className="text-xs text-[#DC2626] font-medium">{error}</p>}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => switchTab('login')}
                  className="inline-flex items-center gap-1 px-3 py-2.5 text-xs font-medium border border-[#D8D7D2] text-[#525866] rounded-lg hover:text-[#121316] cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" /> {t('auth.back')}
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="flex-1 py-2.5 px-4 bg-[#121316] text-white text-sm font-medium rounded-lg hover:bg-[#272A30] transition-colors disabled:opacity-60 cursor-pointer"
                >
                  {loading ? t('auth.processing') : t('auth.forgotSendCodeBtn')}
                </button>
              </div>

              <div className="pt-1 text-center">
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setForgotCode('');
                    setForgotMethod('mfa');
                  }}
                  className="text-[11px] font-medium text-[#525866] hover:text-[#121316] underline cursor-pointer"
                >
                  {t('auth.forgotUseMfaToggle')}
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleForgotSubmit} className="p-6 space-y-4">
              <div className="p-3 bg-[#FAF7F2] border border-[#E8DFD1] rounded-lg text-xs text-[#525866] flex items-start gap-2.5">
                {forgotMethod === 'mfa' ? (
                  <KeyRound className="w-4 h-4 text-[#9A6B2F] shrink-0 mt-0.5" />
                ) : (
                  <Mail className="w-4 h-4 text-[#9A6B2F] shrink-0 mt-0.5" />
                )}
                <span>
                  {forgotMethod === 'mfa'
                    ? t('auth.forgotMfaHint')
                    : t('auth.forgotHint', { email: email.trim() })}
                </span>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#525866] mb-1">{t('auth.email')}</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="w-full px-3 py-2 text-sm border border-[#D8D7D2] rounded-lg focus:outline-none focus:border-[#121316]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#525866] mb-1">
                  {forgotMethod === 'mfa' ? t('auth.forgotMfaCodeLabel') : t('auth.forgotCodeLabel')}
                </label>
                <input
                  type="text"
                  inputMode={forgotMethod === 'email' ? 'numeric' : 'text'}
                  required
                  autoFocus
                  maxLength={forgotMethod === 'email' ? 6 : 16}
                  value={forgotCode}
                  onChange={(e) =>
                    setForgotCode(
                      forgotMethod === 'email'
                        ? e.target.value.replace(/\D/g, '').slice(0, 6)
                        : e.target.value.toUpperCase()
                    )
                  }
                  placeholder={forgotMethod === 'mfa' ? '123456 / XXXX-XXXX' : '123456'}
                  className="w-full px-3 py-2 text-center font-mono-num text-sm tracking-widest border border-[#D8D7D2] rounded-lg focus:outline-none focus:border-[#121316]"
                />
                {forgotMethod === 'email' && (
                  <div className="mt-1.5 flex justify-end">
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => handleForgotRequestEmailCode()}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[#525866] hover:text-[#121316] underline cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw className="w-3 h-3" /> {t('auth.forgotResendBtn')}
                    </button>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-[#525866] mb-1">{t('auth.newPassword')}</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={forgotNewPassword}
                  onChange={(e) => setForgotNewPassword(e.target.value)}
                  placeholder={t('auth.passwordMin')}
                  className="w-full px-3 py-2 text-sm border border-[#D8D7D2] rounded-lg focus:outline-none focus:border-[#121316]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#525866] mb-1">{t('auth.confirmPassword')}</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={forgotConfirmPassword}
                  onChange={(e) => setForgotConfirmPassword(e.target.value)}
                  placeholder={t('auth.passwordMin')}
                  className="w-full px-3 py-2 text-sm border border-[#D8D7D2] rounded-lg focus:outline-none focus:border-[#121316]"
                />
              </div>

              {resendOkMsg && <p className="text-xs text-[#15803D] font-medium">{resendOkMsg}</p>}
              {error && <p className="text-xs text-[#DC2626] font-medium">{error}</p>}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (forgotMethod === 'email' && forgotCodeSent) {
                      setForgotCodeSent(false);
                      setForgotCode('');
                      setResendOkMsg('');
                      setError('');
                    } else {
                      switchTab('login');
                    }
                  }}
                  className="inline-flex items-center gap-1 px-3 py-2.5 text-xs font-medium border border-[#D8D7D2] text-[#525866] rounded-lg hover:text-[#121316] cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" /> {t('auth.back')}
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="flex-1 py-2.5 px-4 bg-[#121316] text-white text-sm font-medium rounded-lg hover:bg-[#272A30] transition-colors disabled:opacity-60 cursor-pointer"
                >
                  {loading ? t('auth.processing') : t('auth.resetPasswordBtn')}
                </button>
              </div>

              <div className="pt-1 text-center">
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setResendOkMsg('');
                    setForgotCode('');
                    setForgotCodeSent(false);
                    setForgotMethod(forgotMethod === 'email' ? 'mfa' : 'email');
                  }}
                  className="text-[11px] font-medium text-[#525866] hover:text-[#121316] underline cursor-pointer"
                >
                  {forgotMethod === 'email' ? t('auth.forgotUseMfaToggle') : t('auth.forgotUseEmailToggle')}
                </button>
              </div>
            </form>
          )
        ) : (
          <>
            <div className="px-6 pt-4">
              <div className="flex gap-1 p-1 bg-[#F3F2EF] rounded-lg">
                <button
                  type="button"
                  onClick={() => switchTab('login')}
                  className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    mode === 'login' ? 'bg-white text-[#121316] shadow-xs' : 'text-[#525866]'
                  }`}
                >
                  {t('auth.tabLogin')}
                </button>
                <button
                  type="button"
                  onClick={() => switchTab('register')}
                  className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    mode === 'register' ? 'bg-white text-[#121316] shadow-xs' : 'text-[#525866]'
                  }`}
                >
                  {t('auth.tabRegister')}
                </button>
                {!superadminClaimed && !hasEnvPasscode && (
                  <button
                    type="button"
                    onClick={() => switchTab('claim')}
                    className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      mode === 'claim' ? 'bg-white text-[#9A6B2F] shadow-xs' : 'text-[#525866]'
                    }`}
                  >
                    Superadmin
                  </button>
                )}
              </div>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              {forgotSuccessMsg && (
                <div className="p-3 bg-[#ECFDF5] border border-[#A7F3D0] rounded-lg text-xs text-[#065F46] font-medium">
                  {forgotSuccessMsg}
                </div>
              )}

              {mode === 'claim' && (
                <div className="p-3 bg-[#FAF7F2] border border-[#E8DFD1] rounded-lg text-xs text-[#525866] flex items-start gap-2.5">
                  <ShieldCheck className="w-4 h-4 text-[#9A6B2F] shrink-0 mt-0.5" />
                  <span>Primer arranque: reclama el rol de Superadministrador global. Esta acción se bloquea automáticamente tras completarse.</span>
                </div>
              )}

              {mode === 'register' && inviteDetails && (
                <div className="p-3 bg-[#FAF7F2] border border-[#E8DFD1] rounded-lg text-xs text-[#525866] space-y-1">
                  <div className="flex items-center gap-2 font-semibold text-[#121316]">
                    <Mail className="w-4 h-4 text-[#9A6B2F] shrink-0" />
                    <span>
                      {t('auth.inviteBanner', {
                        role:
                          inviteDetails.role === 'barbershop_admin'
                            ? t('auth.roleShop')
                            : inviteDetails.role === 'independent_pro'
                            ? t('auth.inviteHomePro')
                            : t('auth.roleClient'),
                      })}
                    </span>
                  </div>
                  {inviteDetails.customMessage && (
                    <p className="text-[11px] text-[#525866] pl-6">{inviteDetails.customMessage}</p>
                  )}
                </div>
              )}

              {mode === 'register' && (
                <div>
                  <label className="block text-xs font-medium text-[#525866] mb-1.5">{t('auth.accountType')}</label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {[
                      { id: 'client', label: t('auth.roleClient') },
                      { id: 'independent_pro', label: t('auth.rolePro') },
                      { id: 'barbershop_admin', label: t('auth.roleShop') },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={Boolean(inviteDetails)}
                        onClick={() => setRole(opt.id as typeof role)}
                        className={`py-2 px-2 text-xs font-medium rounded-lg border transition-colors ${
                          role === opt.id
                            ? 'border-[#121316] bg-[#121316] text-white'
                            : 'border-[#E6E5E1] text-[#525866] hover:border-[#121316]'
                        } ${inviteDetails && role !== opt.id ? 'opacity-45 cursor-not-allowed' : ''}`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {(mode === 'register' || mode === 'claim') && (
                <div>
                  <label className="block text-xs font-medium text-[#525866] mb-1">{t('auth.fullName')}</label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Álvaro Mendoza"
                    className="w-full px-3 py-2 text-sm border border-[#D8D7D2] rounded-lg focus:outline-none focus:border-[#121316]"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-[#525866] mb-1">{t('auth.email')}</label>
                <input
                  type="email"
                  required
                  readOnly={mode === 'register' && Boolean(inviteDetails)}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  className={`w-full px-3 py-2 text-sm border border-[#D8D7D2] rounded-lg focus:outline-none focus:border-[#121316] ${
                    mode === 'register' && inviteDetails ? 'bg-[#F8F7F4] text-[#525866]' : ''
                  }`}
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#525866] mb-1">{t('auth.password')}</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={t('auth.passwordMin')}
                  className="w-full px-3 py-2 text-sm border border-[#D8D7D2] rounded-lg focus:outline-none focus:border-[#121316]"
                />
                {mode === 'login' && (
                  <div className="mt-1.5 flex justify-end">
                    <button
                      type="button"
                      onClick={() => switchTab('forgot')}
                      className="text-xs font-medium text-[#525866] hover:text-[#121316] underline cursor-pointer"
                    >
                      {t('auth.forgotLink')}
                    </button>
                  </div>
                )}
              </div>

              {mode === 'register' && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#525866] mb-1">
                      {role === 'barbershop_admin' || role === 'independent_pro'
                        ? t('auth.phoneRequired')
                        : t('auth.phone')}
                    </label>
                    <input
                      type="tel"
                      required={role === 'barbershop_admin' || role === 'independent_pro'}
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+34 600 000 000"
                      className="w-full px-3 py-2 text-sm border border-[#D8D7D2] rounded-lg focus:outline-none focus:border-[#121316]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#525866] mb-1">{t('auth.city')}</label>
                    <input
                      type="text"
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-[#D8D7D2] rounded-lg focus:outline-none focus:border-[#121316]"
                    />
                  </div>
                </div>
              )}

              {mode === 'register' && role === 'barbershop_admin' && (
                <div className="space-y-3 pt-1">
                  <div>
                    <label className="block text-xs font-medium text-[#525866] mb-1">{t('auth.shopName')}</label>
                    <input
                      type="text"
                      required
                      value={shopName}
                      onChange={(e) => setShopName(e.target.value)}
                      placeholder="Barber Club"
                      className="w-full px-3 py-2 text-sm border border-[#D8D7D2] rounded-lg focus:outline-none focus:border-[#121316]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#525866] mb-1">{t('auth.mainAddress')}</label>
                    <input
                      type="text"
                      required
                      value={addressLine}
                      onChange={(e) => setAddressLine(e.target.value)}
                      placeholder="Calle Gran Vía, 24"
                      className="w-full px-3 py-2 text-sm border border-[#D8D7D2] rounded-lg focus:outline-none focus:border-[#121316]"
                    />
                  </div>
                </div>
              )}

              {mode === 'register' && (
                <div className="space-y-2.5 pt-1 border-t border-[#F0EFEA] text-xs text-[#525866]">
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={acceptPrivacy}
                      onChange={(e) => setAcceptPrivacy(e.target.checked)}
                      className="mt-0.5 w-4 h-4 accent-[#121316] shrink-0 cursor-pointer"
                    />
                    <span className="leading-snug">
                      {t('auth.acceptPrivacyPrefix')}{' '}
                      <button
                        type="button"
                        onClick={() => onOpenLegal?.('privacy')}
                        className="underline font-semibold text-[#121316] cursor-pointer"
                      >
                        {t('auth.privacyLink')}
                      </button>{' '}
                      {t('auth.andThe')}{' '}
                      <button
                        type="button"
                        onClick={() => onOpenLegal?.('terms')}
                        className="underline font-semibold text-[#121316] cursor-pointer"
                      >
                        {t('auth.termsLink')}
                      </button>
                      . *
                    </span>
                  </label>
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={marketingConsent}
                      onChange={(e) => setMarketingConsent(e.target.checked)}
                      className="mt-0.5 w-4 h-4 accent-[#121316] shrink-0 cursor-pointer"
                    />
                    <span className="leading-snug">{t('auth.marketingConsent')}</span>
                  </label>
                </div>
              )}

              {error && <p className="text-xs text-[#DC2626] font-medium">{error}</p>}

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 bg-[#121316] text-white text-sm font-medium rounded-lg hover:bg-[#272A30] transition-colors disabled:opacity-60 cursor-pointer"
              >
                {loading
                  ? t('auth.processing')
                  : mode === 'login'
                  ? t('auth.enterBtn')
                  : mode === 'claim'
                  ? t('auth.claimBtn')
                  : t('auth.registerBtn')}
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
