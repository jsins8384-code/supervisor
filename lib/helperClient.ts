import type { WindowBounds } from './safety';

export type HelperStatus = 'disconnected' | 'connecting' | 'connected' | 'error';

export type HelperCommand =
  | 'click'
  | 'double_click'
  | 'type'
  | 'key'
  | 'scroll'
  | 'focus_window'
  | 'get_window_bounds'
  | 'screen_size';

export interface HelperResponse<T = Record<string, unknown>> {
  ok: boolean;
  error?: string;
  data?: T;
}

interface PendingRequest {
  resolve: (value: HelperResponse) => void;
  timer: ReturnType<typeof setTimeout>;
}

const DEFAULT_TIMEOUT_MS = 10000;

export function isLocalhostWsUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === 'ws:' &&
      (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')
    );
  } catch {
    return false;
  }
}

export class LocalHelperClient {
  private ws: WebSocket | null = null;
  private pending = new Map<string, PendingRequest>();
  private reqCounter = 0;
  private onStatusChange: (status: HelperStatus, message?: string) => void;

  constructor(onStatusChange: (status: HelperStatus, message?: string) => void) {
    this.onStatusChange = onStatusChange;
  }

  get isConnected(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  connect(url: string, token: string): Promise<void> {
    this.disconnect();
    const trimmedUrl = url.trim() || 'ws://127.0.0.1:8765';
    const trimmedToken = token.trim();

    if (!isLocalhostWsUrl(trimmedUrl)) {
      const msg = 'Helper URL must use ws://127.0.0.1 or ws://localhost.';
      this.onStatusChange('error', msg);
      return Promise.reject(new Error(msg));
    }

    if (!trimmedToken) {
      const msg = 'Paste the pairing token printed by the local helper.';
      this.onStatusChange('error', msg);
      return Promise.reject(new Error(msg));
    }

    this.onStatusChange('connecting', 'Connecting to local helper...');

    return new Promise((resolve, reject) => {
      const target = new URL(trimmedUrl);
      target.searchParams.set('token', trimmedToken);

      let settled = false;
      let socket: WebSocket;
      try {
        socket = new WebSocket(target.toString());
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to open WebSocket.';
        this.onStatusChange('error', msg);
        reject(new Error(msg));
        return;
      }

      this.ws = socket;

      const connectTimer = setTimeout(() => {
        if (!settled) {
          settled = true;
          socket.close();
          const msg = 'Timed out connecting to local helper on 127.0.0.1:8765.';
          this.onStatusChange('error', msg);
          reject(new Error(msg));
        }
      }, 6000);

      socket.onopen = async () => {
        // Verify auth handshake by calling screen_size
        try {
          const probe = await this.sendCommand('screen_size', {});
          clearTimeout(connectTimer);
          if (!probe.ok) {
            throw new Error(probe.error || 'Helper rejected pairing token.');
          }
          if (!settled) {
            settled = true;
            this.onStatusChange('connected');
            resolve();
          }
        } catch (err) {
          clearTimeout(connectTimer);
          const msg = err instanceof Error ? err.message : 'Helper handshake failed.';
          this.disconnect();
          this.onStatusChange('error', msg);
          if (!settled) {
            settled = true;
            reject(new Error(msg));
          }
        }
      };

      socket.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as {
            id?: string;
            ok?: boolean;
            error?: string;
            data?: Record<string, unknown>;
          };
          if (msg.id && this.pending.has(msg.id)) {
            const entry = this.pending.get(msg.id)!;
            clearTimeout(entry.timer);
            this.pending.delete(msg.id);
            entry.resolve({
              ok: Boolean(msg.ok),
              error: msg.error,
              data: msg.data,
            });
          }
        } catch {
          // Ignore malformed frame
        }
      };

      socket.onerror = () => {
        if (!settled) {
          clearTimeout(connectTimer);
          settled = true;
          const msg = 'Could not reach local helper. Make sure npm start is running in local-helper.';
          this.onStatusChange('error', msg);
          reject(new Error(msg));
        }
      };

      socket.onclose = (event) => {
        clearTimeout(connectTimer);
        this.rejectAllPending('Local helper disconnected.');
        if (this.ws === socket) {
          this.ws = null;
        }
        if (!settled) {
          settled = true;
          const msg = event.reason || `Connection closed (code ${event.code}).`;
          this.onStatusChange('error', msg);
          reject(new Error(msg));
        } else {
          this.onStatusChange('disconnected', event.reason || undefined);
        }
      };
    });
  }

  disconnect(): void {
    this.rejectAllPending('Disconnected by user.');
    if (this.ws) {
      const s = this.ws;
      this.ws = null;
      try {
        s.close(1000, 'client_disconnect');
      } catch {
        // Ignore close errors
      }
    }
    this.onStatusChange('disconnected');
  }

  private rejectAllPending(reason: string): void {
    for (const [, entry] of this.pending) {
      clearTimeout(entry.timer);
      entry.resolve({ ok: false, error: reason });
    }
    this.pending.clear();
  }

  sendCommand<T = Record<string, unknown>>(
    command: HelperCommand,
    params: Record<string, unknown>,
    timeoutMs = DEFAULT_TIMEOUT_MS
  ): Promise<HelperResponse<T>> {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return Promise.resolve({
        ok: false,
        error: 'Local helper is not connected.',
      });
    }

    const id = `cmd_${Date.now()}_${++this.reqCounter}`;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          resolve({ ok: false, error: `Command "${command}" timed out after ${timeoutMs}ms.` });
        }
      }, timeoutMs);

      this.pending.set(id, {
        resolve: resolve as (value: HelperResponse) => void,
        timer,
      });

      try {
        this.ws?.send(JSON.stringify({ id, command, params }));
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        resolve({
          ok: false,
          error: err instanceof Error ? err.message : 'Failed sending command to helper.',
        });
      }
    });
  }

  async getScreenSize(): Promise<HelperResponse<WindowBounds>> {
    return this.sendCommand<WindowBounds>('screen_size', {});
  }

  async getWindowBounds(appName: string): Promise<HelperResponse<WindowBounds>> {
    return this.sendCommand<WindowBounds>('get_window_bounds', { app_name: appName });
  }
}
