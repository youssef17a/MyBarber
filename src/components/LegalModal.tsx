import { useEffect, useState } from 'react';
import { X, ShieldCheck, FileText, Cookie, Scale } from 'lucide-react';
import { LegalDocType, LegalInfo } from '../types';
import { apiFetch, SERVER_DOMAIN } from '../lib/api';
import { useI18n } from '../lib/i18n';

interface LegalModalProps {
  doc: LegalDocType | null;
  onChangeDoc: (doc: LegalDocType) => void;
  onClose: () => void;
  onOpenCookieSettings?: () => void;
}

export function LegalModal({ doc, onChangeDoc, onClose, onOpenCookieSettings }: LegalModalProps) {
  const { t } = useI18n();
  const [info, setInfo] = useState<LegalInfo | null>(null);

  useEffect(() => {
    if (!doc) return;
    apiFetch<LegalInfo>('/legal/info')
      .then(setInfo)
      .catch(() => {});
  }, [doc]);

  if (!doc) return null;

  const domain = info?.domain || SERVER_DOMAIN;
  const controller = info?.controllerName || 'MYBARBER';
  const taxId = info?.taxId || 'Pendiente de completar en ajustes de plataforma';
  const address = info?.address || 'España';
  const dpoEmail = info?.dpoEmail || `privacidad@${domain}`;
  const retentionMonths = info?.retentionMonths || 36;
  const privacyVersion = info?.privacyVersion || '2026-12-v1';

  const tabs: Array<{ id: LegalDocType; label: string; icon: typeof ShieldCheck }> = [
    { id: 'privacy', label: t('legal.tabPrivacy'), icon: ShieldCheck },
    { id: 'legal_notice', label: t('legal.tabNotice'), icon: Scale },
    { id: 'cookies', label: t('legal.tabCookies'), icon: Cookie },
    { id: 'terms', label: t('legal.tabTerms'), icon: FileText },
  ];

  return (
    <div className="fixed inset-0 z-[80] bg-black/55 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div className="bg-white border border-[#E6E5E1] rounded-xl w-full max-w-3xl max-h-[88vh] flex flex-col shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#E6E5E1] shrink-0">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#121316]">{t('legal.centerTitle')}</h2>
            <p className="text-xs text-[#525866]">
              {domain} · {t('legal.versionLabel', { version: privacyVersion })}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-[#525866] hover:text-[#121316] rounded-lg cursor-pointer"
            aria-label={t('legal.close')}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-6 pt-3 pb-2 border-b border-[#F0EFEA] bg-[#F8F8F7] flex flex-wrap gap-1.5 shrink-0">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = doc === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onChangeDoc(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#121316] text-white border-[#121316]'
                    : 'bg-white text-[#525866] border-[#E6E5E1] hover:border-[#121316] hover:text-[#121316]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="p-6 overflow-y-auto space-y-5 text-xs text-[#3A3F4B] leading-relaxed">
          {doc === 'privacy' && (
            <>
              <div className="p-4 bg-[#FAF7F2] border border-[#E8DFD1] rounded-xl space-y-1">
                <p className="font-display font-semibold text-sm text-[#121316]">
                  Política de Privacidad y Protección de Datos (RGPD · LOPDGDD)
                </p>
                <p className="text-[#525866]">
                  En cumplimiento del Reglamento (UE) 2016/679 (RGPD) y la Ley Orgánica 3/2018 (LOPDGDD), te informamos de forma transparente sobre el tratamiento de tus datos personales en {domain}.
                </p>
              </div>

              <div className="border border-[#E6E5E1] rounded-xl overflow-hidden">
                <table className="w-full text-left border-collapse">
                  <tbody className="divide-y divide-[#F0EFEA]">
                    <tr>
                      <th className="py-2.5 px-3.5 bg-[#F8F8F7] font-semibold text-[#121316] w-44 align-top">
                        Responsable (Art. 13.1.a)
                      </th>
                      <td className="py-2.5 px-3.5">
                        <span className="font-semibold text-[#121316]">{controller}</span> · NIF/CIF:{' '}
                        <span className="font-mono-num">{taxId}</span> · Domicilio: {address} · Contacto privacidad:{' '}
                        <a href={`mailto:${dpoEmail}`} className="underline text-[#121316]">
                          {dpoEmail}
                        </a>
                      </td>
                    </tr>
                    <tr>
                      <th className="py-2.5 px-3.5 bg-[#F8F8F7] font-semibold text-[#121316] align-top">
                        Finalidades (Art. 13.1.c)
                      </th>
                      <td className="py-2.5 px-3.5 space-y-1">
                        <p>1. Gestión de cuentas de clientes, barberías y profesionales a domicilio, verificación de correo y seguridad (MFA opcional).</p>
                        <p>2. Tramitación de reservas presenciales o a domicilio, recordatorios transaccionales, reseñas verificadas y mensajería directa.</p>
                        <p>3. Cumplimiento de obligaciones fiscales, contables y prevención de fraude o abuso.</p>
                        <p>4. Envío de novedades y promociones comerciales únicamente si marcas el consentimiento opcional expreso.</p>
                      </td>
                    </tr>
                    <tr>
                      <th className="py-2.5 px-3.5 bg-[#F8F8F7] font-semibold text-[#121316] align-top">
                        Base jurídica (Art. 6.1)
                      </th>
                      <td className="py-2.5 px-3.5 space-y-1">
                        <p>• Ejecución del servicio y contrato de reserva (Art. 6.1.b RGPD).</p>
                        <p>• Cumplimiento de obligaciones legales aplicables (Art. 6.1.c RGPD).</p>
                        <p>• Consentimiento expreso para comunicaciones comerciales y preferencias opcionales (Art. 6.1.a RGPD), revocable en cualquier momento.</p>
                      </td>
                    </tr>
                    <tr>
                      <th className="py-2.5 px-3.5 bg-[#F8F8F7] font-semibold text-[#121316] align-top">
                        Destinatarios (Art. 13.1.e)
                      </th>
                      <td className="py-2.5 px-3.5">
                        Los datos de tu cita (nombre, teléfono, servicio, dirección si es a domicilio y notas de corte) se comunican exclusivamente a la barbería o profesional que hayas elegido para prestarte el servicio. No vendemos datos a terceros.
                      </td>
                    </tr>
                    <tr>
                      <th className="py-2.5 px-3.5 bg-[#F8F8F7] font-semibold text-[#121316] align-top">
                        Plazo de conservación
                      </th>
                      <td className="py-2.5 px-3.5">
                        Mientras mantengas tu cuenta activa y, tras su baja o supresión, durante un máximo de{' '}
                        <span className="font-mono-num font-semibold text-[#121316]">{retentionMonths} meses</span> bloqueados conforme a prescripción legal, salvo anonimización inmediata de tus datos identificativos al ejercer el derecho de supresión.
                      </td>
                    </tr>
                    <tr>
                      <th className="py-2.5 px-3.5 bg-[#F8F8F7] font-semibold text-[#121316] align-top">
                        Tus derechos (Art. 15–22)
                      </th>
                      <td className="py-2.5 px-3.5 space-y-1">
                        <p>
                          Puedes ejercer Acceso, Rectificación, Supresión (olvido), Limitación, Oposición y Portabilidad directamente desde tu panel en el apartado{' '}
                          <span className="font-semibold text-[#121316]">«Privacidad y RGPD»</span> (descarga JSON instantánea, retirada de consentimiento comercial y borrado definitivo) o escribiendo a{' '}
                          <a href={`mailto:${dpoEmail}`} className="underline text-[#121316]">
                            {dpoEmail}
                          </a>.
                        </p>
                        <p>
                          También puedes presentar una reclamación ante la autoridad de control:{' '}
                          <span className="font-medium text-[#121316]">
                            {info?.supervisoryAuthority || 'Agencia Española de Protección de Datos (www.aepd.es)'}
                          </span>.
                        </p>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </>
          )}

          {doc === 'legal_notice' && (
            <div className="space-y-4">
              <div className="p-4 bg-[#F8F8F7] border border-[#E6E5E1] rounded-xl space-y-1">
                <p className="font-display font-semibold text-sm text-[#121316]">
                  Aviso Legal (Ley 34/2002 LSSI-CE)
                </p>
                <p className="text-[#525866]">Información general del titular del sitio web y aplicación {domain}.</p>
              </div>
              <div className="space-y-2.5">
                <p>
                  <strong className="text-[#121316]">Titular / Responsable:</strong> {controller}
                </p>
                <p>
                  <strong className="text-[#121316]">NIF / CIF:</strong> <span className="font-mono-num">{taxId}</span>
                </p>
                <p>
                  <strong className="text-[#121316]">Domicilio social:</strong> {address}
                </p>
                <p>
                  <strong className="text-[#121316]">Dominio oficial:</strong> <span className="font-mono-num">{domain}</span>
                </p>
                <p>
                  <strong className="text-[#121316]">Correo de contacto y privacidad:</strong>{' '}
                  <a href={`mailto:${dpoEmail}`} className="underline text-[#121316]">{dpoEmail}</a>
                </p>
                <p>
                  <strong className="text-[#121316]">Objeto de la plataforma:</strong> Intermediación tecnológica para la búsqueda, reserva de citas presenciales o a domicilio y gestión de agenda entre usuarios clientes, barberías y profesionales autónomos. El pago de los servicios prestados se realiza presencialmente por los métodos configurados en cada establecimiento (efectivo, tarjeta o Bizum).
                </p>
              </div>
            </div>
          )}

          {doc === 'cookies' && (
            <div className="space-y-4">
              <div className="p-4 bg-[#F8F8F7] border border-[#E6E5E1] rounded-xl flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="font-display font-semibold text-sm text-[#121316]">
                    Política de Cookies y Almacenamiento Local
                  </p>
                  <p className="text-[#525866]">
                    Cumplimiento Art. 22.2 LSSI-CE y guía de cookies de la AEPD.
                  </p>
                </div>
                {onOpenCookieSettings && (
                  <button
                    type="button"
                    onClick={onOpenCookieSettings}
                    className="px-3 py-1.5 bg-[#121316] text-white text-xs font-medium rounded-lg hover:bg-[#272A30] cursor-pointer"
                  >
                    {t('cookie.configureBtn')}
                  </button>
                )}
              </div>

              <p>
                {domain} utiliza almacenamiento técnico local del navegador estrictamente necesario para mantener tu sesión autenticada, el idioma seleccionado y las preferencias de privacidad elegidas. No empleamos cookies publicitarias ni redes de rastreo de terceros.
              </p>

              <div className="border border-[#E6E5E1] rounded-xl overflow-hidden">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[#F8F8F7] text-[#121316] border-b border-[#E6E5E1]">
                      <th className="py-2 px-3">Clave / Tecnología</th>
                      <th className="py-2 px-3">Categoría</th>
                      <th className="py-2 px-3">Finalidad y duración</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F0EFEA]">
                    <tr>
                      <td className="py-2 px-3 font-mono-num text-[#121316]">mybarber_token</td>
                      <td className="py-2 px-3 font-medium">Técnica esencial</td>
                      <td className="py-2 px-3">Mantener la sesión iniciada de forma segura (persistente hasta cerrar sesión).</td>
                    </tr>
                    <tr>
                      <td className="py-2 px-3 font-mono-num text-[#121316]">mybarber_lang</td>
                      <td className="py-2 px-3 font-medium">Técnica esencial</td>
                      <td className="py-2 px-3">Recordar tu idioma elegido en la plataforma.</td>
                    </tr>
                    <tr>
                      <td className="py-2 px-3 font-mono-num text-[#121316]">mybarber_cookie_consent_v1</td>
                      <td className="py-2 px-3 font-medium">Técnica esencial</td>
                      <td className="py-2 px-3">Guardar tu decisión de consentimiento de cookies para no volver a mostrar el aviso.</td>
                    </tr>
                    <tr>
                      <td className="py-2 px-3 font-mono-num text-[#121316]">Preferencias / Mapas</td>
                      <td className="py-2 px-3 font-medium">Opcional (Funcional)</td>
                      <td className="py-2 px-3">Recordar filtros de búsqueda, ciudad y carga de mapas interactivos bajo consentimiento.</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {doc === 'terms' && (
            <div className="space-y-3.5">
              <div className="p-4 bg-[#F8F8F7] border border-[#E6E5E1] rounded-xl space-y-1">
                <p className="font-display font-semibold text-sm text-[#121316]">
                  Términos y Condiciones de Uso ({info?.termsVersion || '2026-12-v1'})
                </p>
                <p className="text-[#525866]">Condiciones aplicables a clientes, barberías y peluqueros a domicilio en {domain}.</p>
              </div>
              <p>
                <strong className="text-[#121316]">1. Registro y veracidad:</strong> El usuario se compromete a aportar datos reales y actualizados. Las altas de barberías y profesionales a domicilio requieren verificación telefónica y aprobación del administrador antes de hacerse visibles al público.
              </p>
              <p>
                <strong className="text-[#121316]">2. Reservas y pagos presenciales:</strong> La confirmación de cita bloquea el tramo horario del profesional. El abono del servicio se realiza de forma presencial en el establecimiento o domicilio mediante los medios habilitados por el comercio (efectivo, tarjeta o Bizum).
              </p>
              <p>
                <strong className="text-[#121316]">3. Seguridad y confidencialidad:</strong> Las credenciales deben mantenerse confidenciales. La plataforma ofrece verificación por correo electrónico y autenticación en dos pasos (MFA/TOTP) opcional para reforzar el acceso.
              </p>
              <p>
                <strong className="text-[#121316]">4. Baja voluntaria:</strong> Puedes cancelar tu cuenta y suprimir tus datos personales en cualquier momento desde el apartado Privacidad y RGPD de tu panel o escribiendo a{' '}
                <a href={`mailto:${dpoEmail}`} className="underline text-[#121316]">{dpoEmail}</a>.
              </p>
            </div>
          )}
        </div>

        <div className="px-6 py-3.5 border-t border-[#E6E5E1] bg-[#F8F8F7] flex items-center justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-[#121316] text-white text-xs font-medium rounded-lg hover:bg-[#272A30] cursor-pointer"
          >
            {t('legal.close')}
          </button>
        </div>
      </div>
    </div>
  );
}
