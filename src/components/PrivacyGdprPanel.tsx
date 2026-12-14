import { FormEvent, useEffect, useState } from 'react';
import { Download, FileCheck2, ShieldAlert, ShieldCheck, Trash2, CheckCircle2, Mail } from 'lucide-react';
import { AuthUser, GdprSummary } from '../types';
import { apiFetch, setAuthToken } from '../lib/api';
import { useI18n } from '../lib/i18n';

interface PrivacyGdprPanelProps {
  user: AuthUser;
  onUserUpdate: (u: AuthUser | null) => void;
  onAccountDeleted: () => void;
  notifyOk: (msg: string) => void;
  setErrorMsg: (msg: string) => void;
}

export function PrivacyGdprPanel({
  user,
  onUserUpdate,
  onAccountDeleted,
  notifyOk,
  setErrorMsg,
}: PrivacyGdprPanelProps) {
  const { t, intlLocale } = useI18n();
  const [summary, setSummary] = useState<GdprSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  // Account erasure form (Art. 17)
  const [erasePassword, setErasePassword] = useState('');
  const [eraseConfirm, setEraseConfirm] = useState('');

  const loadSummary = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<GdprSummary>('/gdpr/summary');
      setSummary(res);
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSummary();
  }, [user.id]);

  const handleAcceptPolicy = async () => {
    setBusyAction('policy');
    setErrorMsg('');
    try {
      const res = await apiFetch<{
        ok: boolean;
        gdprConsentAt: string;
        privacyPolicyVersion: string;
        marketingConsent: boolean;
      }>('/gdpr/accept-policy', {
        method: 'POST',
        body: JSON.stringify({ acceptPrivacy: true }),
      });
      onUserUpdate({
        ...user,
        gdprConsentAt: res.gdprConsentAt,
        privacyPolicyVersion: res.privacyPolicyVersion,
        currentPrivacyVersion: res.privacyPolicyVersion,
        marketingConsent: res.marketingConsent,
      });
      notifyOk(t('gdpr.reconsentOk'));
      await loadSummary();
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleMarketing = async (nextVal: boolean) => {
    setBusyAction('marketing');
    setErrorMsg('');
    try {
      await apiFetch<{ ok: boolean; marketingConsent: boolean }>('/gdpr/consents', {
        method: 'PATCH',
        body: JSON.stringify({ marketingConsent: nextVal }),
      });
      onUserUpdate({ ...user, marketingConsent: nextVal });
      notifyOk(nextVal ? t('gdpr.marketingOkOn') : t('gdpr.marketingOkOff'));
      await loadSummary();
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setBusyAction(null);
    }
  };

  const handleExportJson = async () => {
    setBusyAction('export');
    setErrorMsg('');
    try {
      const data = await apiFetch<unknown>('/gdpr/export');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `mybarber-rgpd-${user.id}.json`;
      a.click();
      URL.revokeObjectURL(url);
      notifyOk(t('gdpr.exportOk'));
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setBusyAction(null);
    }
  };

  const handleEraseAccount = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setBusyAction('erase');
    try {
      await apiFetch<{ ok: boolean }>('/gdpr/account', {
        method: 'DELETE',
        body: JSON.stringify({
          password: erasePassword,
          confirmText: eraseConfirm.trim(),
        }),
      });
      setAuthToken(null);
      onUserUpdate(null);
      onAccountDeleted();
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setBusyAction(null);
    }
  };

  if (loading && !summary) {
    return (
      <div className="p-6 bg-white border border-[#E6E5E1] rounded-xl text-xs text-[#525866]">
        Cargando preferencias RGPD...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header & Summary */}
      <div className="bg-white border border-[#E6E5E1] rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-display font-semibold text-base text-[#121316] flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#9A6B2F]" />
              {t('gdpr.title')}
            </h2>
            <p className="text-xs text-[#525866] mt-0.5">{t('gdpr.subtitle')}</p>
          </div>
          {summary && (
            <span
              className={`font-mono-num text-[11px] font-semibold px-2.5 py-1 rounded-md border ${
                summary.needsPolicyReconsent
                  ? 'bg-amber-50 border-amber-200 text-amber-800'
                  : 'bg-emerald-50 border-emerald-200 text-[#15803D]'
              }`}
            >
              {summary.needsPolicyReconsent ? t('gdpr.statusPending') : t('gdpr.statusActive')}
            </span>
          )}
        </div>

        {summary?.needsPolicyReconsent && (
          <div className="p-4 bg-[#FAF7F2] border border-[#E8DFD1] rounded-xl flex flex-wrap items-center justify-between gap-3 text-xs">
            <div>
              <p className="font-semibold text-[#121316]">
                {t('gdpr.reconsentTitle', { version: summary.currentPrivacyVersion })}
              </p>
              <p className="text-[#525866] mt-0.5">{t('gdpr.reconsentDesc')}</p>
            </div>
            <button
              type="button"
              disabled={busyAction === 'policy'}
              onClick={handleAcceptPolicy}
              className="px-4 py-2 bg-[#121316] text-white font-medium rounded-lg hover:bg-[#272A30] disabled:opacity-50 cursor-pointer"
            >
              {t('gdpr.reconsentBtn')}
            </button>
          </div>
        )}

        {summary && (
          <div className="grid sm:grid-cols-3 gap-3 text-xs">
            <div className="p-3 bg-[#F8F8F7] border border-[#E6E5E1] rounded-lg">
              <p className="text-[#525866]">{t('gdpr.policyVersion')}</p>
              <p className="font-mono-num font-semibold text-[#121316] mt-0.5">
                {summary.privacyPolicyVersion || '—'} / {summary.currentPrivacyVersion}
              </p>
              {summary.gdprConsentAt && (
                <p className="text-[11px] text-[#525866] mt-0.5">
                  {t('gdpr.acceptedAt')} {new Date(summary.gdprConsentAt).toLocaleDateString(intlLocale)}
                </p>
              )}
            </div>
            <div className="p-3 bg-[#F8F8F7] border border-[#E6E5E1] rounded-lg">
              <p className="text-[#525866]">{t('gdpr.retentionLabel')}</p>
              <p className="font-mono-num font-semibold text-[#121316] mt-0.5">
                {summary.retentionMonths} {t('gdpr.monthsUnit')}
              </p>
              <p className="text-[11px] text-[#525866] mt-0.5 truncate">{summary.controllerName}</p>
            </div>
            <div className="p-3 bg-[#F8F8F7] border border-[#E6E5E1] rounded-lg">
              <p className="text-[#525866]">{t('gdpr.dpoLabel')}</p>
              <a
                href={`mailto:${summary.dpoEmail}`}
                className="font-mono-num font-semibold text-[#121316] underline mt-0.5 block truncate"
              >
                {summary.dpoEmail}
              </a>
            </div>
          </div>
        )}
      </div>

      {/* Marketing & Portability */}
      <div className="grid md:grid-cols-2 gap-4">
        <div className="bg-white border border-[#E6E5E1] rounded-xl p-5 flex flex-col justify-between gap-4 text-xs">
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display font-semibold text-sm text-[#121316] flex items-center gap-2">
                <Mail className="w-4 h-4 text-[#9A6B2F]" /> {t('gdpr.marketingTitle')}
              </h3>
              <span
                className={`font-medium ${
                  summary?.marketingConsent ? 'text-[#15803D]' : 'text-[#525866]'
                }`}
              >
                {summary?.marketingConsent ? t('gdpr.marketingEnabled') : t('gdpr.marketingDisabled')}
              </span>
            </div>
            <p className="text-[#525866]">{t('gdpr.marketingDesc')}</p>
          </div>
          <button
            type="button"
            disabled={busyAction === 'marketing'}
            onClick={() => handleToggleMarketing(!summary?.marketingConsent)}
            className="w-full py-2 px-3 border border-[#121316] text-[#121316] font-medium rounded-lg hover:bg-[#121316] hover:text-white transition-colors disabled:opacity-50 cursor-pointer"
          >
            {summary?.marketingConsent ? t('gdpr.marketingToggleOff') : t('gdpr.marketingToggleOn')}
          </button>
        </div>

        <div className="bg-white border border-[#E6E5E1] rounded-xl p-5 flex flex-col justify-between gap-4 text-xs">
          <div className="space-y-1">
            <h3 className="font-display font-semibold text-sm text-[#121316] flex items-center gap-2">
              <FileCheck2 className="w-4 h-4 text-[#9A6B2F]" /> {t('gdpr.exportTitle')}
            </h3>
            <p className="text-[#525866]">{t('gdpr.exportDesc')}</p>
          </div>
          <button
            type="button"
            disabled={busyAction === 'export'}
            onClick={handleExportJson}
            className="w-full inline-flex items-center justify-center gap-2 py-2 px-3 bg-[#121316] text-white font-medium rounded-lg hover:bg-[#272A30] disabled:opacity-50 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> {t('gdpr.exportBtn')}
          </button>
        </div>
      </div>

      {/* Personal Consent Audit Log */}
      <div className="bg-white border border-[#E6E5E1] rounded-xl p-5 space-y-3">
        <h3 className="font-display font-semibold text-sm text-[#121316]">{t('gdpr.logsTitle')}</h3>
        {!summary || summary.consentLogs.length === 0 ? (
          <p className="text-xs text-[#525866]">{t('gdpr.logsEmpty')}</p>
        ) : (
          <div className="divide-y divide-[#F0EFEA] max-h-56 overflow-y-auto text-xs">
            {summary.consentLogs.map((log) => (
              <div key={log.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CheckCircle2
                    className={`w-3.5 h-3.5 shrink-0 ${
                      log.granted ? 'text-[#15803D]' : 'text-[#DC2626]'
                    }`}
                  />
                  <span className="font-medium text-[#121316]">
                    {log.consent_type === 'privacy_terms'
                      ? 'Privacidad y Condiciones'
                      : log.consent_type === 'marketing'
                      ? 'Comunicaciones comerciales'
                      : log.consent_type}
                  </span>
                  <span className={log.granted ? 'text-[#15803D]' : 'text-[#DC2626]'}>
                    · {log.granted ? 'Otorgado' : 'Retirado'}
                  </span>
                  <span className="font-mono-num text-[#525866]">({log.policy_version})</span>
                </div>
                <span className="font-mono-num text-[#525866]">
                  {new Date(log.created_at).toLocaleString(intlLocale)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Right to Erasure / Account Deletion */}
      <form
        onSubmit={handleEraseAccount}
        className="bg-white border border-red-200 rounded-xl p-5 space-y-4 text-xs"
      >
        <div className="flex items-start gap-2.5">
          <ShieldAlert className="w-4 h-4 text-[#DC2626] shrink-0 mt-0.5" />
          <div>
            <h3 className="font-display font-semibold text-sm text-[#DC2626]">{t('gdpr.eraseTitle')}</h3>
            <p className="text-[#525866] mt-0.5">{t('gdpr.eraseDesc')}</p>
          </div>
        </div>

        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[#525866] mb-1">{t('gdpr.erasePassword')}</label>
            <input
              type="password"
              required
              value={erasePassword}
              onChange={(e) => setErasePassword(e.target.value)}
              placeholder="••••••••"
              className="w-full px-3 py-2 border border-[#D8D7D2] rounded-lg focus:outline-none focus:border-[#DC2626]"
            />
          </div>
          <div>
            <label className="block text-[#525866] mb-1">{t('gdpr.eraseConfirmLabel')}</label>
            <input
              type="text"
              required
              value={eraseConfirm}
              onChange={(e) => setEraseConfirm(e.target.value.toUpperCase())}
              placeholder="ELIMINAR"
              className="w-full px-3 py-2 font-mono-num border border-[#D8D7D2] rounded-lg focus:outline-none focus:border-[#DC2626]"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={busyAction === 'erase' || eraseConfirm.trim().toUpperCase() !== 'ELIMINAR' || !erasePassword}
          className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#DC2626] text-white font-medium rounded-lg hover:bg-[#B91C1C] disabled:opacity-50 cursor-pointer"
        >
          <Trash2 className="w-3.5 h-3.5" />
          {busyAction === 'erase' ? t('gdpr.erasing') : t('gdpr.eraseBtn')}
        </button>
      </form>
    </div>
  );
}
