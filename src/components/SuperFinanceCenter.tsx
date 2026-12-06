import { FormEvent, useState } from 'react';
import { Award, CreditCard, Download, Layers, Percent, Plus, Trash2 } from 'lucide-react';
import {
  BarbershopBonus,
  CommissionRule,
  PaymentRecord,
  ShopBalanceRow,
  SubscriptionPlan,
} from '../types';
import { apiFetch, formatEur } from '../lib/api';
import { useI18n } from '../lib/i18n';

export type SuperFinanceTab = 'payments' | 'commissions' | 'plans' | 'bonuses';

interface SuperFinanceCenterProps {
  initialTab?: SuperFinanceTab;
  finance: {
    total_volume_cents: number;
    subscription_revenue_cents: number;
    commission_revenue_cents: number;
    refunded_cents: number;
  };
  payments: PaymentRecord[];
  commissions: CommissionRule[];
  plans: SubscriptionPlan[];
  bonuses: BarbershopBonus[];
  shopBalances: ShopBalanceRow[];
  barbershops: Array<{ id: string; name: string; slug: string; plan_code: string; subscription_status?: string; status: string; rating_avg: number }>;
  stripeConfigured: boolean;
  onReload: () => Promise<void> | void;
  notifyOk: (msg: string) => void;
  setErrorMsg: (msg: string) => void;
}

export function SuperFinanceCenter({
  initialTab = 'payments',
  finance,
  payments,
  commissions,
  plans,
  bonuses,
  shopBalances,
  barbershops,
  stripeConfigured,
  onReload,
  notifyOk,
  setErrorMsg,
}: SuperFinanceCenterProps) {
  const { intlLocale } = useI18n();
  const [tab, setTab] = useState<SuperFinanceTab>(initialTab);

  // Payments filter state
  const [paySearch, setPaySearch] = useState('');
  const [payStatusFilter, setPayStatusFilter] = useState('all');
  const [payTypeFilter, setPayTypeFilter] = useState('all');
  const [confirmRefundId, setConfirmRefundId] = useState<string | null>(null);

  // Commission editing & creation state
  const [editingCommId, setEditingCommId] = useState<string | null>(null);
  const [editCommLabel, setEditCommLabel] = useState('');
  const [editCommNew, setEditCommNew] = useState('10');
  const [editCommRec, setEditCommRec] = useState('4');
  const [editCommDirect, setEditCommDirect] = useState('0');
  const [newCommShopId, setNewCommShopId] = useState(barbershops[0]?.id || '');
  const [newCommLabel, setNewCommLabel] = useState('');
  const [newCommNewPct, setNewCommNewPct] = useState('8');
  const [newCommRecPct, setNewCommRecPct] = useState('3');

  // Plans editing & creation state
  const [editingPlanId, setEditingPlanId] = useState<string | null>(null);
  const [epName, setEpName] = useState('');
  const [epTagline, setEpTagline] = useState('');
  const [epPriceEur, setEpPriceEur] = useState('0');
  const [epVat, setEpVat] = useState('21');
  const [epBranches, setEpBranches] = useState('1');
  const [epPros, setEpPros] = useState('5');
  const [epQuota, setEpQuota] = useState('5120');

  const [newPlanCode, setNewPlanCode] = useState('');
  const [newPlanName, setNewPlanName] = useState('');
  const [newPlanTagline, setNewPlanTagline] = useState('');
  const [newPlanPriceEur, setNewPlanPriceEur] = useState('49');
  const [newPlanBranches, setNewPlanBranches] = useState('5');
  const [newPlanPros, setNewPlanPros] = useState('25');

  const [assignShopId, setAssignShopId] = useState(barbershops[0]?.id || '');
  const [assignPlanCode, setAssignPlanCode] = useState(plans[0]?.code || 'pro');
  const [assignSubStatus, setAssignSubStatus] = useState('active');

  // Bonuses creation state
  const [bonusShopId, setBonusShopId] = useState(barbershops[0]?.id || '');
  const [bonusType, setBonusType] = useState<'commission_discount' | 'fee_credit' | 'plan_credit'>('commission_discount');
  const [bonusTitle, setBonusTitle] = useState('');
  const [bonusDiscountPct, setBonusDiscountPct] = useState('25');
  const [bonusCreditEur, setBonusCreditEur] = useState('25');
  const [bonusMonths, setBonusMonths] = useState('2');
  const [bonusTargetPlan, setBonusTargetPlan] = useState('business');
  const [bonusExpires, setBonusExpires] = useState('');
  const [bonusNotes, setBonusNotes] = useState('');
  const [confirmDelBonusId, setConfirmDelBonusId] = useState<string | null>(null);

  const q = paySearch.trim().toLowerCase();
  const filteredPayments = payments.filter((py) => {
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

  const handleCreateCustomCommission = async (e: FormEvent) => {
    e.preventDefault();
    if (!newCommShopId) return;
    try {
      await apiFetch('/superadmin/commissions', {
        method: 'POST',
        body: JSON.stringify({
          scope: 'barbershop',
          targetId: newCommShopId,
          label: newCommLabel.trim() || undefined,
          newClientPercent: Number(newCommNewPct),
          recurringClientPercent: Number(newCommRecPct),
          directAgendaPercent: 0,
        }),
      });
      setNewCommLabel('');
      notifyOk('Comisión personalizada guardada para la barbería.');
      await onReload();
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  const handleSaveCommission = async (ruleId: string) => {
    try {
      await apiFetch(`/superadmin/commissions/${ruleId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          label: editCommLabel,
          newClientPercent: Number(editCommNew),
          recurringClientPercent: Number(editCommRec),
          directAgendaPercent: Number(editCommDirect),
        }),
      });
      setEditingCommId(null);
      notifyOk('Regla de comisión actualizada en vivo.');
      await onReload();
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  const handleSavePlan = async (planId: string) => {
    try {
      await apiFetch(`/superadmin/plans/${planId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: epName,
          tagline: epTagline,
          monthlyPriceCents: Math.round(Number(epPriceEur) * 100),
          vatRate: Number(epVat),
          maxBranches: Number(epBranches),
          maxProfessionals: Number(epPros),
          storageQuotaMb: Number(epQuota),
        }),
      });
      setEditingPlanId(null);
      notifyOk('Plan comercial actualizado correctamente.');
      await onReload();
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  const handleCreatePlan = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/superadmin/plans', {
        method: 'POST',
        body: JSON.stringify({
          code: newPlanCode,
          name: newPlanName,
          tagline: newPlanTagline,
          monthlyPriceCents: Math.round(Number(newPlanPriceEur) * 100),
          maxBranches: Number(newPlanBranches),
          maxProfessionals: Number(newPlanPros),
        }),
      });
      setNewPlanCode('');
      setNewPlanName('');
      setNewPlanTagline('');
      notifyOk('Nuevo plan comercial creado.');
      await onReload();
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  const handleAssignShopPlan = async (e: FormEvent) => {
    e.preventDefault();
    if (!assignShopId) return;
    try {
      await apiFetch(`/superadmin/barbershops/${assignShopId}/plan`, {
        method: 'PATCH',
        body: JSON.stringify({ planCode: assignPlanCode, subscriptionStatus: assignSubStatus }),
      });
      notifyOk('Plan de suscripción asignado a la barbería.');
      await onReload();
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  const handleGrantBonus = async (e: FormEvent) => {
    e.preventDefault();
    if (!bonusShopId) return;
    try {
      await apiFetch('/superadmin/bonuses', {
        method: 'POST',
        body: JSON.stringify({
          barbershopId: bonusShopId,
          bonusType,
          title: bonusTitle,
          discountPercent: bonusType === 'commission_discount' ? Number(bonusDiscountPct) : 0,
          creditCents: bonusType === 'fee_credit' ? Math.round(Number(bonusCreditEur) * 100) : 0,
          bonusMonths: bonusType === 'plan_credit' ? Number(bonusMonths) : 0,
          targetPlanCode: bonusType === 'plan_credit' ? bonusTargetPlan : undefined,
          expiresAt: bonusExpires ? new Date(`${bonusExpires}T23:59:59`).toISOString() : undefined,
          notes: bonusNotes,
        }),
      });
      setBonusTitle('');
      setBonusNotes('');
      notifyOk('Bonificación concedida y activada en la barbería.');
      await onReload();
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  const tabs: Array<{ id: SuperFinanceTab; label: string; icon: typeof CreditCard; count?: number }> = [
    { id: 'payments', label: 'Pagos y Liquidaciones', icon: CreditCard, count: payments.length },
    { id: 'commissions', label: 'Comisiones', icon: Percent, count: commissions.length },
    { id: 'plans', label: 'Planes de Suscripción', icon: Layers, count: plans.length },
    { id: 'bonuses', label: 'Bonificaciones a Barberías', icon: Award, count: bonuses.filter((b) => b.is_active === 1).length },
  ];

  return (
    <div className="space-y-6">
      {/* Top KPI Row */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 bg-white border border-[#E6E5E1] rounded-xl">
          <p className="text-xs text-[#525866]">Volumen cobrado</p>
          <p className="font-mono-num text-2xl font-bold text-[#121316] mt-1">{formatEur(finance.total_volume_cents)}</p>
        </div>
        <div className="p-4 bg-white border border-[#E6E5E1] rounded-xl">
          <p className="text-xs text-[#525866]">Comisiones plataforma</p>
          <p className="font-mono-num text-2xl font-bold text-[#9A6B2F] mt-1">{formatEur(finance.commission_revenue_cents)}</p>
        </div>
        <div className="p-4 bg-white border border-[#E6E5E1] rounded-xl">
          <p className="text-xs text-[#525866]">Suscripciones / Reembolsos</p>
          <p className="font-mono-num text-lg font-bold text-[#15803D] mt-1">
            +{formatEur(finance.subscription_revenue_cents)}{' '}
            <span className="text-[#DC2626] text-xs font-normal">/ -{formatEur(finance.refunded_cents)}</span>
          </p>
        </div>
        <div className="p-4 bg-white border border-[#E6E5E1] rounded-xl">
          <p className="text-xs text-[#525866]">Pasarela Stripe &amp; Bonos activos</p>
          <p className={`text-sm font-semibold mt-1.5 ${stripeConfigured ? 'text-[#15803D]' : 'text-[#9A6B2F]'}`}>
            {stripeConfigured ? 'Stripe conectado' : 'Modo simulación local'} · {bonuses.filter((b) => b.is_active === 1).length} bonos
          </p>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-[#E6E5E1] pb-3">
        {tabs.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border transition cursor-pointer ${
                active
                  ? 'bg-[#121316] text-white border-[#121316]'
                  : 'bg-white text-[#525866] border-[#E6E5E1] hover:border-[#121316] hover:text-[#121316]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{item.label}</span>
              {typeof item.count === 'number' && (
                <span className={`font-mono-num text-[11px] ${active ? 'text-[#E7C893]' : 'text-[#9A6B2F]'}`}>
                  ({item.count})
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* =========================================================
          TAB 1: PAGOS, LIQUIDACIONES Y BALANCE POR BARBERÍA
         ========================================================= */}
      {tab === 'payments' && (
        <div className="space-y-6">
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
                          {py.status === 'succeeded' &&
                            (confirmRefundId === py.id ? (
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
                                      await onReload();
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
                            ))}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Per-barbershop summary */}
          <div className="bg-white border border-[#E6E5E1] rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E6E5E1]">
              <h3 className="font-display font-semibold text-[#121316]">Balance y Liquidación por Barbería</h3>
              <p className="text-xs text-[#525866]">Resumen acumulado de reservas, comisiones retenidas, abono neto y bonos activos.</p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F8F8F7] border-b border-[#E6E5E1] text-[#525866]">
                  <tr>
                    <th className="py-2.5 px-4 font-medium">Barbería</th>
                    <th className="py-2.5 px-4 font-medium">Plan</th>
                    <th className="py-2.5 px-4 font-medium text-right">Citas</th>
                    <th className="py-2.5 px-4 font-medium text-right">Bruto reservas</th>
                    <th className="py-2.5 px-4 font-medium text-right">Comisión</th>
                    <th className="py-2.5 px-4 font-medium text-right">Neto barbería</th>
                    <th className="py-2.5 px-4 font-medium text-right">Bonos activos</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F0EFEA]">
                  {shopBalances.map((sb) => (
                    <tr key={sb.id}>
                      <td className="py-2.5 px-4 font-semibold text-[#121316]">{sb.name}</td>
                      <td className="py-2.5 px-4 font-mono-num uppercase text-[#9A6B2F]">{sb.plan_code}</td>
                      <td className="py-2.5 px-4 text-right font-mono-num">{sb.booking_count}</td>
                      <td className="py-2.5 px-4 text-right font-mono-num">{formatEur(sb.gross_cents)}</td>
                      <td className="py-2.5 px-4 text-right font-mono-num text-[#9A6B2F]">{formatEur(sb.fee_cents)}</td>
                      <td className="py-2.5 px-4 text-right font-mono-num font-semibold text-[#15803D]">{formatEur(sb.net_cents)}</td>
                      <td className="py-2.5 px-4 text-right font-mono-num">{sb.active_bonuses_count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================
          TAB 2: COMISIONES GLOBALES Y POR BARBERÍA
         ========================================================= */}
      {tab === 'commissions' && (
        <div className="space-y-6">
          <div className="bg-white border border-[#E6E5E1] rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E6E5E1]">
              <h2 className="font-display font-semibold text-[#121316]">Reglas de Comisión Activas (Globales y por Barbería)</h2>
              <p className="text-xs text-[#525866]">
                Las reglas por barbería tienen prioridad sobre las reglas globales. Las bonificaciones de descuento se aplican encima automáticamente.
              </p>
            </div>
            <div className="divide-y divide-[#F0EFEA]">
              {commissions.map((rule) => {
                const isEditing = editingCommId === rule.id;
                const isBase = rule.id === 'comm_global' || rule.id === 'comm_home';
                return (
                  <div key={rule.id} className="p-4 text-xs">
                    {isEditing ? (
                      <div className="grid sm:grid-cols-5 gap-2 items-end">
                        <div className="sm:col-span-2">
                          <label className="block text-[11px] text-[#525866] mb-1">Etiqueta</label>
                          <input
                            type="text"
                            value={editCommLabel}
                            onChange={(e) => setEditCommLabel(e.target.value)}
                            className="w-full px-2.5 py-1.5 border border-[#D8D7D2] rounded-lg"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-[#525866] mb-1">Nuevo (%)</label>
                          <input
                            type="number"
                            step="0.5"
                            min={0}
                            max={100}
                            value={editCommNew}
                            onChange={(e) => setEditCommNew(e.target.value)}
                            className="w-full px-2.5 py-1.5 border border-[#D8D7D2] rounded-lg font-mono-num"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-[#525866] mb-1">Recurrente (%)</label>
                          <input
                            type="number"
                            step="0.5"
                            min={0}
                            max={100}
                            value={editCommRec}
                            onChange={(e) => setEditCommRec(e.target.value)}
                            className="w-full px-2.5 py-1.5 border border-[#D8D7D2] rounded-lg font-mono-num"
                          />
                        </div>
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleSaveCommission(rule.id)}
                            className="px-3 py-1.5 bg-[#121316] text-white rounded-lg cursor-pointer"
                          >
                            Guardar
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingCommId(null)}
                            className="px-2.5 py-1.5 border border-[#D8D7D2] rounded-lg cursor-pointer"
                          >
                            Cancelar
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <p className="font-semibold text-[#121316]">
                            {rule.label}{' '}
                            <span className="font-mono-num text-[11px] text-[#9A6B2F]">
                              [{rule.scope === 'barbershop' ? `Barbería: ${rule.barbershop_name || rule.target_id}` : rule.scope}]
                            </span>
                          </p>
                          <p className="text-[#525866] font-mono-num mt-0.5">
                            Cliente nuevo: <strong className="text-[#121316]">{rule.new_client_percent}%</strong> · Recurrente:{' '}
                            <strong className="text-[#121316]">{rule.recurring_client_percent}%</strong> · Agenda directa:{' '}
                            <strong className="text-[#121316]">{rule.direct_agenda_percent}%</strong> ·{' '}
                            <span className={rule.is_active ? 'text-[#15803D]' : 'text-[#DC2626]'}>
                              {rule.is_active ? 'Activa' : 'Pausada'}
                            </span>
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingCommId(rule.id);
                              setEditCommLabel(rule.label);
                              setEditCommNew(String(rule.new_client_percent));
                              setEditCommRec(String(rule.recurring_client_percent));
                              setEditCommDirect(String(rule.direct_agenda_percent));
                            }}
                            className="px-2.5 py-1 border border-[#D8D7D2] rounded-lg hover:border-[#121316] cursor-pointer"
                          >
                            Editar %
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await apiFetch(`/superadmin/commissions/${rule.id}`, {
                                  method: 'PATCH',
                                  body: JSON.stringify({ isActive: !rule.is_active }),
                                });
                                notifyOk('Estado de regla de comisión actualizado.');
                                await onReload();
                              } catch (err) {
                                setErrorMsg((err as Error).message);
                              }
                            }}
                            className="px-2.5 py-1 border border-[#D8D7D2] rounded-lg hover:border-[#121316] cursor-pointer"
                          >
                            {rule.is_active ? 'Pausar' : 'Activar'}
                          </button>
                          {!isBase && (
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await apiFetch(`/superadmin/commissions/${rule.id}`, { method: 'DELETE' });
                                  notifyOk('Regla personalizada eliminada.');
                                  await onReload();
                                } catch (err) {
                                  setErrorMsg((err as Error).message);
                                }
                              }}
                              className="p-1.5 border border-red-200 text-[#DC2626] rounded-lg hover:bg-red-50 cursor-pointer"
                              title="Eliminar regla"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <form onSubmit={handleCreateCustomCommission} className="p-5 bg-white border border-[#E6E5E1] rounded-xl space-y-3">
            <h3 className="font-display font-semibold text-[#121316] flex items-center gap-2">
              <Plus className="w-4 h-4 text-[#9A6B2F]" /> Crear o Sobrescribir Comisión Especial para una Barbería
            </h3>
            <div className="grid sm:grid-cols-4 gap-3 text-xs">
              <div>
                <label className="block text-[#525866] mb-1">Barbería</label>
                <select
                  value={newCommShopId}
                  onChange={(e) => setNewCommShopId(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-[#D8D7D2] rounded-lg"
                >
                  {barbershops.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[#525866] mb-1">Etiqueta comercial</label>
                <input
                  type="text"
                  value={newCommLabel}
                  onChange={(e) => setNewCommLabel(e.target.value)}
                  placeholder="Ej. Acuerdo VIP 2026"
                  className="w-full px-3 py-2 border border-[#D8D7D2] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[#525866] mb-1">Cliente nuevo (%)</label>
                <input
                  type="number"
                  step="0.5"
                  min={0}
                  max={100}
                  required
                  value={newCommNewPct}
                  onChange={(e) => setNewCommNewPct(e.target.value)}
                  className="w-full px-3 py-2 border border-[#D8D7D2] rounded-lg font-mono-num"
                />
              </div>
              <div>
                <label className="block text-[#525866] mb-1">Recurrente (%)</label>
                <input
                  type="number"
                  step="0.5"
                  min={0}
                  max={100}
                  required
                  value={newCommRecPct}
                  onChange={(e) => setNewCommRecPct(e.target.value)}
                  className="w-full px-3 py-2 border border-[#D8D7D2] rounded-lg font-mono-num"
                />
              </div>
            </div>
            <button type="submit" className="px-4 py-2 bg-[#121316] text-white text-xs font-medium rounded-lg cursor-pointer">
              Aplicar comisión personalizada
            </button>
          </form>
        </div>
      )}

      {/* =========================================================
          TAB 3: PLANES DE SUSCRIPCIÓN Y ASIGNACIÓN DIRECTA
         ========================================================= */}
      {tab === 'plans' && (
        <div className="space-y-6">
          <div className="grid md:grid-cols-2 gap-4">
            {plans.map((p) => {
              const isEd = editingPlanId === p.id;
              return (
                <div key={p.id} className="p-5 bg-white border border-[#E6E5E1] rounded-xl space-y-3 text-xs">
                  {isEd ? (
                    <div className="space-y-2.5">
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[11px] text-[#525866] mb-1">Nombre</label>
                          <input type="text" value={epName} onChange={(e) => setEpName(e.target.value)} className="w-full px-2.5 py-1.5 border border-[#D8D7D2] rounded-lg" />
                        </div>
                        <div>
                          <label className="block text-[11px] text-[#525866] mb-1">Precio mensual (€)</label>
                          <input type="number" step="0.1" min={0} value={epPriceEur} onChange={(e) => setEpPriceEur(e.target.value)} className="w-full px-2.5 py-1.5 border border-[#D8D7D2] rounded-lg font-mono-num" />
                        </div>
                      </div>
                      <div>
                        <label className="block text-[11px] text-[#525866] mb-1">Descripción / Tagline</label>
                        <input type="text" value={epTagline} onChange={(e) => setEpTagline(e.target.value)} className="w-full px-2.5 py-1.5 border border-[#D8D7D2] rounded-lg" />
                      </div>
                      <div className="grid grid-cols-4 gap-2">
                        <div>
                          <label className="block text-[11px] text-[#525866] mb-1">IVA (%)</label>
                          <input type="number" value={epVat} onChange={(e) => setEpVat(e.target.value)} className="w-full px-2 py-1.5 border border-[#D8D7D2] rounded-lg font-mono-num" />
                        </div>
                        <div>
                          <label className="block text-[11px] text-[#525866] mb-1">Máx. sedes</label>
                          <input type="number" min={1} value={epBranches} onChange={(e) => setEpBranches(e.target.value)} className="w-full px-2 py-1.5 border border-[#D8D7D2] rounded-lg font-mono-num" />
                        </div>
                        <div>
                          <label className="block text-[11px] text-[#525866] mb-1">Máx. pros</label>
                          <input type="number" min={1} value={epPros} onChange={(e) => setEpPros(e.target.value)} className="w-full px-2 py-1.5 border border-[#D8D7D2] rounded-lg font-mono-num" />
                        </div>
                        <div>
                          <label className="block text-[11px] text-[#525866] mb-1">MB disco</label>
                          <input type="number" min={100} value={epQuota} onChange={(e) => setEpQuota(e.target.value)} className="w-full px-2 py-1.5 border border-[#D8D7D2] rounded-lg font-mono-num" />
                        </div>
                      </div>
                      <div className="flex gap-2 pt-1">
                        <button type="button" onClick={() => handleSavePlan(p.id)} className="px-3.5 py-1.5 bg-[#121316] text-white rounded-lg cursor-pointer">Guardar cambios</button>
                        <button type="button" onClick={() => setEditingPlanId(null)} className="px-3 py-1.5 border border-[#D8D7D2] rounded-lg cursor-pointer">Cancelar</button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-display font-bold text-base text-[#9A6B2F]">
                            {p.name} <span className="text-[11px] font-mono-num text-[#525866]">({p.code})</span>
                          </p>
                          <p className="text-[#525866] mt-0.5">{p.tagline}</p>
                        </div>
                        <p className="font-mono-num text-xl font-bold text-[#121316]">{formatEur(p.monthly_price_cents)}/mes</p>
                      </div>
                      <p className="font-mono-num text-[#525866]">
                        {p.max_branches} sedes · {p.max_professionals} peluqueros · {p.storage_quota_mb} MB · IVA {p.vat_rate}% ·{' '}
                        <span className={p.is_active ? 'text-[#15803D] font-medium' : 'text-[#DC2626] font-medium'}>
                          {p.is_active ? 'Visible' : 'Oculto'}
                        </span>
                      </p>
                      <div className="flex gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingPlanId(p.id);
                            setEpName(p.name);
                            setEpTagline(p.tagline);
                            setEpPriceEur(String(p.monthly_price_cents / 100));
                            setEpVat(String(p.vat_rate));
                            setEpBranches(String(p.max_branches));
                            setEpPros(String(p.max_professionals));
                            setEpQuota(String(p.storage_quota_mb));
                          }}
                          className="px-3 py-1.5 border border-[#D8D7D2] rounded-lg hover:border-[#121316] cursor-pointer"
                        >
                          Editar plan
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await apiFetch(`/superadmin/plans/${p.id}`, {
                                method: 'PATCH',
                                body: JSON.stringify({ isActive: !p.is_active }),
                              });
                              notifyOk('Visibilidad del plan actualizada.');
                              await onReload();
                            } catch (err) {
                              setErrorMsg((err as Error).message);
                            }
                          }}
                          className="px-3 py-1.5 border border-[#D8D7D2] rounded-lg hover:border-[#121316] cursor-pointer"
                        >
                          {p.is_active ? 'Ocultar' : 'Activar'}
                        </button>
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>

          <div className="grid md:grid-cols-2 gap-6">
            {/* Assign plan to shop */}
            <form onSubmit={handleAssignShopPlan} className="p-5 bg-white border border-[#E6E5E1] rounded-xl space-y-3 text-xs">
              <h3 className="font-display font-semibold text-sm text-[#121316]">Asignar Plan Directamente a Barbería</h3>
              <p className="text-[#525866]">Cambia el plan y estado de suscripción de cualquier establecimiento sin pasar por pasarela.</p>
              <div>
                <label className="block text-[#525866] mb-1">Barbería</label>
                <select value={assignShopId} onChange={(e) => setAssignShopId(e.target.value)} className="w-full px-3 py-2 bg-white border border-[#D8D7D2] rounded-lg">
                  {barbershops.map((s) => (
                    <option key={s.id} value={s.id}>{s.name} (actual: {s.plan_code.toUpperCase()})</option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[#525866] mb-1">Nuevo plan</label>
                  <select value={assignPlanCode} onChange={(e) => setAssignPlanCode(e.target.value)} className="w-full px-3 py-2 bg-white border border-[#D8D7D2] rounded-lg">
                    {plans.map((p) => (
                      <option key={p.id} value={p.code}>{p.name} ({formatEur(p.monthly_price_cents)})</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[#525866] mb-1">Estado suscripción</label>
                  <select value={assignSubStatus} onChange={(e) => setAssignSubStatus(e.target.value)} className="w-full px-3 py-2 bg-white border border-[#D8D7D2] rounded-lg">
                    <option value="active">Activa</option>
                    <option value="trialing">Prueba (Trialing)</option>
                    <option value="past_due">Pendiente pago</option>
                    <option value="canceled">Cancelada</option>
                  </select>
                </div>
              </div>
              <button type="submit" className="px-4 py-2 bg-[#121316] text-white font-medium rounded-lg cursor-pointer">
                Asignar plan a barbería
              </button>
            </form>

            {/* Create new plan */}
            <form onSubmit={handleCreatePlan} className="p-5 bg-white border border-[#E6E5E1] rounded-xl space-y-3 text-xs">
              <h3 className="font-display font-semibold text-sm text-[#121316]">Crear Nuevo Plan Comercial</h3>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[#525866] mb-1">Código único</label>
                  <input type="text" required value={newPlanCode} onChange={(e) => setNewPlanCode(e.target.value)} placeholder="vip" className="w-full px-3 py-2 border border-[#D8D7D2] rounded-lg font-mono-num" />
                </div>
                <div>
                  <label className="block text-[#525866] mb-1">Nombre visible</label>
                  <input type="text" required value={newPlanName} onChange={(e) => setNewPlanName(e.target.value)} placeholder="VIP PARTNER" className="w-full px-3 py-2 border border-[#D8D7D2] rounded-lg" />
                </div>
              </div>
              <input type="text" value={newPlanTagline} onChange={(e) => setNewPlanTagline(e.target.value)} placeholder="Subtítulo o público objetivo" className="w-full px-3 py-2 border border-[#D8D7D2] rounded-lg" />
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-[#525866] mb-1">Precio (€/mes)</label>
                  <input type="number" step="0.5" min={0} required value={newPlanPriceEur} onChange={(e) => setNewPlanPriceEur(e.target.value)} className="w-full px-3 py-2 border border-[#D8D7D2] rounded-lg font-mono-num" />
                </div>
                <div>
                  <label className="block text-[#525866] mb-1">Máx. sedes</label>
                  <input type="number" min={1} required value={newPlanBranches} onChange={(e) => setNewPlanBranches(e.target.value)} className="w-full px-3 py-2 border border-[#D8D7D2] rounded-lg font-mono-num" />
                </div>
                <div>
                  <label className="block text-[#525866] mb-1">Máx. pros</label>
                  <input type="number" min={1} required value={newPlanPros} onChange={(e) => setNewPlanPros(e.target.value)} className="w-full px-3 py-2 border border-[#D8D7D2] rounded-lg font-mono-num" />
                </div>
              </div>
              <button type="submit" className="px-4 py-2 bg-[#9A6B2F] text-white font-medium rounded-lg cursor-pointer">
                Crear plan
              </button>
            </form>
          </div>
        </div>
      )}

      {/* =========================================================
          TAB 4: BONIFICACIONES A BARBERÍAS
         ========================================================= */}
      {tab === 'bonuses' && (
        <div className="space-y-6">
          <form onSubmit={handleGrantBonus} className="p-5 bg-white border border-[#E6E5E1] rounded-xl space-y-4 text-xs">
            <div>
              <h2 className="font-display font-semibold text-sm text-[#121316]">Conceder Bonificación o Incentivo a una Barbería</h2>
              <p className="text-[#525866] mt-0.5">
                Los descuentos de comisión y créditos de saldo se aplican automáticamente en cada nueva reserva online de la barbería.
              </p>
            </div>

            <div className="grid sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[#525866] mb-1">Barbería beneficiaria</label>
                <select value={bonusShopId} onChange={(e) => setBonusShopId(e.target.value)} className="w-full px-3 py-2 bg-white border border-[#D8D7D2] rounded-lg">
                  {barbershops.map((s) => (
                    <option key={s.id} value={s.id}>{s.name} ({s.plan_code.toUpperCase()})</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[#525866] mb-1">Tipo de bonificación</label>
                <select
                  value={bonusType}
                  onChange={(e) => setBonusType(e.target.value as 'commission_discount' | 'fee_credit' | 'plan_credit')}
                  className="w-full px-3 py-2 bg-white border border-[#D8D7D2] rounded-lg"
                >
                  <option value="commission_discount">Descuento % sobre comisiones</option>
                  <option value="fee_credit">Saldo en € para cubrir comisiones</option>
                  <option value="plan_credit">Meses gratis de plan comercial</option>
                </select>
              </div>
              <div>
                <label className="block text-[#525866] mb-1">Título visible para la barbería</label>
                <input
                  type="text"
                  required
                  value={bonusTitle}
                  onChange={(e) => setBonusTitle(e.target.value)}
                  placeholder="Ej. Bono Partner Top Verano"
                  className="w-full px-3 py-2 border border-[#D8D7D2] rounded-lg"
                />
              </div>
            </div>

            <div className="grid sm:grid-cols-3 gap-3">
              {bonusType === 'commission_discount' && (
                <div>
                  <label className="block text-[#525866] mb-1">Porcentaje de descuento en comisión (%)</label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    required
                    value={bonusDiscountPct}
                    onChange={(e) => setBonusDiscountPct(e.target.value)}
                    className="w-full px-3 py-2 border border-[#D8D7D2] rounded-lg font-mono-num"
                  />
                </div>
              )}
              {bonusType === 'fee_credit' && (
                <div>
                  <label className="block text-[#525866] mb-1">Saldo bonificado en comisiones (€)</label>
                  <input
                    type="number"
                    min={1}
                    step="1"
                    required
                    value={bonusCreditEur}
                    onChange={(e) => setBonusCreditEur(e.target.value)}
                    className="w-full px-3 py-2 border border-[#D8D7D2] rounded-lg font-mono-num"
                  />
                </div>
              )}
              {bonusType === 'plan_credit' && (
                <>
                  <div>
                    <label className="block text-[#525866] mb-1">Meses bonificados</label>
                    <input
                      type="number"
                      min={1}
                      max={24}
                      required
                      value={bonusMonths}
                      onChange={(e) => setBonusMonths(e.target.value)}
                      className="w-full px-3 py-2 border border-[#D8D7D2] rounded-lg font-mono-num"
                    />
                  </div>
                  <div>
                    <label className="block text-[#525866] mb-1">Activar plan</label>
                    <select value={bonusTargetPlan} onChange={(e) => setBonusTargetPlan(e.target.value)} className="w-full px-3 py-2 bg-white border border-[#D8D7D2] rounded-lg">
                      {plans.map((p) => (
                        <option key={p.id} value={p.code}>{p.name}</option>
                      ))}
                    </select>
                  </div>
                </>
              )}
              <div>
                <label className="block text-[#525866] mb-1">Fecha caducidad (opcional)</label>
                <input
                  type="date"
                  value={bonusExpires}
                  onChange={(e) => setBonusExpires(e.target.value)}
                  className="w-full px-3 py-2 border border-[#D8D7D2] rounded-lg font-mono-num"
                />
              </div>
              <div>
                <label className="block text-[#525866] mb-1">Motivo / Condiciones</label>
                <input
                  type="text"
                  value={bonusNotes}
                  onChange={(e) => setBonusNotes(e.target.value)}
                  placeholder="Ej. Alta volumen mensual"
                  className="w-full px-3 py-2 border border-[#D8D7D2] rounded-lg"
                />
              </div>
            </div>

            <button type="submit" className="px-4 py-2 bg-[#121316] text-white font-medium rounded-lg cursor-pointer">
              Conceder bonificación y notificar
            </button>
          </form>

          <div className="bg-white border border-[#E6E5E1] rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E6E5E1] flex items-center justify-between">
              <h3 className="font-display font-semibold text-[#121316]">Bonificaciones Concedidas ({bonuses.length})</h3>
            </div>
            {bonuses.length === 0 ? (
              <p className="p-6 text-xs text-[#525866] text-center">No hay bonificaciones registradas todavía.</p>
            ) : (
              <div className="divide-y divide-[#F0EFEA]">
                {bonuses.map((b) => (
                  <div key={b.id} className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="space-y-0.5">
                      <p className="font-semibold text-[#121316]">
                        {b.title}{' '}
                        <span className="font-normal text-[#9A6B2F]">· {b.barbershop_name || b.barbershop_id}</span>
                      </p>
                      <p className="text-[#525866] font-mono-num">
                        {b.bonus_type === 'commission_discount' && `-${b.discount_percent}% sobre comisiones`}
                        {b.bonus_type === 'fee_credit' &&
                          `Saldo restante: ${formatEur(b.remaining_credit_cents)} de ${formatEur(b.credit_cents)}`}
                        {b.bonus_type === 'plan_credit' &&
                          `${b.bonus_months} mes(es) bonificados (${(b.target_plan_code || '').toUpperCase()})`}
                        {b.expires_at ? ` · Caduca ${new Date(b.expires_at).toLocaleDateString(intlLocale)}` : ' · Sin caducidad'}
                      </p>
                      {b.notes && <p className="text-[11px] text-[#525866]">{b.notes}</p>}
                    </div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                          b.is_active ? 'bg-emerald-50 text-[#15803D]' : 'bg-[#F3F2EF] text-[#525866]'
                        }`}
                      >
                        {b.is_active ? 'Activa' : 'Pausada'}
                      </span>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await apiFetch(`/superadmin/bonuses/${b.id}`, {
                              method: 'PATCH',
                              body: JSON.stringify({ isActive: !b.is_active }),
                            });
                            notifyOk('Estado de bonificación actualizado.');
                            await onReload();
                          } catch (err) {
                            setErrorMsg((err as Error).message);
                          }
                        }}
                        className="px-2.5 py-1 border border-[#D8D7D2] rounded-lg hover:border-[#121316] cursor-pointer"
                      >
                        {b.is_active ? 'Pausar' : 'Activar'}
                      </button>
                      {confirmDelBonusId === b.id ? (
                        <>
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await apiFetch(`/superadmin/bonuses/${b.id}`, { method: 'DELETE' });
                                setConfirmDelBonusId(null);
                                notifyOk('Bonificación eliminada.');
                                await onReload();
                              } catch (err) {
                                setErrorMsg((err as Error).message);
                              }
                            }}
                            className="px-2.5 py-1 bg-[#DC2626] text-white rounded-lg cursor-pointer"
                          >
                            Confirmar
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDelBonusId(null)}
                            className="px-2 py-1 border border-[#D8D7D2] rounded-lg cursor-pointer"
                          >
                            No
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDelBonusId(b.id)}
                          className="p-1.5 border border-red-200 text-[#DC2626] rounded-lg hover:bg-red-50 cursor-pointer"
                          title="Eliminar bonificación"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
