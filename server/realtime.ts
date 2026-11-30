import type { Server as HttpServer } from 'node:http';
import { Server, type DefaultEventsMap } from 'socket.io';
import type {
  AddItemPayload,
  SharedObject,
  SocketAck,
  ToggleItemPayload,
} from '../shared/types.ts';
import {
  addItem,
  getMember,
  getSession,
  markOnline,
  serializeObject,
  toggleItem,
  type SessionRecord,
} from './store.ts';

interface ClientToServerEvents {
  'item:add': (payload: AddItemPayload, ack?: (result: SocketAck) => void) => void;
  'item:toggle': (payload: ToggleItemPayload, ack?: (result: SocketAck) => void) => void;
  'state:request': () => void;
}

interface ServerToClientEvents {
  state: (state: SharedObject) => void;
}

interface SocketData {
  session: SessionRecord;
}

export function attachRealtime(httpServer: HttpServer): void {
  const io = new Server<
    ClientToServerEvents,
    ServerToClientEvents,
    DefaultEventsMap,
    SocketData
  >(httpServer, {
    path: '/socket.io',
    serveClient: false,
  });

  io.use((socket, next) => {
    const token =
      typeof socket.handshake.auth?.token === 'string' ? socket.handshake.auth.token : '';
    const session = getSession(token);
    if (!session) {
      next(new Error('unauthorized'));
      return;
    }
    socket.data.session = session;
    next();
  });

  io.on('connection', (socket) => {
    const session = socket.data.session;
    const member = getMember(session.objectId, session.userId);
    if (!member) {
      socket.disconnect(true);
      return;
    }

    const room = `object:${session.objectId}`;
    socket.join(room);
    markOnline(session.objectId, session.userId, 1);

    const initialState = serializeObject(session.objectId);
    if (initialState) {
      socket.emit('state', initialState);
      socket.to(room).emit('state', initialState);
    }

    const stamps: number[] = [];
    const allowMutation = (): boolean => {
      const now = Date.now();
      while (stamps.length > 0 && now - (stamps[0] ?? 0) > 60_000) {
        stamps.shift();
      }
      if (stamps.length >= 40) return false;
      stamps.push(now);
      return true;
    };

    const broadcast = (): void => {
      const next = serializeObject(session.objectId);
      if (next) io.to(room).emit('state', next);
    };

    socket.on('item:add', (payload, ack) => {
      const reply = typeof ack === 'function' ? ack : () => undefined;
      if (!allowMutation()) {
        reply({ ok: false, error: 'too_many' });
        return;
      }
      const type = payload?.type;
      const text = typeof payload?.text === 'string' ? payload.text.trim().slice(0, 120) : '';
      if ((type !== 'task' && type !== 'idea') || text.length === 0) {
        reply({ ok: false, error: 'bad_payload' });
        return;
      }

      const item = addItem(session.objectId, type, text, {
        id: member.id,
        name: member.name,
      });
      if (!item) {
        reply({ ok: false, error: 'limit' });
        return;
      }

      reply({ ok: true });
      broadcast();
    });

    socket.on('item:toggle', (payload, ack) => {
      const reply = typeof ack === 'function' ? ack : () => undefined;
      if (!allowMutation()) {
        reply({ ok: false, error: 'too_many' });
        return;
      }
      if (!payload || typeof payload.id !== 'string') {
        reply({ ok: false, error: 'bad_payload' });
        return;
      }

      const item = toggleItem(session.objectId, payload.id);
      if (!item) {
        reply({ ok: false, error: 'not_found' });
        return;
      }

      reply({ ok: true });
      broadcast();
    });

    socket.on('state:request', () => {
      const next = serializeObject(session.objectId);
      if (next) socket.emit('state', next);
    });

    socket.on('disconnect', () => {
      markOnline(session.objectId, session.userId, -1);
      broadcast();
    });
  });
}
