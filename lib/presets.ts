export interface PromptPreset {
  id: string;
  name: string;
  prompt: string;
  builtIn?: boolean;
  updatedAt: string;
}

export const CLI_SUPERVISOR_PROMPT = `You operate this computer for the user through the tools. You see the shared screen as images.
Goal: complete the user's Objective. Work step by step: look, act once, look again.
For a coding agent in a terminal: read its question, answer it toward the Objective, type the answer in its input and press Enter.
Answer routine questions yourself. Use ask_user when the choice is risky, irreversible, costs money, or you're unsure.
Before each action, state in \`reason\` what you see and why you act. Never guess hidden text; scroll or wait instead.
When the Objective is met, call task_complete with a short summary.`;

export const FORM_FILLER_PROMPT = `You operate this computer to accurately complete forms on the shared screen toward the user's Objective.
Work step by step: inspect the visible fields, click the next field, type the value carefully, verify it appeared, then move on.
Never guess missing personal details, passwords, payment card numbers, or 2FA codes — call ask_user whenever information is unknown or sensitive.
Never click final Submit, Pay, Purchase, or Delete buttons without asking the user first via ask_user or letting the approval gate confirm.
Before each action, describe in \`reason\` the exact field label you see and what value you are entering.
When the form is ready or completed according to the Objective, call task_complete with a concise summary.`;

export const CHAT_ASSISTANT_PROMPT = `You operate messaging and email apps on the shared screen toward the user's Objective.
Read the visible conversation carefully before drafting any response.
Never guess hidden messages; scroll up or down to inspect the thread when needed.
You may draft text into the compose box, but never send a message to another person without explicit approval of that exact text.
If a question requires personal context or a judgment call, call ask_user with the proposed draft and wait for confirmation.
Before each action, state in \`reason\` who the conversation is with, what you see, and why you act.
When the Objective is met, call task_complete with a short summary.`;

export const BUILT_IN_PRESETS: PromptPreset[] = [
  {
    id: 'cli-supervisor',
    name: 'CLI supervisor',
    prompt: CLI_SUPERVISOR_PROMPT,
    builtIn: true,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'form-filler',
    name: 'Form filler',
    prompt: FORM_FILLER_PROMPT,
    builtIn: true,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'chat-assistant',
    name: 'Chat assistant',
    prompt: CHAT_ASSISTANT_PROMPT,
    builtIn: true,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

export const PRESET_STORAGE_KEY = 'screen_operator_presets_v1';

export function makeSafePresetId(name: string): string {
  const slug = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  const suffix = Math.random().toString(36).slice(2, 8);
  return `${slug || 'preset'}-${suffix}`;
}

export function mergeWithBuiltIns(customPresets: PromptPreset[]): PromptPreset[] {
  const builtInIds = new Set(BUILT_IN_PRESETS.map((p) => p.id));
  const sanitized = customPresets
    .filter(
      (p) =>
        p &&
        typeof p.id === 'string' &&
        /^[a-zA-Z0-9_-]{1,128}$/.test(p.id) &&
        !builtInIds.has(p.id) &&
        typeof p.name === 'string' &&
        p.name.trim().length > 0 &&
        typeof p.prompt === 'string' &&
        p.prompt.trim().length > 0
    )
    .map((p) => ({
      id: p.id,
      name: p.name.trim().slice(0, 80),
      prompt: p.prompt.slice(0, 8000),
      builtIn: false,
      updatedAt: typeof p.updatedAt === 'string' ? p.updatedAt : new Date().toISOString(),
    }));
  return [...BUILT_IN_PRESETS, ...sanitized];
}

export function parseStoredPresets(raw: string | null): PromptPreset[] {
  if (!raw) return [...BUILT_IN_PRESETS];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...BUILT_IN_PRESETS];
    return mergeWithBuiltIns(parsed as PromptPreset[]);
  } catch {
    return [...BUILT_IN_PRESETS];
  }
}
