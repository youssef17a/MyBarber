import { FormEvent, useEffect, useState } from 'react';
import { Check, Copy, Download, KeyRound, Lock, RefreshCw, ShieldAlert, ShieldCheck } from 'lucide-react';
import { AuthUser } from '../types';
import { apiFetch } from '../lib/api';

interface SecurityMfaPanelProps {
  user: AuthUser;
  onUserUpdate: (u: AuthUser) => void;
  notifyOk: (msg: string) => void;
  setErrorMsg: (msg: string) => void;
}

export function SecurityMfaPanel({ user, onUserUpdate, notifyOk, setErrorMsg }: SecurityMfaPanelProps) {
  const [mfaEnabled, setMfaEnabled] = useState<boolean>(Boolean(user.mfaEnabled));
  const [verifiedAt, setVerifiedAt] = useState<string | null>(null);
  const [remainingCodes, setRemainingCodes] = useState<number>(0);
  const [loadingStatus, setLoadingStatus] = useState(true);

  // Setup state
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [manualSecret, setManualSecret] = useState<string>('');
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [verifyCode, setVerifyCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);

  // Regenerate / Disable state
  const [regenCode, setRegenCode] = useState('');
  const [disablePassword, setDisablePassword] = useState('');
  const [disableCode, setDisableCode] = useState('');

  // Change password state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [changingPass, setChangingPass] = useState(false);

  const loadMfaStatus = async () => {
    setLoadingStatus(true);
    try {
      const res = await apiFetch<{ enabled: boolean; verifiedAt: string | null; remainingRecoveryCodes: number }>(
        '/auth/mfa/status'
      );
      setMfaEnabled(res.enabled);
      setVerifiedAt(res.verifiedAt);
      setRemainingCodes(res.remainingRecoveryCodes);
      if (Boolean(user.mfaEnabled) !== res.enabled) {
        onUserUpdate({ ...user, mfaEnabled: res.enabled });
      }
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setLoadingStatus(false);
    }
  };

  useEffect(() => {
    loadMfaStatus();
  }, [user.id]);

  const startSetup = async () => {
    setBusy(true);
    setErrorMsg('');
    try {
      const res = await apiFetch<{ qrDataUrl: string; manualSecret: string }>('/auth/mfa/setup', {
        method: 'POST',
      });
      setQrDataUrl(res.qrDataUrl);
      setManualSecret(res.manualSecret);
      setRecoveryCodes(null);
      setVerifyCode('');
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const confirmEnable = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg('');
    try {
      const res = await apiFetch<{ ok: boolean; recoveryCodes: string[] }>('/auth/mfa/enable', {
        method: 'POST',
        body: JSON.stringify({ code: verifyCode.trim() }),
      });
      setQrDataUrl(null);
      setManualSecret('');
      setVerifyCode('');
      setRecoveryCodes(res.recoveryCodes);
      setMfaEnabled(true);
      setRemainingCodes(res.recoveryCodes.length);
      onUserUpdate({ ...user, mfaEnabled: true });
      notifyOk('Autenticación en dos pasos (MFA) activada correctamente. Guarda tus códigos de recuperación.');
      await loadMfaStatus();
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleRegenerateCodes = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg('');
    try {
      const res = await apiFetch<{ ok: boolean; recoveryCodes: string[] }>('/auth/mfa/recovery-codes/regenerate', {
        method: 'POST',
        body: JSON.stringify({ code: regenCode.trim() }),
      });
      setRecoveryCodes(res.recoveryCodes);
      setRegenCode('');
      setRemainingCodes(res.recoveryCodes.length);
      notifyOk('Nuevos códigos de recuperación generados. Los anteriores han quedado invalidados.');
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleDisableMfa = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg('');
    try {
      await apiFetch('/auth/mfa/disable', {
        method: 'POST',
        body: JSON.stringify({ password: disablePassword, code: disableCode.trim() }),
      });
      setDisablePassword('');
      setDisableCode('');
      setRecoveryCodes(null);
      setMfaEnabled(false);
      onUserUpdate({ ...user, mfaEnabled: false });
      notifyOk('Autenticación en dos pasos (MFA) desactivada.');
      await loadMfaStatus();
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      setErrorMsg('La nueva contraseña y su confirmación no coinciden.');
      return;
    }
    setChangingPass(true);
    setErrorMsg('');
    try {
      await apiFetch('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      notifyOk('Contraseña de acceso actualizada correctamente.');
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setChangingPass(false);
    }
  };

  const downloadRecoveryTxt = (codes: string[]) => {
    const text = [
      `MYBARBER - Códigos de recuperación MFA`,
      `Cuenta: ${user.email}`,
      `Generado: ${new Date().toLocaleString('es-ES')}`,
      ``,
      `Guarda estos códigos en un lugar seguro. Cada código solo puede usarse una vez:`,
      ...codes.map((c, idx) => `${idx + 1}. ${c}`),
    ].join('\n');
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mybarber-mfa-recovery-${user.email.split('@')[0]}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const copySecret = () => {
    navigator.clipboard?.writeText(manualSecret).catch(() => {});
    setCopiedSecret(true);
    setTimeout(() => setCopiedSecret(false), 2000);
  };

  const isAdminRole = user.role === 'superadmin' || user.role === 'barbershop_admin';

  return (
    <div className="space-y-6">
      {/* MFA Status Card */}
      <div className="p-5 bg-white border border-[#E6E5E1] rounded-xl space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 className="font-display font-semibold text-[#121316] flex items-center gap-2">
              {mfaEnabled ? (
                <ShieldCheck className="w-5 h-5 text-[#15803D]" />
              ) : (
                <ShieldAlert className="w-5 h-5 text-[#9A6B2F]" />
              )}
              Autenticación en Dos Pasos (MFA / TOTP)
            </h2>
            <p className="text-xs text-[#525866]">
              Protege tu cuenta con códigos temporales de 6 dígitos compatibles con Google Authenticator, Authy o 1Password.
            </p>
          </div>
          <span
            className={`px-3 py-1 rounded-lg text-xs font-semibold ${
              mfaEnabled ? 'bg-emerald-50 text-[#15803D] border border-emerald-200' : 'bg-[#FAF7F2] text-[#9A6B2F] border border-[#E8DFD1]'
            }`}
          >
            {loadingStatus ? 'Comprobando...' : mfaEnabled ? 'MFA Activo' : 'MFA Desactivado'}
          </span>
        </div>

        {!mfaEnabled && isAdminRole && !qrDataUrl && (
          <div className="p-3 bg-[#FAF7F2] border border-[#E8DFD1] rounded-lg text-xs text-[#525866]">
            Recomendación de seguridad para administradores: activa MFA para proteger cobros, reembolsos y configuración del servidor.
          </div>
        )}

        {!mfaEnabled && !qrDataUrl && (
          <div>
            <button
              type="button"
              disabled={busy}
              onClick={startSetup}
              className="inline-flex items-center gap-2 px-4 py-2 bg-[#121316] text-white text-xs font-medium rounded-lg hover:bg-[#272A30] disabled:opacity-60 cursor-pointer"
            >
              <KeyRound className="w-3.5 h-3.5" />
              {busy ? 'Generando clave...' : 'Configurar MFA ahora'}
            </button>
          </div>
        )}

        {/* Active Setup Step */}
        {qrDataUrl && !mfaEnabled && (
          <div className="grid md:grid-cols-12 gap-6 pt-3 border-t border-[#F0EFEA] items-center">
            <div className="md:col-span-4 flex flex-col items-center p-4 bg-[#F8F8F7] border border-[#E6E5E1] rounded-xl">
              <img src={qrDataUrl} alt="Código QR MFA MYBARBER" className="w-44 h-44 bg-white p-2 rounded-lg border border-[#E6E5E1]" />
              <p className="text-[11px] text-[#525866] text-center mt-2">Escanea con tu app autenticadora</p>
            </div>
            <form onSubmit={confirmEnable} className="md:col-span-8 space-y-4">
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-[#121316]">1. Clave manual (si no puedes escanear el QR)</p>
                <div className="flex items-center gap-2">
                  <code className="flex-1 px-3 py-2 bg-[#F8F8F7] border border-[#D8D7D2] rounded-lg font-mono-num text-xs text-[#121316] select-all">
                    {manualSecret}
                  </code>
                  <button
                    type="button"
                    onClick={copySecret}
                    className="inline-flex items-center gap-1 px-3 py-2 border border-[#D8D7D2] text-xs rounded-lg hover:border-[#121316] cursor-pointer"
                  >
                    {copiedSecret ? <Check className="w-3.5 h-3.5 text-[#15803D]" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedSecret ? 'Copiada' : 'Copiar'}
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#121316]">2. Introduce el código de 6 dígitos para confirmar</label>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    required
                    maxLength={6}
                    value={verifyCode}
                    onChange={(e) => setVerifyCode(e.target.value.replace(/\D/g, ''))}
                    placeholder="000000"
                    className="w-40 px-3 py-2 text-center font-mono-num text-sm tracking-widest border border-[#D8D7D2] rounded-lg focus:outline-none focus:border-[#121316]"
                  />
                  <button
                    type="submit"
                    disabled={busy || verifyCode.length < 6}
                    className="px-4 py-2 bg-[#15803D] text-white text-xs font-medium rounded-lg hover:opacity-90 disabled:opacity-50 cursor-pointer"
                  >
                    {busy ? 'Activando...' : 'Verificar y activar MFA'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setQrDataUrl(null);
                      setManualSecret('');
                    }}
                    className="px-3 py-2 border border-[#D8D7D2] text-xs text-[#525866] rounded-lg cursor-pointer"
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            </form>
          </div>
        )}

        {/* Recovery codes shown immediately after enabling or regenerating */}
        {recoveryCodes && (
          <div className="p-4 bg-[#FAF7F2] border border-[#E8DFD1] rounded-xl space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-bold text-[#121316]">Códigos de recuperación de un solo uso</p>
                <p className="text-[11px] text-[#525866]">Guárdalos ahora. No se volverán a mostrar en texto plano.</p>
              </div>
              <button
                type="button"
                onClick={() => downloadRecoveryTxt(recoveryCodes)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#121316] text-white text-xs font-medium rounded-lg cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> Descargar .txt
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {recoveryCodes.map((rc) => (
                <code key={rc} className="px-2.5 py-1.5 bg-white border border-[#E6E5E1] rounded text-center font-mono-num text-xs font-semibold text-[#121316]">
                  {rc}
                </code>
              ))}
            </div>
          </div>
        )}

        {/* Active MFA Management */}
        {mfaEnabled && (
          <div className="pt-4 border-t border-[#F0EFEA] grid md:grid-cols-2 gap-5">
            <form onSubmit={handleRegenerateCodes} className="p-4 bg-[#F8F8F7] border border-[#E6E5E1] rounded-xl space-y-3">
              <div>
                <p className="text-xs font-semibold text-[#121316]">Códigos de recuperación restantes: {remainingCodes}</p>
                <p className="text-[11px] text-[#525866]">
                  {verifiedAt ? `Activo desde ${new Date(verifiedAt).toLocaleDateString('es-ES')}. ` : ''}
                  Genera 8 códigos nuevos si perdiste los anteriores.
                </p>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  required
                  maxLength={6}
                  value={regenCode}
                  onChange={(e) => setRegenCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="Código 6 dígitos"
                  className="flex-1 px-3 py-1.5 text-xs font-mono-num bg-white border border-[#D8D7D2] rounded-lg"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#121316] text-xs font-medium rounded-lg hover:bg-[#121316] hover:text-white cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Regenerar
                </button>
              </div>
            </form>

            <form onSubmit={handleDisableMfa} className="p-4 bg-white border border-red-200 rounded-xl space-y-2.5">
              <p className="text-xs font-semibold text-[#DC2626]">Desactivar MFA</p>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="password"
                  required
                  value={disablePassword}
                  onChange={(e) => setDisablePassword(e.target.value)}
                  placeholder="Contraseña actual"
                  className="px-2.5 py-1.5 text-xs border border-[#D8D7D2] rounded-lg"
                />
                <input
                  type="text"
                  required
                  value={disableCode}
                  onChange={(e) => setDisableCode(e.target.value.toUpperCase())}
                  placeholder="Código MFA"
                  className="px-2.5 py-1.5 text-xs font-mono-num border border-[#D8D7D2] rounded-lg"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="px-3 py-1.5 bg-[#DC2626] text-white text-xs font-medium rounded-lg cursor-pointer disabled:opacity-60"
              >
                Desactivar verificación en dos pasos
              </button>
            </form>
          </div>
        )}
      </div>

      {/* Password Change Card */}
      <form onSubmit={handleChangePassword} className="p-5 bg-white border border-[#E6E5E1] rounded-xl space-y-4">
        <div className="space-y-1">
          <h3 className="font-display font-semibold text-[#121316] flex items-center gap-2">
            <Lock className="w-4 h-4 text-[#9A6B2F]" /> Cambiar Contraseña de Acceso
          </h3>
          <p className="text-xs text-[#525866]">Actualiza tu contraseña periódicamente para mantener segura tu sesión.</p>
        </div>
        <div className="grid sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs text-[#525866] mb-1">Contraseña actual</label>
            <input
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-[#D8D7D2] rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs text-[#525866] mb-1">Nueva contraseña (mín. 6)</label>
            <input
              type="password"
              required
              minLength={6}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-[#D8D7D2] rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs text-[#525866] mb-1">Repetir nueva contraseña</label>
            <input
              type="password"
              required
              minLength={6}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-[#D8D7D2] rounded-lg"
            />
          </div>
        </div>
        <button
          type="submit"
          disabled={changingPass}
          className="px-4 py-2 bg-[#121316] text-white text-xs font-medium rounded-lg hover:bg-[#272A30] disabled:opacity-60 cursor-pointer"
        >
          {changingPass ? 'Actualizando...' : 'Actualizar contraseña'}
        </button>
      </form>
    </div>
  );
}
