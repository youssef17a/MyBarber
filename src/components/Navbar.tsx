import { AuthUser } from '../types';
import { Globe, Menu, MessageSquare, X } from 'lucide-react';
import { useState } from 'react';
import { AppLang, LANGUAGES, useI18n } from '../lib/i18n';
import { BrandIcon } from './BrandIcon';

export type AppRoute =
  | { view: 'home' }
  | { view: 'explore'; modality?: 'all' | 'shop' | 'home' }
  | { view: 'portfolio' }
  | { view: 'plans' }
  | { view: 'api-docs' }
  | { view: 'shop'; slug: string }
  | { view: 'pro'; slug: string }
  | { view: 'dashboard' };

interface NavbarProps {
  route: AppRoute;
  onNavigate: (r: AppRoute) => void;
  user: AuthUser | null;
  onOpenAuth: () => void;
  unreadChatCount?: number;
  onOpenMessages?: () => void;
  onOpenServerCenter?: () => void;
}

export function Navbar({
  route,
  onNavigate,
  user,
  onOpenAuth,
  unreadChatCount = 0,
  onOpenMessages,
  onOpenServerCenter,
}: NavbarProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const { lang, setLang, t } = useI18n();

  const linkClass = (active: boolean) =>
    `text-sm font-medium whitespace-nowrap shrink-0 transition-colors duration-150 py-1 border-b-2 ${
      active
        ? 'text-[#121316] border-[#9A6B2F]'
        : 'text-[#525866] border-transparent hover:text-[#121316] hover:border-[#D4D4D0]'
    }`;

  const handleNav = (r: AppRoute) => {
    onNavigate(r);
    setMobileOpen(false);
  };

  return (
    <header className="sticky top-0 z-40 bg-[#FFFFFF]/95 backdrop-blur-sm border-b border-[#E6E5E1]">
      <div className="max-w-[1280px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4 lg:gap-6">
        {/* Zone 1: Monochrome brand icon + wordmark */}
        <button
          type="button"
          onClick={() => handleNav({ view: 'home' })}
          className="inline-flex items-center gap-2.5 font-display text-xl font-bold tracking-tight text-[#121316] whitespace-nowrap shrink-0 cursor-pointer"
        >
          <BrandIcon className="w-7 h-7 shrink-0" />
          <span>MYBARBER</span>
        </button>

        {/* Zone 2: Concise single-line text links */}
        <nav className="hidden md:flex items-center gap-6" aria-label="Navegación principal">
          <button
            type="button"
            onClick={() => handleNav({ view: 'explore', modality: 'all' })}
            className={linkClass(route.view === 'home' || (route.view === 'explore' && route.modality !== 'home'))}
          >
            {t('nav.explore')}
          </button>
          <button
            type="button"
            onClick={() => handleNav({ view: 'explore', modality: 'home' })}
            className={linkClass(route.view === 'explore' && route.modality === 'home')}
          >
            {t('nav.homeService')}
          </button>
          <button
            type="button"
            onClick={() => handleNav({ view: 'portfolio' })}
            className={linkClass(route.view === 'portfolio')}
          >
            {t('nav.portfolio')}
          </button>
          <button
            type="button"
            onClick={() => handleNav({ view: 'plans' })}
            className={linkClass(route.view === 'plans')}
          >
            {t('nav.plans')}
          </button>
          {user?.role === 'superadmin' && (
            <button
              type="button"
              onClick={() => {
                if (onOpenServerCenter) {
                  onOpenServerCenter();
                  setMobileOpen(false);
                } else {
                  handleNav({ view: 'api-docs' });
                }
              }}
              className={linkClass(route.view === 'api-docs')}
            >
              {t('nav.serverCenter')}
            </button>
          )}
        </nav>

        {/* Zone 3: Language + Chat + Primary CTA */}
        <div className="flex items-center gap-2 shrink-0">
          <label className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 border border-[#D8D7D2] rounded-lg bg-white text-xs text-[#121316]">
            <Globe className="w-3.5 h-3.5 text-[#9A6B2F] shrink-0" />
            <select
              value={lang}
              onChange={(e) => setLang(e.target.value as AppLang)}
              aria-label={t('nav.langLabel')}
              className="bg-transparent text-xs font-medium text-[#121316] focus:outline-none cursor-pointer"
            >
              {LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.label}
                </option>
              ))}
            </select>
          </label>

          {user ? (
            <>
              {onOpenMessages && (
                <button
                  type="button"
                  onClick={onOpenMessages}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs sm:text-sm font-medium border border-[#D8D7D2] text-[#121316] rounded-lg hover:bg-[#F8F8F7] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <MessageSquare className="w-3.5 h-3.5 text-[#9A6B2F]" />
                  <span className="hidden sm:inline">{t('nav.messages')}</span>
                  {unreadChatCount > 0 && (
                    <span className="px-1.5 py-0.5 bg-[#9A6B2F] text-white text-[10px] font-mono-num font-bold rounded">
                      {unreadChatCount}
                    </span>
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={() => handleNav({ view: 'dashboard' })}
                className="px-4 py-2 text-xs sm:text-sm font-medium bg-[#121316] text-white rounded-lg hover:bg-[#272A30] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {t('nav.dashboard')}
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onOpenAuth}
              className="px-4 py-2 text-xs sm:text-sm font-medium bg-[#121316] text-white rounded-lg hover:bg-[#272A30] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {t('nav.login')}
            </button>
          )}
          <button
            type="button"
            onClick={() => setMobileOpen(!mobileOpen)}
            className="md:hidden p-2 text-[#121316] hover:bg-[#F3F2EF] rounded-lg"
            aria-label="Menu"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="md:hidden border-t border-[#E6E5E1] bg-white px-4 py-3 flex flex-col gap-2">
          <div className="flex items-center justify-between pb-2 border-b border-[#F0EFEA]">
            <span className="text-xs font-medium text-[#525866] flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5 text-[#9A6B2F]" /> {t('nav.langLabel')}
            </span>
            <select
              value={lang}
              onChange={(e) => setLang(e.target.value as AppLang)}
              aria-label={t('nav.langLabel')}
              className="px-2.5 py-1 text-xs font-medium bg-[#F8F8F7] border border-[#D8D7D2] rounded-lg text-[#121316]"
            >
              {LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.label}
                </option>
              ))}
            </select>
          </div>
          <button type="button" onClick={() => handleNav({ view: 'explore', modality: 'all' })} className="text-left py-2 text-sm font-medium text-[#121316]">
            {t('nav.exploreMobile')}
          </button>
          <button type="button" onClick={() => handleNav({ view: 'explore', modality: 'home' })} className="text-left py-2 text-sm font-medium text-[#121316]">
            {t('nav.homeMobile')}
          </button>
          <button type="button" onClick={() => handleNav({ view: 'portfolio' })} className="text-left py-2 text-sm font-medium text-[#121316]">
            {t('nav.portfolioMobile')}
          </button>
          <button type="button" onClick={() => handleNav({ view: 'plans' })} className="text-left py-2 text-sm font-medium text-[#121316]">
            {t('nav.plansMobile')}
          </button>
          {user?.role === 'superadmin' && (
            <button
              type="button"
              onClick={() => {
                if (onOpenServerCenter) {
                  onOpenServerCenter();
                  setMobileOpen(false);
                } else {
                  handleNav({ view: 'api-docs' });
                }
              }}
              className="text-left py-2 text-sm font-medium text-[#121316]"
            >
              {t('nav.serverMobile')}
            </button>
          )}
        </div>
      )}
    </header>
  );
}
