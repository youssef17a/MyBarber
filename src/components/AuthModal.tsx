import { FormEvent, useEffect, useState } from 'react';
import { X, ShieldCheck, KeyRound, ArrowLeft, Copy, Download, Check, Mail } from 'lucide-react';
import { AuthUser } from '../types';
import { apiFetch, setAuthToken } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { BrandIcon } from './BrandIcon';

interface AuthModalProps {
  isOpen: boolean;
  inviteToken?: string | null;
  onClearInvite?: () => void;
  onClose: () => void;
  onSuccess: (user: AuthUser) => void;
}

interface InviteDetails {
  email: string;
  role: 'client' | 'independent_pro' | 'barbershop_admin';
  customMessage?: string;
}

interface RegMfaSetup {
  regTicket: string;
  qrDataUrl: string;
  manualSecret: string;
  email: string;
}

interface RegMfaRecovery {
  token?: string;
  user: AuthUser;
  recoveryCodes: string[];
  pendingApproval?: boolean;
  emailSent?: boolean;
  emailError?: string | null;
}

export function AuthModal({ isOpen, inviteToken, onClearInvite, onClose, onSuccess }: AuthModalProps) {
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

  // Login MFA state
  const [mfaTicket, setMfaTicket] = useState<string | null>(null);
  const [mfaHintName, setMfaHintName] = useState('');
  const [mfaCode, setMfaCode] = useState('');

  // Registration MFA setup & recovery codes state
  const [regSetup, setRegSetup] = useState<RegMfaSetup | null>(null);
  const [regMfaCode, setRegMfaCode] = useState('');
  const [regRecovery, setRegRecovery] = useState<RegMfaRecovery | null>(null);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [copiedRecovery, setCopiedRecovery] = useState(false);

  // Forgot password via MFA state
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
      setRegSetup(null);
      setRegMfaCode('');
      setRegRecovery(null);
      setCopiedSecret(false);
      setCopiedRecovery(false);
      setForgotCode('');
      setForgotNewPassword('');
      setForgotConfirmPassword('');
      setForgotSuccessMsg('');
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
    }
  }, [isOpen, inviteToken]);

  if (!isOpen) return null;

  const switchTab = (nextMode: 'login' | 'register' | 'claim' | 'forgot') => {
    setMode(nextMode);
    setError('');
    setForgotSuccessMsg('');
    setRegSetup(null);
    setRegMfaCode('');
    setRegRecovery(null);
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

  const handleRegMfaVerify = async (e: FormEvent) => {
    e.preventDefault();
    if (!regSetup) return;
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch<{
        token?: string;
        user: AuthUser;
        recoveryCodes: string[];
        pendingApproval?: boolean;
        emailSent?: boolean;
        emailError?: string | null;
      }>('/auth/register/verify-mfa', {
        method: 'POST',
        body: JSON.stringify({ regTicket: regSetup.regTicket, code: regMfaCode.trim() }),
      });
      setRegSetup(null);
      setRegMfaCode('');
      setRegRecovery({
        token: res.token,
        user: res.user,
        recoveryCodes: res.recoveryCodes || [],
        pendingApproval: Boolean(res.pendingApproval),
        emailSent: Boolean(res.emailSent),
        emailError: res.emailError || null,
      });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const handleCompleteRegRecovery = () => {
    if (!regRecovery) return;
    const { token, user, pendingApproval } = regRecovery;
    setRegRecovery(null);
    if (pendingApproval || !token) {
      setMode('login');
      onClose();
      return;
    }
    setAuthToken(token);
    onSuccess(user);
    onClose();
  };

  const handleCopySecret = async () => {
    if (!regSetup) return;
    try {
      await navigator.clipboard.writeText(regSetup.manualSecret);
      setCopiedSecret(true);
      setTimeout(() => setCopiedSecret(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleCopyRecoveryCodes = async () => {
    if (!regRecovery) return;
    try {
      await navigator.clipboard.writeText(regRecovery.recoveryCodes.join('\n'));
      setCopiedRecovery(true);
      setTimeout(() => setCopiedRecovery(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleDownloadRecoveryCodes = () => {
    if (!regRecovery) return;
    const content = `MYBARBER - Recovery Codes (${regRecovery.user.email})\n\n${regRecovery.recoveryCodes.join('\n')}\n`;
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'mybarber-recovery-codes.txt';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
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
      const res = await apiFetch<{ ok: boolean; message: string }>('/auth/forgot-password/mfa-reset', {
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
        const res = await apiFetch<{
          mfaSetupRequired?: boolean;
          regTicket?: string;
          qrDataUrl?: string;
          manualSecret?: string;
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
            inviteToken: inviteDetails && inviteToken ? inviteToken : undefined,
          }),
        });
        if (res.mfaSetupRequired && res.regTicket && res.qrDataUrl && res.manualSecret) {
          setRegSetup({
            regTicket: res.regTicket,
            qrDataUrl: res.qrDataUrl,
            manualSecret: res.manualSecret,
            email: res.email || email,
          });
          setRegMfaCode('');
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
    : regRecovery
    ? t('auth.regRecoveryTitle')
    : regSetup
    ? t('auth.regMfaTitle')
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
        ) : regRecovery ? (
          <div className="p-6 space-y-4">
            {regRecovery.pendingApproval && (
              <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 space-y-1.5">
                <p className="font-semibold text-sm text-[#121316]">{t('auth.pendingTitle')}</p>
                <p>{t('auth.pendingDesc')}</p>
                {regRecovery.emailSent ? (
                  <p className="text-[#15803D] font-medium flex items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5 shrink-0" />
                    {t('auth.pendingEmailSent', { email: regRecovery.user.email })}
                  </p>
                ) : (
                  regRecovery.emailError && (
                    <p className="text-[11px] text-amber-800">{regRecovery.emailError}</p>
                  )
                )}
              </div>
            )}

            <div className="p-3 bg-[#FAF7F2] border border-[#E8DFD1] rounded-lg text-xs text-[#525866] flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-[#9A6B2F] shrink-0 mt-0.5" />
              <span>{t('auth.regRecoveryHint')}</span>
            </div>

            <div className="grid grid-cols-2 gap-2 bg-[#F8F7F4] border border-[#E6E5E1] rounded-lg p-3">
              {regRecovery.recoveryCodes.map((rc) => (
                <div
                  key={rc}
                  className="font-mono-num text-xs font-semibold text-[#121316] bg-white border border-[#E6E5E1] rounded px-2.5 py-1.5 text-center"
                >
                  {rc}
                </div>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopyRecoveryCodes}
                className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-medium border border-[#D8D7D2] rounded-lg text-[#121316] hover:bg-[#F8F7F4] cursor-pointer"
              >
                {copiedRecovery ? <Check className="w-3.5 h-3.5 text-[#16A34A]" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedRecovery ? 'OK' : 'Copiar'}
              </button>
              <button
                type="button"
                onClick={handleDownloadRecoveryCodes}
                className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-medium border border-[#D8D7D2] rounded-lg text-[#121316] hover:bg-[#F8F7F4] cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> .txt
              </button>
            </div>

            <button
              type="button"
              onClick={handleCompleteRegRecovery}
              className="w-full py-2.5 px-4 bg-[#121316] text-white text-sm font-medium rounded-lg hover:bg-[#272A30] transition-colors cursor-pointer"
            >
              {regRecovery.pendingApproval ? t('auth.pendingCloseBtn') : t('auth.regContinueBtn')}
            </button>
          </div>
        ) : regSetup ? (
          <form onSubmit={handleRegMfaVerify} className="p-6 space-y-4">
            <div className="p-3 bg-[#FAF7F2] border border-[#E8DFD1] rounded-lg text-xs text-[#525866] flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-[#9A6B2F] shrink-0 mt-0.5" />
              <span>{t('auth.regMfaHint', { email: regSetup.email })}</span>
            </div>

            <div className="flex flex-col items-center gap-3 p-4 bg-[#F8F7F4] border border-[#E6E5E1] rounded-xl">
              <img
                src={regSetup.qrDataUrl}
                alt="MFA QR"
                className="w-40 h-40 rounded-lg border border-[#E6E5E1] bg-white p-1.5"
              />
              <div className="w-full">
                <div className="text-[11px] font-medium text-[#525866] mb-1">{t('auth.regMfaManual')}</div>
                <div className="flex items-center gap-1.5">
                  <code className="flex-1 text-[11px] font-mono-num bg-white border border-[#D8D7D2] rounded px-2.5 py-1.5 text-[#121316] break-all select-all">
                    {regSetup.manualSecret}
                  </code>
                  <button
                    type="button"
                    onClick={handleCopySecret}
                    className="p-1.5 border border-[#D8D7D2] bg-white rounded hover:bg-[#F3F2EF] text-[#121316] cursor-pointer"
                    aria-label="Copiar clave"
                  >
                    {copiedSecret ? <Check className="w-4 h-4 text-[#16A34A]" /> : <Copy className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#525866] mb-1">{t('auth.mfaCodeLabel')}</label>
              <input
                type="text"
                inputMode="numeric"
                required
                autoFocus
                maxLength={6}
                value={regMfaCode}
                onChange={(e) => setRegMfaCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="123456"
                className="w-full px-3 py-2.5 text-center font-mono-num text-base tracking-widest border border-[#D8D7D2] rounded-lg focus:outline-none focus:border-[#121316]"
              />
            </div>

            {error && <p className="text-xs text-[#DC2626] font-medium">{error}</p>}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setRegSetup(null);
                  setRegMfaCode('');
                  setError('');
                }}
                className="inline-flex items-center gap-1 px-3 py-2.5 text-xs font-medium border border-[#D8D7D2] text-[#525866] rounded-lg hover:text-[#121316] cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> {t('auth.back')}
              </button>
              <button
                type="submit"
                disabled={loading || regMfaCode.length < 6}
                className="flex-1 py-2.5 px-4 bg-[#121316] text-white text-sm font-medium rounded-lg hover:bg-[#272A30] transition-colors disabled:opacity-60 cursor-pointer"
              >
                {loading ? t('auth.verifying') : t('auth.regMfaBtn')}
              </button>
            </div>
          </form>
        ) : mode === 'forgot' ? (
          <form onSubmit={handleForgotSubmit} className="p-6 space-y-4">
            <div className="p-3 bg-[#FAF7F2] border border-[#E8DFD1] rounded-lg text-xs text-[#525866] flex items-start gap-2.5">
              <KeyRound className="w-4 h-4 text-[#9A6B2F] shrink-0 mt-0.5" />
              <span>{t('auth.forgotHint')}</span>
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
              <label className="block text-xs font-medium text-[#525866] mb-1">{t('auth.forgotCodeLabel')}</label>
              <input
                type="text"
                required
                value={forgotCode}
                onChange={(e) => setForgotCode(e.target.value.toUpperCase())}
                placeholder="123456 / XXXX-XXXX"
                className="w-full px-3 py-2 text-center font-mono-num text-sm tracking-widest border border-[#D8D7D2] rounded-lg focus:outline-none focus:border-[#121316]"
              />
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
                {loading ? t('auth.processing') : t('auth.resetPasswordBtn')}
              </button>
            </div>
          </form>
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
