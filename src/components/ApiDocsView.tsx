import { useEffect, useState } from 'react';
import { Play, Server, Smartphone, Terminal } from 'lucide-react';
import { apiFetch, SERVER_DOMAIN } from '../lib/api';

interface OpenApiSpec {
  openapi: string;
  info: { title: string; version: string; description: string };
  servers: Array<{ url: string; description: string }>;
  paths: Record<string, Record<string, { tags?: string[]; summary?: string }>>;
}

export function ApiDocsView() {
  const [spec, setSpec] = useState<OpenApiSpec | null>(null);
  const [testOutput, setTestOutput] = useState<string>('');
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    apiFetch<OpenApiSpec>('/openapi.json').then(setSpec).catch(() => {});
  }, []);

  const runLiveHealthCheck = async (endpoint: string) => {
    setTesting(true);
    try {
      const data = await apiFetch<unknown>(endpoint);
      setTestOutput(JSON.stringify(data, null, 2));
    } catch (err) {
      setTestOutput(`Error: ${(err as Error).message}`);
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-10 space-y-10 pb-20">
      <div className="border-b border-[#E6E5E1] pb-6 space-y-2">
        <h1 className="font-display text-3xl font-bold text-[#121316]">API Centralizada REST &amp; Arquitectura de Servidor</h1>
        <p className="text-sm text-[#525866]">
          Endpoint HTTPS LAN (puerto 5687): <span className="font-mono-num font-semibold text-[#121316]">https://{SERVER_DOMAIN}:5687/api/v1</span> · El reenvío de puerto WAN en el router se gestiona externamente.
        </p>
      </div>

      {/* Infrastructure cards */}
      <div className="grid md:grid-cols-3 gap-5">
        <div className="p-5 bg-white border border-[#E6E5E1] rounded-xl space-y-2">
          <div className="flex items-center gap-2 font-display font-semibold text-[#121316]">
            <Terminal className="w-4 h-4 text-[#9A6B2F]" /> Instalador Ubuntu (install.sh)
          </div>
          <p className="text-xs text-[#525866] leading-relaxed">
            Despliegue automático en Ubuntu Server LTS con Nginx HTTPS (5687), PostgreSQL, Redis, FFmpeg, UFW y backups en <span className="font-mono-num">/opt/mybarber</span>.
          </p>
          <code className="block p-2 bg-[#F8F8F7] border border-[#E6E5E1] rounded text-[11px] font-mono-num text-[#121316]">
            sudo ./install.sh --domain {SERVER_DOMAIN} --https-port 5687
          </code>
        </div>

        <div className="p-5 bg-white border border-[#E6E5E1] rounded-xl space-y-2">
          <div className="flex items-center gap-2 font-display font-semibold text-[#121316]">
            <Smartphone className="w-4 h-4 text-[#9A6B2F]" /> Apps Android &amp; iOS (Flutter)
          </div>
          <p className="text-xs text-[#525866] leading-relaxed">
            Cliente móvil multiplataforma en <span className="font-mono-num">mobile/flutter_app/</span> apuntando al backend único sin duplicar lógica de negocio.
          </p>
          <code className="block p-2 bg-[#F8F8F7] border border-[#E6E5E1] rounded text-[11px] font-mono-num text-[#121316]">
            SERVER_DOMAIN={SERVER_DOMAIN} HTTPS_PORT=5687 ./mobile/flutter_app/build_apk.sh
          </code>
        </div>

        <div className="p-5 bg-white border border-[#E6E5E1] rounded-xl space-y-2">
          <div className="flex items-center gap-2 font-display font-semibold text-[#121316]">
            <Server className="w-4 h-4 text-[#9A6B2F]" /> Esquema PostgreSQL &amp; Scripts
          </div>
          <p className="text-xs text-[#525866] leading-relaxed">
            DDL normalizado con exclusión GIST anti-doble reserva en <span className="font-mono-num">database/postgres_schema.sql</span> y scripts <span className="font-mono-num">backup.sh</span>, <span className="font-mono-num">restore.sh</span> y <span className="font-mono-num">update.sh</span>.
          </p>
          <a
            href="/api/v1/openapi.json"
            target="_blank"
            rel="noreferrer"
            className="inline-block text-xs font-medium text-[#9A6B2F] hover:underline"
          >
            Descargar especificación OpenAPI 3.0 JSON
          </a>
        </div>
      </div>

      {/* Live Endpoint Tester */}
      <div className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white border border-[#E6E5E1] rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E6E5E1] flex items-center justify-between">
            <h2 className="font-display font-semibold text-[#121316]">Endpoints OpenAPI v1</h2>
            <span className="text-xs font-mono-num text-[#525866]">OpenAPI {spec?.openapi || '3.0.3'}</span>
          </div>
          <div className="divide-y divide-[#F0EFEA]">
            {spec &&
              Object.entries(spec.paths).flatMap(([pathKey, methods]) =>
                Object.entries(methods).map(([method, meta]) => (
                  <div key={`${method}-${pathKey}`} className="px-5 py-3 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2.5">
                        <span className="font-mono-num text-xs font-bold uppercase text-[#9A6B2F] w-12">{method}</span>
                        <span className="font-mono-num text-xs font-medium text-[#121316] truncate">/api/v1{pathKey}</span>
                      </div>
                      <p className="text-xs text-[#525866] mt-0.5">{meta.summary}</p>
                    </div>
                    {method === 'get' && !pathKey.includes('superadmin') && !pathKey.includes('shop') && !pathKey.includes('bookings') && !pathKey.includes('slots') && (
                      <button
                        type="button"
                        onClick={() => runLiveHealthCheck(pathKey)}
                        disabled={testing}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium border border-[#D8D7D2] rounded-md hover:border-[#121316] shrink-0 cursor-pointer"
                      >
                        <Play className="w-3 h-3" /> Probar
                      </button>
                    )}
                  </div>
                ))
              )}
          </div>
        </div>

        <div className="lg:col-span-5 bg-[#121316] text-white rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold">Respuesta en vivo</h3>
            <button
              type="button"
              onClick={() => runLiveHealthCheck('/health')}
              className="px-3 py-1 bg-white/10 hover:bg-white/20 text-xs rounded-md cursor-pointer"
            >
              Ejecutar /health
            </button>
          </div>
          <pre className="text-xs font-mono-num text-emerald-300 overflow-x-auto max-h-[420px] leading-relaxed">
            {testOutput || '// Pulsa "Probar" en un endpoint GET público para inspeccionar la respuesta JSON real del servidor.'}
          </pre>
        </div>
      </div>
    </div>
  );
}
