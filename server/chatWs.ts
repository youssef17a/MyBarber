import { IncomingMessage, Server as HttpServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { verifySessionToken } from './config.ts';
import { db } from './db.ts';

interface AuthedSocket extends WebSocket {
  userId?: string;
  isAlive?: boolean;
}

const userSockets = new Map<string, Set<AuthedSocket>>();

function addSocket(userId: string, ws: AuthedSocket) {
  let set = userSockets.get(userId);
  if (!set) {
    set = new Set();
    userSockets.set(userId, set);
  }
  set.add(ws);
}

function removeSocket(userId: string, ws: AuthedSocket) {
  const set = userSockets.get(userId);
  if (!set) return;
  set.delete(ws);
  if (set.size === 0) {
    userSockets.delete(userId);
  }
}

export function getOnlineUserIds(): Set<string> {
  return new Set(userSockets.keys());
}

export function broadcastToUsers(userIds: string[], payload: unknown) {
  const serialized = JSON.stringify(payload);
  const visited = new Set<string>();
  for (const uid of userIds) {
    if (!uid || visited.has(uid)) continue;
    visited.add(uid);
    const sockets = userSockets.get(uid);
    if (!sockets) continue;
    for (const sock of sockets) {
      if (sock.readyState === WebSocket.OPEN) {
        sock.send(serialized);
      }
    }
  }
}

function broadcastPresence(userId: string, online: boolean) {
  // Notify only users who share a chat thread with this user
  const rows = db
    .prepare(
      `SELECT participant_a_id, participant_b_id FROM chat_threads
       WHERE participant_a_id = ? OR participant_b_id = ?`
    )
    .all(userId, userId) as Array<{ participant_a_id: string; participant_b_id: string }>;
  const targets: string[] = [];
  for (const r of rows) {
    const other = r.participant_a_id === userId ? r.participant_b_id : r.participant_a_id;
    if (other && other !== userId) targets.push(other);
  }
  if (targets.length > 0) {
    broadcastToUsers(targets, { type: 'chat:presence', userId, online });
  }
}

export function attachChatWebSocket(httpServer: HttpServer) {
  const wss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', (req: IncomingMessage, socket, head) => {
    socket.on('error', () => {});
    const pathname = (req.url || '').split('?')[0];
    if (pathname !== '/ws/chat') return;
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  const heartbeat = setInterval(() => {
    for (const client of wss.clients) {
      const sock = client as AuthedSocket;
      if (sock.isAlive === false) {
        sock.terminate();
        continue;
      }
      sock.isAlive = false;
      sock.ping();
    }
  }, 30000);

  wss.on('close', () => clearInterval(heartbeat));

  wss.on('connection', (rawWs: WebSocket) => {
    const ws = rawWs as AuthedSocket;
    ws.isAlive = true;
    ws.on('error', () => {});

    const authTimeout = setTimeout(() => {
      if (!ws.userId) {
        ws.close(4001, 'Authentication timeout');
      }
    }, 10000);

    ws.on('pong', () => {
      ws.isAlive = true;
    });

    ws.on('message', (rawData) => {
      let parsed: Record<string, unknown> | null = null;
      try {
        parsed = JSON.parse(rawData.toString('utf8')) as Record<string, unknown>;
      } catch {
        return;
      }
      if (!parsed || typeof parsed.type !== 'string') return;

      if (parsed.type === 'auth') {
        const token = typeof parsed.token === 'string' ? parsed.token.trim() : '';
        const session = token ? verifySessionToken(token) : null;
        if (!session) {
          ws.close(4001, 'Invalid session');
          return;
        }
        const user = db
          .prepare('SELECT id, is_active FROM users WHERE id = ?')
          .get(session.uid) as { id: string; is_active: number } | undefined;
        if (!user || !user.is_active) {
          ws.close(4003, 'Account inactive');
          return;
        }
        clearTimeout(authTimeout);
        ws.userId = user.id;
        addSocket(user.id, ws);
        ws.send(JSON.stringify({ type: 'chat:ready', userId: user.id }));
        broadcastPresence(user.id, true);
        return;
      }

      if (!ws.userId) return;

      if (parsed.type === 'chat:typing') {
        const threadId = typeof parsed.threadId === 'string' ? parsed.threadId : '';
        const isTyping = Boolean(parsed.isTyping);
        if (!threadId) return;
        const thread = db
          .prepare('SELECT participant_a_id, participant_b_id FROM chat_threads WHERE id = ?')
          .get(threadId) as { participant_a_id: string; participant_b_id: string } | undefined;
        if (!thread) return;
        if (thread.participant_a_id !== ws.userId && thread.participant_b_id !== ws.userId) return;
        const otherId = thread.participant_a_id === ws.userId ? thread.participant_b_id : thread.participant_a_id;
        broadcastToUsers([otherId], {
          type: 'chat:typing',
          threadId,
          userId: ws.userId,
          isTyping,
        });
      }
    });

    ws.on('close', () => {
      clearTimeout(authTimeout);
      if (ws.userId) {
        removeSocket(ws.userId, ws);
        if (!userSockets.has(ws.userId)) {
          broadcastPresence(ws.userId, false);
        }
      }
    });
  });
}
