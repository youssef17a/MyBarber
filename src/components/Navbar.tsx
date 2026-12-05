import { AuthUser } from '../types';
import { Menu, MessageSquare, X } from 'lucide-react';
import { useState } from 'react';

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
}

export function Navbar({ route, onNavigate, user, onOpenAuth, unreadChatCount = 0, onOpenMessages }: NavbarProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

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
      <div className="max-w-[1280px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Single-element brand wordmark */}
        <button
          type="button"
          onClick={() => handleNav({ view: 'home' })}
          className="font-display text-xl font-bold tracking-tight text-[#121316] whitespace-nowrap shrink-0 cursor-pointer"
        >
          MYBARBER
        </button>

        {/* Zone 2: 5 concise single-line text links */}
        <nav className="hidden md:flex items-center gap-7" aria-label="Navegación principal">
          <button
            type="button"
            onClick={() => handleNav({ view: 'explore', modality: 'all' })}
            className={linkClass(route.view === 'home' || (route.view === 'explore' && route.modality !== 'home'))}
          >
            Explorar
          </button>
          <button
            type="button"
            onClick={() => handleNav({ view: 'explore', modality: 'home' })}
            className={linkClass(route.view === 'explore' && route.modality === 'home')}
          >
            Domicilio
          </button>
          <button
            type="button"
            onClick={() => handleNav({ view: 'portfolio' })}
            className={linkClass(route.view === 'portfolio')}
          >
            Portfolio
          </button>
          <button
            type="button"
            onClick={() => handleNav({ view: 'plans' })}
            className={linkClass(route.view === 'plans')}
          >
            Planes
          </button>
          {user?.role === 'superadmin' && (
            <button
              type="button"
              onClick={() => handleNav({ view: 'api-docs' })}
              className={linkClass(route.view === 'api-docs')}
            >
              API
            </button>
          )}
        </nav>

        {/* Zone 3: Chat + Primary CTA */}
        <div className="flex items-center gap-2.5 shrink-0">
          {user ? (
            <>
              {onOpenMessages && (
                <button
                  type="button"
                  onClick={onOpenMessages}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs sm:text-sm font-medium border border-[#D8D7D2] text-[#121316] rounded-lg hover:bg-[#F8F8F7] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <MessageSquare className="w-3.5 h-3.5 text-[#9A6B2F]" />
                  <span>Mensajes</span>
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
                Mi Panel
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onOpenAuth}
              className="px-4 py-2 text-xs sm:text-sm font-medium bg-[#121316] text-white rounded-lg hover:bg-[#272A30] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Acceder
            </button>
          )}
          <button
            type="button"
            onClick={() => setMobileOpen(!mobileOpen)}
            className="md:hidden p-2 text-[#121316] hover:bg-[#F3F2EF] rounded-lg"
            aria-label="Abrir menú"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="md:hidden border-t border-[#E6E5E1] bg-white px-4 py-3 flex flex-col gap-2">
          <button type="button" onClick={() => handleNav({ view: 'explore', modality: 'all' })} className="text-left py-2 text-sm font-medium text-[#121316]">
            Explorar barberías
          </button>
          <button type="button" onClick={() => handleNav({ view: 'explore', modality: 'home' })} className="text-left py-2 text-sm font-medium text-[#121316]">
            Servicios a domicilio
          </button>
          <button type="button" onClick={() => handleNav({ view: 'portfolio' })} className="text-left py-2 text-sm font-medium text-[#121316]">
            Portfolio de trabajos
          </button>
          <button type="button" onClick={() => handleNav({ view: 'plans' })} className="text-left py-2 text-sm font-medium text-[#121316]">
            Planes para negocios
          </button>
          {user?.role === 'superadmin' && (
            <button type="button" onClick={() => handleNav({ view: 'api-docs' })} className="text-left py-2 text-sm font-medium text-[#121316]">
              API y Servidor
            </button>
          )}
        </div>
      )}
    </header>
  );
}
