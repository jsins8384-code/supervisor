import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assessActionRisk,
  containsCardNumber,
  normalizeAndMapCoordinates,
  passesLuhn,
} from './safety';

test('maps normalized coordinates for full screen and single window bounds', () => {
  const full = normalizeAndMapCoordinates(500, 250, { x: 0, y: 0, w: 1440, h: 900, scaleFactor: 2 });
  assert.equal(full.screenX, 720);
  assert.equal(full.screenY, 225);

  const win = normalizeAndMapCoordinates(100, 900, { x: 200, y: 50, w: 1000, h: 800, scaleFactor: 2 });
  assert.equal(win.screenX, 300);
  assert.equal(win.screenY, 770);

  const clamped = normalizeAndMapCoordinates(-50, 1400, { x: 0, y: 0, w: 1000, h: 1000 });
  assert.equal(clamped.screenX, 0);
  assert.equal(clamped.screenY, 1000);
});

test('flags risky keywords in type_text and press_key', () => {
  const rm = assessActionRisk(
    'type_text',
    { text: 'rm -rf ./build', reason: 'clean directory' },
    { confirmEveryAction: false }
  );
  assert.equal(rm.level, 'risky');
  assert.equal(rm.requiresApproval, true);
  assert.ok(rm.matchedKeywords.includes('rm -rf'));

  const deploy = assessActionRisk(
    'type_text',
    { text: 'npm run deploy', reason: 'ship to prod' },
    { confirmEveryAction: false }
  );
  assert.equal(deploy.level, 'risky');
  assert.equal(deploy.requiresApproval, true);

  const enterOnDelete = assessActionRisk(
    'press_key',
    { keys: 'enter', reason: 'confirm delete dialog' },
    { confirmEveryAction: false }
  );
  assert.equal(enterOnDelete.level, 'risky');
  assert.equal(enterOnDelete.requiresApproval, true);

  const safeTyping = assessActionRisk(
    'type_text',
    { text: 'npm test', reason: 'run unit tests in terminal' },
    { confirmEveryAction: false }
  );
  assert.equal(safeTyping.level, 'safe');
  assert.equal(safeTyping.requiresApproval, false);
});

test('requires exact approval for chat and email apps', () => {
  const slack = assessActionRisk(
    'type_text',
    { text: 'Hey, I pushed the fix', reason: 'Reply in thread' },
    { confirmEveryAction: false, activeAppName: 'Slack' }
  );
  assert.equal(slack.level, 'risky');
  assert.equal(slack.category, 'chat_message');
  assert.equal(slack.requiresApproval, true);
});

test('blocks passwords, Luhn payment card numbers, and 2FA codes', () => {
  assert.equal(passesLuhn('4242424242424242'), true);
  assert.equal(containsCardNumber('card 4242 4242 4242 4242'), true);

  const cardBlock = assessActionRisk(
    'type_text',
    { text: '4242 4242 4242 4242', reason: 'fill billing field' },
    { confirmEveryAction: false }
  );
  assert.equal(cardBlock.blocked, true);
  assert.equal(cardBlock.level, 'blocked');

  const pwBlock = assessActionRisk(
    'type_text',
    { text: 'secret', reason: 'entering user password' },
    { confirmEveryAction: false }
  );
  assert.equal(pwBlock.blocked, true);
  assert.equal(pwBlock.level, 'blocked');

  const otpBlock = assessActionRisk(
    'type_text',
    { text: '123456', reason: 'enter 2fa code' },
    { confirmEveryAction: false }
  );
  assert.equal(otpBlock.blocked, true);
});

test('honors confirmEveryAction toggle for safe clicks', () => {
  const res = assessActionRisk(
    'click',
    { x: 400, y: 300, reason: 'focus terminal input' },
    { confirmEveryAction: true }
  );
  assert.equal(res.level, 'confirm');
  assert.equal(res.requiresApproval, true);
});
