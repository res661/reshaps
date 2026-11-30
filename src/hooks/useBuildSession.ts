import { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import type {
  AddItemPayload,
  ApiConfig,
  AuthRequest,
  AuthResponse,
  ItemType,
  SharedMember,
  SharedObject,
  SocketAck,
  ToggleItemPayload,
} from '../../shared/types';
import { useToast } from '../components/Toast/Toast';
import { getWebApp, haptic } from '../lib/telegram';

export type BuildStatus = 'loading' | 'landing' | 'ready' | 'error';

interface ClientToServerEvents {
  'item:add': (payload: AddItemPayload, ack: (result: SocketAck) => void) => void;
  'item:toggle': (payload: ToggleItemPayload, ack: (result: SocketAck) => void) => void;
  'state:request': () => void;
}

interface ServerToClientEvents {
  state: (state: SharedObject) => void;
}

type BuildSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export interface BuildSession {
  status: BuildStatus;
  state: SharedObject | null;
  me: SharedMember | null;
  error: string | null;
  connected: boolean;
  demo: boolean;
  botUsername: string | null;
  addItem: (type: ItemType, text: string) => Promise<boolean>;
  toggleItem: (id: string) => void;
  retry: () => void;
}

function readAuthPayload(): AuthRequest | null {
  const webApp = getWebApp();
  if (webApp?.initData) {
    return { initData: webApp.initData };
  }

  const params = new URLSearchParams(window.location.search);
  if (params.get('demo') === '1') {
    return { demoUser: params.get('user') === '2' ? 2 : 1 };
  }
  return null;
}

async function postAuth(
  payload: AuthRequest,
): Promise<{ ok: true; data: AuthResponse } | { ok: false; error: string }> {
  try {
    const response = await fetch('/api/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(12_000),
    });
    const data = (await response.json().catch(() => null)) as
      | (AuthResponse & { message?: string })
      | null;

    if (!response.ok) {
      return {
        ok: false,
        error: data?.message ?? 'Сервер отказал во входе',
      };
    }
    if (!data || typeof data.token !== 'string' || !data.state) {
      return { ok: false, error: 'Сервер вернул пустой ответ' };
    }
    return { ok: true, data };
  } catch (error) {
    const timeout = error instanceof Error && error.name === 'TimeoutError';
    return {
      ok: false,
      error: timeout ? 'Сервер не отвечает' : 'Нет связи с сервером',
    };
  }
}

export function useBuildSession(): BuildSession {
  const toast = useToast();
  const [status, setStatus] = useState<BuildStatus>('loading');
  const [state, setState] = useState<SharedObject | null>(null);
  const [me, setMe] = useState<SharedMember | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);
  const [demo, setDemo] = useState(false);
  const [botUsername, setBotUsername] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);

  const generation = useRef(0);
  const socketRef = useRef<BuildSocket | null>(null);

  const retry = useCallback(() => {
    setRetryKey((value) => value + 1);
  }, []);

  useEffect(() => {
    let alive = true;
    fetch('/api/config')
      .then((response) => response.json() as Promise<ApiConfig>)
      .then((config) => {
        if (alive) setBotUsername(config.botUsername);
      })
      .catch(() => {
        // Конфиг не критичен: страница входа просто не покажет имя бота.
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const generationId = ++generation.current;
    const payload = readAuthPayload();

    socketRef.current?.disconnect();
    socketRef.current = null;
    setConnected(false);

    if (!payload) {
      setStatus('landing');
      setError(null);
      return () => {
        generation.current += 1;
        socketRef.current?.disconnect();
        socketRef.current = null;
      };
    }

    setStatus('loading');
    setError(null);

    let reauthenticating = false;
    let authAttempts = 0;

    const connect = (token: string): void => {
      socketRef.current?.disconnect();
      const socket: BuildSocket = io({
        auth: { token },
        reconnectionDelayMax: 4_000,
      });
      socketRef.current = socket;

      socket.on('connect', () => {
        if (generationId === generation.current) setConnected(true);
      });

      socket.on('disconnect', () => {
        if (generationId === generation.current) setConnected(false);
      });

      socket.on('state', (nextState) => {
        if (generationId !== generation.current) return;
        setState(nextState);
        setStatus('ready');
      });

      socket.on('connect_error', (socketError) => {
        if (generationId !== generation.current) return;
        setConnected(false);
        if (socketError.message !== 'unauthorized') return;

        authAttempts += 1;
        if (reauthenticating || authAttempts > 2) {
          setError('Сессия истекла. Перезагрузите приложение.');
          setStatus('error');
          return;
        }
        reauthenticating = true;
        void boot().finally(() => {
          reauthenticating = false;
        });
      });
    };

    const boot = async (): Promise<void> => {
      const result = await postAuth(payload);
      if (generationId !== generation.current) return;

      if (!result.ok) {
        setError(result.error);
        setStatus('error');
        return;
      }

      setMe(result.data.me);
      setState(result.data.state);
      setDemo(result.data.demo);
      if (result.data.botUsername) setBotUsername(result.data.botUsername);
      setStatus('ready');
      connect(result.data.token);
    };

    void boot();

    return () => {
      generation.current += 1;
      socketRef.current?.disconnect();
      socketRef.current = null;
    };
  }, [retryKey]);

  const addItem = useCallback(
    async (type: ItemType, text: string): Promise<boolean> => {
      const socket = socketRef.current;
      if (!socket?.connected) {
        toast({
          title: 'Нет соединения',
          description: 'Подождите пару секунд и попробуйте снова',
          tone: 'warning',
        });
        return false;
      }

      return new Promise<boolean>((resolve) => {
        let settled = false;
        let timer = 0;

        const finish = (value: boolean): void => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timer);
          resolve(value);
        };

        timer = window.setTimeout(() => {
          finish(false);
          toast({
            title: 'Сервер не ответил',
            description: 'Пункт не добавлен — попробуйте ещё раз',
            tone: 'error',
          });
        }, 6_000);

        socket.emit('item:add', { type, text }, (result: SocketAck) => {
          if (result?.ok) {
            finish(true);
            return;
          }
          finish(false);
          toast({
            title: 'Не удалось добавить',
            description:
              result?.error === 'limit' ? 'Слишком много пунктов' : 'Попробуйте ещё раз',
            tone: 'error',
          });
          socket.emit('state:request');
        });
      });
    },
    [toast],
  );

  const toggleItem = useCallback(
    (id: string): void => {
      const socket = socketRef.current;
      if (!socket?.connected) {
        toast({
          title: 'Нет соединения',
          description: 'Изменение не сохранено',
          tone: 'warning',
        });
        return;
      }

      haptic.selection();
      setState((previous) => {
        if (!previous) return previous;
        return {
          ...previous,
          items: previous.items.map((item) =>
            item.id === id && item.type === 'task' ? { ...item, done: !item.done } : item,
          ),
        };
      });

      socket.emit('item:toggle', { id }, (result: SocketAck) => {
        if (result?.ok) return;
        toast({ title: 'Не удалось сохранить', tone: 'error' });
        socket.emit('state:request');
      });
    },
    [toast],
  );

  return {
    status,
    state,
    me,
    error,
    connected,
    demo,
    botUsername,
    addItem,
    toggleItem,
    retry,
  };
}
