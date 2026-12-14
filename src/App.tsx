import { useEffect, useState } from 'react';
import { AuthUser, ChatLaunchTarget, LegalDocType } from './types';
import { AppRoute, Navbar } from './components/Navbar';
import { AuthModal } from './components/AuthModal';
import { BookingModal, BookingTarget } from './components/BookingModal';
import { MarketplaceView } from './components/MarketplaceView';
import { ShopDetailView } from './components/ShopDetailView';
import { ProDetailView } from './components/ProDetailView';
import { PortfolioView } from './components/PortfolioView';
import { ApiDocsView } from './components/ApiDocsView';
import { WorkspaceDashboard } from './components/WorkspaceDashboard';
import { LegalModal } from './components/LegalModal';
import { CookieBanner } from './components/CookieBanner';
import { apiFetch } from './lib/api';
import { useI18n } from './lib/i18n';

export default function App() {
  const { t, isRtl } = useI18n();
  const [route, setRoute] = useState<AppRoute>({ view: 'home' });
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [bookingTarget, setBookingTarget] = useState<BookingTarget | null>(null);
  const [pendingChatTarget, setPendingChatTarget] = useState<ChatLaunchTarget | null>(null);
  const [requestedSection, setRequestedSection] = useState<string | null>(null);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [legalDoc, setLegalDoc] = useState<LegalDocType | null>(null);
  const [cookieSettingsOpen, setCookieSettingsOpen] = useState(false);
  const [inviteToken, setInviteToken] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const tok = new URLSearchParams(window.location.search).get('invite');
    return tok && tok.trim() ? tok.trim() : null;
  });

  useEffect(() => {
    if (inviteToken) {
      setAuthOpen(true);
      const url = new URL(window.location.href);
      if (url.searchParams.has('invite')) {
        url.searchParams.delete('invite');
        window.history.replaceState({}, '', `${url.pathname}${url.search}`);
      }
    }
  }, [inviteToken]);

  useEffect(() => {
    if (!user) {
      setUnreadChatCount(0);
      return;
    }
    apiFetch<{ unreadCount: number }>('/chat/unread')
      .then((res) => setUnreadChatCount(res.unreadCount || 0))
      .catch(() => {});
  }, [user, route.view]);

  const handleStartChat = (target: ChatLaunchTarget) => {
    setPendingChatTarget(target);
    if (!user) {
      setAuthOpen(true);
      return;
    }
    setRequestedSection('messages');
    setRoute({ view: 'dashboard' });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openSuperadminServerCenter = () => {
    if (user?.role !== 'superadmin') return;
    setRequestedSection('super_smtp');
    setRoute({ view: 'dashboard' });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div dir={isRtl ? 'rtl' : 'ltr'} className="min-h-screen flex flex-col bg-[#F8F8F7] text-[#121316]">
      <Navbar
        route={route}
        onNavigate={(r) => {
          setRoute(r);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        user={user}
        onOpenAuth={() => setAuthOpen(true)}
        unreadChatCount={unreadChatCount}
        onOpenMessages={() => {
          setRequestedSection('messages');
          setRoute({ view: 'dashboard' });
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onOpenServerCenter={openSuperadminServerCenter}
      />

      <main className="flex-1">
        {(route.view === 'home' || route.view === 'explore') && (
          <MarketplaceView
            initialModality={route.view === 'explore' ? route.modality : 'all'}
            user={user}
            onNavigate={setRoute}
            onBook={setBookingTarget}
            onRequireAuth={() => setAuthOpen(true)}
          />
        )}

        {route.view === 'shop' && (
          <ShopDetailView
            slug={route.slug}
            onNavigate={setRoute}
            onBook={setBookingTarget}
            onStartChat={handleStartChat}
          />
        )}

        {route.view === 'pro' && (
          <ProDetailView
            slug={route.slug}
            onNavigate={setRoute}
            onBook={setBookingTarget}
            onStartChat={handleStartChat}
          />
        )}

        {route.view === 'portfolio' && (
          <PortfolioView
            user={user}
            onNavigate={setRoute}
            onRequireAuth={() => setAuthOpen(true)}
          />
        )}

        {route.view === 'api-docs' && user?.role === 'superadmin' && <ApiDocsView />}

        {route.view === 'dashboard' && user && (
          <WorkspaceDashboard
            user={user}
            onUserUpdate={setUser}
            onExitToPublic={() => setRoute({ view: 'home' })}
            onNavigate={setRoute}
            onBook={setBookingTarget}
            requestedSection={requestedSection}
            onRequestedSectionHandled={() => setRequestedSection(null)}
            chatLaunchTarget={pendingChatTarget}
            onChatLaunchHandled={() => setPendingChatTarget(null)}
            onStartChat={handleStartChat}
            unreadChatCount={unreadChatCount}
            onUnreadChatChange={setUnreadChatCount}
          />
        )}
      </main>

      <footer className="bg-white border-t border-[#E6E5E1] py-8">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 flex flex-col md:flex-row items-center justify-between gap-4 text-xs text-[#525866]">
          <p className="font-display font-semibold text-[#121316]">{t('footer.tagline')}</p>
          <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2">
            <button type="button" onClick={() => setRoute({ view: 'explore', modality: 'all' })} className="hover:text-[#121316] cursor-pointer">
              {t('footer.shops')}
            </button>
            <button type="button" onClick={() => setRoute({ view: 'explore', modality: 'home' })} className="hover:text-[#121316] cursor-pointer">
              {t('footer.home')}
            </button>
            <button type="button" onClick={() => setLegalDoc('privacy')} className="hover:text-[#121316] cursor-pointer">
              {t('footer.privacy')}
            </button>
            <button type="button" onClick={() => setLegalDoc('legal_notice')} className="hover:text-[#121316] cursor-pointer">
              {t('footer.legalNotice')}
            </button>
            <button type="button" onClick={() => setLegalDoc('cookies')} className="hover:text-[#121316] cursor-pointer">
              {t('footer.cookies')}
            </button>
            <button type="button" onClick={() => setLegalDoc('terms')} className="hover:text-[#121316] cursor-pointer">
              {t('footer.terms')}
            </button>
            <button type="button" onClick={() => setCookieSettingsOpen(true)} className="hover:text-[#121316] underline cursor-pointer">
              {t('footer.cookieSettings')}
            </button>
            {user?.role === 'superadmin' && (
              <button type="button" onClick={openSuperadminServerCenter} className="hover:text-[#121316] cursor-pointer">
                {t('footer.serverApi')}
              </button>
            )}
          </div>
          <p>© {new Date().getFullYear()} MYBARBER</p>
        </div>
      </footer>

      <BookingModal
        target={bookingTarget}
        user={user}
        onClose={() => setBookingTarget(null)}
        onRequireAuth={() => setAuthOpen(true)}
        onOpenLegal={setLegalDoc}
        onBooked={() => {}}
      />

      <AuthModal
        isOpen={authOpen}
        inviteToken={inviteToken}
        onClearInvite={() => setInviteToken(null)}
        onClose={() => setAuthOpen(false)}
        onOpenLegal={setLegalDoc}
        onSuccess={(u) => {
          setUser(u);
          setInviteToken(null);
          if (pendingChatTarget) {
            setRequestedSection('messages');
            setRoute({ view: 'dashboard' });
          } else if (!bookingTarget) {
            setRoute({ view: 'dashboard' });
          }
        }}
      />

      <LegalModal
        doc={legalDoc}
        onChangeDoc={setLegalDoc}
        onClose={() => setLegalDoc(null)}
        onOpenCookieSettings={() => {
          setLegalDoc(null);
          setCookieSettingsOpen(true);
        }}
      />

      <CookieBanner
        forceOpenSettings={cookieSettingsOpen}
        onCloseSettings={() => setCookieSettingsOpen(false)}
        onOpenLegal={setLegalDoc}
      />
    </div>
  );
}
