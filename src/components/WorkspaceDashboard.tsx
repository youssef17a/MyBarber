import { FormEvent, useEffect, useState } from 'react';
import {
  Calendar,
  Check,
  Copy,
  CreditCard,
  Download,
  Image as ImageIcon,
  LogOut,
  Mail,
  MapPin,
  MessageSquare,
  Play,
  Scissors,
  Server,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Star,
  Store,
  Terminal,
  Users,
} from 'lucide-react';
import { AuthUser, BookingRow, ChatLaunchTarget, PaymentRecord, PortfolioItem, PromotionItem, ServiceItem } from '../types';
import { apiFetch, formatEur, safeImageUrl, SERVER_DOMAIN, setAuthToken } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { ShopBossWorkspace, ShopOverviewData } from './ShopBossWorkspace';
import { ChatWorkspace } from './ChatWorkspace';
import { SecurityMfaPanel } from './SecurityMfaPanel';

interface WorkspaceDashboardProps {
  user: AuthUser;
  onUserUpdate: (u: AuthUser | null) => void;
  onExitToPublic: () => void;
  requestedSection?: string | null;
  onRequestedSectionHandled?: () => void;
  chatLaunchTarget?: ChatLaunchTarget | null;
  onChatLaunchHandled?: () => void;
  onStartChat?: (target: ChatLaunchTarget) => void;
  unreadChatCount?: number;
  onUnreadChatChange?: (count: number) => void;
}

export function WorkspaceDashboard({
  user,
  onUserUpdate,
  onExitToPublic,
  requestedSection,
  onRequestedSectionHandled,
  chatLaunchTarget,
  onChatLaunchHandled,
  onStartChat,
  unreadChatCount = 0,
  onUnreadChatChange,
}: WorkspaceDashboardProps) {
  const { t, intlLocale } = useI18n();
  const [section, setSection] = useState<string>(() => {
    if (requestedSection) return requestedSection;
    if (user.role === 'superadmin') return 'super_finance';
    if (user.role === 'barbershop_admin') return 'shop_overview';
    if (user.role === 'barber' || user.role === 'independent_pro') return 'pro_agenda';
    return 'client_bookings';
  });

  const [bookings, setBookings] = useState<BookingRow[]>([]);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Client state
  const [clientData, setClientData] = useState<{
    notifications: Array<{ id: string; title: string; body: string; is_read: number; created_at: string }>;
    coupons: PromotionItem[];
  } | null>(null);
  const [cutNotes, setCutNotes] = useState(user.preferredCutNotes || '');
  const [reviewBookingId, setReviewBookingId] = useState<string | null>(null);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');

  // Pro state
  const [proData, setProData] = useState<{
    pro: Record<string, unknown>;
    services: ServiceItem[];
    portfolio: PortfolioItem[];
    earnings: { gross_cents: number; fee_cents: number; net_cents: number; completed_count: number };
  } | null>(null);
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadCat, setUploadCat] = useState('Degradados');
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [newSvcName, setNewSvcName] = useState('');
  const [newSvcPrice, setNewSvcPrice] = useState('25');
  const [newSvcMins, setNewSvcMins] = useState('45');
  const [homeCity, setHomeCity] = useState('Madrid');
  const [homeRadius, setHomeRadius] = useState(12);
  const [homeFeeEur, setHomeFeeEur] = useState('10');

  // Shop Admin state
  const [shopData, setShopData] = useState<ShopOverviewData | null>(null);

  // Superadmin state
  const [superData, setSuperData] = useState<{
    finance: {
      total_volume_cents: number;
      subscription_revenue_cents: number;
      commission_revenue_cents: number;
      refunded_cents: number;
    };
    bookingKpis: { total: number; completed: number; canceled: number; home_services: number };
    users: Array<{ id: string; email: string; full_name: string; role: string; is_active: number; mfa_enabled?: number }>;
    barbershops: Array<{ id: string; name: string; slug: string; plan_code: string; status: string; rating_avg: number }>;
    professionals: Array<{ id: string; display_name: string; home_base_city: string; is_verified: number; completed_services_count: number }>;
    commissions: Array<{ id: string; label: string; new_client_percent: number; recurring_client_percent: number }>;
    payments?: PaymentRecord[];
    reports: Array<{ id: string; target_type: string; target_id: string; reason: string; status: string; reporter_name: string }>;
    auditLogs: Array<{ id: string; actor_email: string; action: string; entity_type: string; reason: string | null; created_at: string }>;
    smtp: { host: string; port: number; username: string; hasPassword: boolean; encryption: string; from_address: string; from_name: string };
    emailTemplates: Array<{ code: string; name: string; subject: string; body: string; updated_at: string }>;
    platformSettings?: Record<string, string>;
    envStatus?: Array<{ key: string; configured: boolean; displayValue: string; scope: string }>;
  } | null>(null);
  const [cfgDomain, setCfgDomain] = useState(SERVER_DOMAIN);
  const [cfgHttpsPort, setCfgHttpsPort] = useState('5687');
  const [cfgAppUrl, setCfgAppUrl] = useState(`https://${SERVER_DOMAIN}:5687`);
  const [cfgAdminDomain, setCfgAdminDomain] = useState(`admin.${SERVER_DOMAIN}`);
  const [cfgAdminEmail, setCfgAdminEmail] = useState('');
  const [cfgTimezone, setCfgTimezone] = useState('Europe/Madrid');
  const [cfgCurrency, setCfgCurrency] = useState('EUR');
  const [cfgStorageDriver, setCfgStorageDriver] = useState('local');
  const [cfgHoldMinutes, setCfgHoldMinutes] = useState('15');
  const [copiedCmdKey, setCopiedCmdKey] = useState<string | null>(null);
  const [openApiSpec, setOpenApiSpec] = useState<{
    openapi: string;
    paths: Record<string, Record<string, { tags?: string[]; summary?: string }>>;
  } | null>(null);
  const [apiTestOutput, setApiTestOutput] = useState<string>('');
  const [apiTesting, setApiTesting] = useState(false);
  const [smtpHost, setSmtpHost] = useState('');
  const [smtpPort, setSmtpPort] = useState('587');
  const [smtpUser, setSmtpUser] = useState('');
  const [smtpPass, setSmtpPass] = useState('');
  const [smtpEncryption, setSmtpEncryption] = useState('tls');
  const [smtpFromAddress, setSmtpFromAddress] = useState(`no-reply@${SERVER_DOMAIN}`);
  const [smtpFromName, setSmtpFromName] = useState('MYBARBER');
  const [smtpTestEmail, setSmtpTestEmail] = useState(user.email || '');
  const [smtpSaving, setSmtpSaving] = useState(false);
  const [smtpTesting, setSmtpTesting] = useState(false);
  const [smtpFeedback, setSmtpFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [selectedTplCode, setSelectedTplCode] = useState('booking_confirmed');
  const [tplSubject, setTplSubject] = useState('');
  const [tplBody, setTplBody] = useState('');
  const [impersonateReason, setImpersonateReason] = useState('');
  const [tenantFilter, setTenantFilter] = useState('');
  const [userFilter, setUserFilter] = useState('');
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const [paySearch, setPaySearch] = useState('');
  const [payStatusFilter, setPayStatusFilter] = useState('all');
  const [payTypeFilter, setPayTypeFilter] = useState('all');
  const [confirmRefundId, setConfirmRefundId] = useState<string | null>(null);

  const loadWorkspaceData = async () => {
    setErrorMsg('');
    try {
      const bRes = await apiFetch<{ bookings: BookingRow[] }>('/bookings');
      setBookings(bRes.bookings);

      if (user.role === 'client') {
        const cRes = await apiFetch<NonNullable<typeof clientData>>('/client/dashboard');
        setClientData(cRes);
      } else if (user.role === 'barber' || user.role === 'independent_pro') {
        const pRes = await apiFetch<NonNullable<typeof proData>>('/pro/overview');
        setProData(pRes);
        setHomeCity(String(pRes.pro.home_base_city || 'Madrid'));
        setHomeRadius(Number(pRes.pro.max_radius_km || 12));
        setHomeFeeEur(String(Number(pRes.pro.travel_fee_cents || 800) / 100));
      } else if (user.role === 'barbershop_admin') {
        const sRes = await apiFetch<NonNullable<typeof shopData>>('/shop/overview');
        setShopData(sRes);
      } else if (user.role === 'superadmin') {
        const saRes = await apiFetch<NonNullable<typeof superData>>('/superadmin/overview');
        setSuperData(saRes);
        setSmtpHost(saRes.smtp?.host || '');
        setSmtpPort(String(saRes.smtp?.port || 587));
        setSmtpUser(saRes.smtp?.username || '');
        setSmtpEncryption(saRes.smtp?.encryption || 'tls');
        setSmtpFromAddress(saRes.smtp?.from_address || `no-reply@${SERVER_DOMAIN}`);
        setSmtpFromName(saRes.smtp?.from_name || 'MYBARBER');
        if (saRes.platformSettings) {
          const dom = saRes.platformSettings.server_domain || SERVER_DOMAIN;
          const port = saRes.platformSettings.public_https_port || '5687';
          setCfgDomain(dom);
          setCfgHttpsPort(port);
          setCfgAppUrl(saRes.platformSettings.app_url || `https://${dom}${port === '443' ? '' : `:${port}`}`);
          setCfgAdminDomain(saRes.platformSettings.admin_domain || `admin.${dom}`);
          setCfgAdminEmail(saRes.platformSettings.admin_email || '');
          setCfgTimezone(saRes.platformSettings.default_timezone || 'Europe/Madrid');
          setCfgCurrency(saRes.platformSettings.default_currency || 'EUR');
          setCfgStorageDriver(saRes.platformSettings.storage_driver || 'local');
          setCfgHoldMinutes(saRes.platformSettings.reservation_hold_minutes || '15');
        }
        apiFetch<{ openapi: string; paths: Record<string, Record<string, { tags?: string[]; summary?: string }>> }>('/openapi.json')
          .then(setOpenApiSpec)
          .catch(() => {});
        const activeTpl = saRes.emailTemplates?.find((t) => t.code === selectedTplCode) || saRes.emailTemplates?.[0];
        if (activeTpl) {
          setSelectedTplCode(activeTpl.code);
          setTplSubject(activeTpl.subject);
          setTplBody(activeTpl.body);
        }
      }
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  useEffect(() => {
    loadWorkspaceData();
  }, [user.id, user.role]);

  useEffect(() => {
    if (requestedSection) {
      setSection(requestedSection);
      onRequestedSectionHandled?.();
    }
  }, [requestedSection, onRequestedSectionHandled]);

  const notifyOk = (msg: string) => {
    setStatusMsg(msg);
    setErrorMsg('');
  };

  const copyCommand = (key: string, value: string) => {
    navigator.clipboard?.writeText(value).catch(() => {});
    setCopiedCmdKey(key);
    setTimeout(() => setCopiedCmdKey((prev) => (prev === key ? null : prev)), 2000);
  };

  const runApiLiveTest = async (endpoint: string) => {
    setApiTesting(true);
    try {
      const data = await apiFetch<unknown>(endpoint);
      setApiTestOutput(JSON.stringify(data, null, 2));
    } catch (err) {
      setApiTestOutput(`Error: ${(err as Error).message}`);
    } finally {
      setApiTesting(false);
    }
  };

  const handleLogout = () => {
    setAuthToken(null);
    onUserUpdate(null);
    onExitToPublic();
  };

  const updateBookingStatus = async (bookingId: string, status: string) => {
    try {
      await apiFetch(`/bookings/${bookingId}/status`, { method: 'PATCH', body: JSON.stringify({ status }) });
      notifyOk(`Reserva actualizada a estado: ${status}`);
      loadWorkspaceData();
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  const submitReview = async (e: FormEvent) => {
    e.preventDefault();
    if (!reviewBookingId) return;
    try {
      await apiFetch('/reviews', {
        method: 'POST',
        body: JSON.stringify({
          bookingId: reviewBookingId,
          overallRating: reviewRating,
          qualityRating: reviewRating,
          punctualityRating: reviewRating,
          valueRating: reviewRating,
          hygieneRating: reviewRating,
          comment: reviewComment,
        }),
      });
      setReviewBookingId(null);
      setReviewComment('');
      notifyOk('Valoración verificada publicada.');
      loadWorkspaceData();
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  const downloadGdprExport = async () => {
    try {
      const data = await apiFetch<unknown>('/client/gdpr-export');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `mybarber-datos-rgpd-${user.id}.json`;
      a.click();
      URL.revokeObjectURL(url);
      notifyOk('Exportación RGPD descargada.');
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  const uploadPortfolioItem = async (e: FormEvent) => {
    e.preventDefault();
    if (!uploadFile || !uploadTitle.trim()) return;
    const fd = new FormData();
    fd.append('file', uploadFile);
    fd.append('title', uploadTitle.trim());
    fd.append('category', uploadCat);
    fd.append('clientConsentConfirmed', 'true');
    try {
      await apiFetch('/portfolio', { method: 'POST', body: fd });
      setUploadTitle('');
      setUploadFile(null);
      notifyOk('Trabajo añadido a tu portfolio personal.');
      loadWorkspaceData();
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  const createProService = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/pro/services', {
        method: 'POST',
        body: JSON.stringify({
          name: newSvcName,
          category: 'Degradados',
          durationMinutes: Number(newSvcMins),
          priceCents: Math.round(Number(newSvcPrice) * 100),
          modality: 'home',
        }),
      });
      setNewSvcName('');
      notifyOk('Servicio publicado.');
      loadWorkspaceData();
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  const saveHomeCoverage = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/pro/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          homeServiceEnabled: true,
          homeBaseCity: homeCity,
          maxRadiusKm: Number(homeRadius),
          travelFeeCents: Math.round(Number(homeFeeEur) * 100),
        }),
      });
      notifyOk('Zonas y tarifa de desplazamiento actualizadas.');
      loadWorkspaceData();
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  const impersonateUser = async (targetUserId: string) => {
    const reason = impersonateReason.trim() || 'Revisión técnica solicitada por titular de cuenta';
    try {
      const res = await apiFetch<{ token: string; user: AuthUser }>('/superadmin/impersonate', {
        method: 'POST',
        body: JSON.stringify({ targetUserId, reason }),
      });
      setAuthToken(res.token);
      onUserUpdate(res.user);
      notifyOk(`Acceso delegado iniciado como ${res.user.email} (registrado en auditoría).`);
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  const menuItems =
    user.role === 'superadmin'
      ? [
          { id: 'super_finance', label: t('dash.menu.super_finance'), icon: CreditCard },
          { id: 'super_payments', label: t('dash.menu.super_payments'), icon: CreditCard },
          { id: 'super_tenants', label: t('dash.menu.super_tenants'), icon: Store },
          { id: 'super_moderation', label: t('dash.menu.super_moderation'), icon: ShieldAlert },
          { id: 'super_smtp', label: t('dash.menu.super_smtp'), icon: Mail },
          { id: 'super_audit', label: t('dash.menu.super_audit'), icon: Users },
          { id: 'messages', label: t('dash.menu.messages'), icon: MessageSquare },
          { id: 'security_mfa', label: t('dash.menu.security_mfa'), icon: ShieldCheck },
        ]
      : user.role === 'barbershop_admin'
      ? [
          { id: 'shop_overview', label: t('dash.menu.shop_overview'), icon: Calendar },
          { id: 'shop_team', label: t('dash.menu.shop_team'), icon: Users },
          { id: 'shop_infra', label: t('dash.menu.shop_infra'), icon: Store },
          { id: 'shop_catalog', label: t('dash.menu.shop_catalog'), icon: Scissors },
          { id: 'shop_billing', label: t('dash.menu.shop_billing'), icon: CreditCard },
          { id: 'messages', label: t('dash.menu.messages'), icon: MessageSquare },
          { id: 'security_mfa', label: t('dash.menu.security_mfa'), icon: ShieldCheck },
        ]
      : user.role === 'barber' || user.role === 'independent_pro'
      ? [
          { id: 'pro_agenda', label: t('dash.menu.pro_agenda'), icon: Calendar },
          { id: 'pro_portfolio', label: t('dash.menu.pro_portfolio'), icon: ImageIcon },
          { id: 'pro_services', label: t('dash.menu.pro_services'), icon: MapPin },
          { id: 'messages', label: t('dash.menu.messages'), icon: MessageSquare },
          { id: 'security_mfa', label: t('dash.menu.security_mfa'), icon: ShieldCheck },
        ]
      : [
          { id: 'client_bookings', label: t('dash.menu.client_bookings'), icon: Calendar },
          { id: 'messages', label: t('dash.menu.messages'), icon: MessageSquare },
          { id: 'client_loyalty', label: t('dash.menu.client_loyalty'), icon: Star },
          { id: 'security_mfa', label: t('dash.menu.security_mfa'), icon: ShieldCheck },
        ];

  return (
    <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-8 pb-20">
      <div className="grid lg:grid-cols-12 gap-6 items-start">
        {/* Sidebar */}
        <aside className="lg:col-span-3 bg-white border border-[#E6E5E1] rounded-xl p-4 space-y-4">
          <div className="pb-3 border-b border-[#F0EFEA]">
            <p className="font-display font-semibold text-[#121316] truncate">{user.fullName}</p>
            <p className="text-xs text-[#525866] truncate">{user.email}</p>
            <p className="text-xs font-mono-num text-[#9A6B2F] mt-1">{t('dash.role')} {user.role}</p>
            {user.impersonatedBy && (
              <p className="text-[11px] text-[#DC2626] mt-1">Acceso delegado por {user.impersonatedBy}</p>
            )}
          </div>

          <nav className="space-y-1">
            {menuItems.map((item) => {
              const Icon = item.icon;
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSection(item.id)}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                    active ? 'bg-[#121316] text-white' : 'text-[#525866] hover:bg-[#F3F2EF] hover:text-[#121316]'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.id === 'messages' && unreadChatCount > 0 && (
                    <span
                      className={`font-mono-num text-[11px] font-semibold ${
                        active ? 'text-[#E7C893]' : 'text-[#9A6B2F]'
                      }`}
                    >
                      {unreadChatCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="pt-3 border-t border-[#F0EFEA] space-y-1.5">
            <button
              type="button"
              onClick={onExitToPublic}
              className="w-full py-2 px-3 text-xs font-medium text-[#121316] border border-[#E6E5E1] rounded-lg hover:border-[#121316] cursor-pointer"
            >
              {t('dash.toPublic')}
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="w-full flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-medium text-[#DC2626] hover:bg-red-50 rounded-lg cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" /> {t('dash.logout')}
            </button>
          </div>
        </aside>

        {/* Main Workspace Viewport */}
        <div className="lg:col-span-9 space-y-6">
          {/* Context Breadcrumb */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E6E5E1]">
            <p className="text-xs text-[#525866]">
              {t('dash.myPanel')} / <span className="text-[#121316] font-medium">{menuItems.find((m) => m.id === section)?.label}</span>
            </p>
            {user.role === 'superadmin' && (
              <span className="text-xs font-mono-num text-[#525866]">
                {cfgDomain || SERVER_DOMAIN}:{cfgHttpsPort || '5687'}
              </span>
            )}
          </div>

          {statusMsg && <div className="p-3 bg-emerald-50 border border-emerald-200 text-[#15803D] text-xs font-medium rounded-lg">{statusMsg}</div>}
          {errorMsg && <div className="p-3 bg-red-50 border border-red-200 text-[#DC2626] text-xs font-medium rounded-lg">{errorMsg}</div>}

          {/* CLIENT SECTIONS */}
          {section === 'client_bookings' && (
            <div className="bg-white border border-[#E6E5E1] rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-[#E6E5E1] flex items-center justify-between">
                <h2 className="font-display font-semibold text-[#121316]">Historial y Próximas Citas</h2>
                <span className="text-xs font-mono-num text-[#525866]">{bookings.length} reservas</span>
              </div>
              {bookings.length === 0 ? (
                <div className="p-8 text-center space-y-3">
                  <p className="text-sm text-[#525866]">Aún no tienes reservas registradas.</p>
                  <button type="button" onClick={onExitToPublic} className="px-4 py-2 bg-[#121316] text-white text-xs font-medium rounded-lg cursor-pointer">
                    Explorar barberías y reservar
                  </button>
                </div>
              ) : (
                <div className="divide-y divide-[#F0EFEA]">
                  {bookings.map((b) => (
                    <div key={b.id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="space-y-1">
                        <p className="font-medium text-sm text-[#121316]">
                          <span className="font-mono-num text-[#9A6B2F]">{b.booking_code}</span> · {b.service_name} con {b.professional_name}
                        </p>
                        <p className="text-xs text-[#525866] font-mono-num">
                          {new Date(b.starts_at).toLocaleString(intlLocale)} · {b.modality === 'home' ? `Domicilio (${b.home_address})` : `${b.barbershop_name || ''} ${b.seat_name || ''}`}
                        </p>
                        <p className="text-xs text-[#525866]">
                          Estado: <span className="font-semibold text-[#121316]">{b.status}</span> · Importe: <span className="font-mono-num">{formatEur(b.total_cents)}</span>
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {onStartChat && (
                          <button
                            type="button"
                            onClick={() =>
                              onStartChat({
                                bookingId: b.id,
                                contextType: 'booking',
                                contextLabel: `${b.booking_code} · ${b.professional_name}`,
                              })
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#D8D7D2] text-[#121316] text-xs font-medium rounded-lg hover:border-[#121316] cursor-pointer"
                          >
                            <MessageSquare className="w-3.5 h-3.5" />
                            Mensaje
                          </button>
                        )}
                        {b.status === 'confirmed' && (
                          <button
                            type="button"
                            onClick={() => updateBookingStatus(b.id, 'canceled')}
                            className="px-3 py-1.5 border border-[#DC2626] text-[#DC2626] text-xs font-medium rounded-lg hover:bg-red-50 cursor-pointer"
                          >
                            Cancelar
                          </button>
                        )}
                        {b.status === 'completed' && !b.has_review && (
                          <button
                            type="button"
                            onClick={() => setReviewBookingId(b.id)}
                            className="px-3 py-1.5 bg-[#121316] text-white text-xs font-medium rounded-lg cursor-pointer"
                          >
                            Valorar cita
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {reviewBookingId && (
                <form onSubmit={submitReview} className="p-5 bg-[#F8F8F7] border-t border-[#E6E5E1] space-y-3">
                  <h3 className="font-display text-sm font-semibold text-[#121316]">Publicar valoración verificada</h3>
                  <div className="flex items-center gap-3">
                    <label className="text-xs text-[#525866]">Estrellas (1–5):</label>
                    <select value={reviewRating} onChange={(e) => setReviewRating(Number(e.target.value))} className="px-2 py-1 text-xs bg-white border border-[#D8D7D2] rounded">
                      {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} estrellas</option>)}
                    </select>
                  </div>
                  <textarea
                    required
                    rows={2}
                    value={reviewComment}
                    onChange={(e) => setReviewComment(e.target.value)}
                    placeholder="Describe puntualidad, calidad del corte e higiene..."
                    className="w-full p-2.5 text-sm bg-white border border-[#D8D7D2] rounded-lg"
                  />
                  <div className="flex gap-2">
                    <button type="submit" className="px-4 py-1.5 bg-[#121316] text-white text-xs font-medium rounded-lg">Enviar valoración</button>
                    <button type="button" onClick={() => setReviewBookingId(null)} className="px-3 py-1.5 text-xs text-[#525866]">Cancelar</button>
                  </div>
                </form>
              )}
            </div>
          )}

          {section === 'client_loyalty' && (
            <div className="space-y-6">
              <div className="grid sm:grid-cols-2 gap-4">
                <div className="p-5 bg-white border border-[#E6E5E1] rounded-xl space-y-1">
                  <p className="text-xs text-[#525866]">Puntos de fidelidad acumulados</p>
                  <p className="font-mono-num text-3xl font-bold text-[#121316]">{user.loyaltyPoints} pts</p>
                </div>
                <div className="p-5 bg-white border border-[#E6E5E1] rounded-xl flex items-center justify-between">
                  <div>
                    <p className="text-xs font-semibold text-[#121316]">Portabilidad RGPD</p>
                    <p className="text-xs text-[#525866] mt-0.5">Descarga tu perfil y reservas en JSON.</p>
                  </div>
                  <button type="button" onClick={downloadGdprExport} className="inline-flex items-center gap-1.5 px-3 py-2 border border-[#121316] text-xs font-medium rounded-lg cursor-pointer">
                    <Download className="w-3.5 h-3.5" /> Exportar
                  </button>
                </div>
              </div>

              <div className="p-5 bg-white border border-[#E6E5E1] rounded-xl space-y-3">
                <h3 className="font-display font-semibold text-[#121316]">Notas y Preferencias de Corte</h3>
                <textarea
                  rows={2}
                  value={cutNotes}
                  onChange={(e) => setCutNotes(e.target.value)}
                  placeholder="Ej. Degradado medio a cero, textura superior con tijera..."
                  className="w-full p-2.5 text-sm border border-[#D8D7D2] rounded-lg"
                />
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await apiFetch('/client/profile', { method: 'PATCH', body: JSON.stringify({ preferredCutNotes: cutNotes }) });
                      notifyOk('Preferencias guardadas.');
                    } catch (err) {
                      setErrorMsg((err as Error).message);
                    }
                  }}
                  className="px-4 py-2 bg-[#121316] text-white text-xs font-medium rounded-lg cursor-pointer"
                >
                  Guardar preferencias
                </button>
              </div>

              {clientData && (
                <div className="p-5 bg-white border border-[#E6E5E1] rounded-xl space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="font-display font-semibold text-[#121316]">Notificaciones recientes</h3>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await apiFetch('/client/notifications/read-all', { method: 'POST' });
                          loadWorkspaceData();
                        } catch (err) {
                          setErrorMsg((err as Error).message);
                        }
                      }}
                      className="text-xs text-[#9A6B2F] cursor-pointer"
                    >
                      Marcar leídas
                    </button>
                  </div>
                  <div className="divide-y divide-[#F0EFEA]">
                    {clientData.notifications.map((n) => (
                      <div key={n.id} className="py-2.5 text-xs">
                        <p className="font-medium text-[#121316]">{n.title}</p>
                        <p className="text-[#525866]">{n.body}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* PROFESSIONAL / BARBER SECTIONS */}
          {section === 'pro_agenda' && (
            <div className="space-y-6">
              {proData && (
                <div className="grid grid-cols-3 gap-4">
                  <div className="p-4 bg-white border border-[#E6E5E1] rounded-xl">
                    <p className="text-xs text-[#525866]">Ingresos netos</p>
                    <p className="font-mono-num text-2xl font-bold text-[#121316] mt-1">{formatEur(proData.earnings.net_cents)}</p>
                  </div>
                  <div className="p-4 bg-white border border-[#E6E5E1] rounded-xl">
                    <p className="text-xs text-[#525866]">Comisión plataforma</p>
                    <p className="font-mono-num text-2xl font-bold text-[#121316] mt-1">{formatEur(proData.earnings.fee_cents)}</p>
                  </div>
                  <div className="p-4 bg-white border border-[#E6E5E1] rounded-xl">
                    <p className="text-xs text-[#525866]">Servicios completados</p>
                    <p className="font-mono-num text-2xl font-bold text-[#121316] mt-1">{proData.earnings.completed_count}</p>
                  </div>
                </div>
              )}

              <div className="bg-white border border-[#E6E5E1] rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-[#E6E5E1]">
                  <h2 className="font-display font-semibold text-[#121316]">Agenda de Citas Asignadas</h2>
                </div>
                <div className="divide-y divide-[#F0EFEA]">
                  {bookings.length === 0 ? (
                    <p className="p-6 text-sm text-[#525866]">No tienes citas pendientes todavía.</p>
                  ) : (
                    bookings.map((b) => (
                      <div key={b.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="text-xs space-y-1">
                          <p className="font-semibold text-[#121316] text-sm">{b.client_name} · {b.service_name}</p>
                          <p className="font-mono-num text-[#525866]">{new Date(b.starts_at).toLocaleString(intlLocale)} · {b.modality === 'home' ? b.home_address : 'En local'}</p>
                          <p className="text-[#525866]">Estado: <span className="font-semibold text-[#121316]">{b.status}</span> · Neto: <span className="font-mono-num">{formatEur(b.seller_net_cents)}</span></p>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {onStartChat && (
                            <button
                              type="button"
                              onClick={() =>
                                onStartChat({
                                  bookingId: b.id,
                                  contextType: 'booking',
                                  contextLabel: `${b.booking_code} · ${b.client_name}`,
                                })
                              }
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#D8D7D2] text-[#121316] text-xs font-medium rounded-lg hover:border-[#121316] cursor-pointer"
                            >
                              <MessageSquare className="w-3.5 h-3.5" />
                              Mensaje
                            </button>
                          )}
                          {b.status === 'confirmed' && (
                            <button type="button" onClick={() => updateBookingStatus(b.id, 'completed')} className="px-3 py-1.5 bg-[#15803D] text-white text-xs font-medium rounded-lg cursor-pointer">
                              Completar
                            </button>
                          )}
                          {b.status === 'confirmed' && (
                            <button type="button" onClick={() => updateBookingStatus(b.id, 'canceled')} className="px-3 py-1.5 border border-[#DC2626] text-[#DC2626] text-xs font-medium rounded-lg cursor-pointer">
                              Cancelar
                            </button>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {section === 'pro_portfolio' && proData && (
            <div className="space-y-6">
              <form onSubmit={uploadPortfolioItem} className="p-5 bg-white border border-[#E6E5E1] rounded-xl space-y-4">
                <h2 className="font-display font-semibold text-[#121316]">Subir Fotografía o Vídeo al Portfolio Personal</h2>
                <p className="text-xs text-[#525866]">Tu portfolio es tuyo: se conserva aunque cambies de barbería. Validación MIME real en servidor.</p>
                <div className="grid sm:grid-cols-3 gap-3">
                  <input type="text" required value={uploadTitle} onChange={(e) => setUploadTitle(e.target.value)} placeholder="Título del corte o técnica" className="px-3 py-2 text-sm border border-[#D8D7D2] rounded-lg" />
                  <select value={uploadCat} onChange={(e) => setUploadCat(e.target.value)} className="px-3 py-2 text-sm border border-[#D8D7D2] rounded-lg">
                    <option value="Degradados">Degradados</option>
                    <option value="Barba">Barba</option>
                    <option value="Corte Moderno">Corte Moderno</option>
                    <option value="Corte Clásico">Corte Clásico</option>
                    <option value="A Domicilio">A Domicilio</option>
                  </select>
                  <input type="file" required accept="image/jpeg,image/png,image/webp,video/mp4,video/webm" onChange={(e) => setUploadFile(e.target.files?.[0] || null)} className="text-xs py-1.5" />
                </div>
                <button type="submit" className="px-5 py-2 bg-[#121316] text-white text-xs font-medium rounded-lg cursor-pointer">Publicar en Portfolio</button>
              </form>

              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {proData.portfolio.map((item) => (
                  <div key={item.id} className="bg-white border border-[#E6E5E1] rounded-xl overflow-hidden">
                    <div className="aspect-[4/3] bg-[#F3F2EF]">
                      {item.media_type === 'video' ? (
                        <video src={safeImageUrl(item.media_url)} controls className="w-full h-full object-cover" />
                      ) : (
                        <img src={safeImageUrl(item.media_url)} alt={item.title} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                      )}
                    </div>
                    <div className="p-3 flex items-center justify-between text-xs">
                      <span className="font-medium text-[#121316] truncate">{item.title}</span>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await apiFetch(`/portfolio/${item.id}`, { method: 'DELETE' });
                            notifyOk('Elemento eliminado del portfolio.');
                            loadWorkspaceData();
                          } catch (err) {
                            setErrorMsg((err as Error).message);
                          }
                        }}
                        className="text-[#DC2626] cursor-pointer"
                      >
                        Eliminar
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {section === 'pro_services' && proData && (
            <div className="grid md:grid-cols-2 gap-6">
              <form onSubmit={saveHomeCoverage} className="p-5 bg-white border border-[#E6E5E1] rounded-xl space-y-3">
                <h2 className="font-display font-semibold text-[#121316]">Configuración Servicio a Domicilio</h2>
                <div className="space-y-2">
                  <label className="block text-xs text-[#525866]">Ciudad base</label>
                  <input type="text" value={homeCity} onChange={(e) => setHomeCity(e.target.value)} className="w-full px-3 py-2 text-sm border border-[#D8D7D2] rounded-lg" />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-[#525866]">Radio máximo (km)</label>
                    <input type="number" min={1} max={100} value={homeRadius} onChange={(e) => setHomeRadius(Number(e.target.value))} className="w-full px-3 py-2 text-sm border border-[#D8D7D2] rounded-lg" />
                  </div>
                  <div>
                    <label className="block text-xs text-[#525866]">Coste desplazamiento (€)</label>
                    <input type="number" min={0} step="0.5" value={homeFeeEur} onChange={(e) => setHomeFeeEur(e.target.value)} className="w-full px-3 py-2 text-sm border border-[#D8D7D2] rounded-lg" />
                  </div>
                </div>
                <button type="submit" className="px-4 py-2 bg-[#121316] text-white text-xs font-medium rounded-lg cursor-pointer">Guardar cobertura</button>
              </form>

              <form onSubmit={createProService} className="p-5 bg-white border border-[#E6E5E1] rounded-xl space-y-3">
                <h2 className="font-display font-semibold text-[#121316]">Publicar Nuevo Servicio</h2>
                <input type="text" required value={newSvcName} onChange={(e) => setNewSvcName(e.target.value)} placeholder="Nombre del servicio" className="w-full px-3 py-2 text-sm border border-[#D8D7D2] rounded-lg" />
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-[#525866]">Precio (€)</label>
                    <input type="number" required min={5} value={newSvcPrice} onChange={(e) => setNewSvcPrice(e.target.value)} className="w-full px-3 py-2 text-sm border border-[#D8D7D2] rounded-lg" />
                  </div>
                  <div>
                    <label className="block text-xs text-[#525866]">Duración (min)</label>
                    <input type="number" required min={15} step={5} value={newSvcMins} onChange={(e) => setNewSvcMins(e.target.value)} className="w-full px-3 py-2 text-sm border border-[#D8D7D2] rounded-lg" />
                  </div>
                </div>
                <button type="submit" className="px-4 py-2 bg-[#121316] text-white text-xs font-medium rounded-lg cursor-pointer">Añadir servicio</button>
              </form>
            </div>
          )}

          {/* SECURITY & MFA FOR ALL ROLES */}
          {section === 'security_mfa' && (
            <SecurityMfaPanel
              user={user}
              onUserUpdate={(u) => onUserUpdate(u)}
              notifyOk={notifyOk}
              setErrorMsg={setErrorMsg}
            />
          )}

          {/* MESSAGES / CHAT WORKSPACE */}
          {section === 'messages' && (
            <ChatWorkspace
              user={user}
              launchTarget={chatLaunchTarget}
              onLaunchHandled={onChatLaunchHandled}
              onUnreadChange={onUnreadChatChange}
            />
          )}

          {/* BARBERSHOP ADMIN SECTIONS */}
          {section.startsWith('shop_') && shopData && (
            <ShopBossWorkspace
              section={section}
              bookings={bookings}
              shopData={shopData}
              onReload={loadWorkspaceData}
              notifyOk={notifyOk}
              setErrorMsg={setErrorMsg}
              updateBookingStatus={updateBookingStatus}
              onNavigateSection={setSection}
              onStartChat={onStartChat}
            />
          )}

          {/* SUPERADMIN SECTIONS */}
          {section === 'super_finance' && superData && (
            <div className="space-y-6">
              <div className="grid sm:grid-cols-4 gap-4">
                <div className="p-4 bg-white border border-[#E6E5E1] rounded-xl">
                  <p className="text-xs text-[#525866]">Volumen total procesado</p>
                  <p className="font-mono-num text-2xl font-bold text-[#121316] mt-1">{formatEur(superData.finance.total_volume_cents)}</p>
                </div>
                <div className="p-4 bg-white border border-[#E6E5E1] rounded-xl">
                  <p className="text-xs text-[#525866]">Ingresos suscripciones</p>
                  <p className="font-mono-num text-2xl font-bold text-[#15803D] mt-1">{formatEur(superData.finance.subscription_revenue_cents)}</p>
                </div>
                <div className="p-4 bg-white border border-[#E6E5E1] rounded-xl">
                  <p className="text-xs text-[#525866]">Ingresos comisiones</p>
                  <p className="font-mono-num text-2xl font-bold text-[#9A6B2F] mt-1">{formatEur(superData.finance.commission_revenue_cents)}</p>
                </div>
                <div className="p-4 bg-white border border-[#E6E5E1] rounded-xl">
                  <p className="text-xs text-[#525866]">Reservas (Total / Dom.)</p>
                  <p className="font-mono-num text-2xl font-bold text-[#121316] mt-1">{superData.bookingKpis.total} / {superData.bookingKpis.home_services}</p>
                </div>
              </div>
              <div className="p-4 bg-white border border-[#E6E5E1] rounded-xl flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-[#121316]">Módulo administrativo de Pagos, Liquidaciones y Reembolsos</p>
                  <p className="text-xs text-[#525866]">Consulta cada cobro, comisión de plataforma y gestiona reembolsos desde la pestaña de pagos.</p>
                </div>
                <button
                  type="button"
                  onClick={() => setSection('super_payments')}
                  className="px-4 py-2 bg-[#121316] text-white text-xs font-medium rounded-lg cursor-pointer"
                >
                  Abrir Pagos y Transacciones
                </button>
              </div>
            </div>
          )}

          {section === 'super_payments' && superData && (() => {
            const allPayments = superData.payments || [];
            const q = paySearch.trim().toLowerCase();
            const filteredPayments = allPayments.filter((py) => {
              if (payStatusFilter !== 'all' && py.status !== payStatusFilter) return false;
              if (payTypeFilter !== 'all' && py.type !== payTypeFilter) return false;
              if (q) {
                const hay = `${py.booking_code || ''} ${py.barbershop_name || ''} ${py.client_name || ''} ${py.client_email || ''} ${py.provider_intent_id || ''}`.toLowerCase();
                if (!hay.includes(q)) return false;
              }
              return true;
            });

            const exportPaymentsCsv = () => {
              const header = ['Fecha', 'Código Cita', 'Tipo', 'Comercio', 'Cliente', 'Pasarela', 'Importe EUR', 'Comisión EUR', 'Neto Comercio EUR', 'Estado'];
              const rows = filteredPayments.map((py) => [
                new Date(py.created_at).toISOString(),
                py.booking_code || '-',
                py.type,
                py.barbershop_name || 'Independiente',
                py.client_name || py.client_email || '-',
                py.provider,
                (py.amount_cents / 100).toFixed(2),
                (py.platform_fee_cents / 100).toFixed(2),
                (py.seller_net_cents / 100).toFixed(2),
                py.status,
              ]);
              const csv = [header, ...rows]
                .map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
                .join('\n');
              const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = `mybarber-pagos-${new Date().toISOString().slice(0, 10)}.csv`;
              a.click();
              URL.revokeObjectURL(url);
            };

            const stripeConfigured = Boolean(superData.envStatus?.find((e) => e.key === 'STRIPE_SECRET_KEY')?.configured);

            return (
              <div className="space-y-6">
                <div className="grid sm:grid-cols-4 gap-4">
                  <div className="p-4 bg-white border border-[#E6E5E1] rounded-xl">
                    <p className="text-xs text-[#525866]">Volumen cobrado</p>
                    <p className="font-mono-num text-2xl font-bold text-[#121316] mt-1">{formatEur(superData.finance.total_volume_cents)}</p>
                  </div>
                  <div className="p-4 bg-white border border-[#E6E5E1] rounded-xl">
                    <p className="text-xs text-[#525866]">Comisiones plataforma</p>
                    <p className="font-mono-num text-2xl font-bold text-[#9A6B2F] mt-1">{formatEur(superData.finance.commission_revenue_cents)}</p>
                  </div>
                  <div className="p-4 bg-white border border-[#E6E5E1] rounded-xl">
                    <p className="text-xs text-[#525866]">Reembolsado</p>
                    <p className="font-mono-num text-2xl font-bold text-[#DC2626] mt-1">{formatEur(superData.finance.refunded_cents)}</p>
                  </div>
                  <div className="p-4 bg-white border border-[#E6E5E1] rounded-xl">
                    <p className="text-xs text-[#525866]">Pasarela Stripe</p>
                    <p className={`text-sm font-semibold mt-2 ${stripeConfigured ? 'text-[#15803D]' : 'text-[#9A6B2F]'}`}>
                      {stripeConfigured ? 'Modo Live/Test activo' : 'Simulación local activa'}
                    </p>
                  </div>
                </div>

                <div className="bg-white border border-[#E6E5E1] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2 flex-1">
                    <input
                      type="text"
                      value={paySearch}
                      onChange={(e) => setPaySearch(e.target.value)}
                      placeholder="Buscar por código de cita, comercio, cliente o ID..."
                      className="flex-1 min-w-[220px] px-3 py-2 text-xs border border-[#D8D7D2] rounded-lg"
                    />
                    <select
                      value={payTypeFilter}
                      onChange={(e) => setPayTypeFilter(e.target.value)}
                      className="px-3 py-2 text-xs bg-white border border-[#D8D7D2] rounded-lg"
                    >
                      <option value="all">Todos los tipos</option>
                      <option value="booking">Reservas</option>
                      <option value="subscription">Suscripciones</option>
                    </select>
                    <select
                      value={payStatusFilter}
                      onChange={(e) => setPayStatusFilter(e.target.value)}
                      className="px-3 py-2 text-xs bg-white border border-[#D8D7D2] rounded-lg"
                    >
                      <option value="all">Todos los estados</option>
                      <option value="succeeded">Completados</option>
                      <option value="refunded">Reembolsados</option>
                      <option value="pending">Pendientes</option>
                    </select>
                  </div>
                  <button
                    type="button"
                    onClick={exportPaymentsCsv}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-[#121316] text-xs font-medium rounded-lg hover:bg-[#121316] hover:text-white cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" /> Exportar CSV ({filteredPayments.length})
                  </button>
                </div>

                <div className="bg-white border border-[#E6E5E1] rounded-xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-[#E6E5E1] flex items-center justify-between">
                    <h2 className="font-display font-semibold text-[#121316]">Libro Mayor de Pagos y Reembolsos</h2>
                    <span className="text-xs font-mono-num text-[#525866]">{filteredPayments.length} operaciones</span>
                  </div>
                  {filteredPayments.length === 0 ? (
                    <p className="p-6 text-xs text-[#525866] text-center">No hay movimientos de pago que coincidan con el filtro.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-[#F8F8F7] border-b border-[#E6E5E1] text-[#525866]">
                          <tr>
                            <th className="py-2.5 px-4 font-medium">Fecha</th>
                            <th className="py-2.5 px-4 font-medium">Concepto / Cita</th>
                            <th className="py-2.5 px-4 font-medium">Comercio / Cliente</th>
                            <th className="py-2.5 px-4 font-medium text-right">Importe</th>
                            <th className="py-2.5 px-4 font-medium text-right">Comisión</th>
                            <th className="py-2.5 px-4 font-medium text-right">Neto</th>
                            <th className="py-2.5 px-4 font-medium">Estado</th>
                            <th className="py-2.5 px-4 font-medium text-right">Acciones</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#F0EFEA]">
                          {filteredPayments.map((py) => (
                            <tr key={py.id} className="hover:bg-[#FDFCFB]">
                              <td className="py-3 px-4 font-mono-num text-[#525866] whitespace-nowrap">
                                {new Date(py.created_at).toLocaleString(intlLocale, { dateStyle: 'short', timeStyle: 'short' })}
                              </td>
                              <td className="py-3 px-4">
                                <p className="font-semibold text-[#121316] font-mono-num">
                                  {py.booking_code || (py.type === 'subscription' ? 'SUSCRIPCIÓN' : 'PAGO')}
                                </p>
                                <p className="text-[11px] text-[#525866]">{py.provider}</p>
                              </td>
                              <td className="py-3 px-4">
                                <p className="font-medium text-[#121316]">{py.barbershop_name || 'Profesional independiente'}</p>
                                <p className="text-[11px] text-[#525866]">{py.client_name || py.client_email || '-'}</p>
                              </td>
                              <td className="py-3 px-4 text-right font-mono-num font-semibold text-[#121316] whitespace-nowrap">
                                {formatEur(py.amount_cents)}
                              </td>
                              <td className="py-3 px-4 text-right font-mono-num text-[#9A6B2F] whitespace-nowrap">
                                {formatEur(py.platform_fee_cents)}
                              </td>
                              <td className="py-3 px-4 text-right font-mono-num text-[#15803D] whitespace-nowrap">
                                {formatEur(py.seller_net_cents)}
                              </td>
                              <td className="py-3 px-4 whitespace-nowrap">
                                <span
                                  className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                                    py.status === 'succeeded'
                                      ? 'bg-emerald-50 text-[#15803D]'
                                      : py.status === 'refunded'
                                      ? 'bg-red-50 text-[#DC2626]'
                                      : 'bg-[#F3F2EF] text-[#525866]'
                                  }`}
                                >
                                  {py.status === 'succeeded' ? 'Cobrado' : py.status === 'refunded' ? 'Reembolsado' : py.status}
                                </span>
                              </td>
                              <td className="py-3 px-4 text-right whitespace-nowrap">
                                {py.status === 'succeeded' && (
                                  confirmRefundId === py.id ? (
                                    <div className="inline-flex items-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={async () => {
                                          try {
                                            await apiFetch(`/superadmin/payments/${py.id}/refund`, {
                                              method: 'POST',
                                              body: JSON.stringify({ reason: 'Reembolso desde panel de administración' }),
                                            });
                                            setConfirmRefundId(null);
                                            notifyOk(`Pago ${py.booking_code || py.id} reembolsado correctamente.`);
                                            loadWorkspaceData();
                                          } catch (err) {
                                            setErrorMsg((err as Error).message);
                                          }
                                        }}
                                        className="px-2.5 py-1 bg-[#DC2626] text-white rounded text-[11px] font-medium cursor-pointer"
                                      >
                                        Confirmar
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmRefundId(null)}
                                        className="px-2 py-1 border border-[#D8D7D2] rounded text-[11px] cursor-pointer"
                                      >
                                        No
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => setConfirmRefundId(py.id)}
                                      className="px-2.5 py-1 border border-red-200 text-[#DC2626] rounded hover:bg-red-50 text-[11px] font-medium cursor-pointer"
                                    >
                                      Reembolsar
                                    </button>
                                  )
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            );
          })()}

          {section === 'super_tenants' && superData && (
            <div className="space-y-6">
              <div className="bg-white border border-[#E6E5E1] rounded-xl p-4">
                <input
                  type="text"
                  value={tenantFilter}
                  onChange={(e) => setTenantFilter(e.target.value)}
                  placeholder="Buscar barbería o profesional por nombre o ciudad..."
                  className="w-full px-3 py-2 text-xs border border-[#D8D7D2] rounded-lg"
                />
              </div>

              <div className="bg-white border border-[#E6E5E1] rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-[#E6E5E1] flex items-center justify-between">
                  <h2 className="font-display font-semibold text-[#121316]">Barberías y Comercios ({superData.barbershops.length})</h2>
                </div>
                <div className="divide-y divide-[#F0EFEA]">
                  {superData.barbershops
                    .filter((s) => !tenantFilter.trim() || `${s.name} ${s.slug} ${s.status}`.toLowerCase().includes(tenantFilter.trim().toLowerCase()))
                    .map((s) => {
                      const delKey = `shop:${s.id}`;
                      return (
                        <div key={s.id} className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                          <div>
                            <p className="font-semibold text-[#121316]">{s.name}</p>
                            <p className="text-[#525866]">
                              Plan {s.plan_code.toUpperCase()} · Estado:{' '}
                              <span className={s.status === 'active' ? 'text-[#15803D] font-medium' : 'text-[#DC2626] font-medium'}>
                                {s.status === 'active' ? 'Activo' : 'Suspendido'}
                              </span>{' '}
                              · {s.rating_avg.toFixed(1)} ★
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await apiFetch(`/superadmin/barbershops/${s.id}/status`, {
                                    method: 'PATCH',
                                    body: JSON.stringify({ status: s.status === 'active' ? 'suspended' : 'active' }),
                                  });
                                  notifyOk(`Comercio "${s.name}" ${s.status === 'active' ? 'suspendido' : 'reactivado'}.`);
                                  loadWorkspaceData();
                                } catch (err) {
                                  setErrorMsg((err as Error).message);
                                }
                              }}
                              className="px-3 py-1.5 border border-[#D8D7D2] rounded-lg hover:border-[#121316] cursor-pointer"
                            >
                              {s.status === 'active' ? 'Suspender' : 'Reactivar'}
                            </button>

                            {confirmDeleteKey === delKey ? (
                              <>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    try {
                                      await apiFetch(`/superadmin/barbershops/${s.id}`, { method: 'DELETE' });
                                      setConfirmDeleteKey(null);
                                      notifyOk(`Comercio "${s.name}" eliminado permanentemente.`);
                                      loadWorkspaceData();
                                    } catch (err) {
                                      setErrorMsg((err as Error).message);
                                    }
                                  }}
                                  className="px-3 py-1.5 bg-[#DC2626] text-white font-medium rounded-lg cursor-pointer"
                                >
                                  Confirmar borrado
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteKey(null)}
                                  className="px-2.5 py-1.5 border border-[#D8D7D2] rounded-lg cursor-pointer"
                                >
                                  Cancelar
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteKey(delKey)}
                                className="px-3 py-1.5 border border-red-200 text-[#DC2626] rounded-lg hover:bg-red-50 cursor-pointer"
                              >
                                Eliminar
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                </div>
              </div>

              <div className="bg-white border border-[#E6E5E1] rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-[#E6E5E1]"><h2 className="font-display font-semibold text-[#121316]">Profesionales ({superData.professionals.length})</h2></div>
                <div className="divide-y divide-[#F0EFEA]">
                  {superData.professionals
                    .filter((p) => !tenantFilter.trim() || `${p.display_name} ${p.home_base_city}`.toLowerCase().includes(tenantFilter.trim().toLowerCase()))
                    .map((p) => {
                      const delKey = `pro:${p.id}`;
                      return (
                        <div key={p.id} className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                          <div>
                            <p className="font-semibold text-[#121316]">{p.display_name}</p>
                            <p className="text-[#525866]">{p.home_base_city} · {p.completed_services_count} cortes</p>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await apiFetch(`/superadmin/professionals/${p.id}/verify`, {
                                    method: 'PATCH',
                                    body: JSON.stringify({ isVerified: !p.is_verified }),
                                  });
                                  loadWorkspaceData();
                                } catch (err) {
                                  setErrorMsg((err as Error).message);
                                }
                              }}
                              className={`px-3 py-1.5 rounded-lg font-medium cursor-pointer ${
                                p.is_verified ? 'bg-emerald-50 text-[#15803D]' : 'bg-[#121316] text-white'
                              }`}
                            >
                              {p.is_verified ? 'Verificado' : 'Verificar'}
                            </button>

                            {confirmDeleteKey === delKey ? (
                              <>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    try {
                                      await apiFetch(`/superadmin/professionals/${p.id}`, { method: 'DELETE' });
                                      setConfirmDeleteKey(null);
                                      notifyOk(`Profesional "${p.display_name}" eliminado.`);
                                      loadWorkspaceData();
                                    } catch (err) {
                                      setErrorMsg((err as Error).message);
                                    }
                                  }}
                                  className="px-3 py-1.5 bg-[#DC2626] text-white font-medium rounded-lg cursor-pointer"
                                >
                                  Confirmar borrado
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteKey(null)}
                                  className="px-2.5 py-1.5 border border-[#D8D7D2] rounded-lg cursor-pointer"
                                >
                                  Cancelar
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteKey(delKey)}
                                className="px-3 py-1.5 border border-red-200 text-[#DC2626] rounded-lg hover:bg-red-50 cursor-pointer"
                              >
                                Eliminar
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                </div>
              </div>
            </div>
          )}

          {section === 'super_moderation' && superData && (
            <div className="space-y-6">
              <div className="bg-white border border-[#E6E5E1] rounded-xl p-5 space-y-3">
                <h2 className="font-display font-semibold text-[#121316]">Reglas de Comisiones Marketplace</h2>
                {superData.commissions.map((c) => (
                  <div key={c.id} className="flex flex-wrap items-center justify-between gap-4 py-2 border-b border-[#F0EFEA] text-xs">
                    <span className="font-medium text-[#121316]">{c.label}</span>
                    <span className="font-mono-num text-[#525866]">
                      Cliente nuevo: {c.new_client_percent}% · Recurrente: {c.recurring_client_percent}% · Agenda directa: 0%
                    </span>
                  </div>
                ))}
              </div>

              <div className="bg-white border border-[#E6E5E1] rounded-xl p-5 space-y-3">
                <h2 className="font-display font-semibold text-[#121316]">Cola de Moderación ({superData.reports.length})</h2>
                {superData.reports.length === 0 ? (
                  <p className="text-xs text-[#525866]">No hay denuncias abiertas.</p>
                ) : (
                  superData.reports.map((r) => (
                    <div key={r.id} className="p-3 bg-[#F8F8F7] rounded-lg flex items-center justify-between gap-3 text-xs">
                      <div>
                        <p className="font-medium text-[#121316]">{r.target_type} · {r.reason}</p>
                        <p className="text-[#525866]">Reportado por {r.reporter_name} · Estado: {r.status}</p>
                      </div>
                      {r.status === 'open' && (
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await apiFetch(`/superadmin/reports/${r.id}`, { method: 'PATCH', body: JSON.stringify({ action: 'hide_target' }) });
                                notifyOk('Contenido ocultado tras moderación.');
                                loadWorkspaceData();
                              } catch (err) {
                                setErrorMsg((err as Error).message);
                              }
                            }}
                            className="px-2.5 py-1 bg-[#DC2626] text-white rounded cursor-pointer"
                          >
                            Ocultar
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await apiFetch(`/superadmin/reports/${r.id}`, { method: 'PATCH', body: JSON.stringify({ action: 'dismiss' }) });
                                notifyOk('Denuncia descartada.');
                                loadWorkspaceData();
                              } catch (err) {
                                setErrorMsg((err as Error).message);
                              }
                            }}
                            className="px-2.5 py-1 border border-[#D8D7D2] rounded cursor-pointer"
                          >
                            Descartar
                          </button>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {section === 'super_smtp' && superData && (() => {
            const activeHost = (cfgDomain || SERVER_DOMAIN).trim();
            const activePort = (cfgHttpsPort || '5687').trim();
            const baseOrigin = `https://${activeHost}${activePort === '443' ? '' : `:${activePort}`}`;
            const ubuntuInstallCmd = `sudo ./install.sh --domain ${activeHost} --https-port ${activePort} --email ${cfgAdminEmail.trim() || `admin@${activeHost}`}`;
            const ubuntuStatusCmd = 'sudo /opt/mybarber/deploy/status.sh';
            const apkBuildCmd = `SERVER_DOMAIN=${activeHost} HTTPS_PORT=${activePort} ./mobile/flutter_app/build_apk.sh`;
            const apkInstallCmd = 'adb install -r mobile/flutter_app/build/app/outputs/flutter-apk/app-release.apk';

            return (
            <div className="space-y-6">
              {/* 1. Red LAN, Puerto HTTPS 5687 y Nota WAN Externa */}
              <div className="p-5 bg-white border border-[#E6E5E1] rounded-xl space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="font-display font-semibold text-[#121316] flex items-center gap-2">
                      <Server className="w-4 h-4 text-[#9A6B2F]" />
                      Centro Unificado de Servidor, Red LAN ({activePort}) y Endpoints
                    </h2>
                    <p className="text-xs text-[#525866] mt-0.5">
                      Todo lo necesario para configurar el dominio, red local HTTPS, despliegue Ubuntu, APK móvil, SMTP y API REST en un solo apartado.
                    </p>
                  </div>
                  <span className="px-2.5 py-1 bg-[#FAF7F2] border border-[#E8DFD1] text-[#9A6B2F] text-[11px] font-mono-num font-semibold rounded-md">
                    Nginx HTTPS LAN :{activePort} → Node :3000
                  </span>
                </div>

                <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                  <div className="p-3 bg-[#F8F8F7] border border-[#E6E5E1] rounded-lg">
                    <p className="text-[#525866]">Dominio / IP LAN</p>
                    <p className="font-mono-num font-semibold text-[#121316] mt-0.5 truncate">{activeHost}</p>
                  </div>
                  <div className="p-3 bg-[#F8F8F7] border border-[#E6E5E1] rounded-lg">
                    <p className="text-[#525866]">HTTPS LAN (Nginx)</p>
                    <p className="font-mono-num font-semibold text-[#15803D] mt-0.5 truncate">{baseOrigin}</p>
                  </div>
                  <div className="p-3 bg-[#F8F8F7] border border-[#E6E5E1] rounded-lg">
                    <p className="text-[#525866]">API REST v1</p>
                    <p className="font-mono-num font-semibold text-[#121316] mt-0.5 truncate">{baseOrigin}/api/v1</p>
                  </div>
                  <div className="p-3 bg-[#F8F8F7] border border-[#E6E5E1] rounded-lg">
                    <p className="text-[#525866]">Chat WebSocket</p>
                    <p className="font-mono-num font-semibold text-[#121316] mt-0.5 truncate">wss://{activeHost}{activePort === '443' ? '' : `:${activePort}`}/ws/chat</p>
                  </div>
                </div>

                <div className="p-3.5 bg-[#FAF7F2] border border-[#E8DFD1] rounded-lg text-xs text-[#525866]">
                  <span className="font-semibold text-[#121316]">Puerto WAN / NAT del router (gestión externa):</span>{' '}
                  el servidor escucha en el puerto HTTPS LAN <span className="font-mono-num font-semibold text-[#121316]">{activePort}</span> (UFW y Nginx ya quedan preparados para esa entrada). El reenvío de puerto WAN en tu router queda a tu cargo externamente.
                </div>
              </div>

              {/* 2. Variables de Plataforma, Puerto HTTPS LAN y Dominio */}
              <div className="p-5 bg-white border border-[#E6E5E1] rounded-xl space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display font-semibold text-[#121316]">Variables de Plataforma, Dominio y Puerto LAN</h2>
                    <p className="text-xs text-[#525866]">
                      Configura host, puerto HTTPS LAN ({activePort}), zona horaria, almacenamiento y tiempos de bloqueo directamente desde el panel.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCfgAppUrl(baseOrigin)}
                    className="px-3 py-1.5 text-xs border border-[#D8D7D2] rounded-lg hover:border-[#121316] cursor-pointer"
                  >
                    Sincronizar APP_URL ({baseOrigin})
                  </button>
                </div>

                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs text-[#525866] mb-1">Dominio o IP LAN (SERVER_DOMAIN)</label>
                    <input type="text" value={cfgDomain} onChange={(e) => setCfgDomain(e.target.value)} placeholder="amrani09.ddns.net" className="w-full px-3 py-2 text-sm border border-[#D8D7D2] rounded-lg" />
                  </div>
                  <div>
                    <label className="block text-xs text-[#525866] mb-1">Puerto HTTPS LAN (PUBLIC_HTTPS_PORT)</label>
                    <input type="number" min={1} max={65535} value={cfgHttpsPort} onChange={(e) => setCfgHttpsPort(e.target.value)} placeholder="5687" className="w-full px-3 py-2 text-sm font-mono-num border border-[#D8D7D2] rounded-lg" />
                  </div>
                  <div>
                    <label className="block text-xs text-[#525866] mb-1">URL pública (APP_URL)</label>
                    <input type="url" value={cfgAppUrl} onChange={(e) => setCfgAppUrl(e.target.value)} placeholder="https://amrani09.ddns.net:5687" className="w-full px-3 py-2 text-sm border border-[#D8D7D2] rounded-lg" />
                  </div>
                  <div>
                    <label className="block text-xs text-[#525866] mb-1">Dominio admin (ADMIN_DOMAIN)</label>
                    <input type="text" value={cfgAdminDomain} onChange={(e) => setCfgAdminDomain(e.target.value)} placeholder="admin.amrani09.ddns.net" className="w-full px-3 py-2 text-sm border border-[#D8D7D2] rounded-lg" />
                  </div>
                  <div>
                    <label className="block text-xs text-[#525866] mb-1">Email administrador (ADMIN_EMAIL)</label>
                    <input type="email" value={cfgAdminEmail} onChange={(e) => setCfgAdminEmail(e.target.value)} placeholder="admin@amrani09.ddns.net" className="w-full px-3 py-2 text-sm border border-[#D8D7D2] rounded-lg" />
                  </div>
                  <div>
                    <label className="block text-xs text-[#525866] mb-1">Zona horaria (TZ)</label>
                    <input type="text" value={cfgTimezone} onChange={(e) => setCfgTimezone(e.target.value)} placeholder="Europe/Madrid" className="w-full px-3 py-2 text-sm border border-[#D8D7D2] rounded-lg" />
                  </div>
                  <div>
                    <label className="block text-xs text-[#525866] mb-1">Moneda</label>
                    <input type="text" maxLength={3} value={cfgCurrency} onChange={(e) => setCfgCurrency(e.target.value.toUpperCase())} placeholder="EUR" className="w-full px-3 py-2 text-sm font-mono-num border border-[#D8D7D2] rounded-lg" />
                  </div>
                  <div>
                    <label className="block text-xs text-[#525866] mb-1">Almacenamiento multimedia</label>
                    <select value={cfgStorageDriver} onChange={(e) => setCfgStorageDriver(e.target.value)} className="w-full px-3 py-2 text-sm bg-white border border-[#D8D7D2] rounded-lg">
                      <option value="local">Disco local (/uploads)</option>
                      <option value="s3">Almacenamiento S3 externo</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs text-[#525866] mb-1">Bloqueo temporal cita (min)</label>
                    <input type="number" min={5} max={60} value={cfgHoldMinutes} onChange={(e) => setCfgHoldMinutes(e.target.value)} className="w-full px-3 py-2 text-sm font-mono-num border border-[#D8D7D2] rounded-lg" />
                  </div>
                </div>

                <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-[#F0EFEA]">
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await apiFetch('/superadmin/platform-settings', {
                          method: 'PUT',
                          body: JSON.stringify({
                            serverDomain: cfgDomain,
                            publicHttpsPort: Number(cfgHttpsPort) || 5687,
                            appUrl: cfgAppUrl,
                            adminDomain: cfgAdminDomain,
                            adminEmail: cfgAdminEmail,
                            defaultTimezone: cfgTimezone,
                            defaultCurrency: cfgCurrency,
                            storageDriver: cfgStorageDriver,
                            reservationHoldMinutes: Number(cfgHoldMinutes),
                          }),
                        });
                        notifyOk('Variables de plataforma y puerto HTTPS LAN guardados.');
                        loadWorkspaceData();
                      } catch (err) {
                        setErrorMsg((err as Error).message);
                      }
                    }}
                    className="px-4 py-2 bg-[#121316] text-white text-xs font-medium rounded-lg cursor-pointer"
                  >
                    Guardar variables de plataforma
                  </button>
                  <span className="text-xs text-[#525866]">
                    Las claves privadas de infraestructura permanecen en Secrets / .env del servidor.
                  </span>
                </div>

                {superData.envStatus && (
                  <div className="pt-3 border-t border-[#F0EFEA] grid sm:grid-cols-2 lg:grid-cols-4 gap-2">
                    {superData.envStatus.map((envItem) => (
                      <div key={envItem.key} className="p-2.5 bg-[#F8F8F7] border border-[#ECEBE7] rounded-lg text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono-num font-semibold text-[#121316]">{envItem.key}</span>
                          <span className={envItem.configured ? 'text-[#15803D] font-medium' : 'text-[#9A6B2F]'}>
                            {envItem.configured ? 'Activo' : 'Opcional'}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#525866] mt-0.5 truncate">{envItem.displayValue}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* 3. Despliegue Ubuntu Server & Compilación APK Android */}
              <div className="grid md:grid-cols-2 gap-6">
                <div className="p-5 bg-white border border-[#E6E5E1] rounded-xl space-y-3">
                  <div className="flex items-center gap-2 font-display font-semibold text-[#121316]">
                    <Terminal className="w-4 h-4 text-[#9A6B2F]" /> Despliegue Ubuntu Server (Nginx HTTPS :{activePort})
                  </div>
                  <p className="text-xs text-[#525866] leading-relaxed">
                    Instala dependencias, systemd, UFW y Nginx escuchando en HTTPS LAN <span className="font-mono-num font-semibold text-[#121316]">{activePort}</span> hacia el backend interno <span className="font-mono-num">127.0.0.1:3000</span>. Esquema PostgreSQL en <span className="font-mono-num">database/postgres_schema.sql</span>.
                  </p>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-[11px] text-[#525866]">
                      <span>Instalador completo en servidor:</span>
                      <button
                        type="button"
                        onClick={() => copyCommand('ubuntu_install', ubuntuInstallCmd)}
                        className="inline-flex items-center gap-1 text-[#121316] font-medium cursor-pointer"
                      >
                        {copiedCmdKey === 'ubuntu_install' ? <Check className="w-3 h-3 text-[#15803D]" /> : <Copy className="w-3 h-3" />}
                        {copiedCmdKey === 'ubuntu_install' ? 'Copiado' : 'Copiar'}
                      </button>
                    </div>
                    <code className="block p-2.5 bg-[#F8F8F7] border border-[#E6E5E1] rounded-lg text-[11px] font-mono-num text-[#121316] break-all">
                      {ubuntuInstallCmd}
                    </code>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-[11px] text-[#525866]">
                      <span>Verificar salud y puertos locales:</span>
                      <button
                        type="button"
                        onClick={() => copyCommand('ubuntu_status', ubuntuStatusCmd)}
                        className="inline-flex items-center gap-1 text-[#121316] font-medium cursor-pointer"
                      >
                        {copiedCmdKey === 'ubuntu_status' ? <Check className="w-3 h-3 text-[#15803D]" /> : <Copy className="w-3 h-3" />}
                        {copiedCmdKey === 'ubuntu_status' ? 'Copiado' : 'Copiar'}
                      </button>
                    </div>
                    <code className="block p-2.5 bg-[#F8F8F7] border border-[#E6E5E1] rounded-lg text-[11px] font-mono-num text-[#121316] break-all">
                      {ubuntuStatusCmd}
                    </code>
                  </div>
                </div>

                <div className="p-5 bg-white border border-[#E6E5E1] rounded-xl space-y-3">
                  <div className="flex items-center gap-2 font-display font-semibold text-[#121316]">
                    <Smartphone className="w-4 h-4 text-[#9A6B2F]" /> Compilación APK Android (Flutter)
                  </div>
                  <p className="text-xs text-[#525866] leading-relaxed">
                    Genera el APK apuntando automáticamente a <span className="font-mono-num font-semibold text-[#121316]">{baseOrigin}/api/v1</span> desde <span className="font-mono-num">mobile/flutter_app/</span>.
                  </p>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-[11px] text-[#525866]">
                      <span>Compilar APK Release:</span>
                      <button
                        type="button"
                        onClick={() => copyCommand('apk_build', apkBuildCmd)}
                        className="inline-flex items-center gap-1 text-[#121316] font-medium cursor-pointer"
                      >
                        {copiedCmdKey === 'apk_build' ? <Check className="w-3 h-3 text-[#15803D]" /> : <Copy className="w-3 h-3" />}
                        {copiedCmdKey === 'apk_build' ? 'Copiado' : 'Copiar'}
                      </button>
                    </div>
                    <code className="block p-2.5 bg-[#F8F8F7] border border-[#E6E5E1] rounded-lg text-[11px] font-mono-num text-[#121316] break-all">
                      {apkBuildCmd}
                    </code>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-[11px] text-[#525866]">
                      <span>Instalar APK por USB (adb):</span>
                      <button
                        type="button"
                        onClick={() => copyCommand('apk_adb', apkInstallCmd)}
                        className="inline-flex items-center gap-1 text-[#121316] font-medium cursor-pointer"
                      >
                        {copiedCmdKey === 'apk_adb' ? <Check className="w-3 h-3 text-[#15803D]" /> : <Copy className="w-3 h-3" />}
                        {copiedCmdKey === 'apk_adb' ? 'Copiado' : 'Copiar'}
                      </button>
                    </div>
                    <code className="block p-2.5 bg-[#F8F8F7] border border-[#E6E5E1] rounded-lg text-[11px] font-mono-num text-[#121316] break-all">
                      {apkInstallCmd}
                    </code>
                  </div>
                </div>
              </div>

              <div className="p-5 bg-white border border-[#E6E5E1] rounded-xl space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display font-semibold text-[#121316]">Configuración SMTP Externa ({cfgDomain || SERVER_DOMAIN})</h2>
                    <p className="text-xs text-[#525866]">
                      Las contraseñas se cifran en servidor con AES-256-GCM y nunca se devuelven en texto plano.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSmtpHost('smtp.gmail.com');
                        setSmtpPort('587');
                        setSmtpEncryption('tls');
                        if (smtpUser.trim()) {
                          setSmtpFromAddress(smtpUser.trim());
                        }
                        setSmtpFeedback({ type: 'ok', text: 'Ajustes de Gmail aplicados (smtp.gmail.com · 587 · STARTTLS). Introduce tu correo Gmail, tu Contraseña de aplicación (16 letras) y pulsa Guardar.' });
                      }}
                      className="px-3 py-1.5 text-xs font-medium border border-[#D8D7D2] rounded-lg hover:border-[#121316] text-[#121316] cursor-pointer"
                    >
                      Rellenar datos Gmail
                    </button>
                    {superData.smtp?.hasPassword && (
                      <span className="text-xs font-medium text-[#15803D]">Contraseña SMTP guardada y cifrada</span>
                    )}
                  </div>
                </div>

                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs text-[#525866] mb-1">Servidor SMTP</label>
                    <input type="text" value={smtpHost} onChange={(e) => setSmtpHost(e.target.value)} placeholder="smtp.gmail.com" className="w-full px-3 py-2 text-sm border border-[#D8D7D2] rounded-lg" />
                  </div>
                  <div>
                    <label className="block text-xs text-[#525866] mb-1">Puerto</label>
                    <input type="number" value={smtpPort} onChange={(e) => setSmtpPort(e.target.value)} placeholder="587" className="w-full px-3 py-2 text-sm font-mono-num border border-[#D8D7D2] rounded-lg" />
                  </div>
                  <div>
                    <label className="block text-xs text-[#525866] mb-1">Cifrado</label>
                    <select
                      value={smtpEncryption}
                      onChange={(e) => {
                        const mode = e.target.value;
                        setSmtpEncryption(mode);
                        if (mode === 'tls') setSmtpPort('587');
                        else if (mode === 'ssl') setSmtpPort('465');
                        else setSmtpPort('25');
                      }}
                      className="w-full px-3 py-2 text-sm bg-white border border-[#D8D7D2] rounded-lg"
                    >
                      <option value="tls">STARTTLS (587)</option>
                      <option value="ssl">SSL / TLS (465)</option>
                      <option value="none">Sin cifrado (25)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs text-[#525866] mb-1">Usuario SMTP</label>
                    <input type="text" value={smtpUser} onChange={(e) => setSmtpUser(e.target.value)} placeholder="tu-correo@gmail.com" className="w-full px-3 py-2 text-sm border border-[#D8D7D2] rounded-lg" />
                  </div>
                  <div>
                    <label className="block text-xs text-[#525866] mb-1">Contraseña SMTP (o App Password)</label>
                    <input type="password" value={smtpPass} onChange={(e) => setSmtpPass(e.target.value)} placeholder={superData.smtp?.hasPassword ? '•••••••• (dejar vacío para mantener)' : 'Contraseña de aplicación (16 letras)'} className="w-full px-3 py-2 text-sm border border-[#D8D7D2] rounded-lg" />
                  </div>
                  <div>
                    <label className="block text-xs text-[#525866] mb-1">Remitente (From)</label>
                    <input type="email" value={smtpFromAddress} onChange={(e) => setSmtpFromAddress(e.target.value)} placeholder="tu-correo@gmail.com" className="w-full px-3 py-2 text-sm border border-[#D8D7D2] rounded-lg" />
                  </div>
                  <div>
                    <label className="block text-xs text-[#525866] mb-1">Nombre del remitente</label>
                    <input type="text" value={smtpFromName} onChange={(e) => setSmtpFromName(e.target.value)} placeholder="MYBARBER" className="w-full px-3 py-2 text-sm border border-[#D8D7D2] rounded-lg" />
                  </div>
                </div>

                {smtpFeedback && (
                  <div
                    className={`p-3 rounded-lg text-xs font-medium border ${
                      smtpFeedback.type === 'ok'
                        ? 'bg-emerald-50 border-emerald-200 text-[#15803D]'
                        : 'bg-red-50 border-red-200 text-[#DC2626]'
                    }`}
                  >
                    {smtpFeedback.text}
                  </div>
                )}

                <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-[#F0EFEA]">
                  <button
                    type="button"
                    disabled={smtpSaving}
                    onClick={async () => {
                      setSmtpSaving(true);
                      setSmtpFeedback(null);
                      try {
                        await apiFetch('/superadmin/smtp', {
                          method: 'PUT',
                          body: JSON.stringify({
                            host: smtpHost,
                            port: Number(smtpPort),
                            username: smtpUser,
                            password: smtpPass || undefined,
                            encryption: smtpEncryption,
                            fromAddress: smtpFromAddress,
                            fromName: smtpFromName,
                          }),
                        });
                        setSmtpPass('');
                        setSmtpFeedback({ type: 'ok', text: 'Configuración SMTP guardada correctamente y cifrada en servidor.' });
                        notifyOk('Configuración SMTP guardada cifrada en servidor.');
                        await loadWorkspaceData();
                      } catch (err) {
                        const msg = (err as Error).message || 'No se pudo guardar la configuración SMTP.';
                        setSmtpFeedback({ type: 'err', text: msg });
                        setErrorMsg(msg);
                      } finally {
                        setSmtpSaving(false);
                      }
                    }}
                    className="px-4 py-2 bg-[#121316] text-white text-xs font-medium rounded-lg cursor-pointer disabled:opacity-60"
                  >
                    {smtpSaving ? 'Guardando...' : 'Guardar configuración SMTP'}
                  </button>

                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="email"
                      value={smtpTestEmail}
                      onChange={(e) => setSmtpTestEmail(e.target.value)}
                      placeholder="Destinatario de prueba (ej. tu@correo.com)"
                      aria-label="Destinatario de prueba"
                      className="px-3 py-2 text-xs border border-[#D8D7D2] rounded-lg min-w-[230px]"
                    />
                    <button
                      type="button"
                      disabled={smtpTesting}
                      onClick={async () => {
                        const target = smtpTestEmail.trim();
                        if (!target) {
                          setSmtpFeedback({ type: 'err', text: 'Escribe primero un correo destinatario en la casilla de prueba.' });
                          return;
                        }
                        setSmtpTesting(true);
                        setSmtpFeedback(null);
                        try {
                          const r = await apiFetch<{ message: string }>('/superadmin/smtp/test', {
                            method: 'POST',
                            body: JSON.stringify({ toEmail: target }),
                          });
                          setSmtpFeedback({ type: 'ok', text: r.message });
                          notifyOk(r.message);
                        } catch (err) {
                          const msg = (err as Error).message;
                          setSmtpFeedback({ type: 'err', text: msg });
                          setErrorMsg(msg);
                        } finally {
                          setSmtpTesting(false);
                        }
                      }}
                      className="px-4 py-2 border border-[#121316] text-xs font-medium rounded-lg hover:bg-[#121316] hover:text-white transition-colors cursor-pointer disabled:opacity-60"
                    >
                      {smtpTesting ? 'Enviando...' : 'Enviar correo de prueba'}
                    </button>
                  </div>
                </div>
              </div>

              <div className="p-5 bg-white border border-[#E6E5E1] rounded-xl space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-display font-semibold text-[#121316]">Plantillas de Correo Transaccional</h3>
                    <p className="text-xs text-[#525866]">
                      Variables disponibles: <span className="font-mono-num">{'{{client_name}}, {{booking_code}}, {{service_name}}, {{date_time}}, {{domain}}'}</span>
                    </p>
                  </div>
                  <select
                    value={selectedTplCode}
                    onChange={(e) => {
                      const code = e.target.value;
                      setSelectedTplCode(code);
                      const found = superData.emailTemplates?.find((t) => t.code === code);
                      if (found) {
                        setTplSubject(found.subject);
                        setTplBody(found.body);
                      }
                    }}
                    className="px-3 py-1.5 text-xs bg-white border border-[#D8D7D2] rounded-lg"
                  >
                    {superData.emailTemplates?.map((t) => (
                      <option key={t.code} value={t.code}>{t.name}</option>
                    ))}
                  </select>
                </div>

                <div className="space-y-3">
                  <div>
                    <label className="block text-xs text-[#525866] mb-1">Asunto del correo</label>
                    <input type="text" value={tplSubject} onChange={(e) => setTplSubject(e.target.value)} className="w-full px-3 py-2 text-sm border border-[#D8D7D2] rounded-lg" />
                  </div>
                  <div>
                    <label className="block text-xs text-[#525866] mb-1">Cuerpo del mensaje</label>
                    <textarea rows={5} value={tplBody} onChange={(e) => setTplBody(e.target.value)} className="w-full p-3 text-sm font-mono-num border border-[#D8D7D2] rounded-lg" />
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await apiFetch(`/superadmin/email-templates/${selectedTplCode}`, {
                          method: 'PUT',
                          body: JSON.stringify({ subject: tplSubject, body: tplBody }),
                        });
                        notifyOk('Plantilla de correo actualizada.');
                        loadWorkspaceData();
                      } catch (err) {
                        setErrorMsg((err as Error).message);
                      }
                    }}
                    className="px-4 py-2 bg-[#121316] text-white text-xs font-medium rounded-lg cursor-pointer"
                  >
                    Guardar plantilla
                  </button>
                </div>
              </div>

              {/* 6. Explorador y Pruebas en Vivo de API REST / OpenAPI v1 */}
              <div className="p-5 bg-white border border-[#E6E5E1] rounded-xl space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-display font-semibold text-[#121316]">API REST v1 &amp; OpenAPI ({openApiSpec?.openapi || '3.0.3'})</h3>
                    <p className="text-xs text-[#525866]">
                      Base URL: <span className="font-mono-num font-semibold text-[#121316]">{baseOrigin}/api/v1</span>
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <a
                      href="/api/v1/openapi.json"
                      target="_blank"
                      rel="noreferrer"
                      className="px-3 py-1.5 border border-[#D8D7D2] rounded-lg text-xs font-medium text-[#121316] hover:border-[#121316]"
                    >
                      Abrir openapi.json
                    </a>
                    <button
                      type="button"
                      onClick={() => runApiLiveTest('/health')}
                      disabled={apiTesting}
                      className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#121316] text-white text-xs font-medium rounded-lg cursor-pointer"
                    >
                      <Play className="w-3 h-3" /> Probar /health
                    </button>
                  </div>
                </div>

                <div className="grid lg:grid-cols-12 gap-4">
                  <div className="lg:col-span-7 border border-[#E6E5E1] rounded-xl divide-y divide-[#F0EFEA] max-h-80 overflow-y-auto">
                    {openApiSpec &&
                      Object.entries(openApiSpec.paths).flatMap(([pathKey, methods]) =>
                        Object.entries(methods).map(([method, meta]) => (
                          <div key={`${method}-${pathKey}`} className="px-4 py-2.5 flex items-center justify-between gap-3">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="font-mono-num text-[11px] font-bold uppercase text-[#9A6B2F] w-11">{method}</span>
                                <span className="font-mono-num text-xs font-medium text-[#121316] truncate">/api/v1{pathKey}</span>
                              </div>
                              <p className="text-[11px] text-[#525866] truncate">{meta.summary}</p>
                            </div>
                            {method === 'get' && !pathKey.includes('superadmin') && !pathKey.includes('shop') && !pathKey.includes('bookings') && !pathKey.includes('slots') && (
                              <button
                                type="button"
                                onClick={() => runApiLiveTest(pathKey)}
                                disabled={apiTesting}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium border border-[#D8D7D2] rounded hover:border-[#121316] shrink-0 cursor-pointer"
                              >
                                <Play className="w-2.5 h-2.5" /> Probar
                              </button>
                            )}
                          </div>
                        ))
                      )}
                  </div>
                  <div className="lg:col-span-5 bg-[#121316] text-white rounded-xl p-4">
                    <pre className="text-[11px] font-mono-num text-emerald-300 overflow-x-auto max-h-72 leading-relaxed">
                      {apiTestOutput || '// Pulsa "Probar /health" o un endpoint GET para verificar la respuesta JSON del servidor.'}
                    </pre>
                  </div>
                </div>
              </div>
            </div>
            );
          })()}

          {section === 'super_audit' && superData && (
            <div className="space-y-6">
              <div className="bg-white border border-[#E6E5E1] rounded-xl p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-display font-semibold text-[#121316]">Usuarios y Acceso Delegado Auditado ({superData.users.length})</h2>
                </div>
                <div className="grid sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={userFilter}
                    onChange={(e) => setUserFilter(e.target.value)}
                    placeholder="Filtrar personas por nombre, correo o rol..."
                    className="w-full px-3 py-2 text-xs border border-[#D8D7D2] rounded-lg"
                  />
                  <input
                    type="text"
                    value={impersonateReason}
                    onChange={(e) => setImpersonateReason(e.target.value)}
                    placeholder="Motivo si usas 'Entrar como soporte' (ej. Incidencia reserva)"
                    className="w-full px-3 py-2 text-xs border border-[#D8D7D2] rounded-lg"
                  />
                </div>
                <div className="divide-y divide-[#F0EFEA] max-h-96 overflow-y-auto">
                  {superData.users
                    .filter((u) => !userFilter.trim() || `${u.full_name} ${u.email} ${u.role}`.toLowerCase().includes(userFilter.trim().toLowerCase()))
                    .map((u) => {
                      const delKey = `user:${u.id}`;
                      return (
                        <div key={u.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                          <div>
                            <span className="font-medium text-[#121316]">{u.full_name}</span> ·{' '}
                            <span className="text-[#525866]">{u.email} ({u.role})</span> ·{' '}
                            <span className={u.is_active ? 'text-[#15803D] font-medium' : 'text-[#DC2626] font-medium'}>
                              {u.is_active ? 'Activo' : 'Suspendido'}
                            </span>{' '}
                            ·{' '}
                            <span className={u.mfa_enabled === 1 ? 'text-[#15803D] font-medium' : 'text-[#9CA3AF]'}>
                              {u.mfa_enabled === 1 ? 'MFA activo' : 'Sin MFA'}
                            </span>
                          </div>
                          {u.role !== 'superadmin' && (
                            <div className="flex flex-wrap items-center gap-2">
                              {u.mfa_enabled === 1 && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    try {
                                      await apiFetch(`/superadmin/users/${u.id}/reset-mfa`, { method: 'POST' });
                                      notifyOk(`MFA reiniciado para ${u.email}.`);
                                      loadWorkspaceData();
                                    } catch (err) {
                                      setErrorMsg((err as Error).message);
                                    }
                                  }}
                                  className="px-2.5 py-1 border border-[#D8D7D2] text-[#121316] rounded-lg hover:border-[#121316] cursor-pointer"
                                >
                                  Reiniciar MFA
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => impersonateUser(u.id)}
                                className="px-2.5 py-1 text-[#9A6B2F] border border-[#E8DFD1] rounded-lg hover:bg-[#FAF7F2] font-medium cursor-pointer"
                              >
                                Entrar como soporte
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    await apiFetch(`/superadmin/users/${u.id}/status`, {
                                      method: 'PATCH',
                                      body: JSON.stringify({ isActive: !u.is_active }),
                                    });
                                    notifyOk(`Cuenta de ${u.email} ${u.is_active ? 'suspendida' : 'reactivada'}.`);
                                    loadWorkspaceData();
                                  } catch (err) {
                                    setErrorMsg((err as Error).message);
                                  }
                                }}
                                className="px-2.5 py-1 border border-[#D8D7D2] rounded-lg hover:border-[#121316] cursor-pointer"
                              >
                                {u.is_active ? 'Suspender' : 'Reactivar'}
                              </button>
                              {confirmDeleteKey === delKey ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      try {
                                        await apiFetch(`/superadmin/users/${u.id}`, { method: 'DELETE' });
                                        setConfirmDeleteKey(null);
                                        notifyOk(`Usuario "${u.full_name}" eliminado junto con sus datos asociados.`);
                                        loadWorkspaceData();
                                      } catch (err) {
                                        setErrorMsg((err as Error).message);
                                      }
                                    }}
                                    className="px-2.5 py-1 bg-[#DC2626] text-white font-medium rounded-lg cursor-pointer"
                                  >
                                    Confirmar borrado
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteKey(null)}
                                    className="px-2 py-1 border border-[#D8D7D2] rounded-lg cursor-pointer"
                                  >
                                    Cancelar
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteKey(delKey)}
                                  className="px-2.5 py-1 border border-red-200 text-[#DC2626] rounded-lg hover:bg-red-50 cursor-pointer"
                                >
                                  Eliminar
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                </div>
              </div>

              <div className="bg-white border border-[#E6E5E1] rounded-xl p-5 space-y-3">
                <h2 className="font-display font-semibold text-[#121316]">Registro de Auditoría</h2>
                <div className="divide-y divide-[#F0EFEA] max-h-64 overflow-y-auto text-xs">
                  {superData.auditLogs.map((a) => (
                    <div key={a.id} className="py-2 flex items-center justify-between gap-2">
                      <span>
                        <span className="font-mono-num font-semibold text-[#121316]">{a.action}</span> · {a.actor_email || 'sistema'} {a.reason ? `(${a.reason})` : ''}
                      </span>
                      <span className="font-mono-num text-[#525866] shrink-0">{new Date(a.created_at).toLocaleString(intlLocale)}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
