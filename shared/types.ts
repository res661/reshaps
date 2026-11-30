export type ItemType = 'task' | 'idea';

export interface SharedItem {
  id: string;
  type: ItemType;
  text: string;
  done: boolean;
  createdAt: number;
  authorId: number | null;
  authorName: string | null;
}

export interface SharedMember {
  id: number;
  name: string;
  username?: string;
  photoUrl?: string;
  online: boolean;
}

export interface SharedObject {
  id: string;
  title: string;
  /** true, если объект привязан к чату Telegram. */
  shared: boolean;
  chatType?: string;
  version: number;
  createdAt: number;
  items: SharedItem[];
  members: SharedMember[];
}

export interface AuthRequest {
  initData?: string;
  demoUser?: 1 | 2;
}

export interface AuthResponse {
  token: string;
  me: SharedMember;
  state: SharedObject;
  demo: boolean;
  botUsername: string | null;
}

export interface ApiConfig {
  botUsername: string | null;
  botReady: boolean;
  demoAllowed: boolean;
  storage: 'memory';
}

export interface ApiError {
  error: string;
  message: string;
}

export interface SocketAck {
  ok: boolean;
  error?: string;
}

export interface AddItemPayload {
  type: ItemType;
  text: string;
}

export interface ToggleItemPayload {
  id: string;
}
