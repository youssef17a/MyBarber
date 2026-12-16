import { FormEvent, useEffect, useState } from 'react';
import {
  Archive,
  ArrowRightLeft,
  Calendar,
  Check,
  Clock,
  Copy,
  CreditCard,
  Database,
  Download,
  ExternalLink,
  Heart,
  Image as ImageIcon,
  LogOut,
  Mail,
  MapPin,
  MessageSquare,
  Phone,
  Play,
  Scale,
  Scissors,
  Search,
  Server,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Star,
  Store,
  Terminal,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  AuthUser,
  BarbershopBonus,
  BookingRow,
  ChatLaunchTarget,
  CommissionRule,
  GdprConsentLogRow,
  GdprStats,
  PaymentMethodCode,
  PaymentRecord,
  PendingApprovalRow,
  ShopBalanceRow,
} from '../types';
import { apiDownloadBlob, apiFetch, formatEur, SERVER_DOMAIN, setAuthToken } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { ShopBossWorkspace, ShopOverviewData } from './ShopBossWorkspace';
import { ChatWorkspace } from './ChatWorkspace';
import { SecurityMfaPanel } from './SecurityMfaPanel';
import { PrivacyGdprPanel } from './PrivacyGdprPanel';
import { SuperFinanceCenter, SuperFinanceTab } from './SuperFinanceCenter';
import { AdminInvitationsCard, PlatformInvitationRow } from './AdminInvitationsCard';
import {
  ClientDashboardData,
  ClientWorkspacePanels,
  ProOverviewData,
  ProWorkspacePanels,
} from './RolePanels';
import { AppRoute } from './Navbar';
import { BookingTarget } from './BookingModal';

interface WorkspaceDashboardProps {
  user: AuthUser;
  onUserUpdate: (u: AuthUser | null) => void;
  onExitToPublic: () => void;
  onNavigate?: (r: AppRoute) => void;
  onBook?: (target: BookingTarget) => void;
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
  onNavigate,
  onBook,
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

  // Client & Pro state
  const [clientData, setClientData] = useState<ClientDashboardData | null>(null);
  const [proData, setProData] = useState<ProOverviewData | null>(null);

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
    users: Array<{
      id: string;
      email: string;
      full_name: string;
      phone?: string | null;
      role: string;
      approval_status?: string;
      is_active: number;
      mfa_enabled?: number;
      gdpr_consent_at?: string | null;
      privacy_policy_version?: string | null;
      marketing_consent?: number;
    }>;
    barbershops: Array<{ id: string; name: string; slug: string; plan_code: string; subscription_status?: string; status: string; rating_avg: number }>;
    professionals: Array<{ id: string; display_name: string; home_base_city: string; is_verified: number; completed_services_count: number }>;
    pendingApprovals?: PendingApprovalRow[];
    commissions: CommissionRule[];
    bonuses: BarbershopBonus[];
    shopBalances: ShopBalanceRow[];
    payments?: PaymentRecord[];
    reports: Array<{ id: string; target_type: string; target_id: string; reason: string; status: string; reporter_name: string }>;
    auditLogs: Array<{ id: string; actor_email: string; action: string; entity_type: string; reason: string | null; created_at: string }>;
    gdprConsentLogs?: GdprConsentLogRow[];
    gdprStats?: GdprStats;
    invitations?: PlatformInvitationRow[];
    smtp: { host: string; port: number; username: string; hasPassword: boolean; encryption: string; from_address: string; from_name: string };
    emailTemplates: Array<{ code: string; name: string; subject: string; body: string; updated_at: string }>;
    platformSettings?: Record<string, string>;
    envStatus?: Array<{ key: string; configured: boolean; displayValue: string; scope: string }>;
    backupInventory?: {
      dbBytes: number;
      dbUpdatedAt: string;
      uploadsCount: number;
      uploadsBytes: number;
      counts: {
        users: number;
        barbershops: number;
        professionals: number;
        bookings: number;
        portfolioItems: number;
        reviews: number;
      };
      seoUrlsCount: number;
    };
  } | null>(null);
  const [superFinanceTab, setSuperFinanceTab] = useState<SuperFinanceTab>('payments');
  const [superFinanceKey, setSuperFinanceKey] = useState(0);
  // Remote Onboarding state
  const [obRole, setObRole] = useState<'barbershop_admin' | 'independent_pro'>('barbershop_admin');
  const [obFullName, setObFullName] = useState('');
  const [obEmail, setObEmail] = useState('');
  const [obPassword, setObPassword] = useState('');
  const [obPhone, setObPhone] = useState('');
  const [obCity, setObCity] = useState('Madrid');
  const [obShopName, setObShopName] = useState('');
  const [obAddressLine, setObAddressLine] = useState('');
  const [obPostalCode, setObPostalCode] = useState('28001');
  const [obMethods, setObMethods] = useState<PaymentMethodCode[]>(['cash', 'card', 'bizum']);
  const [obSubmitting, setObSubmitting] = useState(false);
  const [approvalBusyId, setApprovalBusyId] = useState<string | null>(null);
  const [cfgDomain, setCfgDomain] = useState(SERVER_DOMAIN);
  const [cfgHttpsPort, setCfgHttpsPort] = useState('443');
  const [cfgAppUrl, setCfgAppUrl] = useState(`https://${SERVER_DOMAIN}`);
  const [cfgAdminDomain, setCfgAdminDomain] = useState(`admin.${SERVER_DOMAIN}`);
  const [cfgAdminEmail, setCfgAdminEmail] = useState('');
  const [cfgTimezone, setCfgTimezone] = useState('Europe/Madrid');
  const [cfgCurrency, setCfgCurrency] = useState('EUR');
  const [cfgStorageDriver, setCfgStorageDriver] = useState('local');
  const [cfgHoldMinutes, setCfgHoldMinutes] = useState('15');
  const [cfgControllerName, setCfgControllerName] = useState('MYBARBER');
  const [cfgTaxId, setCfgTaxId] = useState('');
  const [cfgLegalAddress, setCfgLegalAddress] = useState('España');
  const [cfgDpoEmail, setCfgDpoEmail] = useState(`privacidad@${SERVER_DOMAIN}`);
  const [cfgRetentionMonths, setCfgRetentionMonths] = useState('36');
  const [cfgPrivacyVersion, setCfgPrivacyVersion] = useState('2026-12-v1');
  const [cfgGoogleVerification, setCfgGoogleVerification] = useState('');
  const [backupDownloading, setBackupDownloading] = useState(false);
  const [backupJsonDownloading, setBackupJsonDownloading] = useState(false);
  const [backupRestoring, setBackupRestoring] = useState(false);
  const [restoreFile, setRestoreFile] = useState<File | null>(null);
  const [restoreConfirmed, setRestoreConfirmed] = useState(false);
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

  const loadWorkspaceData = async () => {
    setErrorMsg('');
    try {
      const bRes = await apiFetch<{ bookings: BookingRow[] }>('/bookings');
      setBookings(bRes.bookings);

      if (user.role === 'client') {
        const cRes = await apiFetch<ClientDashboardData>('/client/dashboard');
        setClientData(cRes);
      } else if (user.role === 'barber' || user.role === 'independent_pro') {
        const pRes = await apiFetch<ProOverviewData>('/pro/overview');
        setProData(pRes);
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
          const port = saRes.platformSettings.public_https_port || '443';
          setCfgDomain(dom);
          setCfgHttpsPort(port);
          setCfgAppUrl(saRes.platformSettings.app_url || `https://${dom}${port === '443' ? '' : `:${port}`}`);
          setCfgAdminDomain(saRes.platformSettings.admin_domain || `admin.${dom}`);
          setCfgAdminEmail(saRes.platformSettings.admin_email || '');
          setCfgTimezone(saRes.platformSettings.default_timezone || 'Europe/Madrid');
          setCfgCurrency(saRes.platformSettings.default_currency || 'EUR');
          setCfgStorageDriver(saRes.platformSettings.storage_driver || 'local');
          setCfgHoldMinutes(saRes.platformSettings.reservation_hold_minutes || '15');
          setCfgControllerName(saRes.platformSettings.legal_controller_name || 'MYBARBER');
          setCfgTaxId(saRes.platformSettings.legal_tax_id || '');
          setCfgLegalAddress(saRes.platformSettings.legal_address || 'España');
          setCfgDpoEmail(saRes.platformSettings.legal_dpo_email || `privacidad@${dom}`);
          setCfgRetentionMonths(saRes.platformSettings.legal_retention_months || '36');
          setCfgPrivacyVersion(saRes.platformSettings.privacy_policy_version || '2026-12-v1');
          setCfgGoogleVerification(saRes.platformSettings.google_site_verification || '');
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

  const handleRemoteOnboarding = async (e: FormEvent) => {
    e.preventDefault();
    if (obPhone.replace(/\D/g, '').length < 6) {
      setErrorMsg('Introduce un teléfono de contacto válido.');
      return;
    }
    if (obMethods.length === 0) {
      setErrorMsg('Selecciona al menos un método de pago aceptado.');
      return;
    }
    setObSubmitting(true);
    try {
      const res = await apiFetch<{ emailSent?: boolean }>('/superadmin/onboarding', {
        method: 'POST',
        body: JSON.stringify({
          role: obRole,
          fullName: obFullName.trim(),
          email: obEmail.trim(),
          password: obPassword,
          phone: obPhone.trim(),
          city: obCity.trim(),
          shopName: obRole === 'barbershop_admin' ? obShopName.trim() : undefined,
          addressLine: obRole === 'barbershop_admin' ? obAddressLine.trim() : undefined,
          postalCode: obRole === 'barbershop_admin' ? obPostalCode.trim() : undefined,
          acceptedPaymentMethods: obMethods,
        }),
      });
      setObFullName('');
      setObEmail('');
      setObPassword('');
      setObPhone('');
      setObShopName('');
      setObAddressLine('');
      notifyOk(
        res.emailSent
          ? 'Alta remota completada y correo de acceso enviado.'
          : 'Alta remota completada y activada en el catálogo.'
      );
      await loadWorkspaceData();
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setObSubmitting(false);
    }
  };

  const handleApprovalAction = async (userId: string, action: 'approve' | 'reject') => {
    if (!userId) {
      setErrorMsg('No se pudo identificar la solicitud seleccionada.');
      return;
    }
    setErrorMsg('');
    setStatusMsg('');
    setApprovalBusyId(userId);
    try {
      const res = await apiFetch<{ ok: boolean; emailSent?: boolean }>(
        `/superadmin/approvals/${encodeURIComponent(userId)}/${action}`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      notifyOk(
        action === 'approve'
          ? `Acceso aprobado y publicado${res.emailSent ? ' (aviso enviado por correo)' : ''}.`
          : `Solicitud rechazada${res.emailSent ? ' (aviso enviado por correo)' : ''}.`
      );
      await loadWorkspaceData();
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setApprovalBusyId(null);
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
          { id: 'privacy_gdpr', label: t('dash.menu.privacy_gdpr'), icon: Scale },
        ]
      : user.role === 'barbershop_admin'
      ? [
          { id: 'shop_overview', label: t('dash.menu.shop_overview'), icon: Calendar },
          { id: 'shop_team', label: t('dash.menu.shop_team'), icon: Users },
          { id: 'shop_infra', label: t('dash.menu.shop_infra'), icon: Store },
          { id: 'shop_catalog', label: t('dash.menu.shop_catalog'), icon: Scissors },
          { id: 'shop_clients', label: t('dash.menu.shop_clients'), icon: Heart },
          { id: 'shop_billing', label: t('dash.menu.shop_billing'), icon: CreditCard },
          { id: 'messages', label: t('dash.menu.messages'), icon: MessageSquare },
          { id: 'security_mfa', label: t('dash.menu.security_mfa'), icon: ShieldCheck },
          { id: 'privacy_gdpr', label: t('dash.menu.privacy_gdpr'), icon: Scale },
        ]
      : user.role === 'barber' || user.role === 'independent_pro'
      ? [
          { id: 'pro_agenda', label: t('dash.menu.pro_agenda'), icon: Calendar },
          { id: 'pro_schedule', label: t('dash.menu.pro_schedule'), icon: Clock },
          { id: 'pro_services', label: t('dash.menu.pro_services'), icon: MapPin },
          { id: 'pro_portfolio', label: t('dash.menu.pro_portfolio'), icon: ImageIcon },
          { id: 'pro_reviews', label: t('dash.menu.pro_reviews'), icon: Star },
          { id: 'messages', label: t('dash.menu.messages'), icon: MessageSquare },
          { id: 'security_mfa', label: t('dash.menu.security_mfa'), icon: ShieldCheck },
          { id: 'privacy_gdpr', label: t('dash.menu.privacy_gdpr'), icon: Scale },
        ]
      : [
          { id: 'client_bookings', label: t('dash.menu.client_bookings'), icon: Calendar },
          { id: 'client_favorites', label: t('dash.menu.client_favorites'), icon: Heart },
          { id: 'client_payments', label: t('dash.menu.client_payments'), icon: CreditCard },
          { id: 'client_loyalty', label: t('dash.menu.client_loyalty'), icon: Star },
          { id: 'messages', label: t('dash.menu.messages'), icon: MessageSquare },
          { id: 'security_mfa', label: t('dash.menu.security_mfa'), icon: ShieldCheck },
          { id: 'privacy_gdpr', label: t('dash.menu.privacy_gdpr'), icon: Scale },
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
                {cfgDomain || SERVER_DOMAIN}{cfgHttpsPort && cfgHttpsPort !== '443' ? `:${cfgHttpsPort}` : ' (443)'}
              </span>
            )}
          </div>

          {statusMsg && <div className="p-3 bg-emerald-50 border border-emerald-200 text-[#15803D] text-xs font-medium rounded-lg">{statusMsg}</div>}
          {errorMsg && <div className="p-3 bg-red-50 border border-red-200 text-[#DC2626] text-xs font-medium rounded-lg">{errorMsg}</div>}

          {section !== 'privacy_gdpr' &&
            user.currentPrivacyVersion &&
            (!user.gdprConsentAt || user.privacyPolicyVersion !== user.currentPrivacyVersion) && (
              <div className="p-3.5 bg-[#FAF7F2] border border-[#E8DFD1] rounded-xl flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <p className="font-semibold text-[#121316]">
                    {t('gdpr.reconsentTitle', { version: user.currentPrivacyVersion })}
                  </p>
                  <p className="text-[#525866]">{t('gdpr.reconsentDesc')}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setSection('privacy_gdpr')}
                  className="px-3 py-1.5 bg-[#121316] text-white font-medium rounded-lg hover:bg-[#272A30] cursor-pointer shrink-0"
                >
                  {t('dash.menu.privacy_gdpr')}
                </button>
              </div>
            )}

          {/* CLIENT SECTIONS */}
          {section.startsWith('client_') && (
            <ClientWorkspacePanels
              section={section}
              user={user}
              bookings={bookings}
              clientData={clientData}
              onUserUpdate={onUserUpdate}
              onReload={loadWorkspaceData}
              onExitToPublic={onExitToPublic}
              onNavigate={onNavigate}
              onBook={onBook}
              onStartChat={onStartChat}
              updateBookingStatus={updateBookingStatus}
              notifyOk={notifyOk}
              setErrorMsg={setErrorMsg}
            />
          )}

          {/* PROFESSIONAL / BARBER SECTIONS */}
          {section.startsWith('pro_') && proData && (
            <ProWorkspacePanels
              section={section}
              bookings={bookings}
              proData={proData}
              onReload={loadWorkspaceData}
              onStartChat={onStartChat}
              updateBookingStatus={updateBookingStatus}
              notifyOk={notifyOk}
              setErrorMsg={setErrorMsg}
            />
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

          {/* PRIVACY & GDPR FOR ALL ROLES */}
          {section === 'privacy_gdpr' && (
            <PrivacyGdprPanel
              user={user}
              onUserUpdate={onUserUpdate}
              onAccountDeleted={onExitToPublic}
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
                  <p className="text-xs text-[#525866]">Volumen registrado</p>
                  <p className="font-mono-num text-2xl font-bold text-[#121316] mt-1">{formatEur(superData.finance.total_volume_cents)}</p>
                </div>
                <div className="p-4 bg-white border border-[#E6E5E1] rounded-xl">
                  <p className="text-xs text-[#525866]">Solicitudes pendientes</p>
                  <p className="font-mono-num text-2xl font-bold text-[#9A6B2F] mt-1">{superData.pendingApprovals?.length || 0}</p>
                </div>
                <div className="p-4 bg-white border border-[#E6E5E1] rounded-xl">
                  <p className="text-xs text-[#525866]">Ingresos comisiones</p>
                  <p className="font-mono-num text-2xl font-bold text-[#15803D] mt-1">{formatEur(superData.finance.commission_revenue_cents)}</p>
                </div>
                <div className="p-4 bg-white border border-[#E6E5E1] rounded-xl">
                  <p className="text-xs text-[#525866]">Reservas (Total / Dom.)</p>
                  <p className="font-mono-num text-2xl font-bold text-[#121316] mt-1">
                    {superData.bookingKpis.total} / {superData.bookingKpis.home_services}
                  </p>
                </div>
              </div>
              <div className="p-5 bg-white border border-[#E6E5E1] rounded-xl flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-display font-semibold text-[#121316]">
                    Control Comercial: Pagos, Comisiones y Bonificaciones
                  </p>
                  <p className="text-xs text-[#525866] mt-0.5">
                    {superData.commissions?.length || 0} reglas de comisión ·{' '}
                    {(superData.bonuses || []).filter((b) => b.is_active === 1).length} bonos activos en barberías.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      { tab: 'payments', label: 'Pagos y Balances' },
                      { tab: 'commissions', label: 'Comisiones' },
                      { tab: 'bonuses', label: 'Bonificaciones a Barberías' },
                    ] as const
                  ).map((btn) => (
                    <button
                      key={btn.tab}
                      type="button"
                      onClick={() => {
                        setSuperFinanceTab(btn.tab);
                        setSuperFinanceKey((k) => k + 1);
                        setSection('super_payments');
                      }}
                      className="px-3.5 py-2 bg-[#121316] text-white text-xs font-medium rounded-lg hover:bg-[#2A2C32] cursor-pointer"
                    >
                      {btn.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {section === 'super_payments' && superData && (
            <SuperFinanceCenter
              key={`${superFinanceTab}-${superFinanceKey}`}
              initialTab={superFinanceTab}
              finance={superData.finance}
              payments={superData.payments || []}
              commissions={superData.commissions || []}
              bonuses={superData.bonuses || []}
              shopBalances={superData.shopBalances || []}
              barbershops={superData.barbershops}
              onReload={loadWorkspaceData}
              notifyOk={notifyOk}
              setErrorMsg={setErrorMsg}
            />
          )}

          {section === 'super_tenants' && superData && (
            <div className="space-y-6">
              {/* 1. Solicitudes pendientes de aprobación */}
              <div className="bg-white border border-[#E6E5E1] rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-[#E6E5E1] flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display font-semibold text-[#121316]">
                      Solicitudes Pendientes de Aprobación ({superData.pendingApprovals?.length || 0})
                    </h2>
                    <p className="text-xs text-[#525866]">
                      Las barberías y barberos a domicilio registrados quedan en espera hasta que verifiques su teléfono y apruebes su acceso.
                    </p>
                  </div>
                </div>
                {!superData.pendingApprovals || superData.pendingApprovals.length === 0 ? (
                  <p className="p-5 text-xs text-[#525866]">No hay solicitudes pendientes de revisión.</p>
                ) : (
                  <div className="divide-y divide-[#F0EFEA]">
                    {superData.pendingApprovals.map((pa) => (
                      <div key={pa.user_id} className="p-4 flex flex-wrap items-center justify-between gap-4 text-xs">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="px-2 py-0.5 bg-[#FAF7F2] border border-[#E8DFD1] text-[#9A6B2F] rounded font-semibold">
                              {pa.role === 'barbershop_admin' ? 'Barbería' : 'Peluquero a domicilio'}
                            </span>
                            <span className="font-semibold text-sm text-[#121316]">
                              {pa.shop_name || pa.full_name}
                            </span>
                            {pa.shop_name && <span className="text-[#525866]">· Titular: {pa.full_name}</span>}
                          </div>
                          <div className="flex flex-wrap items-center gap-4 text-[#525866]">
                            <span className="inline-flex items-center gap-1 font-mono-num font-semibold text-[#121316]">
                              <Phone className="w-3.5 h-3.5 text-[#9A6B2F]" />
                              {pa.phone || 'Sin teléfono'}
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <Mail className="w-3.5 h-3.5" /> {pa.email}
                            </span>
                            <span>
                              {pa.shop_city || pa.pro_city || pa.default_city || 'España'}
                              {pa.shop_address ? ` · ${pa.shop_address}` : ''}
                            </span>
                            <span className="font-mono-num">
                              {new Date(pa.created_at).toLocaleDateString(intlLocale)}
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={approvalBusyId === pa.user_id}
                            onClick={() => handleApprovalAction(pa.user_id, 'approve')}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#15803D] text-white font-medium rounded-lg hover:bg-[#166534] disabled:opacity-50 cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" /> Aprobar acceso
                          </button>
                          <button
                            type="button"
                            disabled={approvalBusyId === pa.user_id}
                            onClick={() => handleApprovalAction(pa.user_id, 'reject')}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-red-200 text-[#DC2626] font-medium rounded-lg hover:bg-red-50 disabled:opacity-50 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" /> Rechazar
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* 2. Alta remota directa por el administrador */}
              <form onSubmit={handleRemoteOnboarding} className="bg-white border border-[#E6E5E1] rounded-xl p-5 space-y-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display font-semibold text-sm text-[#121316] flex items-center gap-2">
                      <UserPlus className="w-4 h-4 text-[#9A6B2F]" /> Dar de alta Barbería o Peluquero a distancia
                    </h2>
                    <p className="text-[#525866] mt-0.5">
                      Crea y activa directamente negocios o peluqueros a domicilio con su teléfono de contacto y métodos de pago permitidos.
                    </p>
                  </div>
                  <div className="flex p-1 bg-[#F3F2EF] rounded-lg">
                    <button
                      type="button"
                      onClick={() => setObRole('barbershop_admin')}
                      className={`px-3 py-1.5 font-medium rounded-md cursor-pointer ${
                        obRole === 'barbershop_admin' ? 'bg-white text-[#121316] shadow-xs' : 'text-[#525866]'
                      }`}
                    >
                      Barbería con local
                    </button>
                    <button
                      type="button"
                      onClick={() => setObRole('independent_pro')}
                      className={`px-3 py-1.5 font-medium rounded-md cursor-pointer ${
                        obRole === 'independent_pro' ? 'bg-white text-[#121316] shadow-xs' : 'text-[#525866]'
                      }`}
                    >
                      Peluquero a domicilio
                    </button>
                  </div>
                </div>

                <div className="grid sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[#525866] mb-1">Nombre completo del titular *</label>
                    <input
                      type="text"
                      required
                      value={obFullName}
                      onChange={(e) => setObFullName(e.target.value)}
                      placeholder="Ej. Carlos Martín"
                      className="w-full px-3 py-2 border border-[#D8D7D2] rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-[#525866] mb-1">Correo electrónico *</label>
                    <input
                      type="email"
                      required
                      value={obEmail}
                      onChange={(e) => setObEmail(e.target.value)}
                      placeholder="negocio@ejemplo.com"
                      className="w-full px-3 py-2 border border-[#D8D7D2] rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-[#525866] mb-1">Contraseña inicial *</label>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={obPassword}
                      onChange={(e) => setObPassword(e.target.value)}
                      placeholder="Mínimo 6 caracteres"
                      className="w-full px-3 py-2 border border-[#D8D7D2] rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-[#525866] mb-1">Teléfono de contacto *</label>
                    <input
                      type="tel"
                      required
                      value={obPhone}
                      onChange={(e) => setObPhone(e.target.value)}
                      placeholder="+34 600 000 000"
                      className="w-full px-3 py-2 border border-[#D8D7D2] rounded-lg font-mono-num"
                    />
                  </div>
                  <div>
                    <label className="block text-[#525866] mb-1">Ciudad *</label>
                    <input
                      type="text"
                      required
                      value={obCity}
                      onChange={(e) => setObCity(e.target.value)}
                      placeholder="Madrid"
                      className="w-full px-3 py-2 border border-[#D8D7D2] rounded-lg"
                    />
                  </div>
                  {obRole === 'barbershop_admin' && (
                    <div>
                      <label className="block text-[#525866] mb-1">Nombre de la barbería *</label>
                      <input
                        type="text"
                        required
                        value={obShopName}
                        onChange={(e) => setObShopName(e.target.value)}
                        placeholder="Barber Club Central"
                        className="w-full px-3 py-2 border border-[#D8D7D2] rounded-lg"
                      />
                    </div>
                  )}
                </div>

                {obRole === 'barbershop_admin' && (
                  <div className="grid sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block text-[#525866] mb-1">Dirección del establecimiento *</label>
                      <input
                        type="text"
                        required
                        value={obAddressLine}
                        onChange={(e) => setObAddressLine(e.target.value)}
                        placeholder="Calle Gran Vía, 45"
                        className="w-full px-3 py-2 border border-[#D8D7D2] rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-[#525866] mb-1">Código postal</label>
                      <input
                        type="text"
                        value={obPostalCode}
                        onChange={(e) => setObPostalCode(e.target.value)}
                        className="w-full px-3 py-2 border border-[#D8D7D2] rounded-lg font-mono-num"
                      />
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#F0EFEA]">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="font-medium text-[#121316]">Métodos de pago en local:</span>
                    {(
                      [
                        { code: 'cash', label: 'Efectivo' },
                        { code: 'card', label: 'Tarjeta' },
                        { code: 'bizum', label: 'Bizum' },
                      ] as const
                    ).map((m) => {
                      const checked = obMethods.includes(m.code);
                      return (
                        <label key={m.code} className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setObMethods((prev) => Array.from(new Set([...prev, m.code])));
                              } else {
                                setObMethods((prev) => (prev.length > 1 ? prev.filter((x) => x !== m.code) : prev));
                              }
                            }}
                          />
                          <span>{m.label}</span>
                        </label>
                      );
                    })}
                  </div>
                  <button
                    type="submit"
                    disabled={obSubmitting}
                    className="px-4 py-2 bg-[#121316] text-white font-medium rounded-lg hover:bg-[#272A30] disabled:opacity-50 cursor-pointer"
                  >
                    {obSubmitting ? 'Creando...' : 'Dar de alta y activar'}
                  </button>
                </div>
              </form>

              <AdminInvitationsCard
                invitations={superData.invitations || []}
                intlLocale={intlLocale}
                onReload={loadWorkspaceData}
                notifyOk={notifyOk}
                setErrorMsg={setErrorMsg}
              />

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
                              Estado:{' '}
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
              <div className="bg-white border border-[#E6E5E1] rounded-xl p-5 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display font-semibold text-[#121316]">Reglas de Comisiones y Bonos</h2>
                  <p className="text-xs text-[#525866]">
                    Edita los porcentajes globales, reglas personalizadas por barbería o bonificaciones desde el módulo comercial.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSuperFinanceTab('commissions');
                    setSuperFinanceKey((k) => k + 1);
                    setSection('super_payments');
                  }}
                  className="px-3.5 py-2 bg-[#121316] text-white text-xs font-medium rounded-lg cursor-pointer"
                >
                  Gestionar Comisiones ({superData.commissions.length})
                </button>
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
            const activePort = (cfgHttpsPort || '443').trim();
            const baseOrigin = `https://${activeHost}${activePort === '443' ? '' : `:${activePort}`}`;
            const ubuntuInstallCmd = `sudo ./install.sh --domain ${activeHost} --https-port ${activePort} --email ${cfgAdminEmail.trim() || `admin@${activeHost}`}`;
            const ubuntuStatusCmd = 'sudo /opt/mybarber/deploy/status.sh';
            const apkBuildCmd = `SERVER_DOMAIN=${activeHost} HTTPS_PORT=${activePort} ./mobile/flutter_app/build_apk.sh`;
            const apkInstallCmd = 'adb install -r mobile/flutter_app/build/app/outputs/flutter-apk/app-release.apk';

            return (
            <div className="space-y-6">
              {/* 1. Red LAN/WAN, Puerto HTTPS 443 */}
              <div className="p-5 bg-white border border-[#E6E5E1] rounded-xl space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="font-display font-semibold text-[#121316] flex items-center gap-2">
                      <Server className="w-4 h-4 text-[#9A6B2F]" />
                      Centro Unificado de Servidor, Red LAN/WAN ({activePort}) y Endpoints
                    </h2>
                    <p className="text-xs text-[#525866] mt-0.5">
                      Todo lo necesario para configurar el dominio, red local/externa HTTPS, despliegue Ubuntu, APK móvil, SMTP y API REST en un solo apartado.
                    </p>
                  </div>
                  <span className="px-2.5 py-1 bg-[#FAF7F2] border border-[#E8DFD1] text-[#9A6B2F] text-[11px] font-mono-num font-semibold rounded-md">
                    Nginx HTTPS WAN/LAN :{activePort} → Node :3000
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
                  <span className="font-semibold text-[#121316]">Puerto WAN y LAN ({activePort}):</span>{' '}
                  el servidor Nginx escucha HTTPS en el puerto <span className="font-mono-num font-semibold text-[#121316]">{activePort}</span> tanto en LAN como para el reenvío WAN del router hacia <span className="font-mono-num">127.0.0.1:3000</span>.
                </div>
              </div>

              {/* 2. Variables de Plataforma, Puerto HTTPS WAN/LAN y Dominio */}
              <div className="p-5 bg-white border border-[#E6E5E1] rounded-xl space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display font-semibold text-[#121316]">Variables de Plataforma, Dominio y Puerto WAN/LAN</h2>
                    <p className="text-xs text-[#525866]">
                      Configura host, puerto HTTPS WAN/LAN ({activePort}), zona horaria, almacenamiento y tiempos de bloqueo directamente desde el panel.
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
                    <input type="text" value={cfgDomain} onChange={(e) => setCfgDomain(e.target.value)} placeholder="mybarber.es" className="w-full px-3 py-2 text-sm border border-[#D8D7D2] rounded-lg" />
                  </div>
                  <div>
                    <label className="block text-xs text-[#525866] mb-1">Puerto HTTPS WAN/LAN (PUBLIC_HTTPS_PORT)</label>
                    <input type="number" min={1} max={65535} value={cfgHttpsPort} onChange={(e) => setCfgHttpsPort(e.target.value)} placeholder="443" className="w-full px-3 py-2 text-sm font-mono-num border border-[#D8D7D2] rounded-lg" />
                  </div>
                  <div>
                    <label className="block text-xs text-[#525866] mb-1">URL pública (APP_URL)</label>
                    <input type="url" value={cfgAppUrl} onChange={(e) => setCfgAppUrl(e.target.value)} placeholder="https://mybarber.es" className="w-full px-3 py-2 text-sm border border-[#D8D7D2] rounded-lg" />
                  </div>
                  <div>
                    <label className="block text-xs text-[#525866] mb-1">Dominio admin (ADMIN_DOMAIN)</label>
                    <input type="text" value={cfgAdminDomain} onChange={(e) => setCfgAdminDomain(e.target.value)} placeholder="admin.mybarber.es" className="w-full px-3 py-2 text-sm border border-[#D8D7D2] rounded-lg" />
                  </div>
                  <div>
                    <label className="block text-xs text-[#525866] mb-1">Email administrador (ADMIN_EMAIL)</label>
                    <input type="email" value={cfgAdminEmail} onChange={(e) => setCfgAdminEmail(e.target.value)} placeholder="admin@mybarber.es" className="w-full px-3 py-2 text-sm border border-[#D8D7D2] rounded-lg" />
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

                <div className="pt-3 border-t border-[#F0EFEA] space-y-3">
                  <div>
                    <p className="text-xs font-semibold text-[#121316]">Titularidad Legal y RGPD (Aviso Legal · Art. 13)</p>
                    <p className="text-[11px] text-[#525866]">
                      Estos datos se muestran automáticamente en la Política de Privacidad y Aviso Legal de {cfgDomain || SERVER_DOMAIN}.
                    </p>
                  </div>
                  <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs text-[#525866] mb-1">Razón social / Responsable</label>
                      <input type="text" value={cfgControllerName} onChange={(e) => setCfgControllerName(e.target.value)} placeholder="MYBARBER S.L." className="w-full px-3 py-2 text-sm border border-[#D8D7D2] rounded-lg" />
                    </div>
                    <div>
                      <label className="block text-xs text-[#525866] mb-1">NIF / CIF</label>
                      <input type="text" value={cfgTaxId} onChange={(e) => setCfgTaxId(e.target.value)} placeholder="B12345678" className="w-full px-3 py-2 text-sm font-mono-num border border-[#D8D7D2] rounded-lg" />
                    </div>
                    <div>
                      <label className="block text-xs text-[#525866] mb-1">Domicilio social</label>
                      <input type="text" value={cfgLegalAddress} onChange={(e) => setCfgLegalAddress(e.target.value)} placeholder="Calle Ejemplo 10, Madrid" className="w-full px-3 py-2 text-sm border border-[#D8D7D2] rounded-lg" />
                    </div>
                    <div>
                      <label className="block text-xs text-[#525866] mb-1">Email DPO / Privacidad</label>
                      <input type="email" value={cfgDpoEmail} onChange={(e) => setCfgDpoEmail(e.target.value)} placeholder="privacidad@mybarber.es" className="w-full px-3 py-2 text-sm border border-[#D8D7D2] rounded-lg" />
                    </div>
                    <div>
                      <label className="block text-xs text-[#525866] mb-1">Conservación datos (meses)</label>
                      <input type="number" min={6} max={120} value={cfgRetentionMonths} onChange={(e) => setCfgRetentionMonths(e.target.value)} className="w-full px-3 py-2 text-sm font-mono-num border border-[#D8D7D2] rounded-lg" />
                    </div>
                    <div>
                      <label className="block text-xs text-[#525866] mb-1">Versión Política Privacidad</label>
                      <input type="text" value={cfgPrivacyVersion} onChange={(e) => setCfgPrivacyVersion(e.target.value)} placeholder="2026-12-v1" className="w-full px-3 py-2 text-sm font-mono-num border border-[#D8D7D2] rounded-lg" />
                    </div>
                    <div>
                      <label className="block text-xs text-[#525866] mb-1">Google Search Console (token meta)</label>
                      <input
                        type="text"
                        value={cfgGoogleVerification}
                        onChange={(e) => setCfgGoogleVerification(e.target.value)}
                        placeholder="Código verification de Google"
                        className="w-full px-3 py-2 text-sm font-mono-num border border-[#D8D7D2] rounded-lg"
                      />
                    </div>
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
                            publicHttpsPort: Number(cfgHttpsPort) || 443,
                            appUrl: cfgAppUrl,
                            adminDomain: cfgAdminDomain,
                            adminEmail: cfgAdminEmail,
                            defaultTimezone: cfgTimezone,
                            defaultCurrency: cfgCurrency,
                            storageDriver: cfgStorageDriver,
                            reservationHoldMinutes: Number(cfgHoldMinutes),
                            legalControllerName: cfgControllerName,
                            legalTaxId: cfgTaxId,
                            legalAddress: cfgLegalAddress,
                            legalDpoEmail: cfgDpoEmail,
                            legalRetentionMonths: Number(cfgRetentionMonths) || 36,
                            privacyPolicyVersion: cfgPrivacyVersion,
                            googleSiteVerification: cfgGoogleVerification,
                          }),
                        });
                        notifyOk('Variables de plataforma, SEO, titularidad legal y RGPD guardados.');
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

              {/* 2B. Posicionamiento SEO en Google & Sitemap */}
              <div className="p-5 bg-white border border-[#E6E5E1] rounded-xl space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="font-display font-semibold text-[#121316] flex items-center gap-2">
                      <Search className="w-4 h-4 text-[#9A6B2F]" /> Posicionamiento SEO en Google &amp; Redes Sociales
                    </h2>
                    <p className="text-xs text-[#525866] mt-0.5">
                      URLs amigables, etiquetas OpenGraph, Schema.org JSON-LD por barbería/profesional y sitemap XML dinámico listos para indexar.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href="/sitemap.xml"
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-[#D8D7D2] rounded-lg hover:border-[#121316] text-[#121316]"
                    >
                      <ExternalLink className="w-3.5 h-3.5" /> Abrir sitemap.xml
                    </a>
                    <a
                      href="/robots.txt"
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-[#D8D7D2] rounded-lg hover:border-[#121316] text-[#121316]"
                    >
                      <ExternalLink className="w-3.5 h-3.5" /> Ver robots.txt
                    </a>
                  </div>
                </div>

                <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                  <div className="p-3 bg-[#F8F8F7] border border-[#E6E5E1] rounded-lg">
                    <p className="text-[#525866]">URLs en Sitemap XML</p>
                    <p className="font-mono-num text-lg font-bold text-[#121316] mt-0.5">
                      {superData.backupInventory?.seoUrlsCount ?? 4} rutas
                    </p>
                  </div>
                  <div className="p-3 bg-[#F8F8F7] border border-[#E6E5E1] rounded-lg">
                    <p className="text-[#525866]">Datos Estructurados</p>
                    <p className="font-semibold text-[#15803D] mt-0.5">Schema.org + Rating</p>
                  </div>
                  <div className="p-3 bg-[#F8F8F7] border border-[#E6E5E1] rounded-lg">
                    <p className="text-[#525866]">Metas en Servidor (SSR)</p>
                    <p className="font-semibold text-[#15803D] mt-0.5">Inyección HTML por ruta</p>
                  </div>
                  <div className="p-3 bg-[#F8F8F7] border border-[#E6E5E1] rounded-lg">
                    <p className="text-[#525866]">Search Console</p>
                    <p className={`font-semibold mt-0.5 ${cfgGoogleVerification.trim() ? 'text-[#15803D]' : 'text-[#9A6B2F]'}`}>
                      {cfgGoogleVerification.trim() ? 'Token configurado' : 'Pendiente (opcional)'}
                    </p>
                  </div>
                </div>

                <div className="p-3.5 bg-[#FAF7F2] border border-[#E8DFD1] rounded-lg flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-[#525866]">
                    Envía <span className="font-mono-num font-semibold text-[#121316]">{baseOrigin}/sitemap.xml</span> en Google Search Console para acelerar el rastreo de tus barberías (<span className="font-mono-num">/barberia/slug</span>) y peluqueros (<span className="font-mono-num">/profesional/slug</span>).
                  </span>
                  <button
                    type="button"
                    onClick={() => copyCommand('sitemap_url', `${baseOrigin}/sitemap.xml`)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-[#D8D7D2] rounded-md font-medium text-[#121316] cursor-pointer shrink-0"
                  >
                    {copiedCmdKey === 'sitemap_url' ? <Check className="w-3 h-3 text-[#15803D]" /> : <Copy className="w-3 h-3" />}
                    {copiedCmdKey === 'sitemap_url' ? 'Copiado' : 'Copiar Sitemap'}
                  </button>
                </div>
              </div>

              {/* 2C. Backups Descargables Completos y Migración de Servidor */}
              <div className="p-5 bg-white border border-[#E6E5E1] rounded-xl space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="font-display font-semibold text-[#121316] flex items-center gap-2">
                      <Archive className="w-4 h-4 text-[#9A6B2F]" /> Backups Completos y Migración de Servidor (SRV → SRV)
                    </h2>
                    <p className="text-xs text-[#525866] mt-0.5">
                      Descarga en un solo archivo <span className="font-mono-num">.tar.gz</span> la base de datos completa (snapshot consistente SQLite + JSON) junto con todas las fotos/vídeos de <span className="font-mono-num">/uploads</span>, o restaura en otro servidor.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={backupDownloading}
                      onClick={async () => {
                        setBackupDownloading(true);
                        try {
                          const file = await apiDownloadBlob('/superadmin/backup/download', 'mybarber-backup.tar.gz');
                          notifyOk(`Backup completo descargado: ${file}`);
                        } catch (err) {
                          setErrorMsg((err as Error).message);
                        } finally {
                          setBackupDownloading(false);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#121316] text-white text-xs font-medium rounded-lg hover:bg-[#272A30] disabled:opacity-60 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      {backupDownloading ? 'Empaquetando...' : 'Descargar Backup Completo (.tar.gz)'}
                    </button>
                    <button
                      type="button"
                      disabled={backupJsonDownloading}
                      onClick={async () => {
                        setBackupJsonDownloading(true);
                        try {
                          const file = await apiDownloadBlob('/superadmin/backup/json', 'mybarber-data.json');
                          notifyOk(`Exportación JSON descargada: ${file}`);
                        } catch (err) {
                          setErrorMsg((err as Error).message);
                        } finally {
                          setBackupJsonDownloading(false);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-[#D8D7D2] text-[#121316] text-xs font-medium rounded-lg hover:border-[#121316] disabled:opacity-60 cursor-pointer"
                    >
                      <Database className="w-3.5 h-3.5 text-[#9A6B2F]" />
                      {backupJsonDownloading ? 'Exportando...' : 'Descargar solo JSON'}
                    </button>
                  </div>
                </div>

                {superData.backupInventory && (
                  <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                    <div className="p-3 bg-[#F8F8F7] border border-[#E6E5E1] rounded-lg">
                      <p className="text-[#525866]">Base de datos (mybarber.db)</p>
                      <p className="font-mono-num text-base font-bold text-[#121316] mt-0.5">
                        {(superData.backupInventory.dbBytes / (1024 * 1024)).toFixed(2)} MB
                      </p>
                    </div>
                    <div className="p-3 bg-[#F8F8F7] border border-[#E6E5E1] rounded-lg">
                      <p className="text-[#525866]">Archivos en /uploads</p>
                      <p className="font-mono-num text-base font-bold text-[#121316] mt-0.5">
                        {superData.backupInventory.uploadsCount} ({(superData.backupInventory.uploadsBytes / (1024 * 1024)).toFixed(2)} MB)
                      </p>
                    </div>
                    <div className="p-3 bg-[#F8F8F7] border border-[#E6E5E1] rounded-lg">
                      <p className="text-[#525866]">Negocios y Profesionales</p>
                      <p className="font-mono-num text-base font-bold text-[#121316] mt-0.5">
                        {superData.backupInventory.counts.barbershops} / {superData.backupInventory.counts.professionals}
                      </p>
                    </div>
                    <div className="p-3 bg-[#F8F8F7] border border-[#E6E5E1] rounded-lg">
                      <p className="text-[#525866]">Usuarios y Citas</p>
                      <p className="font-mono-num text-base font-bold text-[#121316] mt-0.5">
                        {superData.backupInventory.counts.users} / {superData.backupInventory.counts.bookings}
                      </p>
                    </div>
                  </div>
                )}

                <div className="grid md:grid-cols-2 gap-4 pt-2 border-t border-[#F0EFEA]">
                  {/* Restaurar desde archivo .tar.gz */}
                  <div className="p-4 bg-[#F8F8F7] border border-[#E6E5E1] rounded-xl space-y-3 text-xs">
                    <div className="flex items-center gap-2 font-semibold text-[#121316]">
                      <Upload className="w-4 h-4 text-[#9A6B2F]" /> Restaurar Backup desde Archivo (.tar.gz)
                    </div>
                    <p className="text-[#525866] leading-relaxed">
                      Sube un archivo <span className="font-mono-num">.tar.gz</span> generado desde este panel. Antes de aplicar cambios se guarda automáticamente una copia preventiva en el servidor.
                    </p>
                    <input
                      type="file"
                      accept=".tar.gz,.tgz,application/gzip"
                      onChange={(e) => {
                        setRestoreFile(e.target.files?.[0] || null);
                        setRestoreConfirmed(false);
                      }}
                      className="block w-full text-xs text-[#525866] file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border file:border-[#D8D7D2] file:bg-white file:text-xs file:font-medium file:text-[#121316] cursor-pointer"
                    />
                    {restoreFile && (
                      <label className="flex items-start gap-2 text-[#121316] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={restoreConfirmed}
                          onChange={(e) => setRestoreConfirmed(e.target.checked)}
                          className="mt-0.5"
                        />
                        <span>Confirmo reemplazar la base de datos y los archivos actuales con <span className="font-mono-num font-semibold">{restoreFile.name}</span>.</span>
                      </label>
                    )}
                    <button
                      type="button"
                      disabled={!restoreFile || !restoreConfirmed || backupRestoring}
                      onClick={async () => {
                        if (!restoreFile) return;
                        setBackupRestoring(true);
                        try {
                          const fd = new FormData();
                          fd.append('backup', restoreFile);
                          const res = await apiFetch<{ message: string }>('/superadmin/backup/restore', {
                            method: 'POST',
                            body: fd,
                          });
                          setRestoreFile(null);
                          setRestoreConfirmed(false);
                          notifyOk(res.message);
                          await loadWorkspaceData();
                        } catch (err) {
                          setErrorMsg((err as Error).message);
                        } finally {
                          setBackupRestoring(false);
                        }
                      }}
                      className="px-3.5 py-2 bg-[#9A6B2F] text-white font-medium rounded-lg hover:bg-[#825924] disabled:opacity-50 cursor-pointer"
                    >
                      {backupRestoring ? 'Restaurando...' : 'Restaurar copia seleccionada'}
                    </button>
                  </div>

                  {/* Guía rápida de migración SRV1 -> SRV2 */}
                  <div className="p-4 bg-[#FAF7F2] border border-[#E8DFD1] rounded-xl space-y-2.5 text-xs">
                    <div className="flex items-center gap-2 font-semibold text-[#121316]">
                      <ArrowRightLeft className="w-4 h-4 text-[#9A6B2F]" /> Cómo migrar a otro servidor (SRV1 → SRV2)
                    </div>
                    <ol className="list-decimal list-inside space-y-1 text-[#525866]">
                      <li>En el servidor nuevo (SRV2), instala base + Nginx + puerto 443 con <span className="font-mono-num text-[#121316]">install.sh</span>.</li>
                      <li>En SRV1 ejecuta el script de migración o sube el <span className="font-mono-num text-[#121316]">.tar.gz</span> descargado aquí.</li>
                      <li>Copia también <span className="font-mono-num text-[#121316]">.env</span> y <span className="font-mono-num text-[#121316]">data/.session_secret</span> por SSH para mantener sesiones y claves SMTP/Stripe.</li>
                      <li>Restaura con <span className="font-mono-num text-[#121316]">deploy/restore.sh</span> y apunta el DNS A de <span className="font-mono-num text-[#121316]">{activeHost}</span> a la nueva IP.</li>
                    </ol>
                    <div className="space-y-1 pt-1">
                      <div className="flex items-center justify-between text-[11px] text-[#525866]">
                        <span>Comando de migración directa SRV1 → SRV2:</span>
                        <button
                          type="button"
                          onClick={() => copyCommand('migrate_srv', 'sudo /opt/mybarber/deploy/migrate-server.sh usuario@IP_NUEVO_SRV')}
                          className="inline-flex items-center gap-1 text-[#121316] font-medium cursor-pointer"
                        >
                          {copiedCmdKey === 'migrate_srv' ? <Check className="w-3 h-3 text-[#15803D]" /> : <Copy className="w-3 h-3" />}
                          {copiedCmdKey === 'migrate_srv' ? 'Copiado' : 'Copiar'}
                        </button>
                      </div>
                      <code className="block p-2 bg-white border border-[#E6E5E1] rounded-lg text-[11px] font-mono-num text-[#121316] break-all">
                        sudo /opt/mybarber/deploy/migrate-server.sh usuario@IP_NUEVO_SRV
                      </code>
                    </div>
                  </div>
                </div>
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
              <AdminInvitationsCard
                invitations={superData.invitations || []}
                intlLocale={intlLocale}
                onReload={loadWorkspaceData}
                notifyOk={notifyOk}
                setErrorMsg={setErrorMsg}
              />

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

              <div className="bg-white border border-[#E6E5E1] rounded-xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display font-semibold text-[#121316] flex items-center gap-2">
                      <Scale className="w-4 h-4 text-[#9A6B2F]" /> Cumplimiento RGPD / LOPDGDD y Consentimientos
                    </h2>
                    <p className="text-xs text-[#525866]">
                      Supervisión de consentimientos versionados, portabilidad, derecho al olvido y datos del responsable (ajustables en Servidor y SMTP).
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSection('super_smtp')}
                    className="px-3 py-1.5 text-xs font-medium border border-[#D8D7D2] rounded-lg hover:border-[#121316] cursor-pointer"
                  >
                    Editar datos legales / NIF
                  </button>
                </div>

                {superData.gdprStats && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                    <div className="p-3 bg-[#F8F8F7] border border-[#E6E5E1] rounded-lg">
                      <p className="text-[#525866]">Consentimiento registrado</p>
                      <p className="font-mono-num text-lg font-bold text-[#121316] mt-0.5">
                        {superData.gdprStats.consentedUsers} / {superData.gdprStats.totalUsers}
                      </p>
                    </div>
                    <div className="p-3 bg-[#F8F8F7] border border-[#E6E5E1] rounded-lg">
                      <p className="text-[#525866]">Versión vigente</p>
                      <p className="font-mono-num text-lg font-bold text-[#15803D] mt-0.5">
                        {superData.gdprStats.currentPolicyUsers}
                      </p>
                    </div>
                    <div className="p-3 bg-[#F8F8F7] border border-[#E6E5E1] rounded-lg">
                      <p className="text-[#525866]">Opt-in comunicaciones</p>
                      <p className="font-mono-num text-lg font-bold text-[#9A6B2F] mt-0.5">
                        {superData.gdprStats.marketingOptInUsers}
                      </p>
                    </div>
                    <div className="p-3 bg-[#F8F8F7] border border-[#E6E5E1] rounded-lg">
                      <p className="text-[#525866]">Supresiones (Art. 17)</p>
                      <p className="font-mono-num text-lg font-bold text-[#121316] mt-0.5">
                        {superData.gdprStats.erasureCount}
                      </p>
                    </div>
                  </div>
                )}

                <div className="grid sm:grid-cols-2 gap-2 text-xs text-[#525866] p-3 bg-[#FAF7F2] border border-[#E8DFD1] rounded-lg">
                  <span className="flex items-center gap-1.5 text-[#121316]"><Check className="w-3.5 h-3.5 text-[#15803D]" /> Aceptación obligatoria y trazabilidad de versión en registro</span>
                  <span className="flex items-center gap-1.5 text-[#121316]"><Check className="w-3.5 h-3.5 text-[#15803D]" /> Banner LSSI-CE y configuración granular de cookies</span>
                  <span className="flex items-center gap-1.5 text-[#121316]"><Check className="w-3.5 h-3.5 text-[#15803D]" /> Exportación JSON (Arts. 15 y 20) y borrado verificado (Art. 17)</span>
                  <span className="flex items-center gap-1.5 text-[#121316]"><Check className="w-3.5 h-3.5 text-[#15803D]" /> Cifrado AES-256-GCM en secretos y MFA opcional</span>
                </div>

                {superData.gdprConsentLogs && superData.gdprConsentLogs.length > 0 && (
                  <div className="divide-y divide-[#F0EFEA] max-h-56 overflow-y-auto text-xs">
                    {superData.gdprConsentLogs.map((gl) => (
                      <div key={gl.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                        <span>
                          <span className="font-medium text-[#121316]">{gl.subject_email || '—'}</span> ·{' '}
                          <span className="font-mono-num text-[#525866]">{gl.consent_type}</span> ·{' '}
                          <span className={gl.granted ? 'text-[#15803D] font-medium' : 'text-[#DC2626] font-medium'}>
                            {gl.granted ? 'Aceptado' : 'Retirado/Suprimido'}
                          </span>{' '}
                          <span className="font-mono-num text-[#525866]">({gl.policy_version})</span>
                        </span>
                        <span className="font-mono-num text-[#525866] shrink-0">
                          {new Date(gl.created_at).toLocaleString(intlLocale)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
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
