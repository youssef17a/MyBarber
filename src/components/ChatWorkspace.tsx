import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MessageSquare, Plus, Search, Send, Check, CheckCheck, X } from 'lucide-react';
import { AuthUser, ChatContact, ChatLaunchTarget, ChatMessage, ChatThread } from '../types';
import { apiFetch, getAuthToken, safeImageUrl } from '../lib/api';
import { useI18n } from '../lib/i18n';

interface ChatWorkspaceProps {
  user: AuthUser;
  launchTarget?: ChatLaunchTarget | null;
  onLaunchHandled?: () => void;
  onUnreadChange?: (count: number) => void;
}

const ROLE_LABELS: Record<string, string> = {
  client: 'Cliente',
  barbershop_admin: 'Jefe de Barbería',
  barber: 'Peluquero',
  independent_pro: 'Peluquero a Domicilio',
  superadmin: 'Soporte',
};

function initialsOf(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');
}

export function ChatWorkspace({ user, launchTarget, onLaunchHandled, onUnreadChange }: ChatWorkspaceProps) {
  const { t, intlLocale } = useI18n();
  const [threads, setThreads] = useState<ChatThread[]>([]);
  const [contacts, setContacts] = useState<ChatContact[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [loadingThreads, setLoadingThreads] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [showNewChat, setShowNewChat] = useState(false);
  const [contactSearch, setContactSearch] = useState('');
  const [typingByThread, setTypingByThread] = useState<Record<string, boolean>>({});
  const [wsConnected, setWsConnected] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const wsRef = useRef<WebSocket | null>(null);
  const activeThreadIdRef = useRef<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const lastTypingSentRef = useRef<number>(0);

  activeThreadIdRef.current = activeThreadId;

  const notifyUnreadTotal = useCallback(
    (list: ChatThread[]) => {
      if (!onUnreadChange) return;
      onUnreadChange(list.reduce((sum, t) => sum + (t.unreadCount || 0), 0));
    },
    [onUnreadChange]
  );

  const loadThreads = useCallback(async () => {
    try {
      const res = await apiFetch<{ threads: ChatThread[] }>('/chat/threads');
      setThreads(res.threads);
      notifyUnreadTotal(res.threads);
      setActiveThreadId((prev) => prev || res.threads[0]?.id || null);
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setLoadingThreads(false);
    }
  }, [notifyUnreadTotal]);

  const loadContacts = useCallback(async () => {
    try {
      const res = await apiFetch<{ contacts: ChatContact[] }>('/chat/contacts');
      setContacts(res.contacts);
    } catch {
      // ignore
    }
  }, []);

  const loadMessages = useCallback(
    async (threadId: string) => {
      setLoadingMessages(true);
      try {
        const res = await apiFetch<{ thread: ChatThread; messages: ChatMessage[] }>(`/chat/threads/${threadId}/messages`);
        setMessages(res.messages);
        setThreads((prev) => {
          const next = prev.map((t) => (t.id === threadId ? { ...res.thread, unreadCount: 0 } : t));
          notifyUnreadTotal(next);
          return next;
        });
      } catch (err) {
        setErrorMsg((err as Error).message);
      } finally {
        setLoadingMessages(false);
      }
    },
    [notifyUnreadTotal]
  );

  // Open conversation from launchTarget (e.g. clicking "Chatear" on a shop, barber, or booking)
  useEffect(() => {
    if (!launchTarget) return;
    apiFetch<{ thread: ChatThread }>('/chat/threads', {
      method: 'POST',
      body: JSON.stringify(launchTarget),
    })
      .then((res) => {
        setThreads((prev) => {
          const exists = prev.some((t) => t.id === res.thread.id);
          const next = exists
            ? prev.map((t) => (t.id === res.thread.id ? res.thread : t))
            : [res.thread, ...prev];
          notifyUnreadTotal(next);
          return next;
        });
        setActiveThreadId(res.thread.id);
        setShowNewChat(false);
      })
      .catch((err) => setErrorMsg((err as Error).message))
      .finally(() => {
        onLaunchHandled?.();
      });
  }, [launchTarget, notifyUnreadTotal, onLaunchHandled]);

  // Initial HTTP fetch
  useEffect(() => {
    loadThreads();
    loadContacts();
  }, [loadThreads, loadContacts, user.id]);

  // Load messages whenever activeThreadId changes
  useEffect(() => {
    if (activeThreadId) {
      loadMessages(activeThreadId);
    } else {
      setMessages([]);
    }
  }, [activeThreadId, loadMessages]);

  // Auto-scroll to newest message
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, activeThreadId]);

  // Real-time WebSocket connection with automatic reconnect + state resync
  useEffect(() => {
    const token = getAuthToken();
    if (!token) return;

    let cancelled = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;

    const connect = () => {
      if (cancelled) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws/chat`);
      wsRef.current = ws;

      ws.onopen = () => {
        attempt = 0;
        ws.send(JSON.stringify({ type: 'auth', token }));
      };

      ws.onmessage = (evt) => {
        let data: Record<string, unknown> | null = null;
        try {
          data = JSON.parse(String(evt.data)) as Record<string, unknown>;
        } catch {
          return;
        }
        if (!data || typeof data.type !== 'string') return;

        if (data.type === 'chat:ready') {
          setWsConnected(true);
          loadThreads();
          if (activeThreadIdRef.current) {
            loadMessages(activeThreadIdRef.current);
          }
          return;
        }

        if (data.type === 'chat:message') {
          const threadId = String(data.threadId || '');
          const incoming = data.message as ChatMessage | undefined;
          if (!threadId || !incoming) return;

          const isActive = activeThreadIdRef.current === threadId;
          const isMine = incoming.sender_user_id === user.id;

          if (isActive) {
            setMessages((prev) => {
              if (prev.some((m) => m.id === incoming.id)) return prev;
              const filtered = incoming.client_msg_id
                ? prev.filter((m) => m.client_msg_id !== incoming.client_msg_id)
                : prev;
              return [...filtered, incoming];
            });
            if (!isMine) {
              apiFetch(`/chat/threads/${threadId}/read`, { method: 'POST' }).catch(() => {});
            }
          }

          setThreads((prev) => {
            const exists = prev.some((t) => t.id === threadId);
            if (!exists) {
              loadThreads();
              return prev;
            }
            const next = prev
              .map((t) => {
                if (t.id !== threadId) return t;
                const addUnread = !isActive && !isMine ? 1 : 0;
                return {
                  ...t,
                  lastMessagePreview: incoming.body.slice(0, 120),
                  lastMessageAt: incoming.created_at,
                  unreadCount: isActive ? 0 : t.unreadCount + addUnread,
                };
              })
              .sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt));
            notifyUnreadTotal(next);
            return next;
          });

          setTypingByThread((prev) => ({ ...prev, [threadId]: false }));
          return;
        }

        if (data.type === 'chat:read') {
          const threadId = String(data.threadId || '');
          const readAt = String(data.readAt || new Date().toISOString());
          if (activeThreadIdRef.current === threadId) {
            setMessages((prev) =>
              prev.map((m) => (m.sender_user_id === user.id ? { ...m, is_read: 1, read_at: readAt } : m))
            );
          }
          return;
        }

        if (data.type === 'chat:typing') {
          const threadId = String(data.threadId || '');
          const isTyping = Boolean(data.isTyping);
          setTypingByThread((prev) => ({ ...prev, [threadId]: isTyping }));
          return;
        }

        if (data.type === 'chat:presence') {
          const uid = String(data.userId || '');
          const online = Boolean(data.online);
          setThreads((prev) => prev.map((t) => (t.otherUserId === uid ? { ...t, isOnline: online } : t)));
          setContacts((prev) => prev.map((c) => (c.userId === uid ? { ...c, isOnline: online } : c)));
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        if (!cancelled) {
          attempt += 1;
          const waitMs = Math.min(10000, 800 * Math.pow(1.6, attempt));
          reconnectTimer = setTimeout(connect, waitMs);
        }
      };
    };

    connect();

    return () => {
      cancelled = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, [user.id, loadThreads, loadMessages, notifyUnreadTotal]);

  const activeThread = useMemo(
    () => threads.find((t) => t.id === activeThreadId) || null,
    [threads, activeThreadId]
  );

  const filteredContacts = useMemo(() => {
    const q = contactSearch.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter((c) => `${c.fullName} ${c.subtitle}`.toLowerCase().includes(q));
  }, [contacts, contactSearch]);

  const startConversationWith = async (contact: ChatContact) => {
    setErrorMsg('');
    try {
      const res = await apiFetch<{ thread: ChatThread }>('/chat/threads', {
        method: 'POST',
        body: JSON.stringify({
          targetUserId: contact.userId,
          contextType: contact.contextType,
          barbershopId: contact.barbershopId,
          professionalId: contact.professionalId,
          contextLabel: contact.subtitle,
        }),
      });
      setThreads((prev) => {
        const exists = prev.some((t) => t.id === res.thread.id);
        return exists ? prev.map((t) => (t.id === res.thread.id ? res.thread : t)) : [res.thread, ...prev];
      });
      setActiveThreadId(res.thread.id);
      setShowNewChat(false);
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  const handleDraftChange = (val: string) => {
    setDraft(val);
    if (activeThreadId && wsRef.current?.readyState === WebSocket.OPEN) {
      const now = Date.now();
      if (now - lastTypingSentRef.current > 1500) {
        lastTypingSentRef.current = now;
        wsRef.current.send(
          JSON.stringify({ type: 'chat:typing', threadId: activeThreadId, isTyping: val.trim().length > 0 })
        );
      }
    }
  };

  const sendMessage = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeThreadId) return;
    const text = draft.trim();
    if (!text) return;

    const clientMsgId = `cmsg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const optimistic: ChatMessage = {
      id: clientMsgId,
      thread_id: activeThreadId,
      sender_user_id: user.id,
      client_msg_id: clientMsgId,
      body: text,
      is_read: 0,
      created_at: new Date().toISOString(),
      sender_name: user.fullName,
      sender_role: user.role,
    };

    setMessages((prev) => [...prev, optimistic]);
    setDraft('');
    setErrorMsg('');

    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'chat:typing', threadId: activeThreadId, isTyping: false }));
    }

    try {
      const res = await apiFetch<{ message: ChatMessage }>(`/chat/threads/${activeThreadId}/messages`, {
        method: 'POST',
        body: JSON.stringify({ body: text, clientMsgId }),
      });
      setMessages((prev) => {
        if (prev.some((m) => m.id === res.message.id)) {
          return prev.filter((m) => m.id !== clientMsgId);
        }
        return prev.map((m) => (m.id === clientMsgId ? res.message : m));
      });
      setThreads((prev) =>
        prev
          .map((t) =>
            t.id === activeThreadId
              ? { ...t, lastMessagePreview: res.message.body.slice(0, 120), lastMessageAt: res.message.created_at }
              : t
          )
          .sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt))
      );
    } catch (err) {
      setMessages((prev) => prev.filter((m) => m.id !== clientMsgId));
      setDraft(text);
      setErrorMsg((err as Error).message);
    }
  };

  return (
    <div className="bg-white border border-[#E6E5E1] rounded-xl overflow-hidden">
      <div className="grid md:grid-cols-12 min-h-[560px] max-h-[75vh]">
        {/* Left column: Threads + New Conversation */}
        <div className="md:col-span-4 md:h-[560px] border-b md:border-b-0 md:border-r border-[#E6E5E1] flex flex-col bg-[#F8F8F7]/50">
          <div className="p-4 border-b border-[#E6E5E1] bg-white flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display font-semibold text-[#121316] flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-[#9A6B2F]" />
                {t('chat.title')}
              </h2>
              <p className="text-[11px] text-[#525866]">
                {wsConnected ? t('chat.online') : t('chat.connecting')}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowNewChat((v) => !v)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#121316] text-white text-xs font-medium rounded-lg cursor-pointer"
            >
              {showNewChat ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
              {showNewChat ? t('chat.back') : t('chat.new')}
            </button>
          </div>

          {showNewChat ? (
            <div className="flex-1 overflow-y-auto p-3 space-y-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#6B7280] absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={contactSearch}
                  onChange={(e) => setContactSearch(e.target.value)}
                  placeholder="Buscar persona o barbería..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs border border-[#D8D7D2] rounded-lg bg-white"
                />
              </div>
              {filteredContacts.length === 0 ? (
                <p className="text-xs text-[#525866] p-3 text-center">No hay contactos disponibles todavía.</p>
              ) : (
                filteredContacts.map((c) => {
                  const av = safeImageUrl(c.avatarUrl);
                  return (
                    <button
                      key={c.userId}
                      type="button"
                      onClick={() => startConversationWith(c)}
                      className="w-full text-left p-2.5 bg-white border border-[#E6E5E1] hover:border-[#9A6B2F] rounded-lg flex items-center gap-3 cursor-pointer"
                    >
                      <div className="relative w-9 h-9 rounded-lg bg-[#F3F2EF] border border-[#E6E5E1] overflow-hidden shrink-0 flex items-center justify-center">
                        {av ? (
                          <img src={av} alt={c.fullName} className="w-full h-full object-cover" />
                        ) : (
                          <span className="text-xs font-bold text-[#9A6B2F]">{initialsOf(c.fullName)}</span>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-[#121316] truncate">{c.fullName}</p>
                        <p className="text-[11px] text-[#525866] truncate">{c.subtitle}</p>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto divide-y divide-[#F0EFEA]">
              {loadingThreads ? (
                <p className="p-4 text-xs text-[#525866]">Cargando conversaciones...</p>
              ) : threads.length === 0 ? (
                <div className="p-6 text-center space-y-2">
                  <p className="text-xs text-[#525866]">Aún no tienes conversaciones abiertas.</p>
                  <button
                    type="button"
                    onClick={() => setShowNewChat(true)}
                    className="px-3 py-1.5 bg-[#121316] text-white text-xs font-medium rounded-lg cursor-pointer"
                  >
                    Iniciar primer chat
                  </button>
                </div>
              ) : (
                threads.map((t) => {
                  const active = t.id === activeThreadId;
                  const av = safeImageUrl(t.otherAvatarUrl);
                  const roleLabel = ROLE_LABELS[t.otherRole] || t.otherRole;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setActiveThreadId(t.id)}
                      className={`w-full text-left p-3.5 flex items-start gap-3 cursor-pointer transition ${
                        active ? 'bg-white border-l-2 border-l-[#9A6B2F]' : 'hover:bg-white/70'
                      }`}
                    >
                      <div className="relative w-10 h-10 rounded-lg bg-[#F3F2EF] border border-[#E6E5E1] shrink-0 flex items-center justify-center overflow-visible">
                        {av ? (
                          <img src={av} alt={t.otherFullName} className="w-full h-full object-cover rounded-lg" />
                        ) : (
                          <span className="text-xs font-bold text-[#9A6B2F]">{initialsOf(t.otherFullName)}</span>
                        )}
                        {t.isOnline && (
                          <span
                            title="En línea"
                            className="w-2.5 h-2.5 rounded-full bg-[#15803D] border-2 border-white absolute -bottom-0.5 -right-0.5"
                          />
                        )}
                      </div>
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-semibold text-[#121316] truncate">{t.otherFullName}</p>
                          {t.unreadCount > 0 && (
                            <span className="px-1.5 py-0.5 bg-[#9A6B2F] text-white text-[10px] font-mono-num font-bold rounded">
                              {t.unreadCount}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-[#9A6B2F] truncate">
                          {roleLabel}
                          {t.contextLabel ? ` · ${t.contextLabel}` : ''}
                        </p>
                        <p className="text-[11px] text-[#525866] truncate">
                          {typingByThread[t.id] ? 'Escribiendo...' : t.lastMessagePreview || 'Sin mensajes todavía'}
                        </p>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          )}
        </div>

        {/* Right column: Conversation View */}
        <div className="md:col-span-8 flex flex-col bg-[#F8F8F7]/40 h-[560px]">
          {errorMsg && (
            <div className="px-4 py-2 bg-[#FEE2E2] text-[#991B1B] text-xs border-b border-[#FCA5A5]">
              {errorMsg}
            </div>
          )}

          {!activeThread ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
              <MessageSquare className="w-8 h-8 text-[#9A6B2F]" />
              <p className="font-display font-semibold text-[#121316]">{t('chat.emptyTitle')}</p>
              <p className="text-xs text-[#525866] max-w-sm">
                {t('chat.emptyDesc')}
              </p>
            </div>
          ) : (
            <>
              <div className="px-5 py-3.5 bg-white border-b border-[#E6E5E1] flex items-center justify-between gap-3">
                <div>
                  <p className="font-display font-semibold text-sm text-[#121316] flex items-center gap-2">
                    {activeThread.otherFullName}
                    {activeThread.isOnline && <span className="text-[11px] font-normal text-[#15803D]">· En línea</span>}
                  </p>
                  <p className="text-xs text-[#525866]">
                    {ROLE_LABELS[activeThread.otherRole] || activeThread.otherRole}
                    {activeThread.contextLabel ? ` · ${activeThread.contextLabel}` : ''}
                    {typingByThread[activeThread.id] ? ' · Escribiendo...' : ''}
                  </p>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3">
                {loadingMessages && messages.length === 0 ? (
                  <p className="text-xs text-[#525866] text-center py-8">Cargando mensajes...</p>
                ) : messages.length === 0 ? (
                  <p className="text-xs text-[#525866] text-center py-8">
                    Envía el primer mensaje para iniciar la conversación con {activeThread.otherFullName}.
                  </p>
                ) : (
                  messages.map((m) => {
                    const isMine = m.sender_user_id === user.id;
                    return (
                      <div key={m.id} className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}>
                        <div
                          className={`max-w-[78%] rounded-xl px-3.5 py-2.5 text-xs space-y-1 ${
                            isMine
                              ? 'bg-[#121316] text-white'
                              : 'bg-white border border-[#E6E5E1] text-[#121316]'
                          }`}
                        >
                          <p className="whitespace-pre-wrap break-words leading-relaxed">{m.body}</p>
                          <div
                            className={`flex items-center justify-end gap-1 text-[10px] font-mono-num ${
                              isMine ? 'text-white/70' : 'text-[#6B7280]'
                            }`}
                          >
                            <span>
                              {new Date(m.created_at).toLocaleTimeString(intlLocale, {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                            {isMine &&
                              (m.is_read ? (
                                <CheckCheck className="w-3 h-3 text-[#9A6B2F]" />
                              ) : (
                                <Check className="w-3 h-3" />
                              ))}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              <form onSubmit={sendMessage} className="p-3.5 bg-white border-t border-[#E6E5E1] flex items-center gap-2">
                <input
                  type="text"
                  value={draft}
                  onChange={(e) => handleDraftChange(e.target.value)}
                  placeholder={`Escribe un mensaje para ${activeThread.otherFullName}...`}
                  className="flex-1 px-3.5 py-2 text-xs border border-[#D8D7D2] rounded-lg focus:outline-none focus:border-[#121316]"
                />
                <button
                  type="submit"
                  disabled={!draft.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#121316] text-white text-xs font-medium rounded-lg cursor-pointer disabled:opacity-40"
                >
                  <Send className="w-3.5 h-3.5" />
                  {t('chat.send')}
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
