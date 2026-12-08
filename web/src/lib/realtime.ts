import { appConfig } from './config';

// ---------------------------------------------------------------------------
// Klien WebSocket dengan:
//  - autentikasi lewat PESAN PERTAMA { event:"auth", data:{ token } }
//  - reconnect exponential backoff + jitter
//  - antrean pesan keluar selama putus koneksi
//  - ping periodik agar proxy tidak memutus koneksi idle
// ---------------------------------------------------------------------------

export type RealtimeStatus = 'idle' | 'connecting' | 'open' | 'reconnecting' | 'closed';

type Handler = (event: string, data: any) => void;
type StatusHandler = (status: RealtimeStatus, info?: { attempt?: number; nextRetryMs?: number }) => void;

export class RealtimeClient {
  private socket: WebSocket | null = null;
  private token: string | null = null;
  private handler: Handler | null = null;
  private statusHandler: StatusHandler | null = null;
  private queue: string[] = [];
  private attempt = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private closedByUser = false;

  status: RealtimeStatus = 'idle';

  onEvent(handler: Handler) {
    this.handler = handler;
    return this;
  }

  onStatus(handler: StatusHandler) {
    this.statusHandler = handler;
    return this;
  }

  connect(token: string) {
    this.token = token;
    this.closedByUser = false;
    this.open();
  }

  private setStatus(status: RealtimeStatus, info?: { attempt?: number; nextRetryMs?: number }) {
    this.status = status;
    this.statusHandler?.(status, info);
  }

  private open() {
    if (!this.token) return;
    this.setStatus(this.attempt === 0 ? 'connecting' : 'reconnecting');
    const socket = new WebSocket(appConfig.wsUrl);
    this.socket = socket;

    socket.onopen = () => {
      this.attempt = 0;
      // Autentikasi HARUS jadi pesan pertama.
      socket.send(JSON.stringify({ event: 'auth', data: { token: this.token } }));
    };

    socket.onmessage = (message) => {
      let packet: { event?: string; data?: unknown };
      try {
        packet = JSON.parse(String(message.data));
      } catch {
        return;
      }
      if (!packet.event) return;
      if (packet.event === 'connected') {
        this.setStatus('open');
        this.flushQueue();
        this.startPing();
      }
      if (packet.event === 'error' && (packet.data as any)?.code === 'UNAUTHORIZED') {
        this.closedByUser = true;
        socket.close();
        return;
      }
      this.handler?.(packet.event, packet.data);
    };

    socket.onclose = () => {
      this.stopPing();
      if (this.closedByUser) {
        this.setStatus('closed');
        return;
      }
      this.scheduleReconnect();
    };

    socket.onerror = () => {
      socket.close();
    };
  }

  private scheduleReconnect() {
    this.attempt += 1;
    // 0.8s, 1.6s, 3.2s … maksimal 20s, dengan jitter ±20%.
    const base = Math.min(20_000, 800 * 2 ** Math.min(this.attempt - 1, 5));
    const delay = Math.round(base * (0.8 + Math.random() * 0.4));
    this.setStatus('reconnecting', { attempt: this.attempt, nextRetryMs: delay });
    this.timer = setTimeout(() => this.open(), delay);
  }

  private startPing() {
    this.stopPing();
    this.pingTimer = setInterval(() => {
      if (this.socket?.readyState === WebSocket.OPEN) {
        this.socket.send(JSON.stringify({ event: 'ping', data: { t: Date.now() } }));
      }
    }, 25_000);
  }

  private stopPing() {
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = null;
  }

  private flushQueue() {
    if (this.socket?.readyState !== WebSocket.OPEN) return;
    while (this.queue.length) this.socket.send(this.queue.shift()!);
  }

  send(event: string, data: unknown) {
    const payload = JSON.stringify({ event, data });
    if (this.socket?.readyState === WebSocket.OPEN && this.status === 'open') {
      this.socket.send(payload);
    } else {
      // Simpan maksimal 50 pesan agar memory tidak membengkak saat offline lama.
      if (this.queue.length < 50) this.queue.push(payload);
    }
  }

  /** Kirim pesan dan tunggu ACK dengan clientMessageId yang sama. */
  sendWithAck(
    event: string,
    data: { clientMessageId: string } & Record<string, unknown>,
    { timeoutMs = 12_000 } = {}
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      const previous = this.handler;
      const timer = setTimeout(() => {
        this.handler = previous;
        reject(new Error('ACK tidak diterima — pesan akan dicoba lagi lewat REST'));
      }, timeoutMs);
      this.handler = (incoming, payload) => {
        previous?.(incoming, payload);
        if (
          incoming === 'chat:ack' &&
          payload?.clientMessageId === data.clientMessageId
        ) {
          clearTimeout(timer);
          this.handler = previous;
          resolve();
        }
      };
      this.send(event, data);
    });
  }

  disconnect() {
    this.closedByUser = true;
    if (this.timer) clearTimeout(this.timer);
    this.stopPing();
    this.socket?.close();
    this.socket = null;
    this.queue = [];
    this.setStatus('closed');
  }
}
