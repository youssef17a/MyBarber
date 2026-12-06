import { FormEvent, useEffect, useState } from 'react';
import { X, ShieldCheck, KeyRound, ArrowLeft } from 'lucide-react';
import { AuthUser } from '../types';
import { apiFetch, setAuthToken } from '../lib/api';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (user: AuthUser) => void;
}

export function AuthModal({ isOpen, onClose, onSuccess }: AuthModalProps) {
  const [mode, setMode] = useState<'login' | 'register' | 'claim'>('login');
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
  const [mfaTicket, setMfaTicket] = useState<string | null>(null);
  const [mfaHintName, setMfaHintName] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) {
      setMfaTicket(null);
      setMfaCode('');
      setError('');
      return;
    }
    apiFetch<{ superadminClaimed: boolean; hasEnvPasscode?: boolean }>('/auth/bootstrap-status')
      .then((res) => {
        setSuperadminClaimed(res.superadminClaimed);
        setHasEnvPasscode(Boolean(res.hasEnvPasscode));
      })
      .catch(() => {});
  }, [isOpen]);

  if (!isOpen) return null;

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

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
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
      } else {
        const res = await apiFetch<{ token: string; user: AuthUser }>('/auth/register', {
          method: 'POST',
          body: JSON.stringify({ email, password, fullName, phone, role, shopName, city, addressLine }),
        });
        setAuthToken(res.token);
        onSuccess(res.user);
        onClose();
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div className="bg-white border border-[#E6E5E1] rounded-xl w-full max-w-md shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#E6E5E1]">
          <h2 className="font-display text-lg font-semibold text-[#121316]">
            {mfaTicket
              ? 'Verificación en dos pasos (MFA)'
              : mode === 'login'
              ? 'Iniciar sesión'
              : mode === 'claim'
              ? 'Configurar Superadministrador'
              : 'Crear cuenta MYBARBER'}
          </h2>
          <button type="button" onClick={onClose} className="p-1.5 text-[#525866] hover:text-[#121316] rounded-lg" aria-label="Cerrar">
            <X className="w-5 h-5" />
          </button>
        </div>

        {mfaTicket ? (
          <form onSubmit={handleMfaSubmit} className="p-6 space-y-4">
            <div className="p-3 bg-[#FAF7F2] border border-[#E8DFD1] rounded-lg text-xs text-[#525866] flex items-start gap-2.5">
              <KeyRound className="w-4 h-4 text-[#9A6B2F] shrink-0 mt-0.5" />
              <span>
                Introduce el código de 6 dígitos de tu app autenticadora para <strong className="text-[#121316]">{mfaHintName}</strong> (o un código de recuperación de un solo uso).
              </span>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#525866] mb-1">Código de verificación</label>
              <input
                type="text"
                required
                autoFocus
                value={mfaCode}
                onChange={(e) => setMfaCode(e.target.value.toUpperCase())}
                placeholder="123456 o XXXX-XXXX"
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
                <ArrowLeft className="w-3.5 h-3.5" /> Volver
              </button>
              <button
                type="submit"
                disabled={loading}
                className="flex-1 py-2.5 px-4 bg-[#121316] text-white text-sm font-medium rounded-lg hover:bg-[#272A30] transition-colors disabled:opacity-60 cursor-pointer"
              >
                {loading ? 'Verificando...' : 'Verificar y entrar'}
              </button>
            </div>
          </form>
        ) : (
          <>
            <div className="px-6 pt-4">
              <div className="flex gap-1 p-1 bg-[#F3F2EF] rounded-lg">
                <button
                  type="button"
                  onClick={() => { setMode('login'); setError(''); }}
                  className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    mode === 'login' ? 'bg-white text-[#121316] shadow-xs' : 'text-[#525866]'
                  }`}
                >
                  Entrar
                </button>
                <button
                  type="button"
                  onClick={() => { setMode('register'); setError(''); }}
                  className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    mode === 'register' ? 'bg-white text-[#121316] shadow-xs' : 'text-[#525866]'
                  }`}
                >
                  Registrarse
                </button>
                {!superadminClaimed && !hasEnvPasscode && (
                  <button
                    type="button"
                    onClick={() => { setMode('claim'); setError(''); }}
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
              {mode === 'claim' && (
                <div className="p-3 bg-[#FAF7F2] border border-[#E8DFD1] rounded-lg text-xs text-[#525866] flex items-start gap-2.5">
                  <ShieldCheck className="w-4 h-4 text-[#9A6B2F] shrink-0 mt-0.5" />
                  <span>Primer arranque: reclama el rol de Superadministrador global. Esta acción se bloquea automáticamente tras completarse.</span>
                </div>
              )}

              {mode === 'register' && (
                <div>
                  <label className="block text-xs font-medium text-[#525866] mb-1.5">Tipo de cuenta</label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {[
                      { id: 'client', label: 'Cliente' },
                      { id: 'independent_pro', label: 'Profesional' },
                      { id: 'barbershop_admin', label: 'Barbería' },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setRole(opt.id as typeof role)}
                        className={`py-2 px-2 text-xs font-medium rounded-lg border transition-colors ${
                          role === opt.id
                            ? 'border-[#121316] bg-[#121316] text-white'
                            : 'border-[#E6E5E1] text-[#525866] hover:border-[#121316]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {(mode === 'register' || mode === 'claim') && (
                <div>
                  <label className="block text-xs font-medium text-[#525866] mb-1">Nombre completo</label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Ej. Álvaro Mendoza"
                    className="w-full px-3 py-2 text-sm border border-[#D8D7D2] rounded-lg focus:outline-none focus:border-[#121316]"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-[#525866] mb-1">Correo electrónico</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="correo@ejemplo.es"
                  className="w-full px-3 py-2 text-sm border border-[#D8D7D2] rounded-lg focus:outline-none focus:border-[#121316]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#525866] mb-1">Contraseña</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Mínimo 6 caracteres"
                  className="w-full px-3 py-2 text-sm border border-[#D8D7D2] rounded-lg focus:outline-none focus:border-[#121316]"
                />
              </div>

              {mode === 'register' && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#525866] mb-1">Teléfono</label>
                    <input
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+34 600 000 000"
                      className="w-full px-3 py-2 text-sm border border-[#D8D7D2] rounded-lg focus:outline-none focus:border-[#121316]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#525866] mb-1">Ciudad</label>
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
                    <label className="block text-xs font-medium text-[#525866] mb-1">Nombre de la barbería</label>
                    <input
                      type="text"
                      required
                      value={shopName}
                      onChange={(e) => setShopName(e.target.value)}
                      placeholder="Ej. Cortesía Barber Club"
                      className="w-full px-3 py-2 text-sm border border-[#D8D7D2] rounded-lg focus:outline-none focus:border-[#121316]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#525866] mb-1">Dirección de la sede principal</label>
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
                  ? 'Procesando...'
                  : mode === 'login'
                  ? 'Entrar a MYBARBER'
                  : mode === 'claim'
                  ? 'Reclamar acceso Superadmin'
                  : 'Crear cuenta y entrar'}
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
