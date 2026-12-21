# Screen Operator

Screen Operator lets you give Gemini Live an objective and supervise it as it uses your Mac. The browser shares screen images and optional microphone audio. A paired helper moves the system pointer, clicks, scrolls and types. A translucent ghost hand shows where the operator is working.

**Start with a blank TextEdit document on your primary display.** This lets you verify targeting and typing before giving the operator a terminal or a form.

## What this build can do

| Workflow | How it works |
| --- | --- |
| CLI supervisor | Reads the visible terminal, focuses an input, types a response and can press Enter. It has no direct shell or terminal session API. |
| Form filler | Locates visible fields in the shared image and interacts with them using mouse and keyboard input. Check each value before submitting. |
| Chat assistant | Reads the visible conversation and drafts replies. The app can request approval before typing or sending. |
| Pointer control | Supports hover, left and right clicks, double-click, vertical scroll, keyboard shortcuts and macOS app activation. |

Browser interaction uses screen coordinates. Playwright is used only for a regression test. The operator has no browser DOM access, independent second cursor, drag-and-drop tool or verified multi-display mapping.

## Quick start on macOS

Use Node.js 24 with npm, a browser that supports screen sharing, and a Gemini API key with Live access. The optional native ghost hand uses Swift through Xcode Command Line Tools. The app and helper are separate processes. Run both on the Mac you want to control.

### 1. Install the app and helper

Open a terminal in the extracted project folder, alongside the root `package.json`.

```bash
npm install
npm --prefix local-helper install
cp -n .env.example .env.local
```

Edit `.env.local` and replace the API key placeholder. Keep the key on the Next.js server. The pairing token in the browser is a separate credential.

```dotenv
GEMINI_API_KEY=your_gemini_api_key
```

### 2. Start both processes

In the first terminal, run the web app from the project root.

```bash
npm run dev -- --hostname 127.0.0.1
```

In a second terminal, open the same project folder and start the helper.

```bash
npm --prefix local-helper start
```

Keep both processes running. The helper prints a local WebSocket address and a pairing token. By default, each restart generates a new token.

### 3. Grant access and pair

1. In **System Settings → Privacy & Security → Accessibility**, allow the app hosting the helper, such as Terminal or iTerm. Restart it after changing permissions and start the helper again.
2. Allow the browser to record the screen when prompted. Grant microphone access only if you plan to use voice input. For window targeting, macOS may also request permission to control System Events.
3. Open [Screen Operator](http://127.0.0.1:3000) or the local address printed by Next.js.
4. Open **Local helper**, keep `ws://127.0.0.1:8765` unless you changed the port, paste the current pairing token and select **Connect helper**.
5. Confirm **Helper** shows **Connected**. Select **Check screen size** to inspect the reported geometry.

### 4. Run a typing test

1. Open a blank TextEdit document. Arrange it beside Screen Operator so both windows are visible.
2. In **Settings**, enable **Confirm before every action** for the first run.
3. Select **Share screen**, choose your primary display and wait for the preview. Sharing only a browser tab prevents desktop pointer mapping.
4. Paste the following objective and select **Start**.

> Click inside the blank TextEdit document. Type exactly “Screen Operator is connected” once, without the quotation marks. Do not press Enter or save. Read back the visible line and stop.

Approve each intended action. Verify the text appears exactly once in TextEdit. The action log shows what the helper attempted. A successful helper response alone cannot confirm the resulting text.

## Supervise a CLI agent

Open the terminal containing your CLI agent and keep its prompt visible. Select **CLI supervisor** and choose **Apply**. Selecting a preset loads a draft. Applying it changes the active instructions. Applying during a run reconnects the Live session.

For a window share, enter the exact macOS process name under **Settings → Shared window app name**, for example `Terminal`. Keep the intended window frontmost. If the app has multiple windows, prefer sharing the primary display and keeping the target visible.

Try a read-only objective first.

> Read the CLI agent’s latest question, explain what it is waiting for, and suggest a reply. Do not type or press Enter.

For a follow-up that tests input, ask the operator to type a specific draft and stop before pressing Enter. Check focus again after approving an action.

## Controls and recovery

- **Pause** interrupts queued work. **Resume** checks readiness again.
- **Stop** ends the Live session. **Stop sharing** ends screen capture. Turn off the microphone separately when finished.
- **Kill switch** cancels queued work and signals ongoing movement and typing to stop between steps. It cannot undo delivered input. **Esc** works while the operator page has keyboard focus. If Settings is open, Esc closes it first.
- **Action log** shows tool arguments, results and available screenshots. Check the last action before restarting a failed run to avoid duplicate typing or submission.

Start and Resume check for a live image, a supported capture surface, a paired helper and valid bounds. A reported Accessibility denial blocks startup. If the permission probe is unavailable, the app displays a warning. On a new session, the first screen image goes to Gemini before the objective.

### If the voice says it cannot reach the tools

Check the header and the latest log entry. **Zero tool calls** means the app has received no model tool requests for that run. Speech alone cannot establish a helper failure. If a call fails, the operator stops and records the failure stage.

| Stage or symptom | What to check |
| --- | --- |
| `capture` | Wait for a visible preview. If it stays blank, check the browser’s screen recording access and share again. |
| `helper` | Confirm the helper is running on the browser’s Mac, the port matches and you paired with the latest token. Check browser local network access if prompted. |
| `accessibility` | Allow input for the app running the helper. Restart that app and pair again. |
| `target` | Share the main display or a named window. Check the process name and confirm an open window exists. |
| `live` | Check the Next.js terminal, the server API key and Live model access. Restart Next.js after editing `.env.local`. |
| `tool` | Read the exact error in **Action log**. Inspect the current target and verify whether the previous action took effect before retrying. |
| Hand appears only in the preview | Check the helper terminal for Swift startup errors. The native overlay needs Xcode Command Line Tools. |

## Configuration and data

| Setting | Default | Purpose |
| --- | --- | --- |
| `GEMINI_API_KEY` | Required | Server credential used to mint a single-use Live token. |
| `GEMINI_LIVE_API_VERSION` | `v1alpha` | Server-side Live API version. |
| `GEMINI_LIVE_MODEL` | `models/gemini-live-1` | Server fallback. The web app explicitly requests the default model, which takes precedence when accepted by the token route. |
| `HELPER_PORT` | `8765` | Local helper port. Update the browser endpoint to match. |
| `HELPER_TOKEN` | Generated on startup | Optional fixed pairing token for the helper process. |
| `GHOST_HAND` | Enabled | Set to `0` in the helper environment to disable the native overlay and keep the preview hand. |

The app samples JPEGs for Gemini at **1 frame per second** by default, adjustable from 0.2 to 5 in Settings. The long edge is capped at 1280 pixels. The local video preview can update faster. The default action limit is 50.

Screen images, objectives and enabled microphone audio go to Gemini. Browser storage retains settings and custom presets. Signing in enables Firebase sync for custom presets and compact run records, including objectives and summaries. Review exported JSON before sharing it because tool arguments, replies and screenshot thumbnails can contain private information.

The helper listens on loopback. The Next.js token route has no sign-in or quota check in this build. Keep the web app local until you add access controls to that route.

## Development and tests

Run these checks from the project root after installing both dependency sets.

```bash
npm run lint
npm --prefix local-helper run typecheck
node --import ./local-helper/node_modules/tsx/dist/loader.mjs --test lib/*.test.ts
(cd local-helper && node test/transport.mjs)
npm run build
```

The transport test pairs over a real loopback WebSocket and uses simulated input devices. The optional browser regression loads the production build with synthetic screen capture and mocked WebSockets.

```bash
npm install --no-save --package-lock=false playwright
npx playwright install chromium
node local-helper/test/cli-recovery.cjs
```

The automated checks do not verify macOS permissions, native ghost-hand rendering, physical input or a credentialed Gemini Live session. Use the TextEdit test above for those checks.

## Source guide

| Path | Responsibility |
| --- | --- |
| `components/ScreenOperatorApp.tsx` | Capture, approvals, action queue, session controls and recovery |
| `lib/readiness.ts` | Startup and resume checks |
| `lib/liveSession.ts` | Live WebSocket, audio, screen frames and tool responses |
| `app/api/live/token/route.ts` | Ephemeral Live token creation |
| `lib/tools.ts` and `lib/safety.ts` | Tool declarations, action log export and approval rules |
| `local-helper/src/index.ts` | Paired WebSocket server and native input execution |
| `local-helper/src/GhostHand.swift` and `components/GhostHand.tsx` | Native and preview overlays |

See the [helper guide](local-helper/README.md) for the command protocol and the [CLI recovery notes](CLI-RECOVERY.md) for the retry-loop fix. The [engineering audit](OPERATOR-AUDIT.md) covers the earlier ghost-hand build.
