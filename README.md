# FocusGate

A Chromium Manifest V3 extension that blocks distracting websites, gates impulsive visits behind an escalating cooldown timer with daily time limits, and automatically removes matching URLs from browser history so they stay out of your address bar suggestions.

## Features

- **Per-Domain Protection Modes**
  - **Block (`Blokir`)**: Immediately blocks access to the domain and removes its URLs from browser history.
  - **Strict Cooldown (`Cooldown`)**: Intercepts navigation, requires waiting out a countdown (timer pauses when the tab is hidden), and lets you choose a temporary **5**, **10**, or **15-minute** session before re-locking automatically.
  - **History Only (`History`)**: Allows access while automatically deleting matching URLs from browser history.
- **Escalating Cooldowns**: Starts at a configurable base duration (default **20s**) and scales up with repeated opens within 2 hours (`+10s` per open) and quick reopens after a session ends (`+20s` within 5 minutes, `+10s` within 5–15 minutes), capped at **180s**.
- **Per-Domain Daily Quotas**: Set daily minute limits per website (e.g., `60` minutes/day). Manual early locking refunds unused whole minutes for the day.
- **Subdomain Exceptions**: Exempt specific subdomains (such as `music.youtube.com`) from blocking and history cleanup.
- **Anti-Impulse Guardrails**: Requires a **10s** cooldown to pause protection and a **30s** cooldown to unlock settings edits while protection is active.
- **Automatic History Cleanup**: Deletes matching visits in real time (`chrome.history.onVisited`), optionally on browser startup, every 30 minutes (`chrome.alarms`), or manually on demand.

## Project Structure

```text
.
├── manifest.json          # Chrome Extension Manifest V3 configuration
├── background.js          # Service worker for navigation blocking, pass alarms & history cleanup
├── lib/
│   └── domains.js         # Pure domain matching, escalating cooldown, and daily-limit rules
├── popup.html / .css / .js    # Extension popup UI (domains, quotas, guard controls, options)
├── blocked.html / .css / .js  # Block & strict-cooldown interstitial page
├── icons/                 # Extension icons (16x16, 48x48, 128x128)
└── tests/
    └── domains.test.mjs   # Node unit tests for lib/domains.js
```

## Installation

### From GitHub Release (`.zip`)

1. Download **`focusgate-v1.1.0.zip`** from the [GitHub Releases](https://github.com/Bernhard09/focus-gate/releases/latest) page (direct download: [focusgate-v1.1.0.zip](https://github.com/Bernhard09/focus-gate/releases/download/v1.1.0/focusgate-v1.1.0.zip)).
2. Extract the `.zip` archive to a permanent folder on your computer.
3. Open `chrome://extensions` (or your Chromium browser's extensions page).
4. Enable **Developer mode**.
5. Click **Load unpacked** and select the extracted folder.

### From Source

1. Clone this repository:
   ```bash
   git clone https://github.com/Bernhard09/focus-gate.git
   ```
2. Open `chrome://extensions` and enable **Developer mode**.
3. Click **Load unpacked** and select the cloned repository folder.

## Verification

Run the unit test suite and syntax checks with Node.js:

```bash
node --test
node --check background.js popup.js blocked.js lib/domains.js
```
