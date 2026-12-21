export interface FunctionDeclarationSchema {
  name: string;
  description: string;
  behavior?: 'NON_BLOCKING' | 'BLOCKING';
  parameters: {
    type: 'OBJECT';
    properties: Record<
      string,
      {
        type: 'STRING' | 'NUMBER' | 'INTEGER' | 'BOOLEAN';
        description: string;
        enum?: string[];
      }
    >;
    required: string[];
  };
}

export const OPERATOR_FUNCTION_DECLARATIONS: FunctionDeclarationSchema[] = [
  {
    name: 'click',
    description: 'Click the mouse at normalized image coordinates (0-1000 for x left->right and y top->bottom).',
    behavior: 'NON_BLOCKING',
    parameters: {
      type: 'OBJECT',
      properties: {
        x: { type: 'NUMBER', description: 'Horizontal coordinate normalized from 0 to 1000.' },
        y: { type: 'NUMBER', description: 'Vertical coordinate normalized from 0 to 1000.' },
        button: { type: 'STRING', enum: ['left', 'right'], description: 'Mouse button (defaults to left).' },
        reason: { type: 'STRING', description: 'What you see and why you are clicking here.' },
      },
      required: ['x', 'y', 'reason'],
    },
  },
  {
    name: 'double_click',
    description: 'Double-click the mouse at normalized image coordinates (0-1000).',
    behavior: 'NON_BLOCKING',
    parameters: {
      type: 'OBJECT',
      properties: {
        x: { type: 'NUMBER', description: 'Horizontal coordinate normalized from 0 to 1000.' },
        y: { type: 'NUMBER', description: 'Vertical coordinate normalized from 0 to 1000.' },
        reason: { type: 'STRING', description: 'What you see and why you are double-clicking here.' },
      },
      required: ['x', 'y', 'reason'],
    },
  },
  {
    name: 'type_text',
    description: 'Optionally click (x, y) to focus an input, then type text. Never type passwords, card numbers, or 2FA codes.',
    behavior: 'NON_BLOCKING',
    parameters: {
      type: 'OBJECT',
      properties: {
        text: { type: 'STRING', description: 'Exact text to type.' },
        x: { type: 'NUMBER', description: 'Optional normalized x coordinate (0-1000) to click first.' },
        y: { type: 'NUMBER', description: 'Optional normalized y coordinate (0-1000) to click first.' },
        press_enter: { type: 'BOOLEAN', description: 'If true, press Enter after typing.' },
        reason: { type: 'STRING', description: 'What you see and why you are typing this text.' },
      },
      required: ['text', 'reason'],
    },
  },
  {
    name: 'press_key',
    description: 'Press a single key or shortcut such as "enter", "esc", "tab", or "cmd+v".',
    behavior: 'NON_BLOCKING',
    parameters: {
      type: 'OBJECT',
      properties: {
        keys: { type: 'STRING', description: 'Key or shortcut combination (e.g. "cmd+v", "enter", "esc").' },
        reason: { type: 'STRING', description: 'What you see and why you are pressing this key.' },
      },
      required: ['keys', 'reason'],
    },
  },
  {
    name: 'scroll',
    description: 'Scroll vertically at normalized coordinates (0-1000).',
    behavior: 'NON_BLOCKING',
    parameters: {
      type: 'OBJECT',
      properties: {
        x: { type: 'NUMBER', description: 'Horizontal coordinate normalized from 0 to 1000.' },
        y: { type: 'NUMBER', description: 'Vertical coordinate normalized from 0 to 1000.' },
        direction: { type: 'STRING', enum: ['up', 'down'], description: 'Scroll direction.' },
        amount: { type: 'NUMBER', description: 'Scroll intensity from 1 to 10.' },
        reason: { type: 'STRING', description: 'What you see and why you are scrolling.' },
      },
      required: ['x', 'y', 'direction', 'amount', 'reason'],
    },
  },
  {
    name: 'focus_window',
    description: 'Bring an application window to the foreground on macOS.',
    behavior: 'NON_BLOCKING',
    parameters: {
      type: 'OBJECT',
      properties: {
        app_name: { type: 'STRING', description: 'Exact macOS application name (e.g. "Visual Studio Code", "Terminal").' },
        reason: { type: 'STRING', description: 'Why you need to focus this application.' },
      },
      required: ['app_name', 'reason'],
    },
  },
  {
    name: 'wait',
    description: 'Wait 1 to 30 seconds for an operation, build, or page load to finish.',
    behavior: 'NON_BLOCKING',
    parameters: {
      type: 'OBJECT',
      properties: {
        seconds: { type: 'NUMBER', description: 'Duration to wait between 1 and 30 seconds.' },
        reason: { type: 'STRING', description: 'What you are waiting for.' },
      },
      required: ['seconds', 'reason'],
    },
  },
  {
    name: 'ask_user',
    description: 'Pause automation and ask the user a question (use for risky, irreversible, paid, or sensitive choices).',
    behavior: 'NON_BLOCKING',
    parameters: {
      type: 'OBJECT',
      properties: {
        question: { type: 'STRING', description: 'Clear question for the user.' },
      },
      required: ['question'],
    },
  },
  {
    name: 'task_complete',
    description: 'Signal that the Objective is complete and stop acting.',
    behavior: 'NON_BLOCKING',
    parameters: {
      type: 'OBJECT',
      properties: {
        summary: { type: 'STRING', description: 'Concise summary of what was accomplished.' },
      },
      required: ['summary'],
    },
  },
];

export interface ActionLogEntry {
  id: string;
  timestamp: string;
  tool: string;
  args: Record<string, unknown>;
  result: { ok: boolean; error?: string; decision?: string; [key: string]: unknown };
  riskLevel: 'safe' | 'confirm' | 'risky' | 'blocked';
  thumbnailDataUrl?: string;
  screenCoords?: { x: number; y: number };
  durationMs?: number;
}

export function formatActionLogExport(
  entries: ActionLogEntry[],
  meta: {
    objective: string;
    presetName: string;
    exportedAt?: string;
    model: string;
  }
): string {
  return JSON.stringify(
    {
      version: 1,
      model: meta.model,
      objective: meta.objective,
      presetName: meta.presetName,
      exportedAt: meta.exportedAt ?? new Date().toISOString(),
      actionCount: entries.length,
      actions: entries.map((entry) => ({
        id: entry.id,
        timestamp: entry.timestamp,
        tool: entry.tool,
        args: entry.args,
        result: entry.result,
        riskLevel: entry.riskLevel,
        screenCoords: entry.screenCoords ?? null,
        durationMs: entry.durationMs ?? null,
        hasThumbnail: Boolean(entry.thumbnailDataUrl),
        thumbnailDataUrl: entry.thumbnailDataUrl ?? null,
      })),
    },
    null,
    2
  );
}
