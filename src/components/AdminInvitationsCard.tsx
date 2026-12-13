import { FormEvent, useState } from 'react';
import { Check, Copy, Mail, RefreshCw, Send, Trash2 } from 'lucide-react';
import { apiFetch } from '../lib/api';

export interface PlatformInvitationRow {
  id: string;
  email: string;
  role: 'client' | 'barbershop_admin' | 'independent_pro';
  custom_message: string;
  status: 'pending' | 'accepted' | 'revoked' | 'expired';
  email_sent: number;
  email_error: string;
  expires_at: string;
  accepted_at: string | null;
  created_at: string;
  invite_path: string | null;
  invite_url: string | null;
}

interface AdminInvitationsCardProps {
  invitations: PlatformInvitationRow[];
  intlLocale: string;
  onReload: () => Promise<void> | void;
  notifyOk: (msg: string) => void;
  setErrorMsg: (msg: string) => void;
}

const ROLE_OPTIONS: Array<{ id: 'client' | 'barbershop_admin' | 'independent_pro'; label: string }> = [
  { id: 'client', label: 'Cliente' },
  { id: 'barbershop_admin', label: 'Peluquería / Barbería' },
  { id: 'independent_pro', label: 'Peluquero a domicilio' },
];

const ROLE_LABEL: Record<string, string> = {
  client: 'Cliente',
  barbershop_admin: 'Peluquería / Barbería',
  independent_pro: 'Peluquero a domicilio',
};

export function AdminInvitationsCard({
  invitations,
  intlLocale,
  onReload,
  notifyOk,
  setErrorMsg,
}: AdminInvitationsCardProps) {
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'client' | 'barbershop_admin' | 'independent_pro'>('client');
  const [customMessage, setCustomMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'ok' | 'warn' | 'err';
    text: string;
    inviteLink?: string;
  } | null>(null);

  const buildLocalInviteUrl = (invitePath: string | null, fallbackUrl: string | null) => {
    if (invitePath && typeof window !== 'undefined') {
      return `${window.location.origin}${invitePath}`;
    }
    return fallbackUrl || '';
  };

  const copyLink = async (key: string, link: string) => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setSending(true);
    try {
      const res = await apiFetch<{
        ok: boolean;
        emailSent: boolean;
        emailError: string;
        inviteUrl: string;
        invitePath: string;
      }>('/superadmin/invitations', {
        method: 'POST',
        body: JSON.stringify({
          email: email.trim(),
          role,
          customMessage: customMessage.trim(),
        }),
      });
      const localUrl = buildLocalInviteUrl(res.invitePath, res.inviteUrl);
      if (res.emailSent) {
        setFeedback({
          type: 'ok',
          text: `Invitación enviada por correo a ${email.trim()} (${ROLE_LABEL[role]}).`,
          inviteLink: localUrl,
        });
        notifyOk(`Invitación enviada por correo a ${email.trim()}.`);
      } else {
        setFeedback({
          type: 'warn',
          text: `Invitación creada para ${email.trim()} (${ROLE_LABEL[role]}). ${res.emailError || 'SMTP no configurado.'}`,
          inviteLink: localUrl,
        });
        notifyOk(`Enlace de invitación generado para ${email.trim()}.`);
      }
      setEmail('');
      setCustomMessage('');
      await onReload();
    } catch (err) {
      const msg = (err as Error).message || 'No se pudo enviar la invitación.';
      setFeedback({ type: 'err', text: msg });
      setErrorMsg(msg);
    } finally {
      setSending(false);
    }
  };

  const handleResend = async (inv: PlatformInvitationRow) => {
    setBusyId(inv.id);
    setFeedback(null);
    try {
      const res = await apiFetch<{
        ok: boolean;
        emailSent: boolean;
        emailError: string;
        inviteUrl: string;
        invitePath: string;
      }>(`/superadmin/invitations/${inv.id}/resend`, { method: 'POST' });
      const localUrl = buildLocalInviteUrl(res.invitePath, res.inviteUrl);
      if (res.emailSent) {
        setFeedback({ type: 'ok', text: `Invitación reenviada por correo a ${inv.email}.`, inviteLink: localUrl });
        notifyOk(`Invitación reenviada a ${inv.email}.`);
      } else {
        setFeedback({
          type: 'warn',
          text: `Enlace renovado para ${inv.email}. ${res.emailError || 'SMTP no configurado.'}`,
          inviteLink: localUrl,
        });
      }
      await onReload();
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (inv: PlatformInvitationRow) => {
    setBusyId(inv.id);
    try {
      await apiFetch(`/superadmin/invitations/${inv.id}`, { method: 'DELETE' });
      notifyOk(`Invitación para ${inv.email} eliminada.`);
      await onReload();
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="bg-white border border-[#E6E5E1] rounded-xl p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-display font-semibold text-[#121316] flex items-center gap-2">
            <Mail className="w-4 h-4 text-[#9A6B2F]" />
            Invitar por correo electrónico
          </h2>
          <p className="text-xs text-[#525866] mt-0.5">
            Envía una invitación directa con enlace único y registro MFA para unir nuevos clientes, peluquerías o peluqueros a domicilio.
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-3">
        <div className="grid md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-5">
            <label className="block text-xs font-medium text-[#525866] mb-1">Correo electrónico</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="persona@ejemplo.com"
              className="w-full px-3 py-2 text-sm border border-[#D8D7D2] rounded-lg focus:outline-none focus:border-[#121316]"
            />
          </div>

          <div className="md:col-span-5">
            <label className="block text-xs font-medium text-[#525866] mb-1">Tipo de cuenta</label>
            <div className="grid grid-cols-3 gap-1.5">
              {ROLE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setRole(opt.id)}
                  className={`py-2 px-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                    role === opt.id
                      ? 'border-[#121316] bg-[#121316] text-white'
                      : 'border-[#E6E5E1] text-[#525866] hover:border-[#121316]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="md:col-span-2">
            <button
              type="submit"
              disabled={sending}
              className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 px-3 bg-[#121316] text-white text-xs font-medium rounded-lg hover:bg-[#272A30] disabled:opacity-60 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              {sending ? 'Enviando...' : 'Invitar'}
            </button>
          </div>
        </div>

        <div>
          <input
            type="text"
            maxLength={400}
            value={customMessage}
            onChange={(e) => setCustomMessage(e.target.value)}
            placeholder="Nota opcional en la invitación (ej. Te invitamos a abrir tu barbería en MYBARBER)"
            className="w-full px-3 py-2 text-xs border border-[#D8D7D2] rounded-lg focus:outline-none focus:border-[#121316]"
          />
        </div>
      </form>

      {feedback && (
        <div
          className={`p-3 rounded-lg text-xs border flex flex-wrap items-center justify-between gap-2 ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-[#15803D]'
              : feedback.type === 'warn'
              ? 'bg-[#FAF7F2] border-[#E8DFD1] text-[#7A531E]'
              : 'bg-red-50 border-red-200 text-[#DC2626]'
          }`}
        >
          <span className="font-medium">{feedback.text}</span>
          {feedback.inviteLink && (
            <button
              type="button"
              onClick={() => copyLink('feedback', feedback.inviteLink!)}
              className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-[#D8D7D2] rounded-md text-[#121316] font-medium cursor-pointer"
            >
              {copiedKey === 'feedback' ? <Check className="w-3.5 h-3.5 text-[#15803D]" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedKey === 'feedback' ? 'Enlace copiado' : 'Copiar enlace'}
            </button>
          )}
        </div>
      )}

      {invitations.length > 0 && (
        <div className="border-t border-[#F0EFEA] pt-3">
          <div className="text-xs font-medium text-[#525866] mb-2">
            Invitaciones recientes ({invitations.length})
          </div>
          <div className="divide-y divide-[#F0EFEA] max-h-60 overflow-y-auto">
            {invitations.map((inv) => {
              const link = buildLocalInviteUrl(inv.invite_path, inv.invite_url);
              const statusBadge =
                inv.status === 'accepted'
                  ? 'bg-emerald-50 text-[#15803D]'
                  : inv.status === 'pending'
                  ? 'bg-[#FAF7F2] text-[#9A6B2F]'
                  : 'bg-[#F3F2EF] text-[#525866]';
              const statusLabel =
                inv.status === 'accepted'
                  ? 'Aceptada'
                  : inv.status === 'pending'
                  ? 'Pendiente'
                  : inv.status === 'expired'
                  ? 'Caducada'
                  : 'Revocada';
              return (
                <div key={inv.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-[#121316]">{inv.email}</span>
                      <span className="px-2 py-0.5 rounded bg-[#F3F2EF] text-[#121316] text-[11px] font-medium">
                        {ROLE_LABEL[inv.role] || inv.role}
                      </span>
                      <span className={`px-2 py-0.5 rounded text-[11px] font-medium ${statusBadge}`}>
                        {statusLabel}
                      </span>
                      {inv.status === 'pending' && (
                        <span className="text-[11px] text-[#525866]">
                          {inv.email_sent ? 'Correo enviado' : 'Enlace listo'}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-[#525866] mt-0.5">
                      Enviada: {new Date(inv.created_at).toLocaleString(intlLocale)}
                      {inv.accepted_at ? ` · Aceptada: ${new Date(inv.accepted_at).toLocaleDateString(intlLocale)}` : ''}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {inv.status === 'pending' && link && (
                      <button
                        type="button"
                        onClick={() => copyLink(inv.id, link)}
                        className="inline-flex items-center gap-1 px-2 py-1 border border-[#D8D7D2] rounded-md text-[#121316] hover:border-[#121316] cursor-pointer"
                      >
                        {copiedKey === inv.id ? <Check className="w-3 h-3 text-[#15803D]" /> : <Copy className="w-3 h-3" />}
                        {copiedKey === inv.id ? 'Copiado' : 'Copiar enlace'}
                      </button>
                    )}
                    {(inv.status === 'pending' || inv.status === 'expired') && (
                      <button
                        type="button"
                        disabled={busyId === inv.id}
                        onClick={() => handleResend(inv)}
                        className="inline-flex items-center gap-1 px-2 py-1 border border-[#D8D7D2] rounded-md text-[#121316] hover:border-[#121316] disabled:opacity-50 cursor-pointer"
                      >
                        <RefreshCw className="w-3 h-3" /> Reenviar
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busyId === inv.id}
                      onClick={() => handleDelete(inv)}
                      className="p-1.5 border border-red-200 text-[#DC2626] rounded-md hover:bg-red-50 disabled:opacity-50 cursor-pointer"
                      aria-label="Eliminar invitación"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
