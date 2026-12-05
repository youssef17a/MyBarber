import { Check } from 'lucide-react';
import { AppRoute } from './Navbar';

interface PlansViewProps {
  onOpenAuth: () => void;
  onNavigate: (r: AppRoute) => void;
}

const PLANS = [
  {
    code: 'FREE',
    audience: 'Para barberías individuales que comienzan',
    price: '0,00 €',
    cadence: '/mes',
    limits: '1 establecimiento · Hasta 2 profesionales · 500 MB media',
    features: ['Agenda básica multi-sillón', 'Reservas online verificadas', 'Perfil público SEO indexable', 'Valoraciones 1–5 estrellas'],
  },
  {
    code: 'PRO',
    audience: 'Para barberías en crecimiento',
    price: '24,90 €',
    cadence: '/mes + IVA',
    limits: '1 establecimiento · Hasta 5 profesionales · 5 GB media',
    features: ['Reservas ilimitadas', 'Gestión completa de asientos', 'Promociones, cupones y última hora', 'Fidelización y estadísticas'],
  },
  {
    code: 'BUSINESS',
    audience: 'Para equipos consolidados y alta demanda',
    price: '39,90 €',
    cadence: '/mes + IVA',
    limits: 'Hasta 3 sucursales · Hasta 15 profesionales · 20 GB media',
    features: ['Multi-sucursal centralizado', 'Analítica avanzada de demanda', 'Lista de espera inteligente', 'Informes financieros Stripe'],
  },
  {
    code: 'ENTERPRISE',
    audience: 'Para cadenas y franquicias',
    price: '69,90 €',
    cadence: '/mes + IVA',
    limits: 'Sucursales y profesionales ilimitados · 100 GB media',
    features: ['Multiestablecimiento ilimitado', 'Acceso API dedicada y webhooks', 'Auditoría avanzada y soporte 24/7', 'Despliegue dedicado en servidor propio'],
  },
];

export function PlansView({ onOpenAuth, onNavigate }: PlansViewProps) {
  return (
    <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-12 space-y-12 pb-20">
      <div className="max-w-2xl space-y-3">
        <h1 className="font-display text-3xl sm:text-4xl font-bold text-[#121316]">
          Planes comerciales transparentes para barberías y profesionales
        </h1>
        <p className="text-base text-[#525866]">
          Los clientes nunca pagan suscripción. Los profesionales independientes pueden comenzar gratis con comisión por reserva (12% cliente nuevo, 5% recurrente) y 0% en reservas directas de agenda propia.
        </p>
      </div>

      <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-5">
        {PLANS.map((plan) => (
          <div key={plan.code} className="bg-white border border-[#E6E5E1] rounded-xl p-6 flex flex-col justify-between space-y-6">
            <div className="space-y-4">
              <div>
                <p className="font-display text-sm font-bold tracking-wide text-[#9A6B2F]">{plan.code}</p>
                <p className="text-xs text-[#525866] mt-0.5">{plan.audience}</p>
              </div>
              <div className="flex items-baseline gap-1">
                <span className="font-mono-num text-3xl font-bold text-[#121316]">{plan.price}</span>
                <span className="text-xs text-[#525866]">{plan.cadence}</span>
              </div>
              <p className="text-xs font-medium text-[#121316] pb-3 border-b border-[#F0EFEA]">{plan.limits}</p>
              <ul className="space-y-2.5 text-xs text-[#525866]">
                {plan.features.map((f) => (
                  <li key={f} className="flex items-start gap-2">
                    <Check className="w-4 h-4 text-[#15803D] shrink-0 mt-0.5" />
                    <span>{f}</span>
                  </li>
                ))}
              </ul>
            </div>

            <button
              type="button"
              onClick={onOpenAuth}
              className="w-full py-2.5 px-4 bg-[#121316] text-white text-xs font-medium rounded-lg hover:bg-[#272A30] cursor-pointer"
            >
              Comenzar con {plan.code}
            </button>
          </div>
        ))}
      </div>

      <div className="bg-white border border-[#E6E5E1] rounded-xl p-6 sm:p-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
        <div className="space-y-1.5">
          <h2 className="font-display text-xl font-bold text-[#121316]">Despliegue Ubuntu Server LTS incluido</h2>
          <p className="text-sm text-[#525866]">
            Configurado para <span className="font-mono-num text-[#121316]">amrani09.ddns.net</span> con instalador automático <span className="font-mono-num">install.sh</span>, Nginx, Let&apos;s Encrypt, PostgreSQL, Redis, backups cifrados y apps Flutter Android/iOS.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate({ view: 'api-docs' })}
          className="px-5 py-2.5 border border-[#121316] text-[#121316] text-xs font-medium rounded-lg hover:bg-[#121316] hover:text-white transition-colors whitespace-nowrap cursor-pointer"
        >
          Ver API y Servidor
        </button>
      </div>
    </div>
  );
}
