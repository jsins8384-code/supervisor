import { int16Base64ToFloat32 } from './audio';
import { OPERATOR_FUNCTION_DECLARATIONS } from './tools';

export type LiveConnectionState =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'error'
  | 'closed';

export interface LiveToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

export interface LiveSessionCallbacks {
  onStateChange: (state: LiveConnectionState, message?: string) => void;
  onToolCalls: (calls: LiveToolCall[]) => void;
  onTranscript: (text: string, isFinal: boolean) => void;
  onInputTranscript?: (text: string) => void;
  onInteractionStatus?: (status: 'IN_PROGRESS' | 'IDLE') => void;
  onGoAway?: (timeLeft?: string) => void;
  onRequestLatestFrame: () => string | null;
}

export interface LiveSessionConfig {
  model: string;
  systemInstruction: string;
  objective: string;
  voiceName?: string;
}

const DEFAULT_MODEL = 'models/gemini-live-1';

export class GeminiLiveSession {
  private ws: WebSocket | null = null;
  private config: LiveSessionConfig;
  private callbacks: LiveSessionCallbacks;
  private resumptionHandle: string | null = null;
  private manualClose = false;
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private isSetupComplete = false;
  private pendingTurns: string[] = [];

  // Audio playback state (24kHz PCM)
  private outputCtx: AudioContext | null = null;
  private nextStartTime = 0;
  private activeSources = new Set<AudioBufferSourceNode>();

  constructor(config: LiveSessionConfig, callbacks: LiveSessionCallbacks) {
    this.config = { ...config };
    this.callbacks = callbacks;
  }

  get active(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN && this.isSetupComplete;
  }

  updateConfig(partial: Partial<LiveSessionConfig>): void {
    this.config = { ...this.config, ...partial };
  }

  async connect(isReconnect = false): Promise<void> {
    this.manualClose = false;
    this.clearReconnectTimer();
    this.callbacks.onStateChange(
      isReconnect ? 'reconnecting' : 'connecting',
      isReconnect ? 'Resuming live session...' : 'Requesting session token...'
    );

    let tokenData: { token: string; model: string; wsUrl: string };
    try {
      const res = await fetch('/api/live/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: this.config.model || DEFAULT_MODEL,
          systemInstruction: this.config.systemInstruction,
        }),
      });
      const json = (await res.json()) as {
        token?: string;
        model?: string;
        wsUrl?: string;
        error?: string;
      };
      if (!res.ok || !json.token || !json.wsUrl) {
        throw new Error(json.error || `Token request failed (${res.status}).`);
      }
      tokenData = {
        token: json.token,
        model: json.model || this.config.model || DEFAULT_MODEL,
        wsUrl: json.wsUrl,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to start live session.';
      this.callbacks.onStateChange('error', msg);
      throw new Error(msg);
    }

    const endpoint = `${tokenData.wsUrl}?access_token=${encodeURIComponent(tokenData.token)}`;

    return new Promise((resolve, reject) => {
      let settled = false;
      this.isSetupComplete = false;

      let socket: WebSocket;
      try {
        socket = new WebSocket(endpoint);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to open Gemini Live WebSocket.';
        this.callbacks.onStateChange('error', msg);
        reject(new Error(msg));
        return;
      }

      this.ws = socket;

      socket.onopen = () => {
        const modelName = tokenData.model.startsWith('models/')
          ? tokenData.model
          : `models/${tokenData.model}`;

        const setupMessage = {
          setup: {
            model: modelName,
            generationConfig: {
              responseModalities: ['AUDIO'],
              mediaResolution: 'MEDIA_RESOLUTION_MEDIUM',
              thinkingConfig: {
                thinkingLevel: 'LOW',
              },
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: {
                    voiceName: this.config.voiceName || 'Mako',
                  },
                },
              },
            },
            systemInstruction: {
              parts: [{ text: this.config.systemInstruction }],
            },
            tools: [
              { googleSearch: {} },
              {
                functionDeclarations: OPERATOR_FUNCTION_DECLARATIONS,
              },
            ],
            contextWindowCompression: {
              slidingWindow: {},
            },
            sessionResumption: this.resumptionHandle
              ? { handle: this.resumptionHandle }
              : {},
            outputAudioTranscription: {},
            inputAudioTranscription: {},
          },
        };

        try {
          socket.send(JSON.stringify(setupMessage));
        } catch (err) {
          if (!settled) {
            settled = true;
            reject(err);
          }
        }
      };

      socket.onmessage = async (event) => {
        let rawText: string;
        if (typeof event.data === 'string') {
          rawText = event.data;
        } else if (event.data instanceof Blob) {
          rawText = await event.data.text();
        } else {
          return;
        }

        let message: Record<string, unknown>;
        try {
          message = JSON.parse(rawText) as Record<string, unknown>;
        } catch {
          return;
        }

        // Session setup completed
        if ('setupComplete' in message) {
          this.isSetupComplete = true;
          this.reconnectAttempts = 0;
          this.callbacks.onStateChange('connected');

          // Re-send objective and latest screen frame after connect/reconnect
          if (this.config.objective.trim()) {
            this.sendObjective(this.config.objective);
          }
          const latestFrame = this.callbacks.onRequestLatestFrame();
          if (latestFrame) {
            this.sendVideoFrame(latestFrame);
          }

          // Flush any queued turns
          while (this.pendingTurns.length > 0) {
            const text = this.pendingTurns.shift()!;
            this.sendUserText(text);
          }

          if (!settled) {
            settled = true;
            resolve();
          }
          return;
        }

        // Track session resumption handles
        const resumption = message.sessionResumptionUpdate as
          | { newHandle?: string; resumable?: boolean }
          | undefined;
        if (resumption?.newHandle) {
          this.resumptionHandle = resumption.newHandle;
        }

        // Handle server GoAway warning
        const goAway = message.goAway as { timeLeft?: string } | undefined;
        if (goAway) {
          this.callbacks.onGoAway?.(goAway.timeLeft);
          this.scheduleReconnect('Session expiring soon; reconnecting...');
          return;
        }

        // Handle tool calls
        const toolCall = message.toolCall as
          | { functionCalls?: Array<{ id?: string; name?: string; args?: Record<string, unknown> }> }
          | undefined;
        if (toolCall?.functionCalls && toolCall.functionCalls.length > 0) {
          const calls: LiveToolCall[] = toolCall.functionCalls.map((fc, idx) => ({
            id: fc.id || `call_${Date.now()}_${idx}`,
            name: fc.name || '',
            args: fc.args && typeof fc.args === 'object' ? fc.args : {},
          }));
          this.callbacks.onToolCalls(calls);
        }

        // Handle model audio, transcripts, interruption, and status
        const serverContent = message.serverContent as
          | {
              interrupted?: boolean;
              turnComplete?: boolean;
              interactionStatus?: 'IN_PROGRESS' | 'IDLE';
              outputTranscription?: { text?: string };
              inputTranscription?: { text?: string };
              modelTurn?: {
                parts?: Array<{
                  text?: string;
                  inlineData?: { mimeType?: string; data?: string };
                }>;
              };
            }
          | undefined;

        if (serverContent) {
          if (serverContent.interrupted) {
            this.stopAudioPlayback();
          }
          if (serverContent.interactionStatus) {
            this.callbacks.onInteractionStatus?.(serverContent.interactionStatus);
          }
          if (serverContent.outputTranscription?.text) {
            this.callbacks.onTranscript(serverContent.outputTranscription.text, Boolean(serverContent.turnComplete));
          }
          if (serverContent.inputTranscription?.text) {
            this.callbacks.onInputTranscript?.(serverContent.inputTranscription.text);
          }
          const parts = serverContent.modelTurn?.parts ?? [];
          for (const part of parts) {
            if (part.inlineData?.data && (part.inlineData.mimeType?.includes('audio') ?? true)) {
              this.enqueueAudioChunk(part.inlineData.data);
            } else if (part.text) {
              this.callbacks.onTranscript(part.text, Boolean(serverContent.turnComplete));
            }
          }
        }
      };

      socket.onerror = () => {
        if (!settled) {
          settled = true;
          const msg = 'Live WebSocket connection error. Verify your API key and model access.';
          this.callbacks.onStateChange('error', msg);
          reject(new Error(msg));
        }
      };

      socket.onclose = (event) => {
        this.isSetupComplete = false;
        if (this.ws === socket) {
          this.ws = null;
        }
        if (this.manualClose) {
          this.callbacks.onStateChange('closed');
          return;
        }
        const reason = event.reason || `Live connection closed (code ${event.code}).`;
        if (!settled) {
          settled = true;
          this.callbacks.onStateChange('error', reason);
          reject(new Error(reason));
          return;
        }
        // Auto-reconnect on unexpected close with session resumption
        this.scheduleReconnect(reason);
      };
    });
  }

  private scheduleReconnect(reason: string): void {
    if (this.manualClose || this.reconnectTimer) return;
    if (this.reconnectAttempts >= 3) {
      this.callbacks.onStateChange('error', `Disconnected: ${reason}`);
      return;
    }
    const delayMs = 1000 * Math.pow(2, this.reconnectAttempts);
    this.reconnectAttempts += 1;
    this.callbacks.onStateChange('reconnecting', `${reason} Reconnecting in ${Math.round(delayMs / 1000)}s...`);

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.manualClose) return;
      this.closeSocketOnly();
      void this.connect(true).catch(() => {
        // State already updated by connect()
      });
    }, delayMs);
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private closeSocketOnly(): void {
    if (this.ws) {
      const socket = this.ws;
      this.ws = null;
      this.isSetupComplete = false;
      try {
        socket.close(1000, 'reconnect');
      } catch {
        // Ignore close error
      }
    }
  }

  disconnect(): void {
    this.manualClose = true;
    this.clearReconnectTimer();
    this.stopAudioPlayback();
    this.pendingTurns = [];
    this.resumptionHandle = null;
    this.closeSocketOnly();
    this.callbacks.onStateChange('idle');
  }

  sendVideoFrame(base64Jpeg: string): boolean {
    if (!this.active || !this.ws) return false;
    try {
      this.ws.send(
        JSON.stringify({
          realtimeInput: {
            video: {
              data: base64Jpeg,
              mimeType: 'image/jpeg',
            },
          },
        })
      );
      return true;
    } catch {
      return false;
    }
  }

  sendAudioChunk(base64Pcm16k: string): boolean {
    if (!this.active || !this.ws) return false;
    try {
      this.ws.send(
        JSON.stringify({
          realtimeInput: {
            audio: {
              data: base64Pcm16k,
              mimeType: 'audio/pcm;rate=16000',
            },
          },
        })
      );
      return true;
    } catch {
      return false;
    }
  }

  sendObjective(objective: string): boolean {
    const trimmed = objective.trim();
    if (!trimmed) return false;
    this.config.objective = trimmed;
    return this.sendUserText(`Objective: ${trimmed}`);
  }

  sendUserText(text: string): boolean {
    const trimmed = text.trim();
    if (!trimmed) return false;
    if (!this.active || !this.ws) {
      this.pendingTurns.push(trimmed);
      return false;
    }
    try {
      this.ws.send(
        JSON.stringify({
          clientContent: {
            turns: [
              {
                role: 'user',
                parts: [{ text: trimmed }],
              },
            ],
            turnComplete: true,
          },
        })
      );
      return true;
    } catch {
      return false;
    }
  }

  sendToolResponse(
    responses: Array<{ id: string; name: string; response: Record<string, unknown> }>
  ): boolean {
    if (!this.active || !this.ws || responses.length === 0) return false;
    try {
      this.ws.send(
        JSON.stringify({
          toolResponse: {
            functionResponses: responses.map((r) => ({
              id: r.id,
              name: r.name,
              response: r.response,
            })),
          },
        })
      );
      return true;
    } catch {
      return false;
    }
  }

  private ensureOutputContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.outputCtx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.outputCtx = new AudioCtx({ sampleRate: 24000 });
      this.nextStartTime = this.outputCtx.currentTime;
    }
    if (this.outputCtx.state === 'suspended') {
      void this.outputCtx.resume();
    }
    return this.outputCtx;
  }

  private enqueueAudioChunk(base64Pcm: string): void {
    const ctx = this.ensureOutputContext();
    if (!ctx) return;
    const samples = int16Base64ToFloat32(base64Pcm);
    if (samples.length === 0) return;

    const buffer = ctx.createBuffer(1, samples.length, 24000);
    buffer.getChannelData(0).set(samples);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);

    const startTime = Math.max(ctx.currentTime + 0.02, this.nextStartTime);
    source.start(startTime);
    this.nextStartTime = startTime + buffer.duration;

    this.activeSources.add(source);
    source.onended = () => {
      this.activeSources.delete(source);
    };
  }

  stopAudioPlayback(): void {
    for (const source of this.activeSources) {
      try {
        source.stop();
      } catch {
        // Already stopped
      }
    }
    this.activeSources.clear();
    if (this.outputCtx) {
      this.nextStartTime = this.outputCtx.currentTime;
    }
  }
}
