import { useEffect, useState } from 'react';
import { Cookie, SlidersHorizontal, X } from 'lucide-react';
import { LegalDocType } from '../types';
import { useI18n } from '../lib/i18n';

export const COOKIE_CONSENT_KEY = 'mybarber_cookie_consent_v1';

export interface CookieConsentState {
  essential: true;
  preferences: boolean;
  updatedAt: string;
}

function readCookieConsent(): CookieConsentState | null {
  try {
    const raw = localStorage.getItem(COOKIE_CONSENT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CookieConsentState>;
    if (typeof parsed.preferences === 'boolean' && parsed.updatedAt) {
      return { essential: true, preferences: parsed.preferences, updatedAt: parsed.updatedAt };
    }
  } catch {
    // ignore invalid storage
  }
  return null;
}

interface CookieBannerProps {
  forceOpenSettings?: boolean;
  onCloseSettings?: () => void;
  onOpenLegal: (doc: LegalDocType) => void;
}

export function CookieBanner({ forceOpenSettings = false, onCloseSettings, onOpenLegal }: CookieBannerProps) {
  const { t } = useI18n();
  const [saved, setSaved] = useState<CookieConsentState | null>(() => readCookieConsent());
  const [configuring, setConfiguring] = useState(false);
  const [prefsEnabled, setPrefsEnabled] = useState<boolean>(() => readCookieConsent()?.preferences ?? true);

  useEffect(() => {
    if (forceOpenSettings) {
      setPrefsEnabled(saved?.preferences ?? true);
      setConfiguring(true);
    }
  }, [forceOpenSettings, saved]);

  const persistChoice = (preferences: boolean) => {
    const next: CookieConsentState = {
      essential: true,
      preferences,
      updatedAt: new Date().toISOString(),
    };
    try {
      localStorage.setItem(COOKIE_CONSENT_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
    setSaved(next);
    setConfiguring(false);
    onCloseSettings?.();
  };

  if (saved && !configuring) return null;

  if (configuring) {
    return (
      <div className="fixed inset-0 z-[75] bg-black/45 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-4">
        <div className="bg-white border border-[#E6E5E1] rounded-xl w-full max-w-md shadow-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#E6E5E1] flex items-center justify-between">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-[#9A6B2F]" />
              <h3 className="font-display text-sm font-semibold text-[#121316]">{t('cookie.modalTitle')}</h3>
            </div>
            <button
              type="button"
              onClick={() => {
                setConfiguring(false);
                onCloseSettings?.();
              }}
              className="p-1 text-[#525866] hover:text-[#121316] rounded cursor-pointer"
              aria-label={t('legal.close')}
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-5 space-y-3 text-xs">
            <div className="p-3 bg-[#F8F8F7] border border-[#E6E5E1] rounded-lg flex items-start justify-between gap-3">
              <div>
                <p className="font-semibold text-[#121316]">{t('cookie.essentialTitle')}</p>
                <p className="text-[#525866] mt-0.5">{t('cookie.essentialDesc')}</p>
              </div>
              <span className="font-mono-num text-[11px] font-semibold text-[#15803D] shrink-0">{t('cookie.alwaysOn')}</span>
            </div>

            <label className="p-3 bg-white border border-[#E6E5E1] rounded-lg flex items-start justify-between gap-3 cursor-pointer">
              <div>
                <p className="font-semibold text-[#121316]">{t('cookie.prefsTitle')}</p>
                <p className="text-[#525866] mt-0.5">{t('cookie.prefsDesc')}</p>
              </div>
              <input
                type="checkbox"
                checked={prefsEnabled}
                onChange={(e) => setPrefsEnabled(e.target.checked)}
                className="mt-1 w-4 h-4 accent-[#121316] shrink-0 cursor-pointer"
              />
            </label>

            <p className="text-[11px] text-[#525866]">
              {t('cookie.policyNote')}{' '}
              <button
                type="button"
                onClick={() => onOpenLegal('cookies')}
                className="underline text-[#121316] font-medium cursor-pointer"
              >
                {t('legal.tabCookies')}
              </button>
              .
            </p>
          </div>

          <div className="px-5 py-3.5 border-t border-[#E6E5E1] bg-[#F8F8F7] flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => persistChoice(false)}
              className="px-3 py-1.5 text-xs font-medium border border-[#D8D7D2] bg-white text-[#121316] rounded-lg hover:border-[#121316] cursor-pointer"
            >
              {t('cookie.essentialOnly')}
            </button>
            <button
              type="button"
              onClick={() => persistChoice(prefsEnabled)}
              className="px-3.5 py-1.5 text-xs font-medium bg-[#121316] text-white rounded-lg hover:bg-[#272A30] cursor-pointer"
            >
              {t('cookie.savePrefs')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed bottom-3 inset-x-3 sm:bottom-4 sm:inset-x-6 z-[60] pointer-events-none">
      <div className="max-w-[1280px] mx-auto bg-white border border-[#E6E5E1] rounded-xl shadow-lg px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 pointer-events-auto">
        <div className="flex items-start gap-2.5 text-xs text-[#525866] min-w-0">
          <Cookie className="w-4 h-4 text-[#9A6B2F] shrink-0 mt-0.5" />
          <p className="leading-snug">
            <span className="font-semibold text-[#121316]">{t('cookie.bannerTitle')} </span>
            {t('cookie.bannerText')}{' '}
            <button
              type="button"
              onClick={() => onOpenLegal('cookies')}
              className="underline text-[#121316] font-medium cursor-pointer"
            >
              {t('legal.tabCookies')}
            </button>
            {' · '}
            <button
              type="button"
              onClick={() => onOpenLegal('privacy')}
              className="underline text-[#121316] font-medium cursor-pointer"
            >
              {t('legal.tabPrivacy')}
            </button>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setConfiguring(true)}
            className="px-2.5 py-1.5 text-xs font-medium text-[#525866] hover:text-[#121316] underline cursor-pointer"
          >
            {t('cookie.configureBtn')}
          </button>
          <button
            type="button"
            onClick={() => persistChoice(false)}
            className="px-3 py-1.5 text-xs font-medium border border-[#D8D7D2] text-[#121316] rounded-lg hover:border-[#121316] cursor-pointer"
          >
            {t('cookie.essentialOnly')}
          </button>
          <button
            type="button"
            onClick={() => persistChoice(true)}
            className="px-3.5 py-1.5 text-xs font-medium bg-[#121316] text-white rounded-lg hover:bg-[#272A30] cursor-pointer"
          >
            {t('cookie.acceptAll')}
          </button>
        </div>
      </div>
    </div>
  );
}
