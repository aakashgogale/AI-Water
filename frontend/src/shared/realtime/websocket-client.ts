import { env } from '@/shared/config/env';
import { getSessionToken, openApiClient } from '@/shared/api/client';
import type { ConnectionStatus, RealtimeClient, WebSocketMessagePayload } from './types';

/** Result of asking the backend for a single-use socket ticket. */
export type TicketResult = { ticket: string } | { unauthorized: true };

export interface WebSocketClientOptions {
  /** Fetches a ticket; defaults to the customer table-session ticket. */
  fetchTicket?: () => Promise<TicketResult | null>;
  /** Reconnect attempts before giving up. The panel uses Infinity: it stays open all day. */
  maxReconnectAttempts?: number;
}

async function fetchCustomerTicket(): Promise<TicketResult | null> {
  const sessionToken = getSessionToken();
  if (!sessionToken) return null;

  const { data, error, response } = await openApiClient.POST('/v1/customer/ws-ticket', {
    headers: {
      'X-Customer-Session': sessionToken,
      'ngrok-skip-browser-warning': 'true',
    },
  });

  if (response?.status === 401 || response?.status === 403) {
    return { unauthorized: true };
  }
  if (error || !data?.ticket) {
    return null;
  }
  return { ticket: data.ticket };
}

export class WebSocketClient implements RealtimeClient {
  private ws: WebSocket | null = null;
  private status: ConnectionStatus = 'disconnected';
  private subscribers = new Set<(event: WebSocketMessagePayload) => void>();
  private statusListeners = new Set<(status: ConnectionStatus) => void>();
  private lastSeq: number = 0;
  private reconnectAttempt = 0;
  private reconnectTimeout: any = null;
  private isExplicitlyClosed = false;

  private fetchTicket: () => Promise<TicketResult | null>;
  private maxReconnectAttempts: number;

  constructor(private wsUrlBase: string = env.NEXT_PUBLIC_WS_URL, options: WebSocketClientOptions = {}) {
    this.fetchTicket = options.fetchTicket ?? fetchCustomerTicket;
    this.maxReconnectAttempts = options.maxReconnectAttempts ?? 5;
  }

  private setStatus(newStatus: ConnectionStatus) {
    if (this.status !== newStatus) {
      this.status = newStatus;
      this.statusListeners.forEach((listener) => listener(newStatus));
    }
  }

  getStatus(): ConnectionStatus {
    return this.status;
  }

  async connect(): Promise<void> {
    if (this.status === 'connected' || this.status === 'connecting') {
      return;
    }

    this.isExplicitlyClosed = false;
    this.setStatus(this.reconnectAttempt > 0 ? 'reconnecting' : 'connecting');

    try {
      // 1. Fetch single-use WS ticket
      const result = await this.fetchTicket();
      if (!result || 'unauthorized' in result) {
        // No credentials or rejected: disconnect without an infinite reconnect loop
        this.setStatus('disconnected');
        return;
      }

      const ticket = result.ticket;
      // 2. Build WS URL
      const wsUrl = `${this.wsUrlBase.replace(/^http/, 'ws')}/v1/ws?ticket=${encodeURIComponent(ticket)}`;

      if (typeof window !== 'undefined' && window.location.protocol === 'https:' && wsUrl.startsWith('ws://')) {
        this.setStatus('disconnected');
        return;
      }

      try {
        this.ws = new WebSocket(wsUrl);
      } catch (err) {
        console.warn('Skipping WebSocket connection:', err);
        this.setStatus('disconnected');
        return;
      }

      this.ws.onopen = () => {
        this.reconnectAttempt = 0;
        this.setStatus('connected');

        // Resume if we have lastSeq
        if (this.lastSeq > 0) {
          this.send({
            type: 'resume',
            last_seq: this.lastSeq,
          });
        }
      };

      this.ws.onmessage = (evt) => {
        try {
          const payload: WebSocketMessagePayload = JSON.parse(evt.data);

          // Sequence deduplication
          if (payload.seq !== undefined) {
            if (payload.seq <= this.lastSeq && !payload.replay) {
              return; // Duplicate message, ignore
            }
            if (payload.seq > this.lastSeq) {
              this.lastSeq = payload.seq;
            }
          }

          // Broadcast to subscribers
          this.subscribers.forEach((subscriber) => subscriber(payload));
        } catch (err) {
          console.warn('Failed to parse WS message:', err);
        }
      };

      this.ws.onerror = () => {
        // Handled in onclose
      };

      this.ws.onclose = () => {
        this.ws = null;
        if (!this.isExplicitlyClosed && this.reconnectAttempt < this.maxReconnectAttempts) {
          this.scheduleReconnect();
        } else {
          this.setStatus('disconnected');
        }
      };
    } catch (err) {
      if (!this.isExplicitlyClosed && this.reconnectAttempt < this.maxReconnectAttempts) {
        this.scheduleReconnect();
      } else {
        this.setStatus('disconnected');
      }
    }
  }

  private scheduleReconnect() {
    this.setStatus('reconnecting');
    clearTimeout(this.reconnectTimeout);

    // Exponential backoff with jitter: min(1000 * 2^attempt, 15000) + random jitter
    const backoff = Math.min(1000 * Math.pow(1.5, this.reconnectAttempt), 15000);
    const jitter = Math.random() * 1000;
    const delay = backoff + jitter;

    this.reconnectAttempt++;
    this.reconnectTimeout = setTimeout(() => {
      this.connect();
    }, delay);
  }

  subscribe(handler: (event: WebSocketMessagePayload) => void): () => void {
    this.subscribers.add(handler);
    return () => {
      this.subscribers.delete(handler);
    };
  }

  onStatusChange(handler: (status: ConnectionStatus) => void): () => void {
    this.statusListeners.add(handler);
    handler(this.status);
    return () => {
      this.statusListeners.delete(handler);
    };
  }

  send(message: any): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(typeof message === 'string' ? message : JSON.stringify(message));
    }
  }

  close(): void {
    this.isExplicitlyClosed = true;
    clearTimeout(this.reconnectTimeout);
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.setStatus('disconnected');
  }
}
