import { PUBLIC_BASE_URL, PUBLIC_HTTPS_PORT, SERVER_DOMAIN } from './config.ts';

export function buildOpenApiSpec() {
  const prodUrl =
    PUBLIC_HTTPS_PORT !== 443
      ? `https://${SERVER_DOMAIN}:${PUBLIC_HTTPS_PORT}/api/v1`
      : `https://${SERVER_DOMAIN}/api/v1`;
  return {
    openapi: '3.0.3',
    info: {
      title: 'MYBARBER Centralized REST API',
      version: '1.0.0',
      description: `API centralizada multi-tenant para Web Pública, Paneles SaaS y Apps Móviles Flutter conectadas al servidor ${SERVER_DOMAIN} (HTTPS puerto ${PUBLIC_HTTPS_PORT}).`,
    },
    servers: [
      { url: `${PUBLIC_BASE_URL}/api/v1`, description: 'Entorno Actual' },
      { url: prodUrl, description: `Servidor HTTPS LAN/WAN (${SERVER_DOMAIN}:${PUBLIC_HTTPS_PORT})` },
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
          summary: 'Iniciar registro con generación obligatoria de código QR / secreto MFA',
          responses: { '200': { description: 'Ticket MFA de registro y código QR emitidos' } },
        },
      },
      '/auth/register/verify-mfa': {
        post: {
          tags: ['Autenticación'],
          summary: 'Confirmar código TOTP de 6 dígitos para completar el alta con MFA activo',
          responses: { '201': { description: 'Usuario creado, MFA activado y sesión emitida' } },
        },
      },
      '/auth/forgot-password/mfa-reset': {
        post: {
          tags: ['Autenticación'],
          summary: 'Restablecer contraseña olvidada verificando código TOTP MFA o código de recuperación',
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
    },
  };
}
