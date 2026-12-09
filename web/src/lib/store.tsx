'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode
} from 'react';
import { api } from './api';
import { RealtimeClient, type RealtimeStatus } from './realtime';
import {
  bootstrapSession,
  clearSession,
  loadMe,
  logout as logoutSession,
  refreshSession,
  readDeviceToken,
  writeSession,
  type SessionUser
} from './session';
import {
  decryptEnvelope,
  decryptFile,
  encryptFile,
  encryptForDevices,
  ensureIdentity,
  type Identity
} from './crypto';
import type { Conversation, DeviceInfo, Message, RecipientKey } from './types';

// ---------------------------------------------------------------------------
// Store global (Context + useReducer). Semua aksi yang mengubah state ada di
// sini agar komponen tetap tipis dan logika E2EE/optimistic update terpusat.
// ---------------------------------------------------------------------------

type Outbox = Record<string, 'sending' | 'failed'>;

type State = {
  phase: 'booting' | 'pairing' | 'ready' | 'error';
  user: SessionUser | null;
  deviceId: string | null;
  conversations: Conversation[];
  messages: Record<string, Message[]>;
  cursors: Record<string, string | null>;
  activeId: string | null;
  typing: Record<string, number>; // conversationId -> timestamp berakhir
  presence: Record<string, boolean>;
  outbox: Outbox;
  realtime: RealtimeStatus;
  error: string | null;
  bootMessage: string;
};

type Action =
  | { type: 'phase'; phase: State['phase']; message?: string }
  | { type: 'session'; user: SessionUser; deviceId: string | null }
  | { type: 'logout' }
  | { type: 'conversations'; conversations: Conversation[] }
  | { type: 'conversation-upsert'; conversation: Conversation }
  | { type: 'messages'; conversationId: string; messages: Message[]; prepend: boolean; cursor: string | null }
  | { type: 'message-upsert'; message: Message }
  | { type: 'message-patch'; id: string; patch: Partial<Message> }
  | { type: 'active'; id: string | null }
  | { type: 'typing'; conversationId: string; until: number }
  | { type: 'presence'; userId: string; online: boolean }
  | { type: 'outbox'; localId: string; status: 'sending' | 'failed' | 'done' }
  | { type: 'realtime'; status: RealtimeStatus }
  | { type: 'error'; error: string | null };

const initialState: State = {
  phase: 'booting',
  user: null,
  deviceId: null,
  conversations: [],
  messages: {},
  cursors: {},
  activeId: null,
  typing: {},
  presence: {},
  outbox: {},
  realtime: 'idle',
  error: null,
  bootMessage: 'Memuat sesi…'
};

// Helper kecil agar update daftar tidak menduplikasi pesan.
function mergeMessages(list: Message[], incoming: Message[], position: 'start' | 'end'): Message[] {
  const byId = new Map(list.map((m) => [m.id, m]));
  for (const message of incoming) {
    const existing = byId.get(message.id);
    byId.set(message.id, existing ? { ...existing, ...message } : message);
  }
  const merged = [...byId.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  if (position === 'end') return merged;
  return merged;
}

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case 'phase':
      return { ...state, phase: action.phase, bootMessage: action.message ?? state.bootMessage };
    case 'session':
      return { ...state, phase: 'ready', user: action.user, deviceId: action.deviceId };
    case 'logout':
      return { ...initialState, phase: 'pairing', bootMessage: 'Sesi berakhir' };
    case 'conversations':
      return { ...state, conversations: action.conversations };
    case 'conversation-upsert': {
      const others = state.conversations.filter((c) => c.id !== action.conversation.id);
      return {
        ...state,
        conversations: [action.conversation, ...others].sort((a, b) =>
          (b.lastMessageAt || '').localeCompare(a.lastMessageAt || '')
        )
      };
    }
    case 'messages': {
      const existing = state.messages[action.conversationId] || [];
      const merged = mergeMessages(existing, action.messages, action.prepend ? 'start' : 'end');
      return {
        ...state,
        messages: { ...state.messages, [action.conversationId]: merged },
        cursors: { ...state.cursors, [action.conversationId]: action.cursor }
      };
    }
    case 'message-upsert': {
      const key = action.message.conversationId;
      const existing = state.messages[key] || [];
      const withoutLocal = existing.filter(
        (m) => !(action.message.clientMessageId && m.clientMessageId === action.message.clientMessageId && m.local)
      );
      const merged = mergeMessages(withoutLocal, [action.message], 'end');
      const conversations = state.conversations.map((c) =>
        c.id === key
          ? {
              ...c,
              lastMessage: action.message,
              lastMessageAt: action.message.createdAt,
              unreadCount:
                state.activeId === key || action.message.senderId === state.user?.id ? 0 : c.unreadCount + 1
            }
          : c
      );
      return {
        ...state,
        messages: { ...state.messages, [key]: merged },
        conversations
      };
    }
    case 'message-patch': {
      const messages = { ...state.messages };
      for (const [conversationId, list] of Object.entries(messages)) {
        if (list.some((m) => m.id === action.id)) {
          messages[conversationId] = list.map((m) => (m.id === action.id ? { ...m, ...action.patch } : m));
        }
      }
      return { ...state, messages };
    }
    case 'active': {
      const conversations = state.conversations.map((c) =>
        c.id === action.id ? { ...c, unreadCount: 0 } : c
      );
      return { ...state, activeId: action.id, conversations };
    }
    case 'typing':
      return { ...state, typing: { ...state.typing, [action.conversationId]: action.until } };
    case 'presence':
      return { ...state, presence: { ...state.presence, [action.userId]: action.online } };
    case 'outbox': {
      const outbox = { ...state.outbox };
      if (action.status === 'done') delete outbox[action.localId];
      else outbox[action.localId] = action.status;
      return { ...state, outbox };
    }
    case 'realtime':
      return { ...state, realtime: action.status };
    case 'error':
      return { ...state, error: action.error };
    default:
      return state;
  }
}

type StoreValue = {
  state: State;
  realtime: RealtimeClient | null;
  identity: Identity | null;
  openConversation: (id: string) => Promise<void>;
  sendText: (conversationId: string, text: string) => Promise<void>;
  sendFile: (conversationId: string, file: File) => Promise<void>;
  retryMessage: (message: Message) => Promise<void>;
  loadOlder: (conversationId: string) => Promise<void>;
  startChatWith: (username: string) => Promise<Conversation>;
  markRead: (conversationId: string, messageId?: string) => void;
  setActiveId: (id: string | null) => void;
  setTyping: (conversationId: string, typing: boolean) => void;
  refreshConversations: () => Promise<void>;
  loadDevices: () => Promise<DeviceInfo[]>;
  revokeDevice: (deviceId: string) => Promise<void>;
  signOut: () => Promise<void>;
  dismissError: () => void;
};

const StoreContext = createContext<StoreValue | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, initialState);
  const clientRef = useRef<RealtimeClient | null>(null);
  const [client, setClient] = useState<RealtimeClient | null>(null);
  const identityRef = useRef<Identity | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  const keysCacheRef = useRef(new Map<string, { keys: RecipientKey[]; at: number }>());

  // ----------------------------- Bootstrap ---------------------------------
  useEffect(() => {
    let cancelled = false;
    (async () => {
      dispatch({ type: 'phase', phase: 'booting', message: 'Memulihkan sesi perangkat…' });
      const token = bootstrapSession();
      if (!token) {
        dispatch({ type: 'phase', phase: 'pairing', message: 'Perangkat belum tertaut' });
        return;
      }
      const user = await loadMe();
      if (cancelled) return;
      if (!user) {
        const refreshed = await refreshSession();
        const retry = refreshed ? await loadMe() : null;
        if (!retry) {
          clearSession();
          dispatch({ type: 'phase', phase: 'pairing', message: 'Sesi kedaluwarsa — tautkan ulang perangkat' });
          return;
        }
        return finishBoot(retry);
      }
      finishBoot(user);
    })();

    async function finishBoot(user: SessionUser) {
      try {
        // Identitas E2EE harus siap sebelum pesan bisa didekripsi.
        const identity = await ensureIdentity();
        identityRef.current = identity;
        const deviceId = await registerIdentity(identity);
        dispatch({ type: 'session', user, deviceId });
        const conversations = await api<{ conversations: Conversation[] }>('/conversations');
        const hydrated = await hydrateConversations(conversations.conversations, identity);
        dispatch({ type: 'conversations', conversations: hydrated });
        connectRealtime();
      } catch (error: any) {
        dispatch({ type: 'phase', phase: 'error', message: error.message || 'Gagal memuat data' });
      }
    }

    // Daftarkan kunci publik perangkat ini agar bisa menerima pesan.
    async function registerIdentity(identity: Identity): Promise<string | null> {
      const me = await api<{ device: { id: string } | null }>('/me').catch(() => null);
      const deviceId = me?.device?.id || null;
      if (!deviceId) return null;
      await api(`/devices/${deviceId}/key`, {
        method: 'PUT',
        body: { publicKey: identity.publicKeyRaw, algorithm: identity.algorithm }
      }).catch((error) => {
        if (error?.status === 401) throw error;
      });
      return deviceId;
    }

    async function hydrateConversations(list: Conversation[], identity: Identity) {
      // Dekripsi pesan terakhir untuk pratinjau; gagal dekripsi → "Pesan terenkripsi".
      return Promise.all(
        list.map(async (conversation) => {
          if (!conversation.lastMessage) return conversation;
          const text = await decryptEnvelope(conversation.lastMessage.ciphertext, identity);
          return {
            ...conversation,
            lastMessage: {
              ...conversation.lastMessage,
              text: text ?? '🔒 Pesan terenkripsi (perangkat lain)'
            }
          };
        })
      );
    }

    return () => {
      cancelled = true;
    };
  }, []);

  // ----------------------------- Realtime ----------------------------------
  const connectRealtime = useCallback(() => {
    if (clientRef.current) clientRef.current.disconnect();
    const client = new RealtimeClient();
    clientRef.current = client;
    setClient(client);
    const token = readDeviceToken();
    if (!token) return;

    client.onStatus((status) => dispatch({ type: 'realtime', status }));
    client.onEvent(async (event, data) => {
      if (event === 'chat:receive') {
        const raw = data.message as Message;
        const identity = identityRef.current;
        const text = identity ? await decryptEnvelope(raw.ciphertext, identity) : null;
        dispatch({ type: 'message-upsert', message: { ...raw, text: text ?? '🔒 Tidak bisa didekripsi' } });
        // Konfirmasi terkirim ke pengirim.
        client.send('message:delivered', {
          conversationId: raw.conversationId,
          messageId: raw.id
        });
        const activeId = stateRef.current.activeId;
        if (activeId === raw.conversationId) {
          client.send('message:read', { conversationId: raw.conversationId, messageId: raw.id });
        }
        return;
      }
      if (event === 'message:read') {
        const list = stateRef.current.messages[data.conversationId] || [];
        const affected = list.filter((m) => m.senderId === stateRef.current.user?.id && m.id === data.messageId);
        for (const message of affected) {
          dispatch({ type: 'message-patch', id: message.id, patch: { readBy: [...new Set([...message.readBy, data.userId])] } });
        }
        return;
      }
      if (event === 'message:delivered') {
        const list = stateRef.current.messages[data.conversationId] || [];
        for (const message of list.filter((m) => m.id === data.messageId)) {
          dispatch({
            type: 'message-patch',
            id: message.id,
            patch: { deliveredBy: [...new Set([...message.deliveredBy, data.userId])] }
          });
        }
        return;
      }
      if (event === 'typing:start') {
        dispatch({ type: 'typing', conversationId: data.conversationId, until: Date.now() + 4000 });
        return;
      }
      if (event === 'typing:stop') {
        dispatch({ type: 'typing', conversationId: data.conversationId, until: 0 });
        return;
      }
      if (event === 'presence') {
        dispatch({ type: 'presence', userId: data.userId, online: Boolean(data.online) });
        return;
      }
      if (event === 'error') {
        dispatch({ type: 'error', error: data?.message || 'Kesalahan realtime' });
      }
    });
    client.connect(token);
  }, []);

  // Indikator "sedang mengetik" otomatis hilang setelah 4 detik.
  useEffect(() => {
    const timer = setInterval(() => {
      for (const [conversationId, until] of Object.entries(stateRef.current.typing)) {
        if (until && until < Date.now()) dispatch({ type: 'typing', conversationId, until: 0 });
      }
    }, 1500);
    return () => clearInterval(timer);
  }, []);

  // ----------------------------- Aksi --------------------------------------

  const recipientKeys = useCallback(async (conversationId: string): Promise<RecipientKey[]> => {
    const cached = keysCacheRef.current.get(conversationId);
    if (cached && Date.now() - cached.at < 60_000) return cached.keys;
    const result = await api<{ keys: RecipientKey[] }>(`/e2ee/keys?conversationId=${conversationId}`);
    // Web hanya bisa memakai kunci P-256 (X25519 didukung Chrome 133+, belum Safari).
    const keys = result.keys.filter((k) => k.algorithm === 'p256');
    keysCacheRef.current.set(conversationId, { keys, at: Date.now() });
    return keys;
  }, []);

  const openConversation = useCallback(async (id: string) => {
    dispatch({ type: 'active', id });
    if ((stateRef.current.messages[id]?.length || 0) === 0) {
      const page = await api<{ messages: Message[]; nextCursor: string | null }>(
        `/conversations/${id}/messages?limit=30`
      );
      const identity = identityRef.current;
      const decrypted = await Promise.all(
        page.messages.map(async (message) => {
          const text = identity ? await decryptEnvelope(message.ciphertext, identity) : null;
          return { ...message, text: text ?? (message.ciphertext ? '🔒 Tidak bisa didekripsi' : null) };
        })
      );
      dispatch({ type: 'messages', conversationId: id, messages: decrypted, prepend: true, cursor: page.nextCursor });
    }
    const last = stateRef.current.messages[id]?.at(-1);
    clientRef.current?.send('message:read', { conversationId: id, messageId: last?.id });
  }, []);

  const loadOlder = useCallback(async (conversationId: string) => {
    const cursor = stateRef.current.cursors[conversationId];
    if (!cursor) return;
    const page = await api<{ messages: Message[]; nextCursor: string | null }>(
      `/conversations/${conversationId}/messages?limit=30&before=${cursor}`
    );
    const identity = identityRef.current;
    const decrypted = await Promise.all(
      page.messages.map(async (message) => {
        const text = identity ? await decryptEnvelope(message.ciphertext, identity) : null;
        return { ...message, text: text ?? (message.ciphertext ? '🔒 Tidak bisa didekripsi' : null) };
      })
    );
    dispatch({ type: 'messages', conversationId, messages: decrypted, prepend: true, cursor: page.nextCursor });
  }, []);

  const sendPlain = useCallback(
    async (conversationId: string, payload: { text?: string; media?: Message['media'] }) => {
      const identity = identityRef.current;
      if (!identity) throw new Error('Identitas E2EE belum siap');
      const keys = await recipientKeys(conversationId);
      if (keys.length === 0) throw new Error('Tidak ada perangkat penerima dengan kunci E2EE');

      // Nyatakan isi pesan bersama metadata media sebagai satu JSON.
      const content = JSON.stringify({
        t: payload.text || null,
        ...(payload.media ? { m: payload.media } : {})
      });
      const envelopes = await encryptForDevices(content, keys, identity);
      const clientMessageId = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
      const localId = `local-${clientMessageId}`;

      const optimistic: Message = {
        id: localId,
        conversationId,
        senderId: stateRef.current.user?.id || 'me',
        kind: payload.media ? 'media' : 'text',
        ciphertext: null,
        text: payload.text || (payload.media ? payload.media.name : null),
        clientMessageId,
        deliveredBy: [],
        readBy: [],
        createdAt: new Date().toISOString(),
        local: true,
        media: payload.media
      };
      dispatch({ type: 'message-upsert', message: optimistic });
      dispatch({ type: 'outbox', localId, status: 'sending' });

      try {
        // Jalur utama: WS dengan ACK. Fallback: REST bila WS tidak menjawab.
        try {
          if (!clientRef.current) throw new Error('Realtime belum siap');
          await clientRef.current.sendWithAck('chat:send', {
            conversationId,
            clientMessageId,
            kind: payload.media ? 'media' : 'text',
            ciphertexts: envelopes,
            hasMedia: Boolean(payload.media),
            hint: payload.media ? 'media' : undefined
          });
          dispatch({ type: 'outbox', localId, status: 'done' });
        } catch {
          const sent = await api<{ message: Message }>('/messages', {
            method: 'POST',
            body: {
              conversationId,
              clientMessageId,
              kind: payload.media ? 'media' : 'text',
              ciphertexts: envelopes,
              hasMedia: Boolean(payload.media),
              hint: payload.media ? 'media' : undefined
            }
          });
          dispatch({ type: 'outbox', localId, status: 'done' });
          dispatch({
            type: 'message-upsert',
            message: { ...sent.message, text: optimistic.text, media: payload.media }
          });
        }
      } catch (error: any) {
        dispatch({ type: 'outbox', localId, status: 'failed' });
        dispatch({ type: 'message-patch', id: localId, patch: { failed: true } });
        throw error;
      }
    },
    [recipientKeys]
  );

  const sendText = useCallback(
    async (conversationId: string, text: string) => {
      const clean = text.trim();
      if (!clean) return;
      await sendPlain(conversationId, { text: clean });
    },
    [sendPlain]
  );

  const sendFile = useCallback(
    async (conversationId: string, file: File) => {
      if (file.size > 10 * 1024 * 1024) throw new Error('Ukuran file maksimal 10 MB');
      // 1) enkripsi file di klien, 2) unggah blob, 3) kirim kunci di dalam pesan.
      const { blob, keyB64, ivB64, macB64 } = await encryptFile(file);
      const form = new FormData();
      form.append('file', blob, `${crypto.randomUUID()}.bin`);
      form.append('conversationId', conversationId);
      form.append('encrypted', 'true');
      const upload = await api<{ mediaId: string; url: string }>('/media', {
        method: 'POST',
        body: form,
        raw: true
      });
      await sendPlain(conversationId, {
        media: {
          url: upload.url,
          name: file.name,
          mime: file.type || 'application/octet-stream',
          size: file.size,
          keyB64,
          ivB64,
          msgMacB64: macB64
        }
      });
    },
    [sendPlain]
  );

  const retryMessage = useCallback(
    async (message: Message) => {
      if (!message.text) return;
      // Hapus pesan lokal yang gagal, lalu kirim ulang isi yang sama.
      try {
        await sendText(message.conversationId, message.text);
        dispatch({ type: 'message-patch', id: message.id, patch: { failed: false, local: false } });
      } catch (error) {
        dispatch({ type: 'message-patch', id: message.id, patch: { failed: true } });
        throw error;
      }
    },
    [sendText]
  );

  const startChatWith = useCallback(async (username: string) => {
    const result = await api<{ conversation: { id: string; peer: any; createdAt: string } }>(
      '/conversations/direct',
      { method: 'POST', body: { username } }
    );
    const conversation: Conversation = {
      id: result.conversation.id,
      type: 'direct',
      createdAt: result.conversation.createdAt,
      lastMessageAt: new Date().toISOString(),
      unreadCount: 0,
      peer: result.conversation.peer,
      lastMessage: null
    };
    dispatch({ type: 'conversation-upsert', conversation });
    return conversation;
  }, []);

  const markRead = useCallback((conversationId: string, messageId?: string) => {
    clientRef.current?.send('message:read', { conversationId, messageId });
    api(`/conversations/${conversationId}/read`, { method: 'POST', body: { messageId } }).catch(() => {});
  }, []);

  const setActiveId = useCallback((id: string | null) => {
    dispatch({ type: 'active', id });
  }, []);

  const setTyping = useCallback((conversationId: string, typing: boolean) => {
    clientRef.current?.send(typing ? 'typing:start' : 'typing:stop', { conversationId });
  }, []);

  const refreshConversations = useCallback(async () => {
    const result = await api<{ conversations: Conversation[] }>('/conversations');
    const identity = identityRef.current;
    const hydrated = await Promise.all(
      result.conversations.map(async (conversation) => {
        if (!conversation.lastMessage) return conversation;
        const text = identity ? await decryptEnvelope(conversation.lastMessage.ciphertext, identity) : null;
        return {
          ...conversation,
          lastMessage: { ...conversation.lastMessage, text: text ?? '🔒 Pesan terenkripsi' }
        };
      })
    );
    dispatch({ type: 'conversations', conversations: hydrated });
  }, []);

  const loadDevices = useCallback(async () => {
    const result = await api<{ devices: DeviceInfo[] }>('/devices');
    return result.devices;
  }, []);

  const revokeDevice = useCallback(async (deviceId: string) => {
    await api(`/devices/${deviceId}`, { method: 'DELETE' });
  }, []);

  const signOut = useCallback(async () => {
    clientRef.current?.disconnect();
    await logoutSession();
    dispatch({ type: 'logout' });
  }, []);

  const dismissError = useCallback(() => dispatch({ type: 'error', error: null }), []);

  // Muat ulang daftar percakapan ketika koneksi WS kembali terbuka.
  useEffect(() => {
    if (state.realtime === 'open' && state.phase === 'ready') {
      refreshConversations().catch(() => {});
    }
  }, [state.realtime, state.phase, refreshConversations]);

  // Ganti tab → tandai sudah dibaca.
  useEffect(() => {
    const onFocus = () => {
      if (state.activeId) markRead(state.activeId, state.messages[state.activeId]?.at(-1)?.id);
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [state.activeId, state.messages, markRead]);

  const value = useMemo<StoreValue>(
    () => ({
      state,
      realtime: client,
      identity: identityRef.current,
      openConversation,
      sendText,
      sendFile,
      retryMessage,
      loadOlder,
      startChatWith,
      markRead,
      setActiveId,
      setTyping,
      refreshConversations,
      loadDevices,
      revokeDevice,
      signOut,
      dismissError
    }),
    [
      state,
      client,
      openConversation,
      sendText,
      sendFile,
      retryMessage,
      loadOlder,
      startChatWith,
      markRead,
      setActiveId,
      setTyping,
      refreshConversations,
      loadDevices,
      revokeDevice,
      signOut,
      dismissError
    ]
  );

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore() {
  const context = useContext(StoreContext);
  if (!context) throw new Error('useStore harus dipakai di dalam <StoreProvider>');
  return context;
}

export { writeSession };
