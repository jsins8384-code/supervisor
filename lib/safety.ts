export type RiskLevel = 'safe' | 'confirm' | 'risky' | 'blocked';

export interface WindowBounds {
  x: number;
  y: number;
  w: number;
  h: number;
  scaleFactor?: number;
}

export interface MappedPoint {
  normX: number;
  normY: number;
  screenX: number;
  screenY: number;
  usedBounds: WindowBounds;
}

export interface RiskAssessment {
  level: RiskLevel;
  requiresApproval: boolean;
  blocked: boolean;
  reasons: string[];
  matchedKeywords: string[];
  category: 'none' | 'confirm_all' | 'destructive' | 'chat_message' | 'sensitive_input';
}

export interface AssessmentContext {
  confirmEveryAction: boolean;
  activeAppName?: string;
  windowTitle?: string;
  objective?: string;
}

const RISKY_KEYWORDS: Array<{ label: string; pattern: RegExp }> = [
  { label: 'rm -rf', pattern: /\brm\s+-[a-z]*r[a-z]*f\b|\brm\s+-[a-z]*f[a-z]*r\b/i },
  { label: 'rm', pattern: /(?:^|[\s;&|])rm\s+\S+/i },
  { label: 'delete', pattern: /\bdelete\b/i },
  { label: 'remove', pattern: /\bremove\b/i },
  { label: 'drop', pattern: /\bdrop\b/i },
  { label: 'wipe', pattern: /\bwipe\b/i },
  { label: 'force', pattern: /\bforce\b|--force\b|\s-f\b/i },
  { label: 'deploy', pattern: /\bdeploy\b/i },
  { label: 'pay', pattern: /\bpay\b|\bpayment\b/i },
  { label: 'purchase', pattern: /\bpurchase\b|\bbuy\b|\bcheckout\b/i },
  { label: 'send', pattern: /\bsend\b/i },
  { label: 'approve', pattern: /\bapprove\b/i },
  { label: 'confirm', pattern: /\bconfirm\b/i },
  { label: 'firewall', pattern: /\bfirewall\b|\bufw\b|\biptables\b/i },
  { label: 'destructive yes', pattern: /\byes\s+to\b|\bdestroy\b|\btruncate\b|\bformat\s+disk\b/i },
  { label: 'cost', pattern: /\bbilling\b|\bcost\b|\bcharge\b|\bsubscribe\b/i },
];

const CHAT_APP_PATTERNS: RegExp[] = [
  /\bwhatsapp\b/i,
  /\bslack\b/i,
  /\bgmail\b/i,
  /\bemail\b/i,
  /\bmail\b/i,
  /\bimessage\b/i,
  /\bmessages\b/i,
  /\bdiscord\b/i,
  /\btelegram\b/i,
  /\bsignal\b/i,
  /\bteams\b/i,
  /\boutlook\b/i,
  /\bsuperhuman\b/i,
];

const SENSITIVE_REASON_PATTERNS: Array<{ label: string; pattern: RegExp }> = [
  { label: 'password entry', pattern: /\bpassword\b|\bpasscode\b|\bpin\s+code\b/i },
  { label: 'payment card entry', pattern: /\bcredit\s*card\b|\bdebit\s*card\b|\bcard\s*number\b|\bcvv\b|\bcvc\b/i },
  { label: '2FA / OTP code', pattern: /\b2fa\b|\btwo[- ]factor\b|\botp\b|\btotp\b|\bverification\s+code\b|\bauthenticator\b/i },
];

const SUBMIT_KEY_PATTERN = /^(enter|return|cmd\+enter|ctrl\+enter|command\+return|super\+enter)$/i;

export function passesLuhn(digits: string): boolean {
  if (!/^\d{13,19}$/.test(digits)) return false;
  let sum = 0;
  let alternate = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let n = Number(digits[i]);
    if (alternate) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alternate = !alternate;
  }
  return sum % 10 === 0;
}

export function containsCardNumber(text: string): boolean {
  const candidates = text.match(/(?:\d[ -]?){13,19}/g) ?? [];
  for (const raw of candidates) {
    const digits = raw.replace(/\D/g, '');
    if (passesLuhn(digits)) return true;
  }
  return false;
}

export function isChatAppContext(text: string): boolean {
  return CHAT_APP_PATTERNS.some((pattern) => pattern.test(text));
}

export function detectRiskyKeywords(haystack: string): string[] {
  const matches: string[] = [];
  for (const entry of RISKY_KEYWORDS) {
    if (entry.pattern.test(haystack)) {
      matches.push(entry.label);
    }
  }
  return matches;
}

export function assessActionRisk(
  toolName: string,
  args: Record<string, unknown>,
  context: AssessmentContext
): RiskAssessment {
  const reason = typeof args.reason === 'string' ? args.reason : '';
  const text = typeof args.text === 'string' ? args.text : '';
  const keys = typeof args.keys === 'string' ? args.keys : '';
  const appName = typeof args.app_name === 'string' ? args.app_name : '';

  // Internal non-mutating control tools do not go through the risky gate
  if (toolName === 'wait' || toolName === 'ask_user' || toolName === 'task_complete') {
    return {
      level: 'safe',
      requiresApproval: false,
      blocked: false,
      reasons: [],
      matchedKeywords: [],
      category: 'none',
    };
  }

  // Enforce hard block on passwords, card numbers, and 2FA codes
  if (toolName === 'type_text') {
    const sensitiveMatches: string[] = [];
    if (containsCardNumber(text)) {
      sensitiveMatches.push('payment card number');
    }
    for (const rule of SENSITIVE_REASON_PATTERNS) {
      if (rule.pattern.test(reason)) {
        sensitiveMatches.push(rule.label);
      }
    }
    if (/^\d{6}$/.test(text.trim()) && /\b(code|2fa|otp|totp|auth)\b/i.test(reason)) {
      sensitiveMatches.push('6-digit verification code');
    }
    if (sensitiveMatches.length > 0) {
      return {
        level: 'blocked',
        requiresApproval: false,
        blocked: true,
        reasons: [
          `Blocked sensitive input (${Array.from(new Set(sensitiveMatches)).join(', ')}). Use ask_user instead.`,
        ],
        matchedKeywords: Array.from(new Set(sensitiveMatches)),
        category: 'sensitive_input',
      };
    }
  }

  const contextLabel = `${context.activeAppName ?? ''} ${context.windowTitle ?? ''} ${appName}`.trim();
  const inChatApp = isChatAppContext(contextLabel) || isChatAppContext(reason);

  // Never send messages to other people in chat/email apps without exact approval
  if (inChatApp) {
    const isTyping = toolName === 'type_text' && text.trim().length > 0;
    const isSendingKey = toolName === 'press_key' && SUBMIT_KEY_PATTERN.test(keys.trim());
    const isClickingSend = toolName === 'click' && /\bsend\b|\breply\b|\bsubmit\b/i.test(reason);
    if (isTyping || isSendingKey || isClickingSend) {
      const chatReasons = [
        isTyping
          ? `Exact message confirmation required before typing in a messaging/email context: "${text.slice(0, 120)}"`
          : 'Confirmation required before sending/submitting in a messaging/email app.',
      ];
      return {
        level: 'risky',
        requiresApproval: true,
        blocked: false,
        reasons: chatReasons,
        matchedKeywords: ['chat/email message'],
        category: 'chat_message',
      };
    }
  }

  // Risky keyword check for type_text, press_key, and destructive confirmations
  if (toolName === 'type_text' || toolName === 'press_key') {
    const haystack = `${text}\n${keys}\n${reason}`;
    const keywords = detectRiskyKeywords(haystack);

    // Pressing Enter to confirm a "yes" or bare destructive prompt
    const isStandaloneYes =
      toolName === 'type_text' &&
      /^(y|yes|ok|confirm|approve|proceed)$/i.test(text.trim());
    if (isStandaloneYes && !keywords.includes('confirm')) {
      keywords.push('confirmation reply');
    }

    if (toolName === 'press_key' && SUBMIT_KEY_PATTERN.test(keys.trim())) {
      const submitKeywords = detectRiskyKeywords(reason);
      if (submitKeywords.length > 0) {
        return {
          level: 'risky',
          requiresApproval: true,
          blocked: false,
          reasons: [`Shortcut "${keys}" may execute a risky action: ${submitKeywords.join(', ')}.`],
          matchedKeywords: submitKeywords,
          category: 'destructive',
        };
      }
    }

    if (keywords.length > 0) {
      return {
        level: 'risky',
        requiresApproval: true,
        blocked: false,
        reasons: [`Matched safety keywords: ${keywords.join(', ')}.`],
        matchedKeywords: keywords,
        category: 'destructive',
      };
    }
  }

  // Optional "Confirm before every action" gate (default OFF)
  if (context.confirmEveryAction) {
    return {
      level: 'confirm',
      requiresApproval: true,
      blocked: false,
      reasons: ['"Confirm before every action" is enabled.'],
      matchedKeywords: [],
      category: 'confirm_all',
    };
  }

  return {
    level: 'safe',
    requiresApproval: false,
    blocked: false,
    reasons: [],
    matchedKeywords: [],
    category: 'none',
  };
}

export function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

export function normalizeAndMapCoordinates(
  x: number,
  y: number,
  bounds: WindowBounds
): MappedPoint {
  const normX = clampNumber(x, 0, 1000, 500);
  const normY = clampNumber(y, 0, 1000, 500);
  const safeBounds: WindowBounds = {
    x: Number.isFinite(bounds.x) ? bounds.x : 0,
    y: Number.isFinite(bounds.y) ? bounds.y : 0,
    w: Number.isFinite(bounds.w) && bounds.w > 0 ? bounds.w : 1440,
    h: Number.isFinite(bounds.h) && bounds.h > 0 ? bounds.h : 900,
    scaleFactor:
      typeof bounds.scaleFactor === 'number' && Number.isFinite(bounds.scaleFactor) && bounds.scaleFactor > 0
        ? bounds.scaleFactor
        : 1,
  };

  // Helper returns logical points; multiplying offset by 1 maps normalized 0-1000 onto the shared bounds.
  const screenX = Math.round(safeBounds.x + (normX / 1000) * safeBounds.w);
  const screenY = Math.round(safeBounds.y + (normY / 1000) * safeBounds.h);

  return {
    normX,
    normY,
    screenX,
    screenY,
    usedBounds: safeBounds,
  };
}
