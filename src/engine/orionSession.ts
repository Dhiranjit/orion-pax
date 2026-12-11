import type { LinkStatus } from '../types/hud';

const DEFAULT_WS_URL =
  import.meta.env.VITE_BACKEND_WS_URL ?? 'ws://127.0.0.1:8765/ws/session';

export interface OrionSessionCallbacks {
  onStatusChange: (status: LinkStatus) => void;
  onAudioChunk: (pcm24k: ArrayBuffer) => void;
  onTranscript: (role: 'user' | 'assistant', text: string, finished: boolean) => void;
  onTurnComplete: () => void;
  onInterrupted: () => void;
  onError: (message: string) => void;
}

type ServerMessage =
  | { type: 'ready'; model: string; voice: string }
  | { type: 'transcript'; role: 'user' | 'assistant'; text: string; finished: boolean }
  | { type: 'turn_complete' }
  | { type: 'interrupted' }
  | { type: 'error'; message: string };

export class OrionSession {
  private ws: WebSocket | null = null;
  private status: LinkStatus = 'disconnected';
  private connectPromise: Promise<void> | null = null;
  private callbacks: OrionSessionCallbacks;
  private url: string;

  constructor(callbacks: OrionSessionCallbacks, url = DEFAULT_WS_URL) {
    this.callbacks = callbacks;
    this.url = url;
  }

  private setStatus(next: LinkStatus): void {
    if (this.status === next) return;
    this.status = next;
    this.callbacks.onStatusChange(next);
  }

  connect(): Promise<void> {
    if (this.status === 'connected' && this.ws?.readyState === WebSocket.OPEN) {
      return Promise.resolve();
    }
    if (this.connectPromise) {
      return this.connectPromise;
    }

    this.setStatus('connecting');

    this.connectPromise = new Promise<void>((resolve, reject) => {
      let settled = false;
      const ws = new WebSocket(this.url);
      ws.binaryType = 'arraybuffer';
      this.ws = ws;

      const fail = (message: string) => {
        if (settled) return;
        settled = true;
        this.connectPromise = null;
        this.setStatus('error');
        this.callbacks.onError(message);
        reject(new Error(message));
      };

      ws.onmessage = (event: MessageEvent) => {
        if (event.data instanceof ArrayBuffer) {
          this.callbacks.onAudioChunk(event.data);
          return;
        }
        if (typeof event.data !== 'string') return;

        let msg: ServerMessage;
        try {
          msg = JSON.parse(event.data) as ServerMessage;
        } catch {
          return;
        }

        switch (msg.type) {
          case 'ready':
            this.setStatus('connected');
            if (!settled) {
              settled = true;
              this.connectPromise = null;
              resolve();
            }
            break;
          case 'transcript':
            this.callbacks.onTranscript(msg.role, msg.text, msg.finished);
            break;
          case 'turn_complete':
            this.callbacks.onTurnComplete();
            break;
          case 'interrupted':
            this.callbacks.onInterrupted();
            break;
          case 'error':
            this.callbacks.onError(msg.message);
            if (!settled) {
              fail(msg.message);
            } else {
              this.setStatus('error');
            }
            break;
        }
      };

      ws.onerror = () => {
        fail('Backend unreachable — start it with: cd backend && uv run main.py');
      };

      ws.onclose = () => {
        if (this.ws === ws) {
          this.ws = null;
        }
        if (!settled) {
          fail('Session closed before ready');
        } else if (this.status !== 'error') {
          this.setStatus('disconnected');
        }
      };
    });

    return this.connectPromise;
  }

  sendAudio(pcm16k: ArrayBuffer): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(pcm16k);
    }
  }

  sendAudioEnd(): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'audio_end' }));
    }
  }

  sendText(text: string): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'text', text }));
    }
  }

  disconnect(): void {
    this.connectPromise = null;
    if (this.ws) {
      const socket = this.ws;
      this.ws = null;
      socket.onclose = null;
      socket.onerror = null;
      socket.onmessage = null;
      socket.close();
    }
    this.setStatus('disconnected');
  }
}
