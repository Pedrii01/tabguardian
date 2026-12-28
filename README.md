# TabGuardian

A Chrome extension for keeping a busy browser workspace manageable. TabGuardian combines tab suspension, lightweight JavaScript heap visibility, and visual organisation through character artefacts.

## Current foundation

- Manifest V3 Chrome extension.
- Manually suspend and resume tabs.
- Bulk suspend eligible inactive tabs.
- Automatically suspend tabs after a configurable inactivity period.
- Display per-tab JavaScript heap estimates when the page exposes `performance.memory`.
- Keep all settings and activity metadata locally with `chrome.storage.local`.

## Memory measurement

TabGuardian reads `performance.memory.usedJSHeapSize` from each page's main world. This is **JavaScript heap usage**, not total tab or process RAM. It excludes other browser memory such as DOM structures, rendering/compositor allocations, images and GPU resources. Some pages cannot be inspected and will show memory as unavailable.

The metric is a rough signal for comparing JavaScript-heavy pages; it must not be presented as total memory consumption.

## Install the real extension locally

1. Clone or download this repository.
2. Open `chrome://extensions`.
3. Enable Developer mode.
4. Select **Load unpacked** and choose the repository folder.
5. Pin TabGuardian to the toolbar and open its popup.

This is local testing, not Chrome Web Store deployment.

## UI preview with mock tabs

The repository includes a browser-only preview that simulates the small subset of Chrome APIs used by the popup.

1. Open `preview/index.html` directly in Chrome, or serve the repository with a local static server.
2. The preview displays sample tabs and simulated heap values.
3. Suspend/resume and the auto-suspend setting operate on mock data only.

The preview does not access real browser tabs. Use the unpacked extension to test actual Chrome integration.

## Project structure

```
tabguardian/
├── manifest.json
├── background.js
├── popup.html
├── popup.css
├── popup.js
├── preview/
│   ├── index.html
│   └── mock-chrome.js
├── icons/
└── README.md
```

## Permissions

- `tabs`: list tabs and inspect their state.
- `storage`: persist settings and activity timestamps.
- `scripting` plus `<all_urls>`: read page-level JS heap estimates.
- `alarms`: run the background inactivity sweep.

No tab data is sent to a remote service.

## Known limitations

- JavaScript heap is not total tab RAM.
- `performance.memory` is non-standard and Chromium-specific.
- Internal Chrome pages, the Chrome Web Store and some restricted pages cannot be inspected.
- Auto-suspend runs on a one-minute alarm cadence, so it is not exact to the second.
- Chrome may refuse to discard tabs that are active, pinned, audible or otherwise ineligible.
