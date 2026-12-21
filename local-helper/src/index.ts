import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { WebSocketServer, type WebSocket } from 'ws';
import { Button, Key, Point, keyboard, mouse, screen } from '@nut-tree-fork/nut-js';

const execFileAsync = promisify(execFile);

const HOST = '127.0.0.1';
const PORT = Number(process.env.HELPER_PORT || 8765);
const TOKEN = process.env.HELPER_TOKEN?.trim() || crypto.randomBytes(24).toString('hex');

mouse.config.autoDelayMs = 40;
mouse.config.mouseSpeed = 1600;
keyboard.config.autoDelayMs = 20;

const KEY_MAP: Record<string, Key> = {
  enter: Key.Return,
  return: Key.Return,
  esc: Key.Escape,
  escape: Key.Escape,
  tab: Key.Tab,
  space: Key.Space,
  backspace: Key.Backspace,
  delete: Key.Delete,
  up: Key.Up,
  down: Key.Down,
  left: Key.Left,
  right: Key.Right,
  home: Key.Home,
  end: Key.End,
  pageup: Key.PageUp,
  pagedown: Key.PageDown,
  cmd: Key.LeftSuper,
  command: Key.LeftSuper,
  super: Key.LeftSuper,
  meta: Key.LeftSuper,
  ctrl: Key.LeftControl,
  control: Key.LeftControl,
  alt: Key.LeftAlt,
  option: Key.LeftAlt,
  shift: Key.LeftShift,
  a: Key.A, b: Key.B, c: Key.C, d: Key.D, e: Key.E, f: Key.F, g: Key.G,
  h: Key.H, i: Key.I, j: Key.J, k: Key.K, l: Key.L, m: Key.M, n: Key.N,
  o: Key.O, p: Key.P, q: Key.Q, r: Key.R, s: Key.S, t: Key.T, u: Key.U,
  v: Key.V, w: Key.W, x: Key.X, y: Key.Y, z: Key.Z,
  '0': Key.Num0, '1': Key.Num1, '2': Key.Num2, '3': Key.Num3, '4': Key.Num4,
  '5': Key.Num5, '6': Key.Num6, '7': Key.Num7, '8': Key.Num8, '9': Key.Num9,
  f1: Key.F1, f2: Key.F2, f3: Key.F3, f4: Key.F4, f5: Key.F5, f6: Key.F6,
  f7: Key.F7, f8: Key.F8, f9: Key.F9, f10: Key.F10, f11: Key.F11, f12: Key.F12,
};

function isLoopbackAddress(addr: string | undefined): boolean {
  if (!addr) return false;
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

function timingSafeTokenMatch(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function sanitizeAppName(raw: unknown): string {
  const name = typeof raw === 'string' ? raw.trim() : '';
  if (!name || name.length > 100) {
    throw new Error('Invalid app_name.');
  }
  if (!/^[a-zA-Z0-9 ._()-]+$/.test(name)) {
    throw new Error('app_name contains unsupported characters.');
  }
  return name;
}

function toFiniteCoord(raw: unknown, label: string): number {
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0 || value > 20000) {
    throw new Error(`Invalid coordinate "${label}".`);
  }
  return Math.round(value);
}

async function getScaleFactor(): Promise<number> {
  if (process.platform !== 'darwin') return 1;
  try {
    const { stdout } = await execFileAsync('osascript', [
      '-l',
      'JavaScript',
      '-e',
      'ObjC.import("AppKit"); $.NSScreen.mainScreen.backingScaleFactor;',
    ]);
    const parsed = Number(stdout.trim());
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
  } catch {
    return 1;
  }
}

async function focusWindow(appName: string): Promise<void> {
  if (process.platform !== 'darwin') {
    throw new Error('focus_window is currently implemented for macOS.');
  }
  await execFileAsync('osascript', [
    '-e',
    'on run argv',
    '-e',
    'tell application (item 1 of argv) to activate',
    '-e',
    'end run',
    appName,
  ]);
}

async function getWindowBounds(appName: string): Promise<{
  x: number;
  y: number;
  w: number;
  h: number;
  scaleFactor: number;
}> {
  if (process.platform !== 'darwin') {
    const w = await screen.width();
    const h = await screen.height();
    return { x: 0, y: 0, w, h, scaleFactor: 1 };
  }

  const script = [
    'on run argv',
    '  set targetApp to item 1 of argv',
    '  tell application "System Events"',
    '    if not (exists process targetApp) then error "Application process not running: " & targetApp',
    '    tell process targetApp',
    '      if (count of windows) is 0 then error "No open windows for: " & targetApp',
    '      set winPos to position of front window',
    '      set winSize to size of front window',
    '      return (item 1 of winPos as text) & "," & (item 2 of winPos as text) & "," & (item 1 of winSize as text) & "," & (item 2 of winSize as text)',
    '    end tell',
    '  end tell',
    'end run',
  ];

  const args = script.flatMap((line) => ['-e', line]);
  args.push(appName);

  const { stdout } = await execFileAsync('osascript', args);
  const parts = stdout.trim().split(',').map((s) => Number(s.trim()));
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) {
    throw new Error(`Could not parse window bounds for "${appName}".`);
  }

  const scaleFactor = await getScaleFactor();
  return {
    x: parts[0],
    y: parts[1],
    w: parts[2],
    h: parts[3],
    scaleFactor,
  };
}

function parseShortcutKeys(combo: string): Key[] {
  const parts = combo
    .toLowerCase()
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) {
    throw new Error('Empty key combination.');
  }
  const resolved: Key[] = [];
  for (const part of parts) {
    const mapped = KEY_MAP[part];
    if (mapped === undefined) {
      throw new Error(`Unsupported key token: "${part}".`);
    }
    resolved.push(mapped);
  }
  return resolved;
}

interface IncomingMessage {
  id?: string;
  command?: string;
  params?: Record<string, unknown>;
}

async function executeCommand(
  command: string,
  params: Record<string, unknown>
): Promise<Record<string, unknown> | undefined> {
  switch (command) {
    case 'screen_size': {
      const w = await screen.width();
      const h = await screen.height();
      const scaleFactor = await getScaleFactor();
      return { x: 0, y: 0, w, h, scaleFactor };
    }

    case 'get_window_bounds': {
      const appName = sanitizeAppName(params.app_name);
      return getWindowBounds(appName);
    }

    case 'focus_window': {
      const appName = sanitizeAppName(params.app_name);
      await focusWindow(appName);
      return { focused: appName };
    }

    case 'click': {
      const x = toFiniteCoord(params.x, 'x');
      const y = toFiniteCoord(params.y, 'y');
      const button = params.button === 'right' ? Button.RIGHT : Button.LEFT;
      await mouse.setPosition(new Point(x, y));
      await mouse.click(button);
      return { x, y, button: params.button === 'right' ? 'right' : 'left' };
    }

    case 'double_click': {
      const x = toFiniteCoord(params.x, 'x');
      const y = toFiniteCoord(params.y, 'y');
      await mouse.setPosition(new Point(x, y));
      await mouse.doubleClick(Button.LEFT);
      return { x, y };
    }

    case 'type': {
      const text = typeof params.text === 'string' ? params.text : '';
      if (!text) throw new Error('type command requires non-empty text.');
      if (text.length > 4000) throw new Error('Text exceeds 4000 character limit.');
      if (params.x !== undefined && params.y !== undefined) {
        const x = toFiniteCoord(params.x, 'x');
        const y = toFiniteCoord(params.y, 'y');
        await mouse.setPosition(new Point(x, y));
        await mouse.click(Button.LEFT);
      }
      await keyboard.type(text);
      if (params.press_enter === true) {
        await keyboard.pressKey(Key.Return);
        await keyboard.releaseKey(Key.Return);
      }
      return { typedLength: text.length, press_enter: Boolean(params.press_enter) };
    }

    case 'key': {
      const rawCombo = typeof params.keys === 'string' ? params.keys : '';
      const keys = parseShortcutKeys(rawCombo);
      if (keys.length === 1) {
        await keyboard.pressKey(keys[0]);
        await keyboard.releaseKey(keys[0]);
      } else {
        await keyboard.pressKey(...keys);
        await keyboard.releaseKey(...[...keys].reverse());
      }
      return { keys: rawCombo };
    }

    case 'scroll': {
      const x = toFiniteCoord(params.x, 'x');
      const y = toFiniteCoord(params.y, 'y');
      const direction = params.direction === 'up' ? 'up' : 'down';
      const amount = Math.max(1, Math.min(10, Math.round(Number(params.amount) || 3)));
      const pixels = amount * 120;
      await mouse.setPosition(new Point(x, y));
      if (direction === 'up') {
        await mouse.scrollUp(pixels);
      } else {
        await mouse.scrollDown(pixels);
      }
      return { x, y, direction, amount };
    }

    default:
      throw new Error(`Unknown command: "${command}".`);
  }
}

const wss = new WebSocketServer({
  host: HOST,
  port: PORT,
  verifyClient: ({ req }, done) => {
    const remote = req.socket.remoteAddress;
    if (!isLoopbackAddress(remote)) {
      done(false, 403, 'Forbidden: localhost connections only.');
      return;
    }

    let providedToken = '';
    try {
      const parsed = new URL(req.url || '/', `http://${HOST}:${PORT}`);
      providedToken = parsed.searchParams.get('token') || '';
    } catch {
      done(false, 400, 'Bad Request');
      return;
    }

    if (!timingSafeTokenMatch(providedToken, TOKEN)) {
      done(false, 401, 'Unauthorized: invalid pairing token.');
      return;
    }

    done(true);
  },
});

wss.on('connection', (ws: WebSocket) => {
  console.log('[helper] Client connected.');

  ws.on('message', async (raw) => {
    let message: IncomingMessage;
    try {
      message = JSON.parse(raw.toString()) as IncomingMessage;
    } catch {
      ws.send(JSON.stringify({ ok: false, error: 'Invalid JSON payload.' }));
      return;
    }

    const id = typeof message.id === 'string' ? message.id : undefined;
    const command = typeof message.command === 'string' ? message.command : '';
    const params =
      message.params && typeof message.params === 'object' ? message.params : {};

    try {
      const data = await executeCommand(command, params);
      ws.send(JSON.stringify({ id, ok: true, data }));
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      ws.send(JSON.stringify({ id, ok: false, error }));
    }
  });

  ws.on('close', () => {
    console.log('[helper] Client disconnected.');
  });
});

wss.on('listening', () => {
  console.log('');
  console.log('Screen Operator Local Helper');
  console.log(`Listening on: ws://${HOST}:${PORT}`);
  console.log(`Pairing token: ${TOKEN}`);
  console.log('');
  console.log('Keep this terminal open and paste the pairing token into the web app.');
  console.log('');
});

wss.on('error', (err) => {
  console.error('[helper] Server error:', err);
});
