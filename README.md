# TabGuardian

A Manifest V3 Chrome extension for organising tabs across windows with native Chrome groups, suspending inactive pages and assigning character favicons to individual tabs. The repository root runs with lexical AutoGroup and no build step. For on-device semantic grouping, use the [local model build and Chrome checks](SEMANTIC.md).

## Load in Chrome

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Choose **Load unpacked** and select `dist/production` for the semantic build, `dist/development` for diagnostics or the repository root for lexical grouping. Use one installation per profile. After rebuilding the same folder, click **Reload**.
3. Allow access to the sites where you want custom icons. To follow a tab across domains, choose **On all sites** under the extension's site access settings.
4. If Chrome prompts for the downloads permission, allow it so TabGuardian can check for transfers before suspending pages.
5. Pin TabGuardian from the extensions menu and open it from the toolbar.

## Preview with sample tabs

From the repository root, run

```sh
python3 -m http.server 8765 --bind 127.0.0.1
```

Open [the preview](http://127.0.0.1:8765/preview/preview.html). Stop the server with Ctrl+C. Serve the files over HTTP so the browser can import ES modules.

The preview embeds the same popup with in-memory Chrome APIs and sample data. Reloading the preview resets changes. Only the installed extension changes real tab icons and runs the background alarm.

## Native Chrome groups

The **All tabs** view shows **Your Groups** and **Ungrouped Tabs**. When AutoGroup is on, **Auto Groups** appears between them for groups with verified TabGuardian ownership. Group names, colours, membership and collapsed state come from Chrome. Clicking a group header expands or collapses that group in Chrome.

**AutoGroup** starts off. Turn it on to organise eligible ungrouped tabs once across all accessible normal windows. Each native group stays within its window. New tabs remain ungrouped. Reopening the popup, navigating or restarting the browser does not trigger another run.

Turn AutoGroup off to reverse that run. Edited or moved groups stay in place under **Your Groups**. If a temporary failure interrupts restoration, the switch stays on and you can switch off again to retry. An empty run never reverses an earlier operation.

Move tabs in Chrome or choose **Ungroup** on a TabGuardian group member in the popup. Group membership changes and moves between windows are tracked as manual placement decisions for the session.

A group you created remains manual even if it shares a category name. Closing a group clears its metadata. Ownership and exclusions survive background worker restarts. The switch preference survives a browser restart, extension update or extension reload. The session journal expires, so TabGuardian treats surviving groups as manual and leaves them in place when you switch off.

## AutoGroup core

The popup sends an explicit target state to the worker. The worker serializes changes and links the setting to a single session operation. Use a separate test profile because enabling AutoGroup changes real native groups across all accessible normal windows.

In the extension popup's DevTools console, send one of the following commands at a time. Only the packaged `popup/popup.html` can invoke them. The web preview cannot issue these commands.

```js
await chrome.runtime.sendMessage({ type: "AUTOGROUP_STATUS" })
await chrome.runtime.sendMessage({ type: "AUTOGROUP_TOGGLE", enabled: true })
await chrome.runtime.sendMessage({ type: "AUTOGROUP_TOGGLE", enabled: false })
```

Enabling builds a complete local plan using titles, meaningful URL segments and domain rules. It first looks for specific subjects, then considers nine broader intents. Each group requires two eligible ungrouped tabs in one window. The planner skips ambiguous matches, existing contexts, protected tabs and manual placements. Repeated ON requests do nothing while enabled. The result includes created groups, skipped tabs, failures and any unconfirmed native group IDs.

For read-only lexical inspection, call `createAutoGroup(api, store).plan()` from `core/autogroup/engine.js` with the Chrome API or test mock and `createStorage(api)`. The returned plan contains confidence scores, evidence labels and skip reasons. Scores are rule strengths. The planner keeps raw navigation snapshots in memory for revalidation. Packaged builds also evaluate [local semantic evidence](SEMANTIC.md) on explicit runs, between specific topics and broad intents.

Each page must identify the same subject independently and pass a relationship check against every other member. A comparison page needs a clear subject in its title backed by an official site, repository or URL path. It can join a group with a non-comparison page. It cannot supply the initial evidence for a new subject.

The local similarity provider checks how prominently each page features the subject, including aliases. The weaker page sets the starting score. Shared terms (21%), phrases (32%), title words (13%), URL path (12%) and repository identity (22%) divide the remaining distance to 1. Broad vocabulary such as “development” receives less weight. Intent pairs use separate workflow or specialist-site evidence. The default relationship threshold is 0.80 for both.

Undo checks ownership, appearance, membership and manual moves before ungrouping. It only reorders former members when the window still matches the recorded layout. The response lists individual `entries` and `issues`. If `retryable` is true, run Undo again before starting another operation. Completed entries and confirmed manual edits are skipped on retry.

After an interruption, check `AUTOGROUP_STATUS` for `canUndo` and `warnings`. A warning identifies the operation, window, tabs and native group ID when available. Inspect unverified groups directly in Chrome. AutoGroup leaves them alone and prevents Undo from accidentally reverting an older operation.

The local grouping schema is version 2. Existing category ownership migrates to legacy intent records, including Tech to Development, without renaming native groups. The session journal stores operation IDs, group appearance, placement history and tab order. It survives worker shutdown and expires when the extension session ends. Topic names may reveal what a page discusses. AutoGroup does not fetch pages, store full browsing URLs in its journal or send tab data to a remote service.

## Using the popup

- Click **+** or an existing portrait in a tab row to change that tab's icon in Chrome. Choose **Remove character** to restore the current page's favicon. Only tabs can have characters. Moving a tab into or out of a group preserves its character.
- **Suspend** discards a page. **Resume** reloads it. Save page edits before suspending. Chrome can refuse to discard a tab.
- **Suspend inactive** applies across all windows and filters. Bulk and automatic suspension skip selected, pinned, audible and already discarded tabs, tabs protected by downloads and tabs Chrome marks as ineligible for automatic discard. The default inactivity interval is 30 minutes. Choose 15, 30, 60 minutes or Off. The worker checks once a minute and Chrome may delay alarms.
- **Show JS heap** is off by default. Turning it off stops sampling and leaves favicon access intact. **Refresh** samples again. **Heavy** shows loaded tabs with measured heaps of at least 150 MiB. Its count is unavailable while sampling is off.
- **Heavy** and **Suspended** list matching tabs across all windows directly, including members of collapsed groups. Each tab appears once with its usual controls.

The optional estimate uses `performance.memory.usedJSHeapSize` in a loaded page's main world. This Chromium-specific value can reflect a shared heap or omit separate heaps. It excludes other memory such as images and GPU allocations. It cannot measure total tab or system RAM. Restricted, suspended and unmeasurable pages show an unavailable label.

## Activity and download protection

**Active** marks the selected tab in each window. **Working** marks a background tab with audible playback or a download whose referrer matches one open page exactly, ignoring the URL fragment. **Suspended** marks a discarded page. Other tabs have no activity badge. Timers, sockets and network traffic alone do not establish that a tab is working.

TabGuardian uses the `downloads` permission to check for in-progress, unpaused transfers. It does not store download records or control transfers. Chrome [reports a referrer](https://developer.chrome.com/docs/extensions/reference/api/downloads#type-DownloadItem) without a source tab ID. If several tabs match or only the origin is available, TabGuardian protects plausible matches without assigning a Working badge. A missing or unusable referrer protects all loaded tabs in the same browsing profile. If the query fails, bulk and automatic suspension pause.

The popup refreshes on download and tab events. Each suspension sweep rechecks live tabs and downloads. Completing, pausing or cancelling a transfer releases its protection. An explicit **Suspend** on an individual background tab can still interrupt work.

## Browser favicons

The worker generates 64 × 64 PNGs from the packaged artwork. An isolated content script temporarily disables the page's icon links, keeping the original nodes and their attributes in place. One observer maintains a single character icon across site updates. Removing the assignment disconnects the observer and restores the links. For a page with no icon links the script briefly offers the site's default `/favicon.ico` to clear Chrome's cached character. The full-size character files remain private to the extension.

The extension uses HTTP/HTTPS host access and scripting to follow assigned tabs across websites. Chrome internal pages, the Chrome Web Store and other restricted documents cannot be changed. A site may block data images through its content security policy. Suspended tabs must load before their icons can update. If you disable the extension or revoke access before clearing a character, reload the page to discard temporary DOM changes.

Recovery uses a browser history entry key when Chrome preserves it. Numeric tab IDs are session-local. After restarting Chrome, a restored web page can reclaim its character when it loads. Unmatched recovery entries expire after seven days. Independently opened tabs with the same URL can keep different characters. Chrome's **Duplicate Tab** can copy the history key too, so ambiguous matches are skipped. Incognito tabs, restricted pages and assignments made before a page loads may lack a recoverable key. No site storage or URL matching is used to assign characters.

## Code and storage

- `manifest.json` loads `background.js` and `popup/popup.html`. The worker handles tab events, storage changes and alarms.
- `core/categories.js` contains the existing category definitions and a standalone classifier. `core/groups.js` observes manual moves, handles explicit ungrouping and partitions native groups for the popup.
- `core/favicon.js` prepares the PNGs, checks for restored tabs and runs the isolated favicon controller in the top frame.
- `core/tabs.js` computes activity and filters, and checks suspension eligibility for the popup and worker.
- `core/character-library.js` maps 13 original PNGs. Replace the placeholder display names there and keep the IDs stable.
- `core/storage.js` keeps settings, activity, assignments, recovery keys and manual links in `chrome.storage.local`. A marker in `chrome.storage.session` prevents reusing old IDs. The `ownedGroups` map records the owner and logical category of known TabGuardian groups. The `placements` map preserves prior placements and explicit exclusions. Chrome retains group membership. Manual links are session-specific.
- `core/relationships.js` builds nodes and directed edges from live tabs, Chrome-reported openers and manual links. Use `createStorage(chrome)` with `addLink(from, to)`, `removeLink(from, to)` and `getManualLinks()`. Pass live tabs and the returned links to `buildGraph(tabs, links)`. There is no graph editor.
- `preview/preview.html` embeds the popup. `preview/mock-chrome.js` and `preview/mock-data.js` provide the simulated environment.

## Checks

Run `node --test` with Node.js 24.5 or newer for the dependency-free tests. The installed extension and the preview require no Node.js installation.

### Browser checks

1. Create a Chrome group called Tech with an example.org tab. Give it a distinctive colour. Navigate the tab to GitHub and collapse the group. Check that the group stays in the manual section.
2. Open two new ungrouped GitHub tabs, then a third in another window. Confirm they stay ungrouped and the manual group retains its colour, membership and collapsed state.
3. Assign a character to one ungrouped tab. Navigate it to Netflix, then example.org, then GitHub. Verify it stays ungrouped. Reload and clear the assignment to check the website icon returns.
4. Open the preview. Check that Development and Design are the only groups and that twelve tabs are ungrouped. Expand Design and choose **Ungroup** on its member. Confirm only the sample data changes.
5. Reload the preview. Check **Heavy** and **Suspended** each contain three rows with no group headers. Resume a suspended tab and verify the count falls to two.
6. In the extension, play audio and start a long same-origin download in separate tabs. Select a third tab. Check **Active** and **Working** and use **Suspend inactive** with an additional idle tab open. Only eligible idle tabs should suspend. Stop playback and finish the transfer, then verify the background tabs become eligible again.
