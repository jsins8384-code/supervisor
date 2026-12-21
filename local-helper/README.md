# Screen Operator Local Helper (macOS)

A browser tab cannot click or type outside itself. This small local Node.js server listens on `ws://127.0.0.1:8765`, requires a random pairing token printed on startup, and runs mouse/keyboard actions via `@nut-tree-fork/nut-js`.

## Requirements

- macOS (Apple Silicon or Intel)
- Node.js 18 or newer

## Install & Start

```bash
cd local-helper
npm i
npm start
```

When it starts, it prints:

```text
Listening on: ws://127.0.0.1:8765
Pairing token: <48-char-hex-token>
```

Copy that pairing token and paste it into the **Helper** tab of the Screen Operator web app, then click **Connect**.

## macOS Permissions

Grant both permissions to the terminal app running `npm start` (Terminal, iTerm2, or VS Code):

1. Open **System Settings > Privacy & Security > Accessibility**.
   - Toggle **on** your terminal app (click `+` if it is not listed).
2. Open **System Settings > Privacy & Security > Screen Recording**.
   - Toggle **on** your terminal app (and your browser if prompted when sharing a window).
3. Restart your terminal app after granting permissions, then run `npm start` again.

## Supported Commands

All commands accept `{ id, command, params }` and return `{ id, ok, error?, data? }`:

- `click` (`x`, `y`, `button?: 'left' | 'right'`)
- `double_click` (`x`, `y`)
- `type` (`text`, `x?`, `y?`, `press_enter?`)
- `key` (`keys`, e.g. `"cmd+v"`, `"enter"`, `"esc"`)
- `scroll` (`x`, `y`, `direction: 'up' | 'down'`, `amount: 1–10`)
- `focus_window` (`app_name`)
- `get_window_bounds` (`app_name`)
- `screen_size`

## Security

- Binds strictly to `127.0.0.1` and rejects non-loopback remote socket addresses.
- Validates the pairing token with constant-time comparison (`crypto.timingSafeEqual`).
- Uses `execFile` argument arrays (no shell string interpolation) for macOS window focus and bounds lookup.
- Never stores tokens or screenshots to disk.
