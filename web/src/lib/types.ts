// Tipe data yang dipakai bersama oleh store dan komponen UI.

export type Peer = {
  id: string;
  username: string | null;
  displayName: string;
  photoUrl?: string | null;
  about?: string;
  lastSeenAt?: string | null;
};

export type CipherEnvelope = { ciphertext: string; nonce: string; version: number };

export type Message = {
  id: string;
  conversationId: string;
  senderId: string;
  senderDeviceId?: string | null;
  kind: 'text' | 'media' | 'system';
  ciphertext: CipherEnvelope | null;
  hint?: string | null;
  hasMedia?: boolean;
  clientMessageId?: string | null;
  deliveredBy: string[];
  readBy: string[];
  createdAt: string;
  deletedAt?: string | null;
  // ditambahkan di klien:
  text?: string | null;
  local?: boolean;
  failed?: boolean;
  media?: {
    url: string;
    name?: string;
    mime?: string;
    size?: number;
    keyB64?: string;
    ivB64?: string;
    msgMacB64?: string;
  };
};

export type Conversation = {
  id: string;
  type: 'direct' | 'group';
  createdAt: string;
  lastMessageAt: string;
  unreadCount: number;
  peer: Peer | null;
  lastMessage: Message | null;
};

export type DeviceInfo = {
  id: string;
  label: string;
  platform: string;
  lastSeenAt: string | null;
  revokedAt?: string | null;
  createdAt: string;
  hasE2eeKey?: boolean;
  current?: boolean;
  pushTokens?: number;
};

export type RecipientKey = { deviceId: string; publicKey: string; algorithm: string; label?: string };
