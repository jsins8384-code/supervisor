'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  MonitorUp,
  MonitorOff,
  Play,
  Pause,
  Square,
  OctagonX,
  Mic,
  MicOff,
  Settings,
  Send,
  LogIn,
  LogOut,
  CheckCircle2,
  HelpCircle,
  AlertTriangle,
  Trash2,
  Crosshair,
} from 'lucide-react';
import { useFirebaseAuth } from './FirebaseProvider';
import { ApprovalModal, type PendingApproval } from './ApprovalModal';
import { SettingsModal, type OperatorSettings } from './SettingsModal';
import { ActionLogPanel } from './ActionLogPanel';
import { HelperPanel } from './HelperPanel';
import { PresetPanel } from './PresetPanel';
import {
  BUILT_IN_PRESETS,
  PRESET_STORAGE_KEY,
  makeSafePresetId,
  mergeWithBuiltIns,
  parseStoredPresets,
  type PromptPreset,
} from '@/lib/presets';
import {
  assessActionRisk,
  clampNumber,
  normalizeAndMapCoordinates,
  type WindowBounds,
} from '@/lib/safety';
import { formatActionLogExport, type ActionLogEntry } from '@/lib/tools';
import { LocalHelperClient, type HelperStatus } from '@/lib/helperClient';
import {
  GeminiLiveSession,
  type LiveConnectionState,
  type LiveToolCall,
} from '@/lib/liveSession';
import { downsampleBuffer, float32ToInt16Base64 } from '@/lib/audio';
import {
  deleteCloudPreset,
  deleteCloudSession,
  loadCloudPresets,
  loadCloudSessions,
  saveCloudPreset,
  saveCloudSession,
  type SavedSessionRecord,
} from '@/lib/firestoreSync';

const SETTINGS_STORAGE_KEY = 'screen_operator_settings_v1';

const DEFAULT_SETTINGS: OperatorSettings = {
  fps: 1,
  maxActions: 50,
  confirmEveryAction: false,
  targetAppName: '',
  model: 'models/gemini-live-1',
};

type RunState = 'idle' | 'running' | 'paused' | 'stopped' | 'killed' | 'completed';
type BottomTab = 'log' | 'helper' | 'history';

interface ClickOverlayPoint {
  x: number; // 0..1000
  y: number; // 0..1000
  tool: string;
  at: number;
}

function liveStateLabel(state: LiveConnectionState): string {
  switch (state) {
    case 'connected':
      return 'Connected';
    case 'connecting':
      return 'Connecting';
    case 'reconnecting':
      return 'Reconnecting';
    case 'error':
      return 'Error';
    case 'closed':
      return 'Closed';
    default:
      return 'Idle';
  }
}

function helperStateLabel(state: HelperStatus): string {
  switch (state) {
    case 'connected':
      return 'Connected';
    case 'connecting':
      return 'Connecting';
    case 'error':
      return 'Error';
    default:
      return 'Offline';
  }
}

export function ScreenOperatorApp() {
  const { user, authReady, authError, signingIn, signIn, signOut } = useFirebaseAuth();

  // Presets & System prompt
  const [presets, setPresets] = useState<PromptPreset[]>(BUILT_IN_PRESETS);
  const [activePresetId, setActivePresetId] = useState<string>(BUILT_IN_PRESETS[0].id);
  const [draftPrompt, setDraftPrompt] = useState<string>(BUILT_IN_PRESETS[0].prompt);
  const [appliedPrompt, setAppliedPrompt] = useState<string>(BUILT_IN_PRESETS[0].prompt);

  // Objective & Settings
  const [objective, setObjective] = useState<string>('');
  const [settings, setSettings] = useState<OperatorSettings>(DEFAULT_SETTINGS);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [bottomTab, setBottomTab] = useState<BottomTab>('log');

  // Screen & Audio state
  const [isSharing, setIsSharing] = useState(false);
  const [shareSurface, setShareSurface] = useState<string>('');
  const [micOn, setMicOn] = useState(false);
  const [micLevel, setMicLevel] = useState(0);

  // Connection & Execution state
  const [runState, setRunState] = useState<RunState>('idle');
  const [liveState, setLiveState] = useState<LiveConnectionState>('idle');
  const [liveMessage, setLiveMessage] = useState<string>('');
  const [helperUrl, setHelperUrl] = useState('ws://127.0.0.1:8765');
  const [helperToken, setHelperToken] = useState('');
  const [helperStatus, setHelperStatus] = useState<HelperStatus>('disconnected');
  const [helperMessage, setHelperMessage] = useState<string>('');
  const [screenBounds, setScreenBounds] = useState<WindowBounds | null>(null);

  // Action log & Feedback overlays
  const [actionLog, setActionLog] = useState<ActionLogEntry[]>([]);
  const [actionCount, setActionCount] = useState(0);
  const [lastClick, setLastClick] = useState<ClickOverlayPoint | null>(null);
  const [pendingApproval, setPendingApproval] = useState<PendingApproval | null>(null);
  const [askUserQuestion, setAskUserQuestion] = useState<string | null>(null);
  const [askUserReply, setAskUserReply] = useState('');
  const [taskSummary, setTaskSummary] = useState<string | null>(null);
  const [transcript, setTranscript] = useState<string>('');
  const [notice, setNotice] = useState<{ kind: 'info' | 'error'; text: string } | null>(null);
  const [savedSessions, setSavedSessions] = useState<SavedSessionRecord[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(false);

  // Refs for callbacks & intervals
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const captureCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const frameIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const micCtxRef = useRef<AudioContext | null>(null);
  const micProcessorRef = useRef<ScriptProcessorNode | null>(null);
  const liveSessionRef = useRef<GeminiLiveSession | null>(null);
  const helperClientRef = useRef<LocalHelperClient | null>(null);
  const approvalResolverRef = useRef<((approved: boolean) => void) | null>(null);
  const askUserResolverRef = useRef<((reply: string | null) => void) | null>(null);
  const latestFrameRef = useRef<string | null>(null);
  const killedRef = useRef(false);
  const runStateRef = useRef<RunState>('idle');
  const actionCountRef = useRef(0);
  const settingsRef = useRef<OperatorSettings>(DEFAULT_SETTINGS);
  const objectiveRef = useRef('');
  const appliedPromptRef = useRef(BUILT_IN_PRESETS[0].prompt);
  const shareSurfaceRef = useRef('');
  const activePresetNameRef = useRef(BUILT_IN_PRESETS[0].name);
  const userRef = useRef(user);

  // Keep refs in sync
  useEffect(() => {
    runStateRef.current = runState;
  }, [runState]);
  useEffect(() => {
    actionCountRef.current = actionCount;
  }, [actionCount]);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);
  useEffect(() => {
    objectiveRef.current = objective;
  }, [objective]);
  useEffect(() => {
    appliedPromptRef.current = appliedPrompt;
  }, [appliedPrompt]);
  useEffect(() => {
    shareSurfaceRef.current = shareSurface;
  }, [shareSurface]);
  useEffect(() => {
    userRef.current = user;
  }, [user]);
  useEffect(() => {
    const found = presets.find((p) => p.id === activePresetId);
    activePresetNameRef.current = found?.name || 'CLI supervisor';
  }, [presets, activePresetId]);

  // Hydrate presets & settings from localStorage on mount
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const storedPresets = parseStoredPresets(localStorage.getItem(PRESET_STORAGE_KEY));
        setPresets(storedPresets);
        const rawSettings = localStorage.getItem(SETTINGS_STORAGE_KEY);
        if (rawSettings) {
          const parsed = JSON.parse(rawSettings) as Partial<OperatorSettings>;
          setSettings((prev) => ({
            ...prev,
            fps: clampNumber(parsed.fps, 0.2, 5, prev.fps),
            maxActions: Math.round(clampNumber(parsed.maxActions, 1, 500, prev.maxActions)),
            confirmEveryAction: Boolean(parsed.confirmEveryAction),
            targetAppName: typeof parsed.targetAppName === 'string' ? parsed.targetAppName : '',
          }));
        }
      } catch {
        // Ignore storage read errors
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  // Persist settings to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Ignore quota errors
    }
  }, [settings]);

  // Persist custom presets to localStorage
  const persistLocalPresets = useCallback((nextPresets: PromptPreset[]) => {
    const customOnly = nextPresets.filter((p) => !p.builtIn);
    try {
      localStorage.setItem(PRESET_STORAGE_KEY, JSON.stringify(customOnly));
    } catch {
      // Ignore quota errors
    }
  }, []);

  // Sync Firestore presets & sessions when user signs in
  const uid = user?.uid;
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (!authReady || !uid) {
        if (!cancelled) setSavedSessions([]);
        return;
      }
      setSessionsLoading(true);
      try {
        const [cloudPresets, cloudSessions] = await Promise.all([
          loadCloudPresets(uid),
          loadCloudSessions(uid),
        ]);
        if (cancelled) return;
        if (cloudPresets.length > 0) {
          setPresets((prev) => {
            const byId = new Map<string, PromptPreset>();
            for (const p of prev) {
              if (!p.builtIn) byId.set(p.id, p);
            }
            for (const cp of cloudPresets) {
              byId.set(cp.id, cp);
            }
            const merged = mergeWithBuiltIns(Array.from(byId.values()));
            persistLocalPresets(merged);
            return merged;
          });
        }
        setSavedSessions(cloudSessions);
      } catch (err) {
        if (!cancelled) {
          setNotice({
            kind: 'error',
            text: err instanceof Error ? err.message : 'Unable to sync account data.',
          });
        }
      } finally {
        if (!cancelled) setSessionsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [authReady, uid, persistLocalPresets]);

  // Initialize LocalHelperClient once
  useEffect(() => {
    helperClientRef.current = new LocalHelperClient((status, msg) => {
      setHelperStatus(status);
      setHelperMessage(msg || '');
    });
    return () => {
      helperClientRef.current?.disconnect();
    };
  }, []);

  // Frame capture helper (long edge 1280, quality 0.7 JPEG)
  const captureFrameBase64 = useCallback((): { base64: string; dataUrl: string } | null => {
    const video = videoRef.current;
    if (!video || video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
      return null;
    }
    let canvas = captureCanvasRef.current;
    if (!canvas) {
      canvas = document.createElement('canvas');
      captureCanvasRef.current = canvas;
    }

    const longEdge = 1280;
    const scale = Math.min(1, longEdge / Math.max(video.videoWidth, video.videoHeight));
    const targetW = Math.max(1, Math.round(video.videoWidth * scale));
    const targetH = Math.max(1, Math.round(video.videoHeight * scale));
    canvas.width = targetW;
    canvas.height = targetH;

    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, targetW, targetH);

    const dataUrl = canvas.toDataURL('image/jpeg', 0.7);
    const commaIdx = dataUrl.indexOf(',');
    const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : '';
    if (!base64) return null;
    latestFrameRef.current = base64;
    return { base64, dataUrl };
  }, []);

  const captureThumbnailDataUrl = useCallback((): string | undefined => {
    const video = videoRef.current;
    if (!video || video.readyState < 2 || video.videoWidth === 0) return undefined;
    const thumbCanvas = document.createElement('canvas');
    const maxW = 320;
    const scale = Math.min(1, maxW / video.videoWidth);
    thumbCanvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    thumbCanvas.height = Math.max(1, Math.round(video.videoHeight * scale));
    const ctx = thumbCanvas.getContext('2d');
    if (!ctx) return undefined;
    ctx.drawImage(video, 0, 0, thumbCanvas.width, thumbCanvas.height);
    return thumbCanvas.toDataURL('image/jpeg', 0.65);
  }, []);

  const sendFreshFrameNow = useCallback(() => {
    const captured = captureFrameBase64();
    if (captured && liveSessionRef.current?.active) {
      liveSessionRef.current.sendVideoFrame(captured.base64);
    }
  }, [captureFrameBase64]);

  // Save compact terminal run record to Firestore when signed in
  const archiveSessionRecord = useCallback(
    async (status: SavedSessionRecord['status'], summary: string) => {
      const currentUser = userRef.current;
      if (!currentUser) return;
      try {
        await saveCloudSession(currentUser.uid, {
          objective: objectiveRef.current || 'Untitled objective',
          presetName: activePresetNameRef.current,
          status,
          actionCount: actionCountRef.current,
          summary,
        });
        const refreshed = await loadCloudSessions(currentUser.uid);
        setSavedSessions(refreshed);
      } catch {
        // Non-blocking archival error
      }
    },
    []
  );

  // Stop frame streaming timer
  const stopFrameLoop = useCallback(() => {
    if (frameIntervalRef.current) {
      clearInterval(frameIntervalRef.current);
      frameIntervalRef.current = null;
    }
  }, []);

  // Start frame streaming timer at configured fps
  const startFrameLoop = useCallback(() => {
    stopFrameLoop();
    const intervalMs = Math.max(200, Math.round(1000 / Math.max(0.2, settingsRef.current.fps)));
    sendFreshFrameNow();
    frameIntervalRef.current = setInterval(() => {
      if (runStateRef.current === 'running' && !killedRef.current) {
        sendFreshFrameNow();
      }
    }, intervalMs);
  }, [sendFreshFrameNow, stopFrameLoop]);

  // Re-adjust interval if fps changes while running
  useEffect(() => {
    if (runState === 'running' && isSharing) {
      startFrameLoop();
    }
  }, [settings.fps, runState, isSharing, startFrameLoop]);

  // Microphone capture (16kHz PCM)
  const stopMic = useCallback(() => {
    if (micProcessorRef.current) {
      try {
        micProcessorRef.current.disconnect();
      } catch {
        // Ignore
      }
      micProcessorRef.current = null;
    }
    if (micCtxRef.current) {
      void micCtxRef.current.close();
      micCtxRef.current = null;
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }
    setMicOn(false);
    setMicLevel(0);
  }, []);

  const toggleMic = useCallback(async () => {
    if (micOn) {
      stopMic();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx({ sampleRate: 16000 });
      const source = ctx.createMediaStreamSource(stream);
      const processor = ctx.createScriptProcessor(4096, 1, 1);

      processor.onaudioprocess = (e) => {
        const raw = e.inputBuffer.getChannelData(0);
        // Compute simple RMS level for meter
        let sum = 0;
        for (let i = 0; i < raw.length; i += 1) sum += raw[i] * raw[i];
        const rms = Math.min(1, Math.sqrt(sum / raw.length) * 4);
        setMicLevel(rms);

        if (runStateRef.current === 'running' && !killedRef.current && liveSessionRef.current?.active) {
          const pcm = ctx.sampleRate !== 16000 ? downsampleBuffer(raw, ctx.sampleRate, 16000) : raw;
          liveSessionRef.current.sendAudioChunk(float32ToInt16Base64(pcm));
        }
      };

      source.connect(processor);
      processor.connect(ctx.destination);
      micStreamRef.current = stream;
      micCtxRef.current = ctx;
      micProcessorRef.current = processor;
      setMicOn(true);
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof Error ? `Microphone error: ${err.message}` : 'Unable to access microphone.',
      });
    }
  }, [micOn, stopMic]);

  // Immediate Kill Switch
  const triggerKillSwitch = useCallback(
    (reason = 'Kill switch activated.') => {
      killedRef.current = true;
      runStateRef.current = 'killed';
      setRunState('killed');
      stopFrameLoop();
      liveSessionRef.current?.disconnect();

      if (approvalResolverRef.current) {
        const resolve = approvalResolverRef.current;
        approvalResolverRef.current = null;
        setPendingApproval(null);
        resolve(false);
      }
      if (askUserResolverRef.current) {
        const resolve = askUserResolverRef.current;
        askUserResolverRef.current = null;
        setAskUserQuestion(null);
        resolve(null);
      }

      setNotice({ kind: 'error', text: reason });
      if (actionCountRef.current > 0) {
        void archiveSessionRecord('killed', reason);
      }
    },
    [stopFrameLoop, archiveSessionRecord]
  );

  // Global Esc shortcut for Kill Switch
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (settingsOpen) {
          setSettingsOpen(false);
          return;
        }
        e.preventDefault();
        triggerKillSwitch('Kill switch triggered with Esc.');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [settingsOpen, triggerKillSwitch]);

  // Helper bounds lookup for coordinate mapping
  const resolveTargetBounds = useCallback(async (appHint?: string): Promise<WindowBounds> => {
    const helper = helperClientRef.current;
    if (!helper || !helper.isConnected) {
      return screenBounds || { x: 0, y: 0, w: 1440, h: 900, scaleFactor: 1 };
    }
    const targetApp = (appHint || settingsRef.current.targetAppName || '').trim();
    if (targetApp || shareSurfaceRef.current === 'window') {
      const appToQuery = targetApp || 'Code';
      const winRes = await helper.getWindowBounds(appToQuery);
      if (winRes.ok && winRes.data) {
        setScreenBounds(winRes.data);
        return winRes.data;
      }
    }
    const screenRes = await helper.getScreenSize();
    if (screenRes.ok && screenRes.data) {
      setScreenBounds(screenRes.data);
      return screenRes.data;
    }
    return screenBounds || { x: 0, y: 0, w: 1440, h: 900, scaleFactor: 1 };
  }, [screenBounds]);

  const appendLog = useCallback((entry: ActionLogEntry) => {
    setActionLog((prev) => [entry, ...prev].slice(0, 500));
  }, []);

  // Execute a single Gemini Live tool call through safety gates + local helper
  const executeSingleToolCall = useCallback(
    async (call: LiveToolCall): Promise<{ ok: boolean; error?: string; [key: string]: unknown }> => {
      if (killedRef.current || runStateRef.current !== 'running') {
        return { ok: false, error: 'Session is paused, stopped, or killed.' };
      }

      const maxActions = settingsRef.current.maxActions;
      if (
        call.name !== 'task_complete' &&
        call.name !== 'ask_user' &&
        actionCountRef.current >= maxActions
      ) {
        setRunState('stopped');
        stopFrameLoop();
        setNotice({
          kind: 'error',
          text: `Stopped: reached max actions limit (${maxActions}).`,
        });
        void archiveSessionRecord('max_actions', `Reached limit of ${maxActions} actions.`);
        return { ok: false, error: `Reached max actions limit (${maxActions}).` };
      }

      const args = call.args || {};
      const thumbnailDataUrl = captureThumbnailDataUrl();
      const startedAt = Date.now();

      // Control tools: wait, ask_user, task_complete
      if (call.name === 'wait') {
        const seconds = clampNumber(args.seconds, 1, 30, 2);
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, seconds * 1000);
          const checkKill = setInterval(() => {
            if (killedRef.current) {
              clearTimeout(timer);
              clearInterval(checkKill);
              resolve();
            }
          }, 150);
          setTimeout(() => clearInterval(checkKill), seconds * 1000 + 50);
        });
        const result = killedRef.current
          ? { ok: false, error: 'Wait aborted by kill switch.' }
          : { ok: true, waitedSeconds: seconds };
        appendLog({
          id: call.id,
          timestamp: new Date().toISOString(),
          tool: call.name,
          args,
          result,
          riskLevel: 'safe',
          thumbnailDataUrl,
          durationMs: Date.now() - startedAt,
        });
        sendFreshFrameNow();
        return result;
      }

      if (call.name === 'ask_user') {
        const question =
          typeof args.question === 'string' && args.question.trim()
            ? args.question.trim()
            : 'The operator needs your input to continue.';
        setAskUserQuestion(question);
        setRunState('paused');

        const reply = await new Promise<string | null>((resolve) => {
          askUserResolverRef.current = resolve;
        });

        setAskUserQuestion(null);
        setAskUserReply('');
        if (killedRef.current || reply === null) {
          const result = { ok: false, error: 'User cancelled or kill switch triggered.' };
          appendLog({
            id: call.id,
            timestamp: new Date().toISOString(),
            tool: call.name,
            args,
            result,
            riskLevel: 'safe',
            thumbnailDataUrl,
            durationMs: Date.now() - startedAt,
          });
          return result;
        }
        setRunState('running');
        const result = { ok: true, user_reply: reply };
        appendLog({
          id: call.id,
          timestamp: new Date().toISOString(),
          tool: call.name,
          args,
          result,
          riskLevel: 'safe',
          thumbnailDataUrl,
          durationMs: Date.now() - startedAt,
        });
        sendFreshFrameNow();
        return result;
      }

      if (call.name === 'task_complete') {
        const summary =
          typeof args.summary === 'string' && args.summary.trim()
            ? args.summary.trim()
            : 'Objective complete.';
        setTaskSummary(summary);
        setRunState('completed');
        stopFrameLoop();
        const result = { ok: true, summary };
        appendLog({
          id: call.id,
          timestamp: new Date().toISOString(),
          tool: call.name,
          args,
          result,
          riskLevel: 'safe',
          thumbnailDataUrl,
          durationMs: Date.now() - startedAt,
        });
        void archiveSessionRecord('completed', summary);
        return result;
      }

      // Compute coordinate mapping for pointer tools
      let screenCoords: { x: number; y: number } | undefined;
      let normPoint: { x: number; y: number } | undefined;
      const needsCoords =
        call.name === 'click' ||
        call.name === 'double_click' ||
        call.name === 'scroll' ||
        (call.name === 'type_text' && args.x !== undefined && args.y !== undefined);

      if (needsCoords) {
        const bounds = await resolveTargetBounds();
        const mapped = normalizeAndMapCoordinates(Number(args.x), Number(args.y), bounds);
        normPoint = { x: mapped.normX, y: mapped.normY };
        screenCoords = { x: mapped.screenX, y: mapped.screenY };
      }

      // Safety gate assessment (enforced in code)
      const assessment = assessActionRisk(call.name, args, {
        confirmEveryAction: settingsRef.current.confirmEveryAction,
        activeAppName: settingsRef.current.targetAppName,
        objective: objectiveRef.current,
      });

      if (assessment.blocked) {
        const result = { ok: false, error: assessment.reasons[0] || 'Blocked sensitive input.' };
        appendLog({
          id: call.id,
          timestamp: new Date().toISOString(),
          tool: call.name,
          args,
          result,
          riskLevel: 'blocked',
          thumbnailDataUrl,
          screenCoords,
          durationMs: Date.now() - startedAt,
        });
        return result;
      }

      if (assessment.requiresApproval) {
        const approved = await new Promise<boolean>((resolve) => {
          approvalResolverRef.current = resolve;
          setPendingApproval({
            id: call.id,
            toolName: call.name,
            args,
            assessment,
            screenCoords,
            thumbnailDataUrl,
          });
        });

        setPendingApproval(null);
        if (!approved || killedRef.current) {
          const result = {
            ok: false,
            decision: 'rejected',
            error: killedRef.current
              ? 'Aborted by kill switch.'
              : 'User rejected this action in the safety approval dialog.',
          };
          appendLog({
            id: call.id,
            timestamp: new Date().toISOString(),
            tool: call.name,
            args,
            result,
            riskLevel: assessment.level,
            thumbnailDataUrl,
            screenCoords,
            durationMs: Date.now() - startedAt,
          });
          return result;
        }
      }

      // Run action through the local helper
      const helper = helperClientRef.current;
      if (!helper || !helper.isConnected) {
        const result = {
          ok: false,
          error: 'Local helper is not connected. Start local-helper and pair it in the Helper tab.',
        };
        appendLog({
          id: call.id,
          timestamp: new Date().toISOString(),
          tool: call.name,
          args,
          result,
          riskLevel: assessment.level,
          thumbnailDataUrl,
          screenCoords,
          durationMs: Date.now() - startedAt,
        });
        return result;
      }

      let helperResult: { ok: boolean; error?: string; data?: Record<string, unknown> };
      switch (call.name) {
        case 'click':
          helperResult = await helper.sendCommand('click', {
            x: screenCoords?.x,
            y: screenCoords?.y,
            button: args.button === 'right' ? 'right' : 'left',
          });
          break;
        case 'double_click':
          helperResult = await helper.sendCommand('double_click', {
            x: screenCoords?.x,
            y: screenCoords?.y,
          });
          break;
        case 'type_text':
          helperResult = await helper.sendCommand('type', {
            text: typeof args.text === 'string' ? args.text : '',
            x: screenCoords?.x,
            y: screenCoords?.y,
            press_enter: Boolean(args.press_enter),
          });
          break;
        case 'press_key':
          helperResult = await helper.sendCommand('key', {
            keys: typeof args.keys === 'string' ? args.keys : '',
          });
          break;
        case 'scroll':
          helperResult = await helper.sendCommand('scroll', {
            x: screenCoords?.x,
            y: screenCoords?.y,
            direction: args.direction === 'up' ? 'up' : 'down',
            amount: clampNumber(args.amount, 1, 10, 3),
          });
          break;
        case 'focus_window':
          helperResult = await helper.sendCommand('focus_window', {
            app_name: typeof args.app_name === 'string' ? args.app_name : '',
          });
          break;
        default:
          helperResult = { ok: false, error: `Unknown tool: ${call.name}` };
      }

      if (normPoint && helperResult.ok) {
        setLastClick({ x: normPoint.x, y: normPoint.y, tool: call.name, at: Date.now() });
      }

      const nextCount = actionCountRef.current + 1;
      actionCountRef.current = nextCount;
      setActionCount(nextCount);

      const finalResult: { ok: boolean; error?: string; [key: string]: unknown } = {
        ok: helperResult.ok,
        ...(helperResult.error ? { error: helperResult.error } : {}),
        ...(helperResult.data ?? {}),
      };

      appendLog({
        id: call.id,
        timestamp: new Date().toISOString(),
        tool: call.name,
        args,
        result: finalResult,
        riskLevel: assessment.level,
        thumbnailDataUrl,
        screenCoords,
        durationMs: Date.now() - startedAt,
      });

      // Immediately push a fresh frame so the model sees the result
      setTimeout(() => {
        if (!killedRef.current) sendFreshFrameNow();
      }, 120);

      if (nextCount >= maxActions) {
        setRunState('stopped');
        stopFrameLoop();
        setNotice({
          kind: 'info',
          text: `Reached max actions limit (${maxActions}). Session stopped.`,
        });
        void archiveSessionRecord('max_actions', `Completed ${nextCount} actions (limit reached).`);
      }

      return finalResult;
    },
    [
      appendLog,
      archiveSessionRecord,
      captureThumbnailDataUrl,
      resolveTargetBounds,
      sendFreshFrameNow,
      stopFrameLoop,
    ]
  );

  const handleToolCalls = useCallback(
    async (calls: LiveToolCall[]) => {
      const responses: Array<{ id: string; name: string; response: Record<string, unknown> }> = [];
      for (const call of calls) {
        const res = await executeSingleToolCall(call);
        responses.push({ id: call.id, name: call.name, response: res });
      }
      liveSessionRef.current?.sendToolResponse(responses);
    },
    [executeSingleToolCall]
  );

  const createLiveSession = useCallback(
    (promptText: string) => {
      liveSessionRef.current?.disconnect();
      const session = new GeminiLiveSession(
        {
          model: settingsRef.current.model,
          systemInstruction: promptText,
          objective: objectiveRef.current,
          voiceName: 'Mako',
        },
        {
          onStateChange: (state, msg) => {
            setLiveState(state);
            setLiveMessage(msg || '');
          },
          onToolCalls: (calls) => {
            void handleToolCalls(calls);
          },
          onTranscript: (text, isFinal) => {
            setTranscript((prev) => (isFinal ? text : `${prev}${text}`.slice(-600)));
          },
          onRequestLatestFrame: () => {
            const fresh = captureFrameBase64();
            return fresh?.base64 ?? latestFrameRef.current;
          },
        }
      );
      liveSessionRef.current = session;
      return session;
    },
    [captureFrameBase64, handleToolCalls]
  );

  // Stop sharing screen
  const stopSharing = useCallback(() => {
    stopFrameLoop();
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setIsSharing(false);
    setShareSurface('');
    if (runStateRef.current === 'running') {
      setRunState('stopped');
      liveSessionRef.current?.disconnect();
      setNotice({ kind: 'info', text: 'Screen share ended — operator stopped.' });
    }
  }, [stopFrameLoop]);

  // Share screen via getDisplayMedia
  const startSharing = useCallback(async () => {
    setNotice(null);
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setNotice({
        kind: 'error',
        text: 'Screen sharing is not supported in this browser.',
      });
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 5, max: 15 } },
        audio: false,
      });
      const track = stream.getVideoTracks()[0];
      const trackSettings = track?.getSettings?.() as MediaTrackSettings & { displaySurface?: string };
      const surface = trackSettings?.displaySurface || 'monitor';
      setShareSurface(surface);

      track?.addEventListener('ended', () => {
        stopSharing();
      });

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      setIsSharing(true);

      // Refresh helper bounds if connected
      if (helperClientRef.current?.isConnected) {
        void resolveTargetBounds();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Screen share cancelled.';
      if (!/Permission denied|AbortError/i.test(msg)) {
        setNotice({ kind: 'error', text: msg });
      }
    }
  }, [resolveTargetBounds, stopSharing]);

  // Start / Resume session
  const handleStart = useCallback(async () => {
    setNotice(null);
    setTaskSummary(null);
    killedRef.current = false;

    if (runState === 'paused' && liveSessionRef.current?.active) {
      setRunState('running');
      if (isSharing) startFrameLoop();
      return;
    }

    if (!objective.trim()) {
      setNotice({ kind: 'error', text: 'Enter an objective before starting the operator.' });
      return;
    }

    setActionCount(0);
    actionCountRef.current = 0;
    setTranscript('');
    setRunState('running');
    runStateRef.current = 'running';

    const session = createLiveSession(appliedPrompt);
    try {
      await session.connect();
      if (isSharing) {
        startFrameLoop();
      }
    } catch (err) {
      setRunState('stopped');
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to connect to Gemini Live.',
      });
    }
  }, [appliedPrompt, createLiveSession, isSharing, objective, runState, startFrameLoop]);

  const handlePause = useCallback(() => {
    setRunState('paused');
    stopFrameLoop();
  }, [stopFrameLoop]);

  const handleStop = useCallback(() => {
    stopFrameLoop();
    liveSessionRef.current?.disconnect();
    setRunState('stopped');
    if (actionCountRef.current > 0) {
      void archiveSessionRecord('stopped', 'Stopped by user.');
    }
  }, [archiveSessionRecord, stopFrameLoop]);

  // Send or update objective mid-session
  const handleSendObjective = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      const trimmed = objective.trim();
      if (!trimmed) return;
      if (liveSessionRef.current?.active) {
        liveSessionRef.current.sendObjective(trimmed);
        sendFreshFrameNow();
        setNotice({ kind: 'info', text: 'Updated objective sent to the live session.' });
      } else {
        setNotice({ kind: 'info', text: 'Objective saved. Click Start to send it.' });
      }
    },
    [objective, sendFreshFrameNow]
  );

  // Apply system prompt (reconnects if live)
  const handleApplyPrompt = useCallback(async () => {
    const trimmed = draftPrompt.trim();
    if (!trimmed) return;
    setAppliedPrompt(trimmed);
    appliedPromptRef.current = trimmed;

    if (liveSessionRef.current?.active || runState === 'running' || runState === 'paused') {
      setNotice({ kind: 'info', text: 'Reconnecting session with updated system prompt...' });
      const session = createLiveSession(trimmed);
      try {
        await session.connect();
        if (isSharing && runStateRef.current === 'running') {
          startFrameLoop();
        }
        setNotice({ kind: 'info', text: 'System prompt applied and session reconnected.' });
      } catch (err) {
        setNotice({
          kind: 'error',
          text: err instanceof Error ? err.message : 'Failed to reconnect with new prompt.',
        });
      }
    } else {
      setNotice({ kind: 'info', text: 'System prompt updated.' });
    }
  }, [createLiveSession, draftPrompt, isSharing, runState, startFrameLoop]);

  // Preset CRUD
  const handleSelectPreset = useCallback((preset: PromptPreset) => {
    setActivePresetId(preset.id);
    setDraftPrompt(preset.prompt);
  }, []);

  const handleSaveNewPreset = useCallback(
    (name: string) => {
      const prompt = draftPrompt.trim();
      if (!prompt) return;
      const newPreset: PromptPreset = {
        id: makeSafePresetId(name),
        name: name.slice(0, 80),
        prompt: prompt.slice(0, 8000),
        builtIn: false,
        updatedAt: new Date().toISOString(),
      };
      const next = [...presets, newPreset];
      setPresets(next);
      setActivePresetId(newPreset.id);
      persistLocalPresets(next);
      if (userRef.current) {
        void saveCloudPreset(userRef.current.uid, newPreset).catch((err) => {
          setNotice({
            kind: 'error',
            text: err instanceof Error ? err.message : 'Saved locally; cloud sync failed.',
          });
        });
      }
      setNotice({ kind: 'info', text: `Saved preset "${newPreset.name}".` });
    },
    [draftPrompt, persistLocalPresets, presets]
  );

  const handleDeletePreset = useCallback(
    (id: string) => {
      const target = presets.find((p) => p.id === id);
      if (!target || target.builtIn) return;
      const next = presets.filter((p) => p.id !== id);
      setPresets(next);
      persistLocalPresets(next);
      if (activePresetId === id) {
        setActivePresetId(BUILT_IN_PRESETS[0].id);
        setDraftPrompt(BUILT_IN_PRESETS[0].prompt);
      }
      if (userRef.current) {
        void deleteCloudPreset(userRef.current.uid, id).catch(() => {});
      }
      setNotice({ kind: 'info', text: `Deleted preset "${target.name}".` });
    },
    [activePresetId, persistLocalPresets, presets]
  );

  // Local helper connect/disconnect
  const handleConnectHelper = useCallback(async () => {
    setNotice(null);
    try {
      await helperClientRef.current?.connect(helperUrl, helperToken);
      const sizeRes = await helperClientRef.current?.getScreenSize();
      if (sizeRes?.ok && sizeRes.data) {
        setScreenBounds(sizeRes.data);
      }
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Could not connect to local helper.',
      });
    }
  }, [helperToken, helperUrl]);

  const handleDisconnectHelper = useCallback(() => {
    helperClientRef.current?.disconnect();
    setScreenBounds(null);
  }, []);

  const handleRefreshScreenSize = useCallback(async () => {
    const res = await resolveTargetBounds();
    setNotice({
      kind: 'info',
      text: `Bounds updated: ${res.w}×${res.h} at (${res.x}, ${res.y}) · scale ${res.scaleFactor ?? 1}x`,
    });
  }, [resolveTargetBounds]);

  // Action log export JSON
  const handleExportJson = useCallback(() => {
    const content = formatActionLogExport(actionLog, {
      objective,
      presetName: activePresetNameRef.current,
      model: settings.model,
    });
    const blob = new Blob([content], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `screen-operator-log-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }, [actionLog, objective, settings.model]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      stopFrameLoop();
      stopMic();
      streamRef.current?.getTracks().forEach((t) => t.stop());
      liveSessionRef.current?.disconnect();
    };
  }, [stopFrameLoop, stopMic]);

  return (
    <div className="flex min-h-screen flex-col bg-[#0c0e12] text-[#f1f5f9]">
      {/* Top Bar: Clean 3-zone contract */}
      <header className="sticky top-0 z-30 flex items-center justify-between gap-4 border-b border-white/[0.08] bg-[#0c0e12]/95 px-5 py-3 backdrop-blur-md">
        <div className="flex items-center gap-3 shrink-0">
          <span className="text-base font-semibold tracking-tight text-white whitespace-nowrap shrink-0">
            Screen Operator
          </span>
        </div>

        {/* Center quiet connection readout (real state only) */}
        <div className="hidden min-w-0 items-center gap-2.5 text-xs text-slate-400 md:flex">
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                liveState === 'connected'
                  ? 'bg-emerald-400'
                  : liveState === 'connecting' || liveState === 'reconnecting'
                    ? 'bg-amber-400'
                    : liveState === 'error'
                      ? 'bg-red-400'
                      : 'bg-slate-600'
              }`}
              aria-hidden="true"
            />
            Live: <span className="text-slate-200">{liveStateLabel(liveState)}</span>
          </span>
          <span aria-hidden="true" className="text-slate-600">
            ·
          </span>
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                helperStatus === 'connected'
                  ? 'bg-emerald-400'
                  : helperStatus === 'error'
                    ? 'bg-red-400'
                    : 'bg-slate-600'
              }`}
              aria-hidden="true"
            />
            Helper: <span className="text-slate-200">{helperStateLabel(helperStatus)}</span>
          </span>
          <span aria-hidden="true" className="text-slate-600">
            ·
          </span>
          <span className="font-mono text-slate-400 tabular-nums whitespace-nowrap shrink-0">
            {actionCount}/{settings.maxActions}
          </span>
        </div>

        {/* Right actions */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            aria-label="Open capture and safety settings"
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#13161c] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-[#1b1f27] whitespace-nowrap shrink-0"
          >
            <Settings className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Settings</span>
          </button>

          {user ? (
            <button
              type="button"
              onClick={() => void signOut()}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#13161c] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-[#1b1f27] whitespace-nowrap shrink-0"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden max-w-[140px] truncate sm:inline">
                {user.displayName || user.email || 'Account'}
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void signIn()}
              disabled={signingIn}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#13161c] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-[#1b1f27] disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
              {signingIn ? 'Signing in...' : 'Sign in'}
            </button>
          )}
        </div>
      </header>

      {/* Notice / Error banner */}
      {(notice || authError || (liveState === 'error' && liveMessage)) && (
        <div
          role="status"
          className={`flex items-center justify-between gap-4 border-b px-5 py-2 text-xs ${
            notice?.kind === 'error' || authError || liveState === 'error'
              ? 'border-red-500/20 bg-red-950/40 text-red-200'
              : 'border-blue-500/20 bg-blue-950/30 text-blue-200'
          }`}
        >
          <span className="flex items-center gap-2">
            {(notice?.kind === 'error' || authError || liveState === 'error') && (
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )}
            {notice?.text || authError || liveMessage}
          </span>
          {notice && (
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="text-xs underline opacity-80 hover:opacity-100 whitespace-nowrap shrink-0"
            >
              Dismiss
            </button>
          )}
        </div>
      )}

      {/* Main Split Workspace */}
      <main className="grid flex-1 grid-cols-1 lg:grid-cols-[minmax(0,1fr)_420px]">
        {/* Left Stage: Objective + Live Preview + Transport + Bottom Tabs */}
        <div className="flex min-w-0 flex-col border-white/[0.08] lg:border-r">
          {/* Objective Input Bar */}
          <form
            onSubmit={handleSendObjective}
            className="flex flex-wrap items-center gap-2.5 border-b border-white/[0.08] bg-[#101318] px-5 py-3 sm:flex-nowrap"
          >
            <label htmlFor="objective-input" className="text-xs font-medium text-slate-400 whitespace-nowrap shrink-0">
              Objective
            </label>
            <input
              id="objective-input"
              type="text"
              value={objective}
              onChange={(e) => setObjective(e.target.value)}
              placeholder="e.g. Supervise the coding agent in VS Code terminal and answer routine prompts until tests pass"
              className="min-w-[200px] flex-1 rounded-lg border border-white/[0.08] bg-[#0c0e12] px-3 py-2 text-sm text-white placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!objective.trim()}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#1b1f27] px-3.5 py-2 text-xs font-medium text-slate-100 transition-colors hover:bg-[#252a34] disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              {liveState === 'connected' ? 'Send turn' : 'Set'}
            </button>
          </form>

          {/* Live Screen Preview Viewport */}
          <div className="relative bg-[#08090c]">
            <div
              className={`relative mx-auto w-full overflow-hidden bg-[#08090c] ${
                isSharing ? 'aspect-video max-h-[54vh]' : 'min-h-[290px] sm:aspect-video sm:max-h-[54vh]'
              }`}
              data-testid="screen-preview-stage"
            >
              <video
                ref={videoRef}
                muted
                playsInline
                autoPlay
                className={`h-full w-full object-contain ${isSharing ? 'block' : 'hidden'}`}
              />

              {/* Last click reticle overlay */}
              {isSharing && lastClick && (
                <div
                  className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
                  style={{
                    left: `${(lastClick.x / 1000) * 100}%`,
                    top: `${(lastClick.y / 1000) * 100}%`,
                  }}
                >
                  <div className="flex h-8 w-8 items-center justify-center rounded-full border-2 border-blue-400 bg-blue-500/20 shadow-[0_0_0_4px_rgba(59,130,246,0.18)]">
                    <Crosshair className="h-4 w-4 text-blue-200" aria-hidden="true" />
                  </div>
                  <div className="mt-1 whitespace-nowrap rounded bg-black/80 px-1.5 py-0.5 text-center font-mono text-[10px] text-blue-200 tabular-nums">
                    {lastClick.tool} ({Math.round(lastClick.x)}, {Math.round(lastClick.y)})
                  </div>
                </div>
              )}

              {/* Empty state when not sharing */}
              {!isSharing && (
                <div className="flex h-full w-full flex-col items-center justify-center px-6 py-10 text-center">
                  <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl border border-white/[0.08] bg-[#13161c] text-slate-300">
                    <MonitorUp className="h-6 w-6" aria-hidden="true" />
                  </div>
                  <h1 className="max-w-md text-balance text-xl font-semibold tracking-tight text-white">
                    Share a screen or window to begin
                  </h1>
                  <p className="mt-2 max-w-md text-sm leading-relaxed text-slate-400">
                    Stream your desktop or VS Code window, pair the local macOS helper, set an objective, and supervise every action live.
                  </p>
                  <button
                    type="button"
                    onClick={() => void startSharing()}
                    className="mt-5 inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-500 whitespace-nowrap shrink-0"
                  >
                    <MonitorUp className="h-4 w-4" aria-hidden="true" />
                    Share screen
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Transport & Safety Controls Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-y border-white/[0.08] bg-[#13161c] px-5 py-3">
            <div className="flex flex-wrap items-center gap-2">
              {isSharing ? (
                <button
                  type="button"
                  onClick={stopSharing}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-white/[0.12] bg-[#1b1f27] px-3.5 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-[#252a34] whitespace-nowrap shrink-0"
                >
                  <MonitorOff className="h-3.5 w-3.5" aria-hidden="true" />
                  Stop sharing
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void startSharing()}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-white/[0.12] bg-[#1b1f27] px-3.5 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-[#252a34] whitespace-nowrap shrink-0"
                >
                  <MonitorUp className="h-3.5 w-3.5" aria-hidden="true" />
                  Share screen
                </button>
              )}

              {runState === 'running' ? (
                <button
                  type="button"
                  onClick={handlePause}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-amber-500 whitespace-nowrap shrink-0"
                >
                  <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                  Pause
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleStart()}
                  className={`inline-flex min-h-[40px] items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    isSharing
                      ? 'bg-blue-600 text-white hover:bg-blue-500'
                      : 'border border-white/[0.12] bg-[#1b1f27] text-slate-200 hover:bg-[#252a34]'
                  }`}
                >
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  {runState === 'paused' ? 'Resume' : 'Start'}
                </button>
              )}

              <button
                type="button"
                onClick={handleStop}
                disabled={runState === 'idle' && liveState === 'idle'}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-white/[0.1] bg-[#0c0e12] px-3.5 py-2 text-xs font-medium text-slate-300 transition-colors hover:bg-white/[0.06] disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                <Square className="h-3.5 w-3.5" aria-hidden="true" />
                Stop
              </button>

              <button
                type="button"
                onClick={() => void toggleMic()}
                aria-pressed={micOn}
                className={`inline-flex min-h-[40px] items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  micOn
                    ? 'border-blue-500/40 bg-blue-500/15 text-blue-200 hover:bg-blue-500/25'
                    : 'border-white/[0.1] bg-[#0c0e12] text-slate-300 hover:bg-white/[0.06]'
                }`}
              >
                {micOn ? (
                  <Mic className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <MicOff className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{micOn ? 'Mic on' : 'Mic off'}</span>
                {micOn && (
                  <span className="h-1.5 w-8 overflow-hidden rounded-full bg-white/15">
                    <span
                      className="block h-full bg-blue-400 transition-transform duration-75"
                      style={{ transform: `scaleX(${Math.max(0.08, micLevel)})`, transformOrigin: 'left' }}
                    />
                  </span>
                )}
              </button>
            </div>

            <div className="flex items-center gap-3">
              <span className="hidden font-mono text-xs text-slate-500 tabular-nums sm:inline">
                {runState === 'idle'
                  ? 'Ready'
                  : runState === 'running'
                    ? `Running · ${settings.fps} fps`
                    : runState === 'paused'
                      ? 'Paused'
                      : runState === 'completed'
                        ? 'Complete'
                        : runState === 'killed'
                          ? 'Killed'
                          : 'Stopped'}
              </span>

              <button
                type="button"
                data-testid="kill-switch"
                onClick={() => triggerKillSwitch('Kill switch pressed.')}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-red-500 whitespace-nowrap shrink-0"
              >
                <OctagonX className="h-4 w-4" aria-hidden="true" />
                Kill switch (Esc)
              </button>
            </div>
          </div>

          {/* Bottom Tabbed Panel: Action Log / Local Helper / Saved Runs */}
          <div className="flex flex-1 flex-col bg-[#0f1217]">
            <div
              className="flex items-center gap-1 border-b border-white/[0.08] px-4 pt-2"
              role="tablist"
              aria-label="Workspace panels"
            >
              {(
                [
                  { id: 'log', label: 'Action log' },
                  { id: 'helper', label: 'Local helper' },
                  { id: 'history', label: 'Saved runs' },
                ] as const
              ).map((tab) => {
                const active = bottomTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setBottomTab(tab.id)}
                    className={`border-b-2 px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'border-blue-500 text-white'
                        : 'border-transparent text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {bottomTab === 'log' && (
              <ActionLogPanel
                entries={actionLog}
                onExportJson={handleExportJson}
                onClear={() => {
                  setActionLog([]);
                  setActionCount(0);
                  setLastClick(null);
                }}
              />
            )}

            {bottomTab === 'helper' && (
              <HelperPanel
                url={helperUrl}
                token={helperToken}
                status={helperStatus}
                statusMessage={helperMessage}
                screenBounds={screenBounds}
                onUrlChange={setHelperUrl}
                onTokenChange={setHelperToken}
                onConnect={() => void handleConnectHelper()}
                onDisconnect={handleDisconnectHelper}
                onRefreshScreenSize={() => void handleRefreshScreenSize()}
              />
            )}

            {bottomTab === 'history' && (
              <div className="p-5">
                {!user ? (
                  <div className="flex flex-col items-center justify-center py-8 text-center">
                    <p className="text-sm font-medium text-slate-300">Sign in to sync run history</p>
                    <p className="mt-1 max-w-sm text-xs text-slate-500">
                      Your custom prompt presets and completed session summaries are stored privately in your account when signed in.
                    </p>
                    <button
                      type="button"
                      onClick={() => void signIn()}
                      className="mt-4 inline-flex min-h-[38px] items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-500 whitespace-nowrap shrink-0"
                    >
                      <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                      Sign in with Google
                    </button>
                  </div>
                ) : sessionsLoading ? (
                  <div className="space-y-2">
                    <div className="h-10 rounded-md bg-white/[0.04]" />
                    <div className="h-10 rounded-md bg-white/[0.04]" />
                  </div>
                ) : savedSessions.length === 0 ? (
                  <div className="py-8 text-center">
                    <p className="text-sm font-medium text-slate-300">No saved runs yet</p>
                    <p className="mt-1 text-xs text-slate-500">
                      Completed, stopped, or killed runs automatically appear here.
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-white/[0.06] overflow-hidden rounded-lg border border-white/[0.08]">
                    {savedSessions.map((run) => (
                      <div key={run.id} className="flex items-start justify-between gap-4 px-4 py-3 text-xs">
                        <div className="min-w-0">
                          <div className="truncate font-medium text-slate-100">{run.objective}</div>
                          <div className="mt-0.5 text-slate-500">
                            {run.presetName} · {run.status} ·{' '}
                            <span className="font-mono tabular-nums">{run.actionCount} actions</span>
                          </div>
                          {run.summary && <p className="mt-1 text-slate-400">{run.summary}</p>}
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            await deleteCloudSession(user.uid, run.id);
                            setSavedSessions((prev) => prev.filter((r) => r.id !== run.id));
                          }}
                          aria-label={`Delete saved run '${run.objective}'`}
                          className="shrink-0 rounded p-1.5 text-slate-500 hover:bg-red-500/10 hover:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Right Inspector: Presets, System Prompt, Ask User, Transcript */}
        <aside className="flex flex-col divide-y divide-white/[0.08] bg-[#13161c]">
          <div className="p-5">
            <PresetPanel
              presets={presets}
              activePresetId={activePresetId}
              draftPrompt={draftPrompt}
              appliedPrompt={appliedPrompt}
              onSelectPreset={handleSelectPreset}
              onDraftChange={setDraftPrompt}
              onApplyPrompt={() => void handleApplyPrompt()}
              onSaveNewPreset={handleSaveNewPreset}
              onDeletePreset={handleDeletePreset}
              isLiveConnected={liveState === 'connected'}
              cloudSyncEnabled={Boolean(user)}
            />
          </div>

          {/* Active ask_user prompt */}
          {askUserQuestion && (
            <div className="space-y-3 bg-amber-950/20 p-5">
              <div className="flex items-start gap-2.5">
                <HelpCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
                <div>
                  <h3 className="text-sm font-semibold text-amber-200">Operator question</h3>
                  <p className="mt-1 text-xs leading-relaxed text-amber-100/90">{askUserQuestion}</p>
                </div>
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!askUserReply.trim() || !askUserResolverRef.current) return;
                  const resolve = askUserResolverRef.current;
                  askUserResolverRef.current = null;
                  resolve(askUserReply.trim());
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={askUserReply}
                  onChange={(e) => setAskUserReply(e.target.value)}
                  placeholder="Type your answer..."
                  className="flex-1 rounded-lg border border-amber-500/30 bg-[#0c0e12] px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-amber-600 px-3 py-2 text-xs font-semibold text-white hover:bg-amber-500 whitespace-nowrap shrink-0"
                >
                  Reply
                </button>
              </form>
            </div>
          )}

          {/* Task complete summary */}
          {taskSummary && (
            <div className="space-y-1.5 bg-emerald-950/20 p-5">
              <div className="flex items-center gap-2 text-sm font-semibold text-emerald-300">
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                Task complete
              </div>
              <p className="text-xs leading-relaxed text-emerald-100/90">{taskSummary}</p>
            </div>
          )}

          {/* Spoken Output Transcript & Compact Safety Summary */}
          <div className="flex flex-1 flex-col justify-between gap-5 p-5">
            <div className="space-y-2">
              <h3 className="text-xs font-semibold text-slate-300">Voice output transcript</h3>
              {transcript ? (
                <p className="max-h-40 overflow-auto text-xs leading-relaxed text-slate-300">
                  {transcript}
                </p>
              ) : (
                <p className="text-xs leading-relaxed text-slate-500">
                  Replies spoken by voice Mako (24 kHz PCM) appear here during a live session.
                </p>
              )}
            </div>

            <div className="space-y-2 border-t border-white/[0.08] pt-4 text-xs text-slate-400">
              <div className="flex items-center justify-between">
                <span>Model</span>
                <span className="font-mono text-slate-200">{settings.model}</span>
              </div>
              <div className="flex items-center justify-between">
                <span>Capture rate</span>
                <span className="font-mono text-slate-200 tabular-nums">{settings.fps} fps · 1280px</span>
              </div>
              <div className="flex items-center justify-between">
                <span>Confirm every action</span>
                <span className="font-mono text-slate-200">
                  {settings.confirmEveryAction ? 'On' : 'Off'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span>Risky-action gate</span>
                <span className="font-mono text-emerald-400">Always on</span>
              </div>
            </div>
          </div>
        </aside>
      </main>

      {/* Modals */}
      <ApprovalModal
        pending={pendingApproval}
        onApprove={() => {
          if (approvalResolverRef.current) {
            const resolve = approvalResolverRef.current;
            approvalResolverRef.current = null;
            resolve(true);
          }
        }}
        onReject={() => {
          if (approvalResolverRef.current) {
            const resolve = approvalResolverRef.current;
            approvalResolverRef.current = null;
            resolve(false);
          }
        }}
      />

      <SettingsModal
        open={settingsOpen}
        settings={settings}
        onChange={setSettings}
        onClose={() => setSettingsOpen(false)}
      />
    </div>
  );
}
