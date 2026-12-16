import { useEffect, useState } from 'react';
import { Heart, Flag, X, Play } from 'lucide-react';
import { AuthUser, PortfolioItem } from '../types';
import { apiFetch, safeImageUrl } from '../lib/api';
import { AppRoute } from './Navbar';
import { useI18n } from '../lib/i18n';
import { applyClientSeo } from '../lib/seo';

interface PortfolioViewProps {
  user: AuthUser | null;
  onNavigate: (r: AppRoute) => void;
  onRequireAuth: () => void;
}

export function PortfolioView({ user, onNavigate, onRequireAuth }: PortfolioViewProps) {
  const { t } = useI18n();
  const [category, setCategory] = useState('all');
  const [items, setItems] = useState<PortfolioItem[]>([]);
  const [lightbox, setLightbox] = useState<PortfolioItem | null>(null);
  const [reportTarget, setReportTarget] = useState<string | null>(null);
  const [reportReason, setReportReason] = useState('');
  const [notice, setNotice] = useState('');
  const [errorNotice, setErrorNotice] = useState('');

  useEffect(() => {
    applyClientSeo({
      title: 'Portfolio de Cortes, Degradados y Barbas – MYBARBER',
      description:
        'Explora trabajos reales de barberos verificados en España: degradados, barbas y cortes modernos. Reserva el estilo directamente en mybarber.es.',
      path: '/portfolio',
      jsonLd: {
        '@context': 'https://schema.org',
        '@type': 'ImageGallery',
        name: 'Portfolio Profesional MYBARBER',
        url: `${window.location.origin}/portfolio`,
      },
    });
  }, []);

  useEffect(() => {
    setErrorNotice('');
    const q = category === 'all' ? '' : `?category=${encodeURIComponent(category)}`;
    apiFetch<{ items: PortfolioItem[] }>(`/portfolio${q}`)
      .then((res) => setItems(res.items))
      .catch((err) => setErrorNotice((err as Error).message || 'No se pudo cargar el portfolio.'));
  }, [category]);

  const handleLike = async (id: string) => {
    try {
      const res = await apiFetch<{ likesCount: number }>(`/portfolio/${id}/like`, { method: 'POST' });
      setItems((prev) => prev.map((it) => (it.id === id ? { ...it, likes_count: res.likesCount } : it)));
    } catch (err) {
      setErrorNotice((err as Error).message);
    }
  };

  const submitReport = async () => {
    if (!user) {
      onRequireAuth();
      return;
    }
    if (!reportTarget || !reportReason.trim()) return;
    try {
      await apiFetch('/reports', {
        method: 'POST',
        body: JSON.stringify({ targetType: 'portfolio', targetId: reportTarget, reason: reportReason }),
      });
      setReportTarget(null);
      setReportReason('');
      setErrorNotice('');
      setNotice('Contenido enviado a moderación del superadministrador.');
    } catch (err) {
      setErrorNotice((err as Error).message);
    }
  };

  return (
    <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-10 space-y-8 pb-20">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-[#E6E5E1] pb-6">
        <div>
          <h1 className="font-display text-3xl font-bold text-[#121316]">{t('port.title')}</h1>
          <p className="text-sm text-[#525866] mt-1">
            {t('port.subtitle')}
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {['all', 'Degradados', 'Barba', 'Corte Moderno', 'A Domicilio', 'Espacio'].map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg border cursor-pointer ${
                category === cat ? 'bg-[#121316] text-white border-[#121316]' : 'bg-white text-[#525866] border-[#E6E5E1]'
              }`}
            >
              {cat === 'all' ? t('port.all') : cat}
            </button>
          ))}
        </div>
      </div>

      {notice && <p className="text-xs font-medium text-[#15803D]">{notice}</p>}
      {errorNotice && <p className="text-xs font-medium text-[#DC2626]">{errorNotice}</p>}

      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
        {items.map((item) => (
          <article key={item.id} className="bg-white border border-[#E6E5E1] rounded-xl overflow-hidden flex flex-col">
            <button
              type="button"
              onClick={() => setLightbox(item)}
              className="relative aspect-[4/3] bg-[#1C1E22] overflow-hidden cursor-pointer group"
            >
              {item.media_type === 'video' ? (
                <>
                  <video src={safeImageUrl(item.media_url)} className="w-full h-full object-cover" />
                  <span className="absolute inset-0 flex items-center justify-center bg-black/30 text-white">
                    <Play className="w-8 h-8" />
                  </span>
                </>
              ) : (
                <img
                  src={safeImageUrl(item.media_url)}
                  alt={item.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                />
              )}
            </button>
            <div className="p-5 flex-1 flex flex-col justify-between space-y-3">
              <div>
                <p className="text-xs text-[#9A6B2F] font-medium">{item.category}</p>
                <h2 className="font-display font-semibold text-[#121316] mt-0.5">{item.title}</h2>
                {item.description && <p className="text-xs text-[#525866] mt-1 line-clamp-2">{item.description}</p>}
              </div>

              <div className="pt-3 border-t border-[#F0EFEA] flex items-center justify-between text-xs">
                <button
                  type="button"
                  onClick={() => item.professional_slug && onNavigate({ view: 'pro', slug: item.professional_slug })}
                  className="font-medium text-[#121316] hover:text-[#9A6B2F] cursor-pointer"
                >
                  {item.professional_name}
                </button>
                <div className="flex items-center gap-3 text-[#525866]">
                  <button
                    type="button"
                    onClick={() => handleLike(item.id)}
                    className="inline-flex items-center gap-1 hover:text-[#DC2626] font-mono-num cursor-pointer"
                  >
                    <Heart className="w-3.5 h-3.5" /> {item.likes_count}
                  </button>
                  <button
                    type="button"
                    onClick={() => setReportTarget(item.id)}
                    aria-label="Denunciar contenido"
                    className="hover:text-[#121316] cursor-pointer"
                  >
                    <Flag className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          </article>
        ))}
      </div>

      {lightbox && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-3xl w-full overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3 border-b border-[#E6E5E1]">
              <div>
                <p className="font-display font-semibold text-[#121316]">{lightbox.title}</p>
                <p className="text-xs text-[#525866]">{lightbox.professional_name} · {lightbox.category}</p>
              </div>
              <button type="button" onClick={() => setLightbox(null)} className="p-1.5 text-[#525866] hover:text-[#121316]">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="bg-[#121316] max-h-[65vh] flex items-center justify-center">
              {lightbox.media_type === 'video' ? (
                <video src={safeImageUrl(lightbox.media_url)} controls autoPlay className="max-h-[65vh] w-full" />
              ) : (
                <img src={safeImageUrl(lightbox.media_url)} alt={lightbox.title} referrerPolicy="no-referrer" className="max-h-[65vh] object-contain" />
              )}
            </div>
            <div className="p-5 flex items-center justify-between gap-4">
              <p className="text-sm text-[#525866]">{lightbox.description}</p>
              {lightbox.professional_slug && (
                <button
                  type="button"
                  onClick={() => {
                    const slug = lightbox.professional_slug!;
                    setLightbox(null);
                    onNavigate({ view: 'pro', slug });
                  }}
                  className="px-4 py-2 bg-[#121316] text-white text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer"
                >
                  {t('port.bookStyle')}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {reportTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-md w-full p-6 space-y-4">
            <h3 className="font-display font-semibold text-[#121316]">{t('port.reportTitle')}</h3>
            <textarea
              rows={3}
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              placeholder="..."
              className="w-full p-3 text-sm border border-[#D8D7D2] rounded-lg"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setReportTarget(null)} className="px-4 py-2 text-xs text-[#525866]">{t('port.cancel')}</button>
              <button type="button" onClick={submitReport} className="px-4 py-2 bg-[#DC2626] text-white text-xs font-medium rounded-lg">{t('port.sendReport')}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
