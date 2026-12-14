import { PUBLIC_BASE_URL, PUBLIC_HTTPS_PORT, SERVER_DOMAIN } from './config.ts';
import { db } from './db.ts';

export function buildOpenApiSpec() {
  const rows = db.prepare('SELECT key, value FROM platform_settings WHERE key IN (?, ?)').all('server_domain', 'public_https_port') as Array<{
    key: string;
    value: string;
  }>;
  const settingsMap = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  const activeDomain =
    settingsMap.server_domain && settingsMap.server_domain !== 'amrani09.ddns.net'
      ? settingsMap.server_domain
      : SERVER_DOMAIN;
  const parsedPort = Number(settingsMap.public_https_port);
  const activePort =
    Number.isFinite(parsedPort) && parsedPort >= 1 && parsedPort <= 65535
      ? Math.round(parsedPort)
      : PUBLIC_HTTPS_PORT;

  const prodUrl =
    activePort !== 443
      ? `https://${activeDomain}:${activePort}/api/v1`
      : `https://${activeDomain}/api/v1`;
  return {
    openapi: '3.0.3',
    info: {
      title: 'MYBARBER Centralized REST API',
      version: '1.0.0',
      description: `API centralizada multi-tenant para Web Pública, Paneles SaaS y Apps Móviles Flutter conectadas al servidor ${activeDomain} (HTTPS puerto ${activePort}).`,
    },
    servers: [
      { url: `${PUBLIC_BASE_URL}/api/v1`, description: 'Entorno Actual' },
      { url: prodUrl, description: `Servidor HTTPS WAN/LAN (${activeDomain}:${activePort})` },
    ],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'HMAC-Token',
        },
      },
    },
    paths: {
      '/health': {
        get: {
          tags: ['Sistema'],
          summary: 'Estado del servidor y base de datos',
          responses: { '200': { description: 'Servicios operativos' } },
        },
      },
      '/auth/register': {
        post: {
          tags: ['Autenticación'],
          summary: 'Iniciar registro enviando un código de 6 dígitos al correo electrónico',
          responses: { '200': { description: 'Código enviado al correo y ticket de registro emitido' } },
        },
      },
      '/auth/register/verify-email': {
        post: {
          tags: ['Autenticación'],
          summary: 'Confirmar código de 6 dígitos recibido por correo para completar el registro (MFA opcional)',
          responses: { '201': { description: 'Usuario creado tras verificar su correo electrónico' } },
        },
      },
      '/auth/register/resend-code': {
        post: {
          tags: ['Autenticación'],
          summary: 'Reenviar código de verificación de registro al correo electrónico',
          responses: { '200': { description: 'Nuevo código enviado por correo' } },
        },
      },
      '/auth/forgot-password/request': {
        post: {
          tags: ['Autenticación'],
          summary: 'Solicitar código de 6 dígitos al correo para restablecer contraseña',
          responses: { '200': { description: 'Solicitud procesada y código enviado por correo si procede' } },
        },
      },
      '/auth/forgot-password/confirm': {
        post: {
          tags: ['Autenticación'],
          summary: 'Confirmar código recibido por correo y guardar nueva contraseña',
          responses: { '200': { description: 'Contraseña restablecida correctamente' } },
        },
      },
      '/auth/login': {
        post: {
          tags: ['Autenticación'],
          summary: 'Inicio de sesión con verificación scrypt',
          responses: { '200': { description: 'Sesión autenticada' } },
        },
      },
      '/marketplace/discover': {
        get: {
          tags: ['Marketplace'],
          summary: 'Buscador avanzado de barberías, profesionales y servicios a domicilio',
          parameters: [
            { name: 'q', in: 'query', schema: { type: 'string' } },
            { name: 'modality', in: 'query', schema: { type: 'string', enum: ['all', 'shop', 'home'] } },
            { name: 'specialty', in: 'query', schema: { type: 'string' } },
            { name: 'city', in: 'query', schema: { type: 'string' } },
            { name: 'available_within', in: 'query', schema: { type: 'integer', enum: [30, 60, 120] } },
          ],
          responses: { '200': { description: 'Resultados filtrados para lista y mapa' } },
        },
      },
      '/availability/slots': {
        get: {
          tags: ['Reservas'],
          summary: 'Cálculo de huecos libres en servidor (profesional + sillón + descansos + desplazamiento)',
          responses: { '200': { description: 'Lista de horas disponibles' } },
        },
      },
      '/availability/home-quote': {
        post: {
          tags: ['Servicios a Domicilio'],
          summary: 'Calcula cobertura, distancia km, tiempo y tarifa de desplazamiento',
          responses: { '200': { description: 'Cotización de desplazamiento' } },
        },
      },
      '/bookings': {
        get: { tags: ['Reservas'], security: [{ bearerAuth: [] }], summary: 'Listar reservas según rol y tenant', responses: { '200': { description: 'Listado de reservas' } } },
        post: { tags: ['Reservas'], security: [{ bearerAuth: [] }], summary: 'Crear reserva atómica con prevención de dobles reservas', responses: { '201': { description: 'Reserva creada' }, '409': { description: 'Conflicto de horario o sillón' } } },
      },
      '/portfolio': {
        get: { tags: ['Portfolio Multimedia'], summary: 'Explorar fotografías y vídeos de trabajos', responses: { '200': { description: 'Galería filtrable' } } },
        post: { tags: ['Portfolio Multimedia'], security: [{ bearerAuth: [] }], summary: 'Subir foto o vídeo con validación MIME real', responses: { '201': { description: 'Publicación añadida al portfolio' } } },
      },
      '/reviews': {
        post: { tags: ['Valoraciones'], security: [{ bearerAuth: [] }], summary: 'Publicar valoración multicriterio (solo reservas completadas)', responses: { '201': { description: 'Valoración registrada' } } },
      },
      '/shop/overview': {
        get: { tags: ['Panel Barbería (Multi-Tenant)'], security: [{ bearerAuth: [] }], summary: 'Datos aislados del establecimiento autenticado', responses: { '200': { description: 'Resumen multi-tenant' } } },
      },
      '/auth/invitation/{token}': {
        get: {
          tags: ['Autenticación'],
          summary: 'Consultar invitación oficial por token para registro guiado',
          responses: { '200': { description: 'Detalles de invitación válida' } },
        },
      },
      '/superadmin/overview': {
        get: { tags: ['Superadministrador'], security: [{ bearerAuth: [] }], summary: 'Panel financiero real, auditoría, SMTP, invitaciones y moderación global', responses: { '200': { description: 'Métricas reales de plataforma' } } },
      },
      '/superadmin/invitations': {
        post: { tags: ['Superadministrador'], security: [{ bearerAuth: [] }], summary: 'Enviar invitación por correo para Cliente, Barbería o Peluquero a domicilio', responses: { '201': { description: 'Invitación registrada y enviada' } } },
      },
      '/legal/info': {
        get: { tags: ['RGPD y Legal'], summary: 'Información pública del Responsable del Tratamiento y versiones legales vigentes', responses: { '200': { description: 'Datos legales públicos' } } },
      },
      '/gdpr/summary': {
        get: { tags: ['RGPD y Legal'], security: [{ bearerAuth: [] }], summary: 'Estado de consentimientos e historial RGPD del usuario autenticado', responses: { '200': { description: 'Resumen RGPD' } } },
      },
      '/gdpr/accept-policy': {
        post: { tags: ['RGPD y Legal'], security: [{ bearerAuth: [] }], summary: 'Aceptar versión vigente de Política de Privacidad y Condiciones', responses: { '200': { description: 'Consentimiento registrado' } } },
      },
      '/gdpr/consents': {
        patch: { tags: ['RGPD y Legal'], security: [{ bearerAuth: [] }], summary: 'Otorgar o revocar consentimientos opcionales (comunicaciones comerciales)', responses: { '200': { description: 'Preferencia actualizada' } } },
      },
      '/gdpr/export': {
        get: { tags: ['RGPD y Legal'], security: [{ bearerAuth: [] }], summary: 'Exportación completa de datos personales en JSON (Art. 15 y 20 RGPD)', responses: { '200': { description: 'Archivo JSON de portabilidad' } } },
      },
      '/gdpr/account': {
        delete: { tags: ['RGPD y Legal'], security: [{ bearerAuth: [] }], summary: 'Ejercicio del derecho de supresión/olvido (Art. 17 RGPD)', responses: { '200': { description: 'Cuenta y datos personales suprimidos' } } },
      },
    },
  };
}
