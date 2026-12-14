import { ChangeEvent, FormEvent, useEffect, useMemo, useState } from 'react';
import {
  Award,
  Calendar,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  List,
  MapPin,
  MessageSquare,
  Navigation,
  Plus,
  Scissors,
  Search,
  Star,
  Store,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { InteractiveMap } from './InteractiveMap';
import {
  BarbershopBonus,
  BookingRow,
  ChatLaunchTarget,
  CommissionRule,
  PaymentMethodCode,
  PaymentRecord,
  PromotionItem,
  ReviewItem,
  ServiceItem,
  ShopClientSummary,
} from '../types';
import { apiFetch, formatEur, safeImageUrl } from '../lib/api';
import { useI18n } from '../lib/i18n';

export interface ShopEmployeeRow {
  id: string;
  barbershop_id: string;
  branch_id: string;
  professional_id: string;
  role_title: string;
  can_accept_bookings: number;
  status: string;
  display_name: string;
  slug: string;
  avatar_url: string | null;
  bio: string | null;
  years_experience: number;
  specialties_json: string | null;
  rating_avg: number;
  completed_services_count: number;
  user_email: string | null;
  user_phone: string | null;
}

export interface ShopScheduleRow {
  id: string;
  professional_id: string;
  branch_id: string | null;
  weekday: number;
  start_time: string;
  end_time: string;
  break_start: string | null;
  break_end: string | null;
}

export interface ShopBranchRow {
  id: string;
  barbershop_id: string;
  name: string;
  address_line: string;
  city: string;
  postal_code: string;
  phone: string;
  latitude?: number;
  longitude?: number;
  is_primary: number;
  opening_hours_json: string;
}

export interface ShopSeatRow {
  id: string;
  barbershop_id: string;
  branch_id: string;
  code: string;
  name: string;
  status: string;
  allowed_professional_ids_json?: string;
}

export interface ShopOverviewData {
  shop: Record<string, unknown>;
  branches: ShopBranchRow[];
  seats: ShopSeatRow[];
  services: ServiceItem[];
  employees: ShopEmployeeRow[];
  employeeSchedules: ShopScheduleRow[];
  promotions: PromotionItem[];
  plans: Array<Record<string, unknown>>;
  financials: { gross_cents: number; net_cents: number; total_bookings: number; completed_bookings: number };
  payments?: PaymentRecord[];
  bonuses?: BarbershopBonus[];
  commissionRule?: CommissionRule | null;
  reviews?: ReviewItem[];
  clients?: ShopClientSummary[];
}

interface ShopBossWorkspaceProps {
  section: string;
  bookings: BookingRow[];
  shopData: ShopOverviewData;
  onReload: () => Promise<void> | void;
  notifyOk: (msg: string) => void;
  setErrorMsg: (msg: string) => void;
  updateBookingStatus: (bookingId: string, status: string) => Promise<void>;
  onNavigateSection?: (sec: string) => void;
  onStartChat?: (target: ChatLaunchTarget) => void;
}

const WEEKDAYS_UI = [
  { weekday: 1, label: 'Lunes', short: 'Lun', key: 'mon' },
  { weekday: 2, label: 'Martes', short: 'Mar', key: 'tue' },
  { weekday: 3, label: 'Miércoles', short: 'Mié', key: 'wed' },
  { weekday: 4, label: 'Jueves', short: 'Jue', key: 'thu' },
  { weekday: 5, label: 'Viernes', short: 'Vie', key: 'fri' },
  { weekday: 6, label: 'Sábado', short: 'Sáb', key: 'sat' },
  { weekday: 0, label: 'Domingo', short: 'Dom', key: 'sun' },
];

const HOURS_SLOTS = Array.from({ length: 13 }, (_, i) => i + 9); // 09:00 .. 21:00

const STATUS_LABELS: Record<string, { label: string; color: string }> = {
  pending: { label: 'Pendiente', color: 'text-[#B45309]' },
  confirmed: { label: 'Confirmada', color: 'text-[#1D4ED8]' },
  in_progress: { label: 'En silla', color: 'text-[#9A6B2F]' },
  completed: { label: 'Completada', color: 'text-[#15803D]' },
  no_show: { label: 'No asistió', color: 'text-[#DC2626]' },
  canceled: { label: 'Cancelada', color: 'text-[#6B7280]' },
  refunded: { label: 'Reembolsada', color: 'text-[#6B7280]' },
};

function toLocalYmd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseYmdLocal(ymd: string): Date {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

function addDaysYmd(ymd: string, delta: number): string {
  const dt = parseYmdLocal(ymd);
  dt.setDate(dt.getDate() + delta);
  return toLocalYmd(dt);
}

function getMondayYmd(ymd: string): string {
  const dt = parseYmdLocal(ymd);
  const dow = dt.getDay();
  const diff = dow === 0 ? -6 : 1 - dow;
  dt.setDate(dt.getDate() + diff);
  return toLocalYmd(dt);
}

function formatHm(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function initialsOf(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');
}

export function ShopBossWorkspace({
  section,
  bookings,
  shopData,
  onReload,
  notifyOk,
  setErrorMsg,
  updateBookingStatus,
  onNavigateSection,
  onStartChat,
}: ShopBossWorkspaceProps) {
  const { intlLocale } = useI18n();
  const todayYmd = toLocalYmd(new Date());

  // ---------------- AGENDA & CALENDAR STATE ----------------
  const [calMode, setCalMode] = useState<'day' | 'week' | 'month' | 'list'>('day');
  const [selectedDate, setSelectedDate] = useState<string>(todayYmd);
  const [filterProId, setFilterProId] = useState<string>('all');
  const [filterBranchId, setFilterBranchId] = useState<string>('all');
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [showDirectForm, setShowDirectForm] = useState(false);

  const [directClientName, setDirectClientName] = useState('');
  const [directClientPhone, setDirectClientPhone] = useState('');
  const [directProId, setDirectProId] = useState('');
  const [directServiceId, setDirectServiceId] = useState('');
  const [directBranchId, setDirectBranchId] = useState('');
  const [directDate, setDirectDate] = useState(todayYmd);
  const [directTime, setDirectTime] = useState('10:00');
  const [directNotes, setDirectNotes] = useState('');
  const [submittingDirect, setSubmittingDirect] = useState(false);

  // ---------------- TEAM / BARBERS STATE ----------------
  const [newEmpName, setNewEmpName] = useState('');
  const [newEmpRole, setNewEmpRole] = useState('Barbero Especialista');
  const [newEmpBranchId, setNewEmpBranchId] = useState('');
  const [newEmpEmail, setNewEmpEmail] = useState('');
  const [newEmpPhone, setNewEmpPhone] = useState('');
  const [newEmpYears, setNewEmpYears] = useState('3');
  const [newEmpSpecs, setNewEmpSpecs] = useState('Degradados, Barba, Corte clásico');
  const [newEmpBio, setNewEmpBio] = useState('');
  const [newEmpPhoto, setNewEmpPhoto] = useState<File | null>(null);
  const [addingEmp, setAddingEmp] = useState(false);

  const [editingEmpId, setEditingEmpId] = useState<string | null>(null);
  const [editEmpName, setEditEmpName] = useState('');
  const [editEmpRole, setEditEmpRole] = useState('');
  const [editEmpBranchId, setEditEmpBranchId] = useState('');
  const [editEmpYears, setEditEmpYears] = useState('3');
  const [editEmpSpecs, setEditEmpSpecs] = useState('');
  const [editEmpBio, setEditEmpBio] = useState('');
  const [editEmpCanBook, setEditEmpCanBook] = useState(true);
  const [editDays, setEditDays] = useState<
    Array<{ weekday: number; label: string; enabled: boolean; start_time: string; end_time: string; break_start: string; break_end: string }>
  >([]);
  const [confirmRemoveEmpId, setConfirmRemoveEmpId] = useState<string | null>(null);
  const [uploadingId, setUploadingId] = useState<string | null>(null);

  // ---------------- SHOP PROFILE, BRANCHES & SEATS STATE ----------------
  const parseMethods = (raw: unknown): PaymentMethodCode[] => {
    if (Array.isArray(raw)) {
      const valid = raw.filter((m): m is PaymentMethodCode => m === 'cash' || m === 'card' || m === 'bizum');
      if (valid.length > 0) return valid;
    }
    return ['cash', 'card', 'bizum'];
  };

  const [shopName, setShopName] = useState(String(shopData.shop.name || ''));
  const [shopDesc, setShopDesc] = useState(String(shopData.shop.description || ''));
  const [shopPhone, setShopPhone] = useState(String(shopData.shop.phone || ''));
  const [shopEmail, setShopEmail] = useState(String(shopData.shop.email || ''));
  const [shopInstagram, setShopInstagram] = useState(String(shopData.shop.instagram || ''));
  const [acceptedMethods, setAcceptedMethods] = useState<PaymentMethodCode[]>(() =>
    parseMethods(shopData.shop.accepted_payment_methods)
  );
  const [savingShopProfile, setSavingShopProfile] = useState(false);

  const [branchName, setBranchName] = useState('');
  const [branchAddr, setBranchAddr] = useState('');
  const [branchCity, setBranchCity] = useState('Madrid');
  const [branchPostal, setBranchPostal] = useState('28001');
  const [branchPhone, setBranchPhone] = useState('');
  const [branchLat, setBranchLat] = useState<number | null>(null);
  const [branchLng, setBranchLng] = useState<number | null>(null);

  const [editingBranchId, setEditingBranchId] = useState<string | null>(null);
  const [ebName, setEbName] = useState('');
  const [ebAddr, setEbAddr] = useState('');
  const [ebCity, setEbCity] = useState('');
  const [ebPostal, setEbPostal] = useState('');
  const [ebPhone, setEbPhone] = useState('');
  const [ebLat, setEbLat] = useState<number | null>(null);
  const [ebLng, setEbLng] = useState<number | null>(null);
  const [ebHours, setEbHours] = useState<Record<string, string>>({});
  const [locatingBranch, setLocatingBranch] = useState(false);

  const [seatBranchId, setSeatBranchId] = useState('');
  const [seatProId, setSeatProId] = useState('');
  const [seatCode, setSeatCode] = useState('');
  const [seatName, setSeatName] = useState('');
  const [confirmDeleteSeatId, setConfirmDeleteSeatId] = useState<string | null>(null);
  const [clientSearch, setClientSearch] = useState('');

  // ---------------- CATALOG: SERVICES & PROMOTIONS STATE ----------------
  const [svcName, setSvcName] = useState('');
  const [svcCat, setSvcCat] = useState('Degradados');
  const [svcPrice, setSvcPrice] = useState('22');
  const [svcMins, setSvcMins] = useState('30');
  const [svcDesc, setSvcDesc] = useState('');
  const [editingSvcId, setEditingSvcId] = useState<string | null>(null);
  const [editSvcName, setEditSvcName] = useState('');
  const [editSvcPrice, setEditSvcPrice] = useState('');
  const [editSvcMins, setEditSvcMins] = useState('');
  const [confirmDeleteSvcId, setConfirmDeleteSvcId] = useState<string | null>(null);

  const [promoTitle, setPromoTitle] = useState('');
  const [promoDiscount, setPromoDiscount] = useState('15');
  const [promoCode, setPromoCode] = useState('');

  useEffect(() => {
    setShopName(String(shopData.shop.name || ''));
    setShopDesc(String(shopData.shop.description || ''));
    setShopPhone(String(shopData.shop.phone || ''));
    setShopEmail(String(shopData.shop.email || ''));
    setShopInstagram(String(shopData.shop.instagram || ''));
    setAcceptedMethods(parseMethods(shopData.shop.accepted_payment_methods));

    if (!newEmpBranchId && shopData.branches[0]) setNewEmpBranchId(shopData.branches[0].id);
    if (!seatBranchId && shopData.branches[0]) setSeatBranchId(shopData.branches[0].id);
    if ((!seatProId || !shopData.employees.some((e) => e.professional_id === seatProId)) && shopData.employees[0]) {
      setSeatProId(shopData.employees[0].professional_id);
    }
    if (!directBranchId && shopData.branches[0]) setDirectBranchId(shopData.branches[0].id);
    if (!directProId && shopData.employees[0]) setDirectProId(shopData.employees[0].professional_id);
    if (!directServiceId && shopData.services[0]) setDirectServiceId(shopData.services[0].id);
  }, [shopData]);

  // ---------------- FILTERED BOOKINGS ----------------
  const filteredBookings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return bookings.filter((b) => {
      if (filterProId !== 'all' && b.professional_id !== filterProId) return false;
      if (filterBranchId !== 'all' && b.branch_id !== filterBranchId) return false;
      if (filterStatus !== 'all' && b.status !== filterStatus) return false;
      if (q) {
        const hay = `${b.client_name} ${b.client_phone} ${b.booking_code} ${b.service_name} ${b.professional_name}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [bookings, filterProId, filterBranchId, filterStatus, searchQuery]);

  const bookingsByDay = useMemo(() => {
    const map = new Map<string, BookingRow[]>();
    for (const b of filteredBookings) {
      const ymd = toLocalYmd(new Date(b.starts_at));
      const arr = map.get(ymd) || [];
      arr.push(b);
      map.set(ymd, arr);
    }
    for (const [, list] of map) {
      list.sort((a, b) => new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime());
    }
    return map;
  }, [filteredBookings]);

  const todayCount = useMemo(
    () => bookings.filter((b) => toLocalYmd(new Date(b.starts_at)) === todayYmd && b.status !== 'canceled').length,
    [bookings, todayYmd]
  );

  const selectedDayBookings = bookingsByDay.get(selectedDate) || [];

  const weekDates = useMemo(() => {
    const mon = getMondayYmd(selectedDate);
    return Array.from({ length: 7 }, (_, i) => addDaysYmd(mon, i));
  }, [selectedDate]);

  const monthCells = useMemo(() => {
    const dt = parseYmdLocal(selectedDate);
    const year = dt.getFullYear();
    const month = dt.getMonth();
    const first = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0).getDate();
    const startOffset = first.getDay() === 0 ? 6 : first.getDay() - 1; // Mon = 0 .. Sun = 6
    const cells: Array<{ ymd: string | null; dayNum: number | null }> = [];
    for (let i = 0; i < startOffset; i++) cells.push({ ymd: null, dayNum: null });
    for (let d = 1; d <= lastDay; d++) {
      cells.push({ ymd: toLocalYmd(new Date(year, month, d)), dayNum: d });
    }
    while (cells.length % 7 !== 0) cells.push({ ymd: null, dayNum: null });
    return cells;
  }, [selectedDate]);

  // ---------------- HANDLERS ----------------
  const shiftPeriod = (dir: -1 | 1) => {
    if (calMode === 'month') {
      const dt = parseYmdLocal(selectedDate);
      dt.setMonth(dt.getMonth() + dir);
      setSelectedDate(toLocalYmd(dt));
    } else if (calMode === 'week') {
      setSelectedDate(addDaysYmd(selectedDate, dir * 7));
    } else {
      setSelectedDate(addDaysYmd(selectedDate, dir));
    }
  };

  const handleCreateDirectBooking = async (e: FormEvent) => {
    e.preventDefault();
    setSubmittingDirect(true);
    try {
      const res = await apiFetch<{ bookingCode: string }>('/shop/direct-booking', {
        method: 'POST',
        body: JSON.stringify({
          clientName: directClientName,
          clientPhone: directClientPhone,
          professionalId: directProId,
          serviceId: directServiceId,
          branchId: directBranchId,
          dateStr: directDate,
          startTime: directTime,
          clientNotes: directNotes,
        }),
      });
      setDirectClientName('');
      setDirectClientPhone('');
      setDirectNotes('');
      setShowDirectForm(false);
      setSelectedDate(directDate);
      notifyOk(`Cita directa ${res.bookingCode} añadida a la agenda.`);
      await onReload();
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setSubmittingDirect(false);
    }
  };

  const handleUploadShopMedia = async (kind: 'logo' | 'cover', e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingId(`shop_${kind}`);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('kind', kind);
      await apiFetch('/shop/media', { method: 'POST', body: fd });
      notifyOk(kind === 'logo' ? 'Foto de perfil de la barbería actualizada.' : 'Foto de portada actualizada.');
      await onReload();
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setUploadingId(null);
    }
  };

  const handleSaveShopProfile = async (e: FormEvent) => {
    e.preventDefault();
    if (acceptedMethods.length === 0) {
      setErrorMsg('Selecciona al menos un método de pago presencial.');
      return;
    }
    setSavingShopProfile(true);
    try {
      await apiFetch('/shop/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          name: shopName,
          description: shopDesc,
          phone: shopPhone,
          email: shopEmail,
          instagram: shopInstagram,
          acceptedPaymentMethods: acceptedMethods,
        }),
      });
      notifyOk('Datos y métodos de pago de la barbería guardados.');
      await onReload();
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setSavingShopProfile(false);
    }
  };

  const handleAddEmployee = async (e: FormEvent) => {
    e.preventDefault();
    setAddingEmp(true);
    try {
      const res = await apiFetch<{ id: string }>('/shop/employees', {
        method: 'POST',
        body: JSON.stringify({
          displayName: newEmpName,
          roleTitle: newEmpRole,
          branchId: newEmpBranchId,
          email: newEmpEmail || undefined,
          phone: newEmpPhone || undefined,
          yearsExperience: Number(newEmpYears || 3),
          specialties: newEmpSpecs,
          bio: newEmpBio || undefined,
        }),
      });
      if (newEmpPhoto) {
        const fd = new FormData();
        fd.append('file', newEmpPhoto);
        await apiFetch(`/shop/employees/${res.id}/avatar`, { method: 'POST', body: fd });
      }
      setNewEmpName('');
      setNewEmpEmail('');
      setNewEmpPhone('');
      setNewEmpBio('');
      setNewEmpPhoto(null);
      notifyOk('Peluquero añadido al equipo correctamente.');
      await onReload();
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setAddingEmp(false);
    }
  };

  const handleUploadEmpAvatar = async (empId: string, e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingId(empId);
    try {
      const fd = new FormData();
      fd.append('file', file);
      await apiFetch(`/shop/employees/${empId}/avatar`, { method: 'POST', body: fd });
      notifyOk('Foto del peluquero actualizada.');
      await onReload();
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setUploadingId(null);
    }
  };

  const startEditEmployee = (emp: ShopEmployeeRow) => {
    if (editingEmpId === emp.id) {
      setEditingEmpId(null);
      return;
    }
    let specs: string[] = [];
    try {
      specs = JSON.parse(emp.specialties_json || '[]') as string[];
    } catch {
      specs = [];
    }
    setEditingEmpId(emp.id);
    setEditEmpName(emp.display_name);
    setEditEmpRole(emp.role_title);
    setEditEmpBranchId(emp.branch_id);
    setEditEmpYears(String(emp.years_experience || 3));
    setEditEmpSpecs(specs.join(', '));
    setEditEmpBio(emp.bio || '');
    setEditEmpCanBook(Boolean(emp.can_accept_bookings));

    const existingScheds = shopData.employeeSchedules.filter((s) => s.professional_id === emp.professional_id);
    setEditDays(
      WEEKDAYS_UI.map((w) => {
        const match = existingScheds.find((s) => s.weekday === w.weekday);
        return {
          weekday: w.weekday,
          label: w.label,
          enabled: Boolean(match),
          start_time: match?.start_time || '09:30',
          end_time: match?.end_time || '20:30',
          break_start: match?.break_start || '14:00',
          break_end: match?.break_end || '15:00',
        };
      })
    );
  };

  const saveEditEmployee = async (empId: string) => {
    try {
      await apiFetch(`/shop/employees/${empId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          displayName: editEmpName,
          roleTitle: editEmpRole,
          branchId: editEmpBranchId,
          yearsExperience: Number(editEmpYears || 3),
          specialties: editEmpSpecs,
          bio: editEmpBio,
          canAcceptBookings: editEmpCanBook,
        }),
      });
      await apiFetch(`/shop/employees/${empId}/schedules`, {
        method: 'PUT',
        body: JSON.stringify({
          days: editDays.map((d) => ({
            weekday: d.weekday,
            enabled: d.enabled,
            start_time: d.start_time,
            end_time: d.end_time,
            break_start: d.break_start || null,
            break_end: d.break_end || null,
          })),
        }),
      });
      setEditingEmpId(null);
      notifyOk('Ficha y horario del peluquero actualizados.');
      await onReload();
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  const removeEmployee = async (empId: string) => {
    try {
      const res = await apiFetch<{ deletedSeatsCount?: number }>(`/shop/employees/${empId}`, { method: 'DELETE' });
      setConfirmRemoveEmpId(null);
      notifyOk(
        res.deletedSeatsCount
          ? `Peluquero dado de baja y ${res.deletedSeatsCount} silla(s) vinculada(s) eliminada(s).`
          : 'Peluquero dado de baja del equipo.'
      );
      await onReload();
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  const locateBranchCoords = async (mode: 'new' | 'edit') => {
    const addressLine = mode === 'new' ? branchAddr : ebAddr;
    const city = mode === 'new' ? branchCity : ebCity;
    const postalCode = mode === 'new' ? branchPostal : ebPostal;
    if (!addressLine.trim() && !city.trim()) {
      setErrorMsg('Introduce al menos la dirección o ciudad para ubicar el local.');
      return;
    }
    setLocatingBranch(true);
    try {
      const geo = await apiFetch<{
        lat: number;
        lng: number;
        formattedAddress?: string;
        source?: string;
        quotaExceeded?: boolean;
      }>('/geocode', {
        method: 'POST',
        body: JSON.stringify({ addressLine, city, postalCode }),
      });
      if (geo.quotaExceeded) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      }
      if (mode === 'new') {
        setBranchLat(geo.lat);
        setBranchLng(geo.lng);
      } else {
        setEbLat(geo.lat);
        setEbLng(geo.lng);
      }
      notifyOk(
        geo.formattedAddress
          ? `Pin ubicado: ${geo.formattedAddress}. Puedes ajustarlo haciendo clic en el mapa.`
          : 'Pin ubicado en el mapa. Haz clic sobre el mapa si quieres afinar la posición.'
      );
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setLocatingBranch(false);
    }
  };

  const useGpsForBranch = (mode: 'new' | 'edit') => {
    if (!navigator.geolocation) {
      setErrorMsg('Tu navegador no admite geolocalización GPS.');
      return;
    }
    setLocatingBranch(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        if (mode === 'new') {
          setBranchLat(lat);
          setBranchLng(lng);
        } else {
          setEbLat(lat);
          setEbLng(lng);
        }
        setLocatingBranch(false);
        notifyOk('Coordenadas GPS capturadas. Ajusta el pin en el mapa si lo necesitas.');
      },
      () => {
        setLocatingBranch(false);
        setErrorMsg('No se pudo obtener tu ubicación GPS. Revisa los permisos del navegador.');
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const createBranch = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/shop/branches', {
        method: 'POST',
        body: JSON.stringify({
          name: branchName,
          addressLine: branchAddr,
          city: branchCity,
          postalCode: branchPostal,
          phone: branchPhone,
          ...(branchLat !== null && branchLng !== null ? { latitude: branchLat, longitude: branchLng } : {}),
        }),
      });
      setBranchName('');
      setBranchAddr('');
      setBranchPhone('');
      setBranchLat(null);
      setBranchLng(null);
      notifyOk('Sucursal añadida correctamente.');
      await onReload();
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  const startEditBranch = (b: ShopBranchRow) => {
    if (editingBranchId === b.id) {
      setEditingBranchId(null);
      return;
    }
    let parsed: Record<string, string> = {};
    try {
      parsed = JSON.parse(b.opening_hours_json || '{}') as Record<string, string>;
    } catch {
      parsed = {};
    }
    setEditingBranchId(b.id);
    setEbName(b.name);
    setEbAddr(b.address_line);
    setEbCity(b.city);
    setEbPostal(b.postal_code);
    setEbPhone(b.phone || '');
    setEbLat(typeof b.latitude === 'number' && Number.isFinite(b.latitude) ? b.latitude : null);
    setEbLng(typeof b.longitude === 'number' && Number.isFinite(b.longitude) ? b.longitude : null);
    setEbHours({
      mon: parsed.mon || '09:30-20:30',
      tue: parsed.tue || '09:30-20:30',
      wed: parsed.wed || '09:30-20:30',
      thu: parsed.thu || '09:30-20:30',
      fri: parsed.fri || '09:30-20:30',
      sat: parsed.sat || '10:00-19:00',
      sun: parsed.sun || 'closed',
    });
  };

  const saveEditBranch = async (branchId: string) => {
    try {
      await apiFetch(`/shop/branches/${branchId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: ebName,
          addressLine: ebAddr,
          city: ebCity,
          postalCode: ebPostal,
          phone: ebPhone,
          ...(ebLat !== null && ebLng !== null ? { latitude: ebLat, longitude: ebLng } : {}),
          openingHours: ebHours,
        }),
      });
      setEditingBranchId(null);
      notifyOk('Datos, ubicación y horario de la sucursal actualizados.');
      await onReload();
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  const createSeat = async (e: FormEvent) => {
    e.preventDefault();
    if (!seatProId) {
      setErrorMsg('Toda silla debe estar asignada a un peluquero. Agrega primero una persona al equipo.');
      return;
    }
    const assignedEmp = shopData.employees.find((emp) => emp.professional_id === seatProId);
    const targetBranch = seatBranchId || assignedEmp?.branch_id || shopData.branches[0]?.id;
    if (!targetBranch) return;
    try {
      await apiFetch('/shop/seats', {
        method: 'POST',
        body: JSON.stringify({
          branchId: targetBranch,
          code: seatCode,
          name: seatName,
          professionalId: seatProId,
        }),
      });
      setSeatCode('');
      setSeatName('');
      notifyOk('Silla añadida y vinculada al peluquero.');
      await onReload();
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  const reassignSeatPro = async (seatId: string, professionalId: string) => {
    try {
      await apiFetch(`/shop/seats/${seatId}`, {
        method: 'PATCH',
        body: JSON.stringify({ professionalId }),
      });
      notifyOk('Peluquero asignado a la silla actualizado.');
      await onReload();
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  const deleteSeat = async (seatId: string) => {
    try {
      await apiFetch(`/shop/seats/${seatId}`, { method: 'DELETE' });
      setConfirmDeleteSeatId(null);
      notifyOk('Silla eliminada correctamente.');
      await onReload();
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  const toggleSeatStatus = async (seat: ShopSeatRow) => {
    const next = seat.status === 'active' ? 'maintenance' : 'active';
    try {
      await apiFetch(`/shop/seats/${seat.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: next }),
      });
      notifyOk(`Sillón ${seat.code} marcado como ${next === 'active' ? 'activo' : 'en mantenimiento'}.`);
      await onReload();
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  const createService = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/shop/services', {
        method: 'POST',
        body: JSON.stringify({
          name: svcName,
          category: svcCat,
          description: svcDesc,
          durationMinutes: Number(svcMins),
          priceCents: Math.round(Number(svcPrice) * 100),
        }),
      });
      setSvcName('');
      setSvcDesc('');
      notifyOk('Servicio añadido al catálogo de la barbería.');
      await onReload();
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  const saveEditService = async (svcId: string) => {
    try {
      await apiFetch(`/shop/services/${svcId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editSvcName,
          durationMinutes: Number(editSvcMins),
          priceCents: Math.round(Number(editSvcPrice) * 100),
        }),
      });
      setEditingSvcId(null);
      notifyOk('Servicio actualizado.');
      await onReload();
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  const toggleServiceActive = async (s: ServiceItem) => {
    try {
      const next = s.is_active === 0;
      await apiFetch(`/shop/services/${s.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: next }),
      });
      notifyOk(next ? 'Servicio reactivado.' : 'Servicio pausado.');
      await onReload();
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  const deleteService = async (svcId: string) => {
    try {
      await apiFetch(`/shop/services/${svcId}`, { method: 'DELETE' });
      setConfirmDeleteSvcId(null);
      notifyOk('Servicio eliminado del catálogo.');
      await onReload();
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  const createPromo = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/shop/promotions', {
        method: 'POST',
        body: JSON.stringify({ title: promoTitle, discountPercent: Number(promoDiscount), couponCode: promoCode }),
      });
      setPromoTitle('');
      setPromoCode('');
      notifyOk('Promoción activada.');
      await onReload();
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  const renderBookingActions = (b: BookingRow) => (
    <div className="flex flex-wrap items-center gap-1.5">
      {b.status === 'confirmed' && (
        <button
          type="button"
          onClick={() => updateBookingStatus(b.id, 'in_progress')}
          className="px-2.5 py-1 bg-[#121316] text-white text-[11px] font-medium rounded-md cursor-pointer hover:bg-[#272930]"
        >
          Iniciar
        </button>
      )}
      {(b.status === 'confirmed' || b.status === 'in_progress') && (
        <button
          type="button"
          onClick={() => updateBookingStatus(b.id, 'completed')}
          className="px-2.5 py-1 bg-[#15803D] text-white text-[11px] font-medium rounded-md cursor-pointer hover:bg-[#166534]"
        >
          Completar
        </button>
      )}
      {b.status === 'confirmed' && (
        <>
          <button
            type="button"
            onClick={() => updateBookingStatus(b.id, 'no_show')}
            className="px-2 py-1 border border-[#D8D7D2] text-[#B45309] text-[11px] font-medium rounded-md cursor-pointer hover:bg-[#FEF3C7]/40"
          >
            No asistió
          </button>
          <button
            type="button"
            onClick={() => updateBookingStatus(b.id, 'canceled')}
            className="px-2 py-1 border border-[#D8D7D2] text-[#DC2626] text-[11px] font-medium rounded-md cursor-pointer hover:bg-[#FEE2E2]/40"
          >
            Cancelar
          </button>
        </>
      )}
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
          className="inline-flex items-center gap-1 px-2 py-1 border border-[#D8D7D2] text-[#121316] text-[11px] font-medium rounded-md cursor-pointer hover:border-[#121316]"
          title="Enviar mensaje al cliente"
        >
          <MessageSquare className="w-3 h-3" />
          Mensaje
        </button>
      )}
    </div>
  );

  // =====================================================================
  // 1. AGENDA Y CALENDARIO (DÍA POR HORAS, SEMANA, MES, FILTROS, CITA DIRECTA)
  // =====================================================================
  if (section === 'shop_overview') {
    const selectedDateObj = parseYmdLocal(selectedDate);
    const monthTitle = selectedDateObj.toLocaleDateString(intlLocale, { month: 'long', year: 'numeric' });
    const dayTitle = selectedDateObj.toLocaleDateString(intlLocale, { weekday: 'long', day: 'numeric', month: 'long' });

    return (
      <div className="space-y-6">
        {/* KPI Row */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-4 bg-white border border-[#E6E5E1] rounded-xl">
            <p className="text-xs text-[#525866]">Citas hoy</p>
            <p className="font-mono-num text-2xl font-bold text-[#121316] mt-1">{todayCount}</p>
          </div>
          <div className="p-4 bg-white border border-[#E6E5E1] rounded-xl">
            <p className="text-xs text-[#525866]">Volumen reservas</p>
            <p className="font-mono-num text-2xl font-bold text-[#9A6B2F] mt-1">{formatEur(shopData.financials.gross_cents)}</p>
          </div>
          <div className="p-4 bg-white border border-[#E6E5E1] rounded-xl">
            <p className="text-xs text-[#525866]">Completadas / Total</p>
            <p className="font-mono-num text-2xl font-bold text-[#15803D] mt-1">
              {shopData.financials.completed_bookings || 0} / {shopData.financials.total_bookings}
            </p>
          </div>
          <div className="p-4 bg-white border border-[#E6E5E1] rounded-xl">
            <p className="text-xs text-[#525866]">Equipo / Sillones</p>
            <p className="font-mono-num text-2xl font-bold text-[#121316] mt-1">
              {shopData.employees.length} pros · {shopData.seats.length} sillones
            </p>
          </div>
        </div>

        {/* Calendar Controls & Filters */}
        <div className="bg-white border border-[#E6E5E1] rounded-xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <div className="inline-flex border border-[#D8D7D2] rounded-lg overflow-hidden bg-[#F8F8F7]">
                {(
                  [
                    { id: 'day', label: 'Día (horas)' },
                    { id: 'week', label: 'Semana' },
                    { id: 'month', label: 'Mes' },
                    { id: 'list', label: 'Lista' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setCalMode(m.id)}
                    className={`px-3 py-1.5 text-xs font-medium cursor-pointer transition ${
                      calMode === m.id ? 'bg-[#121316] text-white' : 'text-[#525866] hover:text-[#121316]'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {calMode !== 'list' && (
                <>
                  <button
                    type="button"
                    onClick={() => shiftPeriod(-1)}
                    className="p-1.5 border border-[#D8D7D2] rounded-lg hover:bg-[#F8F8F7] cursor-pointer"
                    aria-label="Periodo anterior"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedDate(todayYmd)}
                    className="px-3 py-1.5 border border-[#D8D7D2] rounded-lg text-xs font-medium hover:bg-[#F8F8F7] cursor-pointer"
                  >
                    Hoy
                  </button>
                  <button
                    type="button"
                    onClick={() => shiftPeriod(1)}
                    className="p-1.5 border border-[#D8D7D2] rounded-lg hover:bg-[#F8F8F7] cursor-pointer"
                    aria-label="Periodo siguiente"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                  <input
                    type="date"
                    value={selectedDate}
                    onChange={(e) => e.target.value && setSelectedDate(e.target.value)}
                    className="px-2.5 py-1.5 text-xs border border-[#D8D7D2] rounded-lg font-mono-num"
                  />
                </>
              )}
              <button
                type="button"
                onClick={() => setShowDirectForm((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-[#9A6B2F] text-white text-xs font-medium rounded-lg cursor-pointer hover:bg-[#825823]"
              >
                <Plus className="w-3.5 h-3.5" />
                {showDirectForm ? 'Cerrar cita directa' : 'Nueva cita directa'}
              </button>
            </div>
          </div>

          {/* Search & Filters */}
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-2 border-t border-[#F0EFEA]">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#6B7280] absolute left-3 top-2.5" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar cliente, teléfono o código..."
                className="w-full pl-8 pr-3 py-1.5 text-xs border border-[#D8D7D2] rounded-lg"
              />
            </div>
            <select
              value={filterProId}
              onChange={(e) => setFilterProId(e.target.value)}
              className="px-3 py-1.5 text-xs border border-[#D8D7D2] rounded-lg bg-white"
            >
              <option value="all">Todos los peluqueros ({shopData.employees.length})</option>
              {shopData.employees.map((emp) => (
                <option key={emp.id} value={emp.professional_id}>
                  {emp.display_name} ({emp.role_title})
                </option>
              ))}
            </select>
            <select
              value={filterBranchId}
              onChange={(e) => setFilterBranchId(e.target.value)}
              className="px-3 py-1.5 text-xs border border-[#D8D7D2] rounded-lg bg-white"
            >
              <option value="all">Todas las sucursales ({shopData.branches.length})</option>
              {shopData.branches.map((br) => (
                <option key={br.id} value={br.id}>
                  {br.name} · {br.city}
                </option>
              ))}
            </select>
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="px-3 py-1.5 text-xs border border-[#D8D7D2] rounded-lg bg-white"
            >
              <option value="all">Todos los estados ({bookings.length})</option>
              <option value="confirmed">Confirmadas</option>
              <option value="in_progress">En silla ahora</option>
              <option value="completed">Completadas</option>
              <option value="no_show">No asistió</option>
              <option value="canceled">Canceladas</option>
            </select>
          </div>

          {/* Direct Walk-in / Phone Booking Form */}
          {showDirectForm && (
            <form
              onSubmit={handleCreateDirectBooking}
              className="p-4 bg-[#F8F8F7] border border-[#E6E5E1] rounded-xl space-y-3"
            >
              <div className="flex items-center justify-between">
                <h3 className="font-display font-semibold text-sm text-[#121316]">
                  Registrar cita de mostrador o teléfono (0% comisión)
                </h3>
              </div>
              <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <input
                  type="text"
                  required
                  value={directClientName}
                  onChange={(e) => setDirectClientName(e.target.value)}
                  placeholder="Nombre del cliente *"
                  className="px-3 py-2 text-xs border border-[#D8D7D2] rounded-lg bg-white"
                />
                <input
                  type="tel"
                  value={directClientPhone}
                  onChange={(e) => setDirectClientPhone(e.target.value)}
                  placeholder="Teléfono (opcional)"
                  className="px-3 py-2 text-xs border border-[#D8D7D2] rounded-lg bg-white"
                />
                <select
                  required
                  value={directProId}
                  onChange={(e) => setDirectProId(e.target.value)}
                  className="px-3 py-2 text-xs border border-[#D8D7D2] rounded-lg bg-white"
                >
                  <option value="">Selecciona peluquero...</option>
                  {shopData.employees.map((emp) => (
                    <option key={emp.id} value={emp.professional_id}>
                      {emp.display_name}
                    </option>
                  ))}
                </select>
                <select
                  required
                  value={directServiceId}
                  onChange={(e) => setDirectServiceId(e.target.value)}
                  className="px-3 py-2 text-xs border border-[#D8D7D2] rounded-lg bg-white"
                >
                  <option value="">Selecciona servicio...</option>
                  {shopData.services
                    .filter((s) => s.is_active !== 0)
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.duration_minutes}m · {formatEur(s.price_cents)})
                      </option>
                    ))}
                </select>
                <select
                  value={directBranchId}
                  onChange={(e) => setDirectBranchId(e.target.value)}
                  className="px-3 py-2 text-xs border border-[#D8D7D2] rounded-lg bg-white"
                >
                  {shopData.branches.map((br) => (
                    <option key={br.id} value={br.id}>
                      {br.name}
                    </option>
                  ))}
                </select>
                <input
                  type="date"
                  required
                  value={directDate}
                  onChange={(e) => setDirectDate(e.target.value)}
                  className="px-3 py-2 text-xs border border-[#D8D7D2] rounded-lg bg-white font-mono-num"
                />
                <input
                  type="time"
                  required
                  value={directTime}
                  onChange={(e) => setDirectTime(e.target.value)}
                  className="px-3 py-2 text-xs border border-[#D8D7D2] rounded-lg bg-white font-mono-num"
                />
                <input
                  type="text"
                  value={directNotes}
                  onChange={(e) => setDirectNotes(e.target.value)}
                  placeholder="Notas (ej. degradado al 0.5)"
                  className="px-3 py-2 text-xs border border-[#D8D7D2] rounded-lg bg-white"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={submittingDirect}
                  className="px-4 py-2 bg-[#121316] text-white text-xs font-medium rounded-lg cursor-pointer disabled:opacity-50"
                >
                  {submittingDirect ? 'Guardando cita...' : 'Confirmar cita en agenda'}
                </button>
              </div>
            </form>
          )}
        </div>

        {/* DAY VIEW BY HOURS */}
        {calMode === 'day' && (
          <div className="bg-white border border-[#E6E5E1] rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E6E5E1] flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display font-semibold text-[#121316] capitalize">{dayTitle}</h2>
                <p className="text-xs text-[#525866]">
                  {selectedDayBookings.length} reserva(s) filtrada(s) · Vista horaria de 09:00 a 21:00
                </p>
              </div>
              <span className="font-mono-num text-xs font-semibold text-[#9A6B2F]">
                Facturación día: {formatEur(selectedDayBookings.filter((b) => b.status !== 'canceled').reduce((acc, b) => acc + b.total_cents, 0))}
              </span>
            </div>

            <div className="divide-y divide-[#F0EFEA]">
              {HOURS_SLOTS.map((hour) => {
                const hourLabel = `${String(hour).padStart(2, '0')}:00`;
                const slotBookings = selectedDayBookings.filter((b) => new Date(b.starts_at).getHours() === hour);

                return (
                  <div key={hour} className="grid grid-cols-12 min-h-[68px]">
                    <div className="col-span-3 sm:col-span-2 p-3 bg-[#F8F8F7]/70 border-r border-[#F0EFEA] flex flex-col justify-between">
                      <span className="font-mono-num text-xs font-semibold text-[#121316]">{hourLabel}</span>
                      <button
                        type="button"
                        onClick={() => {
                          setDirectDate(selectedDate);
                          setDirectTime(hourLabel);
                          setShowDirectForm(true);
                        }}
                        className="text-[11px] text-[#9A6B2F] hover:underline text-left cursor-pointer mt-1"
                      >
                        + Agendar
                      </button>
                    </div>
                    <div className="col-span-9 sm:col-span-10 p-2.5 space-y-2">
                      {slotBookings.length === 0 ? (
                        <p className="text-[11px] text-[#9CA3AF] py-2">Franja libre</p>
                      ) : (
                        slotBookings.map((b) => {
                          const st = STATUS_LABELS[b.status] || { label: b.status, color: 'text-[#525866]' };
                          return (
                            <div
                              key={b.id}
                              className="p-3 border border-[#E6E5E1] rounded-lg bg-[#FDFCFB] flex flex-wrap items-center justify-between gap-3"
                            >
                              <div className="space-y-0.5 min-w-0">
                                <div className="flex flex-wrap items-center gap-2 text-xs">
                                  <span className="font-mono-num font-bold text-[#121316]">
                                    {formatHm(b.starts_at)}–{formatHm(b.ends_at)}
                                  </span>
                                  <span className="font-semibold text-[#121316]">{b.client_name}</span>
                                  {b.client_phone && <span className="text-[#525866] font-mono-num">({b.client_phone})</span>}
                                  <span className={`font-semibold ${st.color}`}>· {st.label}</span>
                                </div>
                                <p className="text-xs text-[#525866]">
                                  <strong className="text-[#121316]">{b.service_name}</strong> · Peluquero:{' '}
                                  <span className="font-medium text-[#121316]">{b.professional_name}</span>
                                  {b.seat_name ? ` · ${b.seat_name}` : ''}
                                  {b.branch_name ? ` · ${b.branch_name}` : ''}
                                </p>
                                {b.client_notes && <p className="text-[11px] text-[#9A6B2F]">Nota: {b.client_notes}</p>}
                              </div>
                              <div className="flex flex-col items-end gap-1.5">
                                <span className="font-mono-num text-xs font-bold text-[#121316]">
                                  {formatEur(b.total_cents)} · {b.booking_code}
                                </span>
                                {renderBookingActions(b)}
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* WEEK VIEW */}
        {calMode === 'week' && (
          <div className="bg-white border border-[#E6E5E1] rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E6E5E1] flex items-center justify-between">
              <h2 className="font-display font-semibold text-[#121316]">
                Semana del {weekDates[0]} al {weekDates[6]}
              </h2>
              <p className="text-xs text-[#525866]">Pulsa cualquier día para abrir su horario por horas</p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-7 divide-y md:divide-y-0 md:divide-x divide-[#E6E5E1]">
              {weekDates.map((ymd) => {
                const list = bookingsByDay.get(ymd) || [];
                const dObj = parseYmdLocal(ymd);
                const isSelected = ymd === selectedDate;
                const isToday = ymd === todayYmd;
                return (
                  <div
                    key={ymd}
                    className={`p-3 min-h-[220px] flex flex-col justify-between ${
                      isSelected ? 'bg-[#FBF9F5]' : 'bg-white'
                    }`}
                  >
                    <div>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedDate(ymd);
                          setCalMode('day');
                        }}
                        className="w-full text-left pb-2 mb-2 border-b border-[#F0EFEA] cursor-pointer"
                      >
                        <p className="text-[11px] uppercase tracking-wider text-[#525866]">
                          {dObj.toLocaleDateString(intlLocale, { weekday: 'short' })}
                        </p>
                        <p className={`font-mono-num text-sm font-bold ${isToday ? 'text-[#9A6B2F]' : 'text-[#121316]'}`}>
                          {dObj.getDate()} {dObj.toLocaleDateString(intlLocale, { month: 'short' })}
                        </p>
                      </button>
                      <div className="space-y-1.5">
                        {list.length === 0 ? (
                          <p className="text-[11px] text-[#9CA3AF]">Sin citas</p>
                        ) : (
                          list.map((b) => (
                            <button
                              key={b.id}
                              type="button"
                              onClick={() => {
                                setSelectedDate(ymd);
                                setCalMode('day');
                              }}
                              className="w-full text-left p-2 rounded-md border border-[#E6E5E1] bg-[#F8F8F7] hover:border-[#9A6B2F] cursor-pointer"
                            >
                              <p className="font-mono-num text-[11px] font-bold text-[#121316]">
                                {formatHm(b.starts_at)} · {b.client_name}
                              </p>
                              <p className="text-[11px] text-[#525866] truncate">{b.professional_name}</p>
                              <p className="text-[10px] text-[#9A6B2F] truncate">{b.service_name}</p>
                            </button>
                          ))
                        )}
                      </div>
                    </div>
                    {list.length > 0 && (
                      <p className="text-[11px] font-mono-num font-semibold text-[#15803D] pt-2 mt-2 border-t border-[#F0EFEA]">
                        {list.length} citas · {formatEur(list.filter((b) => b.status !== 'canceled').reduce((s, b) => s + b.total_cents, 0))}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* MONTH VIEW */}
        {calMode === 'month' && (
          <div className="bg-white border border-[#E6E5E1] rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E6E5E1] flex items-center justify-between">
              <h2 className="font-display font-semibold text-[#121316] capitalize">{monthTitle}</h2>
              <p className="text-xs text-[#525866]">Haz clic en un día para ver sus reservas hora a hora</p>
            </div>
            <div className="grid grid-cols-7 border-b border-[#E6E5E1] bg-[#F8F8F7]">
              {WEEKDAYS_UI.map((w) => (
                <div key={w.weekday} className="py-2 text-center text-[11px] font-semibold text-[#525866]">
                  {w.short}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7 divide-x divide-y divide-[#F0EFEA]">
              {monthCells.map((cell, idx) => {
                if (!cell.ymd) {
                  return <div key={`empty_${idx}`} className="min-h-[92px] bg-[#F8F8F7]/40" />;
                }
                const list = bookingsByDay.get(cell.ymd) || [];
                const isToday = cell.ymd === todayYmd;
                const isSel = cell.ymd === selectedDate;
                return (
                  <button
                    key={cell.ymd}
                    type="button"
                    onClick={() => {
                      setSelectedDate(cell.ymd!);
                      setCalMode('day');
                    }}
                    className={`min-h-[92px] p-2 text-left flex flex-col justify-between cursor-pointer transition hover:bg-[#FBF9F5] ${
                      isSel ? 'bg-[#FBF9F5]' : 'bg-white'
                    }`}
                  >
                    <span
                      className={`font-mono-num text-xs font-bold ${
                        isToday ? 'text-[#9A6B2F]' : 'text-[#121316]'
                      }`}
                    >
                      {cell.dayNum}
                    </span>
                    {list.length > 0 && (
                      <div className="space-y-0.5">
                        <p className="text-[11px] font-semibold text-[#121316]">{list.length} cita(s)</p>
                        <p className="text-[10px] font-mono-num text-[#15803D]">
                          {formatEur(list.filter((b) => b.status !== 'canceled').reduce((s, b) => s + b.total_cents, 0))}
                        </p>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* LIST VIEW */}
        {calMode === 'list' && (
          <div className="bg-white border border-[#E6E5E1] rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E6E5E1] flex items-center justify-between">
              <h2 className="font-display font-semibold text-[#121316]">
                Todas las reservas filtradas ({filteredBookings.length})
              </h2>
              <List className="w-4 h-4 text-[#525866]" />
            </div>
            <div className="divide-y divide-[#F0EFEA]">
              {filteredBookings.length === 0 ? (
                <p className="p-6 text-sm text-[#525866]">No hay reservas con esos filtros.</p>
              ) : (
                filteredBookings.map((b) => {
                  const st = STATUS_LABELS[b.status] || { label: b.status, color: 'text-[#525866]' };
                  return (
                    <div key={b.id} className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div className="space-y-0.5">
                        <p className="font-semibold text-[#121316]">
                          {b.booking_code} · {b.client_name} {b.client_phone ? `(${b.client_phone})` : ''} ·{' '}
                          <span className={st.color}>{st.label}</span>
                        </p>
                        <p className="text-[#525866]">
                          <span className="font-mono-num">{new Date(b.starts_at).toLocaleString(intlLocale)}</span> ·{' '}
                          {b.service_name} · Peluquero: <strong>{b.professional_name}</strong> ·{' '}
                          {b.seat_name || 'Sin sillón'}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-3">
                        <span className="font-mono-num font-bold text-[#121316]">{formatEur(b.total_cents)}</span>
                        {renderBookingActions(b)}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  // =====================================================================
  // 2. EQUIPO Y PELUQUEROS (ALTA, FOTO PERFIL, DATOS, HORARIO SEMANAL, BAJA)
  // =====================================================================
  if (section === 'shop_team') {
    return (
      <div className="space-y-6">
        {/* Add Barber Form */}
        <form onSubmit={handleAddEmployee} className="p-5 bg-white border border-[#E6E5E1] rounded-xl space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display font-semibold text-[#121316] flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-[#9A6B2F]" /> Agregar Peluquero al Equipo
              </h2>
              <p className="text-xs text-[#525866]">
                El nuevo profesional quedará disponible al instante en el calendario, sillones y reservas de clientes.
              </p>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-[#525866] mb-1">Nombre completo *</label>
              <input
                type="text"
                required
                value={newEmpName}
                onChange={(e) => setNewEmpName(e.target.value)}
                placeholder="Ej. Carlos Mendoza"
                className="w-full px-3 py-2 text-xs border border-[#D8D7D2] rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[#525866] mb-1">Puesto / Cargo</label>
              <input
                type="text"
                value={newEmpRole}
                onChange={(e) => setNewEmpRole(e.target.value)}
                placeholder="Ej. Master Barber"
                className="w-full px-3 py-2 text-xs border border-[#D8D7D2] rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[#525866] mb-1">Sucursal asignada</label>
              <select
                value={newEmpBranchId}
                onChange={(e) => setNewEmpBranchId(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-[#D8D7D2] rounded-lg bg-white"
              >
                {shopData.branches.map((br) => (
                  <option key={br.id} value={br.id}>
                    {br.name} ({br.city})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[#525866] mb-1">Email profesional (opcional)</label>
              <input
                type="email"
                value={newEmpEmail}
                onChange={(e) => setNewEmpEmail(e.target.value)}
                placeholder="carlos@tubarberia.es"
                className="w-full px-3 py-2 text-xs border border-[#D8D7D2] rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[#525866] mb-1">Teléfono (opcional)</label>
              <input
                type="tel"
                value={newEmpPhone}
                onChange={(e) => setNewEmpPhone(e.target.value)}
                placeholder="+34 600 000 000"
                className="w-full px-3 py-2 text-xs border border-[#D8D7D2] rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[#525866] mb-1">Años de experiencia</label>
              <input
                type="number"
                min={0}
                max={50}
                value={newEmpYears}
                onChange={(e) => setNewEmpYears(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-[#D8D7D2] rounded-lg"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-medium text-[#525866] mb-1">Especialidades (separadas por comas)</label>
              <input
                type="text"
                value={newEmpSpecs}
                onChange={(e) => setNewEmpSpecs(e.target.value)}
                placeholder="Degradados, Barba, Navaja"
                className="w-full px-3 py-2 text-xs border border-[#D8D7D2] rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[#525866] mb-1">Foto del peluquero (JPG/PNG/WebP)</label>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => setNewEmpPhoto(e.target.files?.[0] || null)}
                className="w-full text-xs text-[#525866]"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="block text-[11px] font-medium text-[#525866] mb-1">Biografía / Presentación para clientes</label>
              <input
                type="text"
                value={newEmpBio}
                onChange={(e) => setNewEmpBio(e.target.value)}
                placeholder="Especialista en fades limpios y perfilado a navaja tradicional..."
                className="w-full px-3 py-2 text-xs border border-[#D8D7D2] rounded-lg"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={addingEmp}
            className="px-4 py-2 bg-[#121316] text-white text-xs font-medium rounded-lg cursor-pointer disabled:opacity-50"
          >
            {addingEmp ? 'Agregando peluquero...' : 'Agregar peluquero al equipo'}
          </button>
        </form>

        {/* Barber List */}
        <div className="bg-white border border-[#E6E5E1] rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E6E5E1] flex items-center justify-between">
            <h2 className="font-display font-semibold text-[#121316] flex items-center gap-2">
              <Users className="w-4 h-4 text-[#9A6B2F]" /> Equipo Actual ({shopData.employees.length})
            </h2>
          </div>

          <div className="divide-y divide-[#F0EFEA]">
            {shopData.employees.length === 0 ? (
              <p className="p-6 text-sm text-[#525866]">Aún no has añadido peluqueros a tu barbería.</p>
            ) : (
              shopData.employees.map((emp) => {
                const avatar = safeImageUrl(emp.avatar_url);
                const branch = shopData.branches.find((b) => b.id === emp.branch_id);
                const empScheds = shopData.employeeSchedules.filter((s) => s.professional_id === emp.professional_id);
                const isEditing = editingEmpId === emp.id;

                return (
                  <div key={emp.id} className="p-5 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div className="flex items-start gap-4">
                        <div className="relative w-16 h-16 rounded-xl border border-[#E6E5E1] bg-[#F8F8F7] overflow-hidden shrink-0 flex items-center justify-center">
                          {avatar ? (
                            <img src={avatar} alt={emp.display_name} className="w-full h-full object-cover" />
                          ) : (
                            <span className="font-display font-bold text-lg text-[#9A6B2F]">{initialsOf(emp.display_name)}</span>
                          )}
                        </div>
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-display font-semibold text-[#121316]">{emp.display_name}</p>
                            <span className="text-xs text-[#9A6B2F] font-medium">· {emp.role_title}</span>
                            <span className={`text-xs font-medium ${emp.can_accept_bookings ? 'text-[#15803D]' : 'text-[#B45309]'}`}>
                              · {emp.can_accept_bookings ? 'Acepta reservas' : 'Agenda pausada'}
                            </span>
                          </div>
                          <p className="text-xs text-[#525866]">
                            {branch ? `${branch.name} (${branch.city})` : 'Sucursal principal'}
                            {emp.user_email && !emp.user_email.endsWith('.local') ? ` · ${emp.user_email}` : ''}
                            {emp.user_phone ? ` · ${emp.user_phone}` : ''}
                          </p>
                          {emp.bio && <p className="text-xs text-[#525866] max-w-2xl">{emp.bio}</p>}
                          <p className="text-[11px] font-mono-num text-[#6B7280]">
                            Días activos: {empScheds.length} días/sem · {emp.years_experience} años exp. · ★ {Number(emp.rating_avg || 5).toFixed(1)}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <label className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#D8D7D2] rounded-lg text-xs font-medium text-[#121316] cursor-pointer hover:bg-[#F8F8F7]">
                          <Camera className="w-3.5 h-3.5" />
                          {uploadingId === emp.id ? 'Subiendo...' : 'Cambiar foto'}
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            className="hidden"
                            onChange={(e) => handleUploadEmpAvatar(emp.id, e)}
                          />
                        </label>
                        {onStartChat && (
                          <button
                            type="button"
                            onClick={() =>
                              onStartChat({
                                professionalId: emp.professional_id,
                                contextType: 'team',
                                contextLabel: emp.display_name,
                              })
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#D8D7D2] text-[#121316] rounded-lg text-xs font-medium cursor-pointer hover:border-[#121316]"
                          >
                            <MessageSquare className="w-3.5 h-3.5" />
                            Mensaje
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => startEditEmployee(emp)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#121316] text-white rounded-lg text-xs font-medium cursor-pointer"
                        >
                          <Clock className="w-3.5 h-3.5" />
                          {isEditing ? 'Cerrar edición' : 'Editar datos y horario'}
                        </button>
                        {confirmRemoveEmpId === emp.id ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => removeEmployee(emp.id)}
                              className="px-2.5 py-1.5 bg-[#DC2626] text-white rounded-lg text-xs font-medium cursor-pointer"
                            >
                              Confirmar baja
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmRemoveEmpId(null)}
                              className="px-2.5 py-1.5 border border-[#D8D7D2] rounded-lg text-xs cursor-pointer"
                            >
                              Cancelar
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmRemoveEmpId(emp.id)}
                            className="p-1.5 border border-[#D8D7D2] text-[#DC2626] rounded-lg cursor-pointer hover:bg-[#FEE2E2]/40"
                            title="Dar de baja"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Inline Edit Profile + Weekly Schedule */}
                    {isEditing && (
                      <div className="p-4 bg-[#F8F8F7] border border-[#E6E5E1] rounded-xl space-y-4">
                        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                          <div>
                            <label className="block text-[11px] font-medium text-[#525866] mb-1">Nombre visible</label>
                            <input
                              type="text"
                              value={editEmpName}
                              onChange={(e) => setEditEmpName(e.target.value)}
                              className="w-full px-3 py-1.5 text-xs border border-[#D8D7D2] rounded-lg bg-white"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium text-[#525866] mb-1">Cargo</label>
                            <input
                              type="text"
                              value={editEmpRole}
                              onChange={(e) => setEditEmpRole(e.target.value)}
                              className="w-full px-3 py-1.5 text-xs border border-[#D8D7D2] rounded-lg bg-white"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium text-[#525866] mb-1">Sucursal</label>
                            <select
                              value={editEmpBranchId}
                              onChange={(e) => setEditEmpBranchId(e.target.value)}
                              className="w-full px-3 py-1.5 text-xs border border-[#D8D7D2] rounded-lg bg-white"
                            >
                              {shopData.branches.map((br) => (
                                <option key={br.id} value={br.id}>
                                  {br.name}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium text-[#525866] mb-1">Años experiencia</label>
                            <input
                              type="number"
                              min={0}
                              value={editEmpYears}
                              onChange={(e) => setEditEmpYears(e.target.value)}
                              className="w-full px-3 py-1.5 text-xs border border-[#D8D7D2] rounded-lg bg-white"
                            />
                          </div>
                          <div className="sm:col-span-2">
                            <label className="block text-[11px] font-medium text-[#525866] mb-1">Especialidades</label>
                            <input
                              type="text"
                              value={editEmpSpecs}
                              onChange={(e) => setEditEmpSpecs(e.target.value)}
                              className="w-full px-3 py-1.5 text-xs border border-[#D8D7D2] rounded-lg bg-white"
                            />
                          </div>
                          <div className="sm:col-span-2">
                            <label className="block text-[11px] font-medium text-[#525866] mb-1">Biografía</label>
                            <input
                              type="text"
                              value={editEmpBio}
                              onChange={(e) => setEditEmpBio(e.target.value)}
                              className="w-full px-3 py-1.5 text-xs border border-[#D8D7D2] rounded-lg bg-white"
                            />
                          </div>
                          <label className="flex items-center gap-2 text-xs font-medium text-[#121316] pt-4 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={editEmpCanBook}
                              onChange={(e) => setEditEmpCanBook(e.target.checked)}
                            />
                            Acepta nuevas reservas online
                          </label>
                        </div>

                        <div className="pt-3 border-t border-[#E6E5E1] space-y-2">
                          <h4 className="text-xs font-semibold text-[#121316]">Horario semanal de trabajo (Lunes a Domingo)</h4>
                          <div className="space-y-1.5">
                            {editDays.map((d, idx) => (
                              <div key={d.weekday} className="grid grid-cols-12 items-center gap-2 text-xs bg-white p-2 rounded-lg border border-[#E6E5E1]">
                                <label className="col-span-12 sm:col-span-3 flex items-center gap-2 font-medium text-[#121316] cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={d.enabled}
                                    onChange={(e) =>
                                      setEditDays((prev) =>
                                        prev.map((row, rIdx) => (rIdx === idx ? { ...row, enabled: e.target.checked } : row))
                                      )
                                    }
                                  />
                                  {d.label}
                                </label>
                                {d.enabled ? (
                                  <>
                                    <div className="col-span-6 sm:col-span-2">
                                      <span className="text-[10px] text-[#525866] block">Entrada</span>
                                      <input
                                        type="time"
                                        value={d.start_time}
                                        onChange={(e) =>
                                          setEditDays((prev) =>
                                            prev.map((row, rIdx) => (rIdx === idx ? { ...row, start_time: e.target.value } : row))
                                          )
                                        }
                                        className="w-full px-2 py-1 border border-[#D8D7D2] rounded font-mono-num"
                                      />
                                    </div>
                                    <div className="col-span-6 sm:col-span-2">
                                      <span className="text-[10px] text-[#525866] block">Salida</span>
                                      <input
                                        type="time"
                                        value={d.end_time}
                                        onChange={(e) =>
                                          setEditDays((prev) =>
                                            prev.map((row, rIdx) => (rIdx === idx ? { ...row, end_time: e.target.value } : row))
                                          )
                                        }
                                        className="w-full px-2 py-1 border border-[#D8D7D2] rounded font-mono-num"
                                      />
                                    </div>
                                    <div className="col-span-6 sm:col-span-2">
                                      <span className="text-[10px] text-[#525866] block">Descanso ini.</span>
                                      <input
                                        type="time"
                                        value={d.break_start}
                                        onChange={(e) =>
                                          setEditDays((prev) =>
                                            prev.map((row, rIdx) => (rIdx === idx ? { ...row, break_start: e.target.value } : row))
                                          )
                                        }
                                        className="w-full px-2 py-1 border border-[#D8D7D2] rounded font-mono-num"
                                      />
                                    </div>
                                    <div className="col-span-6 sm:col-span-3">
                                      <span className="text-[10px] text-[#525866] block">Descanso fin</span>
                                      <input
                                        type="time"
                                        value={d.break_end}
                                        onChange={(e) =>
                                          setEditDays((prev) =>
                                            prev.map((row, rIdx) => (rIdx === idx ? { ...row, break_end: e.target.value } : row))
                                          )
                                        }
                                        className="w-full px-2 py-1 border border-[#D8D7D2] rounded font-mono-num"
                                      />
                                    </div>
                                  </>
                                ) : (
                                  <span className="col-span-9 text-[11px] text-[#9CA3AF]">Día libre</span>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>

                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingEmpId(null)}
                            className="px-3 py-1.5 border border-[#D8D7D2] rounded-lg text-xs cursor-pointer"
                          >
                            Cancelar
                          </button>
                          <button
                            type="button"
                            onClick={() => saveEditEmployee(emp.id)}
                            className="inline-flex items-center gap-1.5 px-4 py-1.5 bg-[#121316] text-white rounded-lg text-xs font-medium cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" /> Guardar cambios y horario
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    );
  }

  // =====================================================================
  // 3. MI BARBERÍA, FOTOS, SUCURSALES Y SILLONES
  // =====================================================================
  if (section === 'shop_infra') {
    const logoUrl = safeImageUrl(String(shopData.shop.logo_url || ''));
    const coverUrl = safeImageUrl(String(shopData.shop.cover_url || ''));

    return (
      <div className="space-y-6">
        {/* Barbershop Profile & Photos */}
        <div className="bg-white border border-[#E6E5E1] rounded-xl overflow-hidden">
          <div className="relative h-40 bg-[#121316]">
            {coverUrl && <img src={coverUrl} alt="Portada barbería" className="w-full h-full object-cover opacity-85" />}
            <label className="absolute right-4 bottom-3 inline-flex items-center gap-1.5 px-3 py-1.5 bg-white/95 text-[#121316] rounded-lg text-xs font-medium cursor-pointer shadow-sm">
              <Camera className="w-3.5 h-3.5" />
              {uploadingId === 'shop_cover' ? 'Subiendo portada...' : 'Cambiar foto de portada'}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => handleUploadShopMedia('cover', e)}
              />
            </label>
          </div>

          <div className="p-5 space-y-5">
            <div className="flex flex-wrap items-center gap-4 -mt-12 relative z-10">
              <div className="w-20 h-20 rounded-2xl border-2 border-white bg-[#F8F8F7] shadow-sm overflow-hidden flex items-center justify-center">
                {logoUrl ? (
                  <img src={logoUrl} alt="Logo barbería" className="w-full h-full object-cover" />
                ) : (
                  <Store className="w-7 h-7 text-[#9A6B2F]" />
                )}
              </div>
              <div className="pt-6 sm:pt-8 flex flex-wrap items-center gap-3">
                <div>
                  <h2 className="font-display font-bold text-lg text-[#121316]">{String(shopData.shop.name || '')}</h2>
                  <p className="text-xs text-[#525866]">Imagen pública y datos de contacto de tu establecimiento</p>
                </div>
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#D8D7D2] rounded-lg text-xs font-medium cursor-pointer hover:bg-[#F8F8F7]">
                  <Camera className="w-3.5 h-3.5" />
                  {uploadingId === 'shop_logo' ? 'Subiendo logo...' : 'Cambiar foto de perfil'}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={(e) => handleUploadShopMedia('logo', e)}
                  />
                </label>
              </div>
            </div>

            <form onSubmit={handleSaveShopProfile} className="grid sm:grid-cols-2 gap-3 pt-2 border-t border-[#F0EFEA]">
              <div>
                <label className="block text-[11px] font-medium text-[#525866] mb-1">Nombre de la barbería</label>
                <input
                  type="text"
                  required
                  value={shopName}
                  onChange={(e) => setShopName(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-[#D8D7D2] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#525866] mb-1">Teléfono / WhatsApp público</label>
                <input
                  type="tel"
                  value={shopPhone}
                  onChange={(e) => setShopPhone(e.target.value)}
                  placeholder="+34 600 000 000"
                  className="w-full px-3 py-2 text-xs border border-[#D8D7D2] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#525866] mb-1">Email de contacto</label>
                <input
                  type="email"
                  value={shopEmail}
                  onChange={(e) => setShopEmail(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-[#D8D7D2] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#525866] mb-1">Instagram (@usuario)</label>
                <input
                  type="text"
                  value={shopInstagram}
                  onChange={(e) => setShopInstagram(e.target.value)}
                  placeholder="@tubarberia"
                  className="w-full px-3 py-2 text-xs border border-[#D8D7D2] rounded-lg"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-medium text-[#525866] mb-1">Descripción para clientes</label>
                <textarea
                  rows={2}
                  value={shopDesc}
                  onChange={(e) => setShopDesc(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-[#D8D7D2] rounded-lg"
                />
              </div>
              <div className="sm:col-span-2 pt-2 border-t border-[#F0EFEA] space-y-2">
                <label className="block text-[11px] font-semibold text-[#121316]">
                  Métodos de pago aceptados en el establecimiento
                </label>
                <div className="flex flex-wrap gap-3 text-xs">
                  {(
                    [
                      { code: 'cash', label: 'Efectivo' },
                      { code: 'card', label: 'Tarjeta (TPV en el local)' },
                      { code: 'bizum', label: 'Bizum' },
                    ] as const
                  ).map((item) => {
                    const checked = acceptedMethods.includes(item.code);
                    return (
                      <label
                        key={item.code}
                        className={`inline-flex items-center gap-2 px-3 py-2 rounded-lg border cursor-pointer ${
                          checked ? 'border-[#121316] bg-[#FAF7F2] text-[#121316] font-medium' : 'border-[#D8D7D2] text-[#525866]'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setAcceptedMethods((prev) => Array.from(new Set([...prev, item.code])));
                            } else {
                              setAcceptedMethods((prev) => (prev.length > 1 ? prev.filter((m) => m !== item.code) : prev));
                            }
                          }}
                        />
                        <span>{item.label}</span>
                      </label>
                    );
                  })}
                </div>
                <p className="text-[11px] text-[#525866]">
                  Los clientes abonarán el importe presencialmente en tu local mediante los métodos que actives aquí.
                </p>
              </div>
              <div className="sm:col-span-2 flex justify-end">
                <button
                  type="submit"
                  disabled={savingShopProfile}
                  className="px-4 py-2 bg-[#121316] text-white text-xs font-medium rounded-lg cursor-pointer disabled:opacity-50"
                >
                  {savingShopProfile ? 'Guardando...' : 'Guardar perfil y métodos de pago'}
                </button>
              </div>
            </form>
          </div>
        </div>

        {/* Branches & Opening Hours */}
        <div className="bg-white border border-[#E6E5E1] rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E6E5E1]">
            <h2 className="font-display font-semibold text-[#121316] flex items-center gap-2">
              <MapPin className="w-4 h-4 text-[#9A6B2F]" /> Sucursales y Horarios de Apertura ({shopData.branches.length})
            </h2>
          </div>
          <div className="divide-y divide-[#F0EFEA]">
            {shopData.branches.map((br) => {
              const isEd = editingBranchId === br.id;
              return (
                <div key={br.id} className="p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold text-sm text-[#121316]">
                        {br.name} {br.is_primary ? '· Sede principal' : ''}
                      </p>
                      <p className="text-xs text-[#525866]">
                        {br.address_line}, {br.postal_code} {br.city} {br.phone ? `· ${br.phone}` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => startEditBranch(br)}
                      className="px-3 py-1.5 border border-[#D8D7D2] rounded-lg text-xs font-medium cursor-pointer hover:bg-[#F8F8F7]"
                    >
                      {isEd ? 'Cerrar' : 'Editar dirección y horario'}
                    </button>
                  </div>

                  {isEd && (
                    <div className="p-4 bg-[#F8F8F7] border border-[#E6E5E1] rounded-xl space-y-3">
                      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
                        <input
                          type="text"
                          value={ebName}
                          onChange={(e) => setEbName(e.target.value)}
                          placeholder="Nombre sede"
                          className="px-3 py-1.5 border border-[#D8D7D2] rounded-lg bg-white"
                        />
                        <input
                          type="text"
                          value={ebAddr}
                          onChange={(e) => setEbAddr(e.target.value)}
                          placeholder="Dirección"
                          className="px-3 py-1.5 border border-[#D8D7D2] rounded-lg bg-white"
                        />
                        <input
                          type="text"
                          value={ebCity}
                          onChange={(e) => setEbCity(e.target.value)}
                          placeholder="Ciudad"
                          className="px-3 py-1.5 border border-[#D8D7D2] rounded-lg bg-white"
                        />
                        <input
                          type="text"
                          value={ebPostal}
                          onChange={(e) => setEbPostal(e.target.value)}
                          placeholder="Código postal"
                          className="px-3 py-1.5 border border-[#D8D7D2] rounded-lg bg-white"
                        />
                        <input
                          type="text"
                          value={ebPhone}
                          onChange={(e) => setEbPhone(e.target.value)}
                          placeholder="Teléfono sede"
                          className="px-3 py-1.5 border border-[#D8D7D2] rounded-lg bg-white"
                        />
                      </div>
                      <div className="space-y-2 pt-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-medium text-[#121316] flex items-center gap-1.5">
                            <MapPin className="w-3.5 h-3.5 text-[#9A6B2F]" />
                            Ubicación exacta en mapa (haz clic en el mapa para ajustar el pin)
                          </span>
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={locatingBranch}
                              onClick={() => locateBranchCoords('edit')}
                              className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-[#D8D7D2] rounded-lg text-[11px] font-medium hover:border-[#121316] cursor-pointer"
                            >
                              <Search className="w-3 h-3" /> Ubicar dirección
                            </button>
                            <button
                              type="button"
                              disabled={locatingBranch}
                              onClick={() => useGpsForBranch('edit')}
                              className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-[#D8D7D2] rounded-lg text-[11px] font-medium hover:border-[#121316] cursor-pointer"
                            >
                              <Navigation className="w-3 h-3" /> Usar mi GPS
                            </button>
                          </div>
                        </div>
                        {ebLat !== null && ebLng !== null && (
                          <InteractiveMap
                            heightClassName="h-[230px]"
                            defaultZoom={16}
                            showCoverageCircles={false}
                            markers={[
                              {
                                id: br.id,
                                kind: 'branch',
                                title: ebName || br.name,
                                subtitle: `${ebAddr}, ${ebCity}`,
                                city: ebCity,
                                lat: ebLat,
                                lng: ebLng,
                              },
                            ]}
                            onPickLocation={(lat, lng) => {
                              setEbLat(lat);
                              setEbLng(lng);
                            }}
                          />
                        )}
                        <p className="text-[11px] font-mono-num text-[#525866]">
                          {ebLat !== null && ebLng !== null
                            ? `Coordenadas: ${ebLat.toFixed(5)}, ${ebLng.toFixed(5)}`
                            : 'Sin coordenadas guardadas todavía; se calcularán automáticamente al guardar.'}
                        </p>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
                        {WEEKDAYS_UI.map((w) => (
                          <div key={w.key} className="bg-white p-2 rounded-lg border border-[#E6E5E1] text-xs">
                            <span className="block font-medium text-[#121316] mb-1">{w.short}</span>
                            <input
                              type="text"
                              value={ebHours[w.key] || ''}
                              onChange={(e) => setEbHours((prev) => ({ ...prev, [w.key]: e.target.value }))}
                              placeholder="09:30-20:30 o closed"
                              className="w-full px-2 py-1 text-[11px] font-mono-num border border-[#D8D7D2] rounded"
                            />
                          </div>
                        ))}
                      </div>
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() => saveEditBranch(br.id)}
                          className="px-4 py-1.5 bg-[#121316] text-white text-xs font-medium rounded-lg cursor-pointer"
                        >
                          Guardar sucursal
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Add Branch + Seats Management */}
        <div className="grid md:grid-cols-2 gap-6">
          <form onSubmit={createBranch} className="p-5 bg-white border border-[#E6E5E1] rounded-xl space-y-3">
            <h2 className="font-display font-semibold text-[#121316]">Añadir Nueva Sucursal</h2>
            <input
              type="text"
              required
              value={branchName}
              onChange={(e) => setBranchName(e.target.value)}
              placeholder="Nombre sede (ej. Sede Centro)"
              className="w-full px-3 py-2 text-xs border border-[#D8D7D2] rounded-lg"
            />
            <input
              type="text"
              required
              value={branchAddr}
              onChange={(e) => setBranchAddr(e.target.value)}
              placeholder="Dirección completa"
              className="w-full px-3 py-2 text-xs border border-[#D8D7D2] rounded-lg"
            />
            <div className="grid grid-cols-2 gap-2.5">
              <input
                type="text"
                required
                value={branchCity}
                onChange={(e) => setBranchCity(e.target.value)}
                placeholder="Ciudad"
                className="px-3 py-2 text-xs border border-[#D8D7D2] rounded-lg"
              />
              <input
                type="text"
                value={branchPostal}
                onChange={(e) => setBranchPostal(e.target.value)}
                placeholder="Código postal"
                className="px-3 py-2 text-xs border border-[#D8D7D2] rounded-lg"
              />
            </div>
            <input
              type="tel"
              value={branchPhone}
              onChange={(e) => setBranchPhone(e.target.value)}
              placeholder="Teléfono de la sucursal"
              className="w-full px-3 py-2 text-xs border border-[#D8D7D2] rounded-lg"
            />
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={locatingBranch}
                onClick={() => locateBranchCoords('new')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-[#D8D7D2] rounded-lg text-[11px] font-medium hover:border-[#121316] cursor-pointer"
              >
                <Search className="w-3 h-3" /> Previsualizar en mapa
              </button>
              <button
                type="button"
                disabled={locatingBranch}
                onClick={() => useGpsForBranch('new')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-[#D8D7D2] rounded-lg text-[11px] font-medium hover:border-[#121316] cursor-pointer"
              >
                <Navigation className="w-3 h-3" /> Usar mi GPS
              </button>
            </div>
            {branchLat !== null && branchLng !== null && (
              <div className="space-y-1">
                <InteractiveMap
                  heightClassName="h-[190px]"
                  defaultZoom={16}
                  showCoverageCircles={false}
                  markers={[
                    {
                      id: 'new-branch',
                      kind: 'branch',
                      title: branchName || 'Nueva sucursal',
                      subtitle: `${branchAddr}, ${branchCity}`,
                      city: branchCity,
                      lat: branchLat,
                      lng: branchLng,
                    },
                  ]}
                  onPickLocation={(lat, lng) => {
                    setBranchLat(lat);
                    setBranchLng(lng);
                  }}
                />
                <p className="text-[11px] font-mono-num text-[#525866]">
                  Pin fijado: {branchLat.toFixed(5)}, {branchLng.toFixed(5)} (clic en el mapa para moverlo)
                </p>
              </div>
            )}
            <button type="submit" className="px-4 py-2 bg-[#121316] text-white text-xs font-medium rounded-lg cursor-pointer">
              Crear sucursal
            </button>
          </form>

          <div className="p-5 bg-white border border-[#E6E5E1] rounded-xl space-y-4">
            <form onSubmit={createSeat} className="space-y-3">
              <div>
                <h2 className="font-display font-semibold text-[#121316]">Añadir Silla / Puesto de Trabajo</h2>
                <p className="text-[11px] text-[#525866] mt-0.5">
                  Cada silla debe ir asignada a un peluquero del equipo. Sin persona no hay silla.
                </p>
              </div>

              {shopData.employees.length === 0 ? (
                <div className="p-3.5 bg-[#FEF3C7]/40 border border-[#F59E0B]/40 rounded-lg space-y-2">
                  <p className="text-xs text-[#92400E] font-medium">
                    No tienes ningún peluquero en el equipo. Agrega primero a la persona antes de crear una silla.
                  </p>
                  {onNavigateSection && (
                    <button
                      type="button"
                      onClick={() => onNavigateSection('shop_team')}
                      className="px-3 py-1.5 bg-[#121316] text-white text-xs font-medium rounded-lg cursor-pointer"
                    >
                      Ir a Equipo y Peluqueros
                    </button>
                  )}
                </div>
              ) : (
                <>
                  <div>
                    <label className="block text-[11px] font-medium text-[#525866] mb-1">Peluquero asignado *</label>
                    <select
                      required
                      value={seatProId}
                      onChange={(e) => {
                        const nextProId = e.target.value;
                        setSeatProId(nextProId);
                        const matched = shopData.employees.find((emp) => emp.professional_id === nextProId);
                        if (matched) setSeatBranchId(matched.branch_id);
                      }}
                      className="w-full px-3 py-2 text-xs border border-[#D8D7D2] rounded-lg bg-white"
                    >
                      <option value="">Selecciona un peluquero...</option>
                      {shopData.employees.map((emp) => (
                        <option key={emp.id} value={emp.professional_id}>
                          {emp.display_name} ({emp.role_title})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#525866] mb-1">Sucursal</label>
                    <select
                      value={seatBranchId}
                      onChange={(e) => setSeatBranchId(e.target.value)}
                      className="w-full px-3 py-2 text-xs border border-[#D8D7D2] rounded-lg bg-white"
                    >
                      {shopData.branches.map((br) => (
                        <option key={br.id} value={br.id}>
                          {br.name} ({br.city})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      required
                      value={seatCode}
                      onChange={(e) => setSeatCode(e.target.value)}
                      placeholder="Código (ej. SILLON-03)"
                      className="px-3 py-2 text-xs border border-[#D8D7D2] rounded-lg font-mono-num"
                    />
                    <input
                      type="text"
                      required
                      value={seatName}
                      onChange={(e) => setSeatName(e.target.value)}
                      placeholder="Nombre descriptivo"
                      className="px-3 py-2 text-xs border border-[#D8D7D2] rounded-lg"
                    />
                  </div>
                  <button type="submit" className="px-4 py-2 bg-[#121316] text-white text-xs font-medium rounded-lg cursor-pointer">
                    Añadir silla
                  </button>
                </>
              )}
            </form>

            <div className="pt-3 border-t border-[#F0EFEA] space-y-2">
              <h3 className="text-xs font-semibold text-[#121316]">Sillas registradas ({shopData.seats.length})</h3>
              {shopData.seats.length === 0 ? (
                <p className="text-xs text-[#525866]">No hay sillas registradas todavía.</p>
              ) : (
                shopData.seats.map((st) => {
                  const br = shopData.branches.find((b) => b.id === st.branch_id);
                  let assignedIds: string[] = [];
                  try {
                    assignedIds = JSON.parse(st.allowed_professional_ids_json || '[]') as string[];
                  } catch {
                    assignedIds = [];
                  }
                  const primaryProId = assignedIds[0] || '';
                  const assignedEmp = shopData.employees.find((e) => e.professional_id === primaryProId);

                  return (
                    <div key={st.id} className="p-3 border border-[#E6E5E1] rounded-lg space-y-2 text-xs bg-[#FDFCFB]">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="font-mono-num font-semibold text-[#121316]">{st.code}</span> · {st.name}
                          {br ? <span className="text-[#525866]"> ({br.name})</span> : null}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => toggleSeatStatus(st)}
                            className={`px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer border ${
                              st.status === 'active'
                                ? 'border-[#15803D] text-[#15803D]'
                                : 'border-[#B45309] text-[#B45309]'
                            }`}
                          >
                            {st.status === 'active' ? 'Activa' : 'Mantenimiento'}
                          </button>
                          {confirmDeleteSeatId === st.id ? (
                            <>
                              <button
                                type="button"
                                onClick={() => deleteSeat(st.id)}
                                className="px-2.5 py-1 bg-[#DC2626] text-white rounded text-[11px] font-medium cursor-pointer"
                              >
                                Confirmar
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteSeatId(null)}
                                className="px-2 py-1 border border-[#D8D7D2] rounded text-[11px] cursor-pointer"
                              >
                                No
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteSeatId(st.id)}
                              className="p-1.5 border border-[#D8D7D2] text-[#DC2626] rounded cursor-pointer hover:bg-[#FEE2E2]/40"
                              title="Borrar silla"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-[#F0EFEA]">
                        <span className="text-[11px] text-[#525866]">Peluquero asignado:</span>
                        {shopData.employees.length > 0 ? (
                          <select
                            value={primaryProId}
                            onChange={(e) => e.target.value && reassignSeatPro(st.id, e.target.value)}
                            className="px-2 py-1 text-[11px] border border-[#D8D7D2] rounded bg-white font-medium text-[#121316]"
                          >
                            {!assignedEmp && <option value="">Sin persona asignada (selecciona o borra)</option>}
                            {shopData.employees.map((emp) => (
                              <option key={emp.id} value={emp.professional_id}>
                                {emp.display_name}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="text-[11px] text-[#DC2626] font-medium">
                            Sin peluquero en equipo — borra la silla o agrega personal
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // =====================================================================
  // 4. SERVICIOS Y CUPONES
  // =====================================================================
  if (section === 'shop_catalog') {
    return (
      <div className="space-y-6">
        <div className="grid md:grid-cols-2 gap-6">
          <form onSubmit={createService} className="p-5 bg-white border border-[#E6E5E1] rounded-xl space-y-3">
            <h2 className="font-display font-semibold text-[#121316] flex items-center gap-2">
              <Scissors className="w-4 h-4 text-[#9A6B2F]" /> Nuevo Servicio de Barbería
            </h2>
            <input
              type="text"
              required
              value={svcName}
              onChange={(e) => setSvcName(e.target.value)}
              placeholder="Nombre (ej. Corte Fade + Barba Vapor)"
              className="w-full px-3 py-2 text-xs border border-[#D8D7D2] rounded-lg"
            />
            <div className="grid grid-cols-3 gap-2.5">
              <select
                value={svcCat}
                onChange={(e) => setSvcCat(e.target.value)}
                className="px-3 py-2 text-xs border border-[#D8D7D2] rounded-lg bg-white"
              >
                <option value="Degradados">Degradados</option>
                <option value="Barba">Barba</option>
                <option value="Corte + Barba">Corte + Barba</option>
                <option value="Afeitado">Afeitado</option>
                <option value="Coloración">Coloración</option>
                <option value="Tratamientos">Tratamientos</option>
              </select>
              <input
                type="number"
                required
                min={5}
                step="0.5"
                value={svcPrice}
                onChange={(e) => setSvcPrice(e.target.value)}
                placeholder="Precio (€)"
                className="px-3 py-2 text-xs border border-[#D8D7D2] rounded-lg font-mono-num"
              />
              <input
                type="number"
                required
                min={10}
                step={5}
                value={svcMins}
                onChange={(e) => setSvcMins(e.target.value)}
                placeholder="Minutos"
                className="px-3 py-2 text-xs border border-[#D8D7D2] rounded-lg font-mono-num"
              />
            </div>
            <input
              type="text"
              value={svcDesc}
              onChange={(e) => setSvcDesc(e.target.value)}
              placeholder="Descripción breve (opcional)"
              className="w-full px-3 py-2 text-xs border border-[#D8D7D2] rounded-lg"
            />
            <button type="submit" className="px-4 py-2 bg-[#121316] text-white text-xs font-medium rounded-lg cursor-pointer">
              Añadir servicio
            </button>
          </form>

          <form onSubmit={createPromo} className="p-5 bg-white border border-[#E6E5E1] rounded-xl space-y-3">
            <h2 className="font-display font-semibold text-[#121316]">Crear Promoción o Cupón</h2>
            <input
              type="text"
              required
              value={promoTitle}
              onChange={(e) => setPromoTitle(e.target.value)}
              placeholder="Título de la promoción"
              className="w-full px-3 py-2 text-xs border border-[#D8D7D2] rounded-lg"
            />
            <div className="grid grid-cols-2 gap-3">
              <input
                type="number"
                required
                min={5}
                max={80}
                value={promoDiscount}
                onChange={(e) => setPromoDiscount(e.target.value)}
                placeholder="% dto"
                className="px-3 py-2 text-xs border border-[#D8D7D2] rounded-lg font-mono-num"
              />
              <input
                type="text"
                required
                value={promoCode}
                onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                placeholder="Código (ej. OTONO20)"
                className="px-3 py-2 text-xs font-mono-num border border-[#D8D7D2] rounded-lg"
              />
            </div>
            <button type="submit" className="px-4 py-2 bg-[#121316] text-white text-xs font-medium rounded-lg cursor-pointer">
              Activar cupón
            </button>
            {shopData.promotions.length > 0 && (
              <div className="pt-2 border-t border-[#F0EFEA] space-y-1">
                {shopData.promotions.map((pr) => (
                  <div key={pr.id} className="flex justify-between text-xs">
                    <span>{pr.title}</span>
                    <span className="font-mono-num font-bold text-[#9A6B2F]">
                      {pr.coupon_code} (-{pr.discount_percent}%)
                    </span>
                  </div>
                ))}
              </div>
            )}
          </form>
        </div>

        {/* Services List with Inline Edit/Pause/Delete */}
        <div className="bg-white border border-[#E6E5E1] rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E6E5E1]">
            <h2 className="font-display font-semibold text-[#121316]">Carta de Servicios ({shopData.services.length})</h2>
          </div>
          <div className="divide-y divide-[#F0EFEA]">
            {shopData.services.map((s) => {
              const isEd = editingSvcId === s.id;
              return (
                <div key={s.id} className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                  {isEd ? (
                    <div className="flex flex-wrap items-center gap-2 w-full">
                      <input
                        type="text"
                        value={editSvcName}
                        onChange={(e) => setEditSvcName(e.target.value)}
                        className="flex-1 min-w-[160px] px-2.5 py-1.5 border border-[#D8D7D2] rounded-lg"
                      />
                      <input
                        type="number"
                        step="0.5"
                        value={editSvcPrice}
                        onChange={(e) => setEditSvcPrice(e.target.value)}
                        className="w-24 px-2.5 py-1.5 border border-[#D8D7D2] rounded-lg font-mono-num"
                      />
                      <input
                        type="number"
                        step={5}
                        value={editSvcMins}
                        onChange={(e) => setEditSvcMins(e.target.value)}
                        className="w-24 px-2.5 py-1.5 border border-[#D8D7D2] rounded-lg font-mono-num"
                      />
                      <button
                        type="button"
                        onClick={() => saveEditService(s.id)}
                        className="px-3 py-1.5 bg-[#121316] text-white rounded-lg cursor-pointer"
                      >
                        Guardar
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingSvcId(null)}
                        className="px-3 py-1.5 border border-[#D8D7D2] rounded-lg cursor-pointer"
                      >
                        Cancelar
                      </button>
                    </div>
                  ) : (
                    <>
                      <div>
                        <p className="font-semibold text-[#121316]">
                          {s.name} <span className="text-[#525866] font-normal">· {s.category}</span>
                        </p>
                        <p className="text-[#525866] font-mono-num">
                          {s.duration_minutes} min · {formatEur(s.price_cents)} ·{' '}
                          <span className={s.is_active === 0 ? 'text-[#B45309]' : 'text-[#15803D]'}>
                            {s.is_active === 0 ? 'Pausado' : 'Activo'}
                          </span>
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingSvcId(s.id);
                            setEditSvcName(s.name);
                            setEditSvcPrice(String(s.price_cents / 100));
                            setEditSvcMins(String(s.duration_minutes));
                          }}
                          className="px-2.5 py-1 border border-[#D8D7D2] rounded-md cursor-pointer hover:bg-[#F8F8F7]"
                        >
                          Editar
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleServiceActive(s)}
                          className="px-2.5 py-1 border border-[#D8D7D2] rounded-md cursor-pointer hover:bg-[#F8F8F7]"
                        >
                          {s.is_active === 0 ? 'Activar' : 'Pausar'}
                        </button>
                        {confirmDeleteSvcId === s.id ? (
                          <>
                            <button
                              type="button"
                              onClick={() => deleteService(s.id)}
                              className="px-2.5 py-1 bg-[#DC2626] text-white rounded-md cursor-pointer"
                            >
                              Confirmar
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteSvcId(null)}
                              className="px-2 py-1 border border-[#D8D7D2] rounded-md cursor-pointer"
                            >
                              No
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteSvcId(s.id)}
                            className="p-1.5 border border-[#D8D7D2] text-[#DC2626] rounded-md cursor-pointer"
                            title="Eliminar servicio"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // =====================================================================
  // 5. CLIENTES Y RESEÑAS DE LA BARBERÍA
  // =====================================================================
  if (section === 'shop_clients') {
    const clients = shopData.clients || [];
    const reviews = shopData.reviews || [];
    const q = clientSearch.trim().toLowerCase();
    const filteredClients = clients.filter(
      (c) => !q || `${c.full_name} ${c.phone || ''} ${c.email} ${c.preferred_cut_notes || ''}`.toLowerCase().includes(q)
    );

    return (
      <div className="space-y-6">
        <div className="bg-white border border-[#E6E5E1] rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E6E5E1] flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display font-semibold text-[#121316]">Cartera de Clientes de la Barbería ({clients.length})</h2>
              <p className="text-xs text-[#525866]">Consulta visitas, gasto acumulado, notas de corte preferido y chatea directamente.</p>
            </div>
            <input
              type="text"
              value={clientSearch}
              onChange={(e) => setClientSearch(e.target.value)}
              placeholder="Buscar cliente por nombre, teléfono o notas..."
              className="px-3 py-1.5 text-xs border border-[#D8D7D2] rounded-lg min-w-[240px]"
            />
          </div>
          {filteredClients.length === 0 ? (
            <p className="p-6 text-xs text-[#525866] text-center">No hay clientes registrados con este criterio.</p>
          ) : (
            <div className="divide-y divide-[#F0EFEA]">
              {filteredClients.map((c) => (
                <div key={c.client_user_id} className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="space-y-1">
                    <p className="font-semibold text-[#121316] text-sm">
                      {c.full_name}{' '}
                      <span className="font-normal text-[#525866] text-xs">
                        · {c.phone || c.email}
                      </span>
                    </p>
                    <p className="font-mono-num text-[#525866]">
                      {c.visits_count} reservas ({c.completed_count} completadas) · Invertido:{' '}
                      <strong className="text-[#15803D]">{formatEur(c.total_spent_cents)}</strong> · Última cita:{' '}
                      {new Date(c.last_visit_at).toLocaleDateString(intlLocale)}
                    </p>
                    {c.preferred_cut_notes && (
                      <p className="text-[#9A6B2F] bg-[#FAF7F2] px-2 py-1 rounded inline-block">
                        Preferencia: {c.preferred_cut_notes}
                      </p>
                    )}
                  </div>
                  {onStartChat && (
                    <button
                      type="button"
                      onClick={() =>
                        onStartChat({
                          targetUserId: c.client_user_id,
                          barbershopId: String(shopData.shop.id),
                          contextType: 'barbershop',
                          contextLabel: `${c.full_name} · ${String(shopData.shop.name || '')}`,
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#D8D7D2] rounded-lg hover:border-[#121316] text-[#121316] font-medium cursor-pointer"
                    >
                      <MessageSquare className="w-3.5 h-3.5" /> Mensaje
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white border border-[#E6E5E1] rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E6E5E1] flex items-center justify-between">
            <h3 className="font-display font-semibold text-[#121316] flex items-center gap-2">
              <Star className="w-4 h-4 text-[#9A6B2F]" /> Valoraciones Verificadas del Establecimiento ({reviews.length})
            </h3>
            <span className="font-mono-num text-xs font-semibold text-[#9A6B2F]">
              Media {Number(shopData.shop.rating_avg || 0).toFixed(1)} ★
            </span>
          </div>
          {reviews.length === 0 ? (
            <p className="p-6 text-xs text-[#525866] text-center">Todavía no hay reseñas en tu establecimiento.</p>
          ) : (
            <div className="divide-y divide-[#F0EFEA]">
              {reviews.map((rv) => (
                <div key={rv.id} className="p-4 space-y-1 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[#121316]">
                      {rv.client_name}{' '}
                      {rv.professional_name && <span className="font-normal text-[#525866]">· atendido por {rv.professional_name}</span>}
                    </span>
                    <span className="font-mono-num font-bold text-[#9A6B2F]">{rv.overall_rating}.0 ★</span>
                  </div>
                  <p className="text-[#525866]">{rv.comment}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  // =====================================================================
  // 6. SUSCRIPCIÓN, PAGOS Y BONIFICACIONES
  // =====================================================================
  const activeBonuses = shopData.bonuses || [];
  const commRule = shopData.commissionRule;

  return (
    <div className="space-y-6">
      {/* Bonifications & Effective Commission */}
      <div className="p-5 bg-[#FAF7F2] border border-[#E8DFD1] rounded-xl space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display font-semibold text-[#121316] flex items-center gap-2">
              <Award className="w-4 h-4 text-[#9A6B2F]" /> Condiciones Comerciales y Bonificaciones Concedidas
            </h2>
            {commRule && (
              <p className="text-xs text-[#525866] mt-0.5 font-mono-num">
                Tarifa aplicada ({commRule.label}): {commRule.new_client_percent}% cliente nuevo · {commRule.recurring_client_percent}% recurrente · 0% agenda directa.
              </p>
            )}
          </div>
          <span className="px-2.5 py-1 bg-white border border-[#E8DFD1] rounded-md text-[11px] font-mono-num font-semibold text-[#9A6B2F]">
            {activeBonuses.length} bonificación(es) activa(s)
          </span>
        </div>

        {activeBonuses.length === 0 ? (
          <p className="text-xs text-[#525866]">No tienes bonificaciones activas actualmente.</p>
        ) : (
          <div className="grid sm:grid-cols-2 gap-3 text-xs">
            {activeBonuses.map((b) => (
              <div key={b.id} className="p-3 bg-white border border-[#E6E5E1] rounded-lg space-y-1">
                <p className="font-semibold text-[#121316]">{b.title}</p>
                <p className="font-mono-num text-[#15803D] font-medium">
                  {b.bonus_type === 'commission_discount' && `-${b.discount_percent}% de descuento en comisiones`}
                  {b.bonus_type === 'fee_credit' && `Saldo disponible: ${formatEur(b.remaining_credit_cents)} (de ${formatEur(b.credit_cents)})`}
                  {b.bonus_type === 'plan_credit' && `${b.bonus_months} mes(es) bonificado(s) en plan ${(b.target_plan_code || '').toUpperCase()}`}
                </p>
                {b.notes && <p className="text-[11px] text-[#525866]">{b.notes}</p>}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="p-5 bg-white border border-[#E6E5E1] rounded-xl flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display font-semibold text-[#121316]">Cobro presencial en el establecimiento</h2>
          <p className="text-xs text-[#525866] mt-0.5">
            Todos los servicios se cobran en el local ({acceptedMethods.map((m) => (m === 'cash' ? 'Efectivo' : m === 'card' ? 'Tarjeta' : 'Bizum')).join(' · ')}). Los pagos online con tarjeta están deshabilitados.
          </p>
        </div>
        {onNavigateSection && (
          <button
            type="button"
            onClick={() => onNavigateSection('shop_infra')}
            className="px-4 py-2 border border-[#121316] text-[#121316] text-xs font-medium rounded-lg hover:bg-[#121316] hover:text-white cursor-pointer"
          >
            Configurar métodos de pago
          </button>
        )}
      </div>

      {/* Payment & Settlement History */}
      <div className="bg-white border border-[#E6E5E1] rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E6E5E1] flex items-center justify-between">
          <div>
            <h3 className="font-display font-semibold text-[#121316]">Historial de Pagos y Liquidaciones</h3>
            <p className="text-xs text-[#525866]">Registro histórico de operaciones de tu barbería.</p>
          </div>
          <span className="text-xs font-mono-num text-[#525866]">{(shopData.payments || []).length} registros</span>
        </div>
        {(shopData.payments || []).length === 0 ? (
          <p className="p-6 text-xs text-[#525866] text-center">Todavía no se han registrado pagos en tu establecimiento.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F8F8F7] border-b border-[#E6E5E1] text-[#525866]">
                <tr>
                  <th className="py-2.5 px-4 font-medium">Fecha</th>
                  <th className="py-2.5 px-4 font-medium">Cita / Concepto</th>
                  <th className="py-2.5 px-4 font-medium">Cliente</th>
                  <th className="py-2.5 px-4 font-medium text-right">Bruto</th>
                  <th className="py-2.5 px-4 font-medium text-right">Comisión</th>
                  <th className="py-2.5 px-4 font-medium text-right">Neto</th>
                  <th className="py-2.5 px-4 font-medium">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0EFEA]">
                {(shopData.payments || []).map((py) => (
                  <tr key={py.id}>
                    <td className="py-2.5 px-4 font-mono-num text-[#525866] whitespace-nowrap">
                      {new Date(py.created_at).toLocaleDateString(intlLocale)}
                    </td>
                    <td className="py-2.5 px-4 font-mono-num font-semibold text-[#121316]">
                      {py.booking_code || (py.type === 'subscription' ? 'Suscripción' : 'Reserva')}
                    </td>
                    <td className="py-2.5 px-4 text-[#525866]">{py.client_name || '-'}</td>
                    <td className="py-2.5 px-4 text-right font-mono-num text-[#121316]">{formatEur(py.amount_cents)}</td>
                    <td className="py-2.5 px-4 text-right font-mono-num text-[#9A6B2F]">{formatEur(py.platform_fee_cents)}</td>
                    <td className="py-2.5 px-4 text-right font-mono-num font-semibold text-[#15803D]">{formatEur(py.seller_net_cents)}</td>
                    <td className="py-2.5 px-4">
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                          py.status === 'succeeded'
                            ? 'bg-emerald-50 text-[#15803D]'
                            : py.status === 'refunded'
                            ? 'bg-red-50 text-[#DC2626]'
                            : 'bg-[#F3F2EF] text-[#525866]'
                        }`}
                      >
                        {py.status === 'succeeded' ? 'Liquidado' : py.status === 'refunded' ? 'Reembolsado' : py.status}
                      </span>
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
}
