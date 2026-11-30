import { randomBytes, randomUUID } from 'node:crypto';
import type { ItemType, SharedItem, SharedMember, SharedObject } from '../shared/types.ts';

export interface UserInput {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
  photo_url?: string;
}

export interface MemberRecord {
  id: number;
  name: string;
  username?: string;
  photoUrl?: string;
  joinedAt: number;
}

export interface ItemRecord extends SharedItem {}

export interface ObjectRecord {
  id: string;
  key: string;
  title: string;
  shared: boolean;
  chatType?: string;
  createdAt: number;
  version: number;
  items: ItemRecord[];
  members: Map<number, MemberRecord>;
  online: Map<number, number>;
}

export interface SessionRecord {
  token: string;
  objectId: string;
  userId: number;
  createdAt: number;
  expiresAt: number;
}

const objects = new Map<string, ObjectRecord>();
const objectIdByKey = new Map<string, string>();
const sessions = new Map<string, SessionRecord>();

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_ITEMS = 500;

const SEED_TASKS: ReadonlyArray<readonly [string, boolean]> = [
  ['Купить билеты', true],
  ['Выбрать отель', false],
  ['Найти рестораны', false],
  ['Составить маршрут', false],
];

const SEED_IDEAS = ['Музей науки', 'Старый город'];

function fullName(user: UserInput): string {
  return [user.first_name, user.last_name].filter(Boolean).join(' ').trim() || 'Участник';
}

export interface CreateObjectOptions {
  shared: boolean;
  chatType?: string;
  title: string;
  creator: UserInput;
}

export function getOrCreateObject(key: string, options: CreateObjectOptions): ObjectRecord {
  const existingId = objectIdByKey.get(key);
  if (existingId) {
    const existing = objects.get(existingId);
    if (existing) return existing;
  }

  const now = Date.now();
  const creatorName = fullName(options.creator);
  const object: ObjectRecord = {
    id: randomUUID(),
    key,
    title: options.title,
    shared: options.shared,
    chatType: options.chatType,
    createdAt: now,
    version: 1,
    items: [],
    members: new Map(),
    online: new Map(),
  };

  let cursor = now;
  for (const [text, done] of SEED_TASKS) {
    object.items.push({
      id: randomUUID(),
      type: 'task',
      text,
      done,
      createdAt: cursor++,
      authorId: null,
      authorName: null,
    });
  }
  for (const text of SEED_IDEAS) {
    object.items.push({
      id: randomUUID(),
      type: 'idea',
      text,
      done: false,
      createdAt: cursor++,
      authorId: options.creator.id,
      authorName: creatorName,
    });
  }

  objects.set(object.id, object);
  objectIdByKey.set(key, object.id);
  return object;
}

export function addMember(objectId: string, user: UserInput): MemberRecord | null {
  const object = objects.get(objectId);
  if (!object) return null;

  const name = fullName(user);
  const existing = object.members.get(user.id);

  if (!existing) {
    const member: MemberRecord = {
      id: user.id,
      name,
      username: user.username,
      photoUrl: user.photo_url,
      joinedAt: Date.now(),
    };
    object.members.set(user.id, member);
    object.version += 1;
    return member;
  }

  let changed = false;
  if (existing.name !== name) {
    existing.name = name;
    changed = true;
  }
  if (user.username !== undefined && existing.username !== user.username) {
    existing.username = user.username;
    changed = true;
  }
  if (user.photo_url !== undefined && existing.photoUrl !== user.photo_url) {
    existing.photoUrl = user.photo_url;
    changed = true;
  }
  if (changed) object.version += 1;
  return existing;
}

export function getMember(objectId: string, userId: number): MemberRecord | null {
  return objects.get(objectId)?.members.get(userId) ?? null;
}

export function markOnline(objectId: string, userId: number, delta: 1 | -1): number {
  const object = objects.get(objectId);
  if (!object) return 0;
  const next = Math.max(0, (object.online.get(userId) ?? 0) + delta);
  if (next === 0) object.online.delete(userId);
  else object.online.set(userId, next);
  return next;
}

export function createSession(objectId: string, userId: number): SessionRecord {
  const now = Date.now();
  const session: SessionRecord = {
    token: randomBytes(32).toString('base64url'),
    objectId,
    userId,
    createdAt: now,
    expiresAt: now + SESSION_TTL_MS,
  };
  sessions.set(session.token, session);
  return session;
}

export function getSession(token: string): SessionRecord | null {
  if (!token) return null;
  const session = sessions.get(token);
  if (!session) return null;
  if (session.expiresAt <= Date.now()) {
    sessions.delete(token);
    return null;
  }
  return session;
}

export function serializeObject(objectId: string): SharedObject | null {
  const object = objects.get(objectId);
  if (!object) return null;

  const members: SharedMember[] = [...object.members.values()]
    .sort((a, b) => a.joinedAt - b.joinedAt)
    .map((member) => ({
      id: member.id,
      name: member.name,
      username: member.username,
      photoUrl: member.photoUrl,
      online: (object.online.get(member.id) ?? 0) > 0,
    }));

  return {
    id: object.id,
    title: object.title,
    shared: object.shared,
    chatType: object.chatType,
    version: object.version,
    createdAt: object.createdAt,
    items: object.items.map((item) => ({ ...item })),
    members,
  };
}

export function addItem(
  objectId: string,
  type: ItemType,
  text: string,
  author: { id: number; name: string },
): SharedItem | null {
  const object = objects.get(objectId);
  if (!object || object.items.length >= MAX_ITEMS) return null;

  const item: ItemRecord = {
    id: randomUUID(),
    type,
    text,
    done: false,
    createdAt: Date.now(),
    authorId: author.id,
    authorName: author.name,
  };
  object.items.push(item);
  object.version += 1;
  return { ...item };
}

export function toggleItem(objectId: string, itemId: string): SharedItem | null {
  const object = objects.get(objectId);
  if (!object) return null;
  const item = object.items.find(
    (candidate) => candidate.id === itemId && candidate.type === 'task',
  );
  if (!item) return null;
  item.done = !item.done;
  object.version += 1;
  return { ...item };
}

/** Только для тестов и отладки: полный сброс состояния. */
export function resetAll(): void {
  objects.clear();
  objectIdByKey.clear();
  sessions.clear();
}
