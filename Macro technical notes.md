# Macro: technical notes
> _Location: Projects / Personal / App Development / Macro_

Context that is not visible in the code. Read this before touching anything in Macro. Most of it was learned by trial and error and would cost real time to rediscover.

## Build and deploy

`app/index.html` is a **built artefact, not source**. The JSX source is `macro.html`. Editing the built file is a trap: edit the source and rebuild.

```bash
node "_build/build.js"
```

`build.js` inlines React from `_build/vendor/` and precompiles the JSX with the classic runtime. The app code is minified (white space and comments only, no renamed names). The build also writes `BUILD_VERSION` into the `macro-build` meta tag in the `<head>`, and it stops if the tag is absent. It uses a **function replacement, not a string replacement**, because React's minified code contains `$` sequences that corrupt a string replace. It refuses to write if the compiled output fails to parse, if an `unpkg` reference survives, or if an em dash is in the source. It prints the `BUILD_VERSION` it wrote, so the string to check in Settings, Diagnostics is visible at build time.

Babel lives in `_build/node_modules/`. Three "Cannot find module @babel/preset-react" failures looked like the synced folder pruning it, and were not: Babel resolves preset **names** against the working directory, so `node _build/build.js` from the project root failed while `cd _build && node build.js` worked. The preset is now required by absolute path, so the build runs from any cwd. `build.js` also reinstalls Babel if it is genuinely absent, and `_build/package.json` declares it.

**Deploy is a push.** The folder is a git repo on `github.com/jules1342/macro`, and a GitHub Actions workflow publishes `app/` on every push to `main`. `_build/deploy.cmd` builds, commits and pushes in one step. The site updates about a minute later. See "How the page loads" for when the phone gets it.

The address is fixed:

    https://jules1342.github.io/macro/

This replaced Netlify Drop, which minted a new URL on every drop and repeatedly left Julian several builds behind. It also matters for Drive: Google only allows sign-in from a registered origin, so **this address must never change**.

## How the page loads

The service worker (`app/sw.js`) serves the page from its cache immediately, then gets a fresh copy in the background (2026-12-08). Before this, the page was network-first, so each open waited for a 425 KB download, and a slow connection made the app slow to open.

The result for a new deploy: the first open after the deploy shows the old build. In some seconds the app shows an "Update ready" bar with a Reload button. If Julian does not tap it, the next open has the new build. The app also asks for a fresh copy when it comes back from the background, at most one time in 10 minutes, because the installed app can stay alive for days.

Three rules keep this safe:

- The service worker only caches a page that has the `macro-build` meta tag. A wifi login page or an error page does not have the tag, so it cannot replace the app in the cache.
- `UpdateBar` in `macro.html` compares the tag in the cached copy with its own `BUILD_VERSION`. Thus a build must always change `BUILD_VERSION`, or the phone does not offer it.
- Bump `CACHE` in `app/sw.js` when `sw.js`, the manifest or an icon changes. The activate step deletes only the old `macro-` caches, so the caches of Receipts and Heavy stay.

The Google Fonts stylesheet loads as a print sheet and changes to `all` when it arrives, so it does not block the first paint. The service worker caches the stylesheet and the font files. The `crossorigin` attribute on the link is necessary: without it the response is opaque, and Chrome counts an opaque response as several megabytes of storage.

`App` reads storage in its first render (lazy `useState`), not in an effect. With the effect, the first paint had no profile, and the onboarding screen showed for one frame.

## Layout for the two screens

Julian uses a Galaxy Z Fold 8 (2026-12-29). The outer screen is about 416 x 600 CSS px. The inner screen is about 816 x 560, and it is landscape when the phone is open. These figures come from published specifications, not from the phone.

- `measureLayout()` gives the layout. `split` starts at 600 px wide: two columns. `rail` puts the menu on the left. Components read the layout with `useLayout()`.
- The layout changes only when the **width** changes. The keyboard changes the height, and a height rule changed the layout while Julian typed.
- The two layouts use **one component tree**. Only styles change. Do not return a different tree for each width: React then discards the typed text, the open sheet and the photo that is waiting for an estimate when Julian folds the phone.
- `Sheet` is the one shell for Describe, Saved, the photo result and Edit. It slides up on a narrow screen. On a wide screen it docks on the right, so the day's totals stay in view. The bar at the bottom is always in view.
- **The bar at the bottom holds the button for the current step** (2027-01-02). Put the main button of a sheet in `SheetFoot`, not in the scrolling part. A box with its own button (a comment, a new amount, an answer) uses `StepFoot`. While that box is in use, its button replaces Save. Thus Save cannot be tapped by mistake and leave the typed text behind.
- With the keyboard open on the outer screen, about 381 px stays free. Mark a box and what belongs to it with `data-step`. `useKeepInView` scrolls that group into the free part. Keep a group below about 250 px.
- `StickySave` keeps the save button of a long form in Settings in view. It sets `data-bar`, so that the bar does not cover the active box. A parent with `overflow: hidden` stops it, so use `clip`.
- `CommentBox` shows Claude's questions above the box that answers them.
- The keyboard covers the bottom of the page on Android. `useKeyboardGap` in `Sheet` measures the free part of the screen, and the sheet moves into it. Thus the save button stays above the keyboard.
- `TabBar` holds Photo, Describe and Saved (`ADD_WAYS`). There is no + button. On a narrow screen they are a row above the tabs, on Today only. On a wide screen they are at the top of the left menu, on every screen. `DOCK` is the height of the row. The page padding and the floating bars include it.
- `InAppCamera` renders into `document.body`. If it renders inside the sheet, it slides up with the sheet.
- Describe focuses its box inside the tap (`flushSync`, then `focus()`). Android does not open the keyboard for a focus that comes later, for example from an effect or a timer.
- `usePicks` holds the open day in History and the open section in Settings. A narrow screen opens the item below its row. A wide screen shows the last pick beside the list.
- The JSON import input is at the root of Settings, not in the Backup section. If a fold removes it while the file picker is open, the import is lost.
- Charts draw at their real width (`useBoxWidth`). Do not stretch the `viewBox`: the labels become too large on the inner screen.
- The manifest has `"orientation": "any"`. With `portrait`, Android can turn or letterbox the app on the inner screen.

## The icon

`_build/icons.js` draws both sizes from scratch with zlib, no dependencies, in the app palette. Run it after any change:

```bash
node "_build/icons.js"
```

The icons are cached **cache-first** by the service worker, so a new icon will not appear until `CACHE` in `app/sw.js` is bumped. On Android the installed home-screen icon is baked in at install time, so an icon change also needs the app removed and re-added to the home screen.

## No CDN dependencies for the app itself

React and the JSX transpile are inlined. Do not reintroduce a CDN for them. The white-screen incident was caused by an unpinned `@babel/standalone` flipping to Babel 8.0.1 on 18 June and breaking in-browser transpiling. Inlining is the fix.

Three external references remain, all deliberate:

- **Google Fonts** (Fraunces, IBM Plex Sans) via `<link>`, not render-blocking and cached by the service worker. Degrades to the fallback stack if it fails.
- **`heic2any@0.0.4` from jsdelivr**, loaded lazily and only when a HEIC file is picked. It is version-pinned, which is what makes it safe: the June incident was an *unpinned* dependency, not a CDN as such. Keep the pin.
- **The App Data relay** (`script.google.com`), called only for Drive sync and never in the boot path. The Google sign-in script is gone.

## Food memory

`food_memory` holds up to 60 corrections: the first estimate, the saved result, and the words of the user. It is in the backup. `foodMemory.learn` runs on save. It keeps nothing when the user accepts the estimate, because a plain AI estimate that goes back into the prompt makes a wrong guess look like a fact. A calorie change of less than 10% does not count.

`foodMemory.prompt` adds the newest 30 corrections, and up to 15 label products with their per-100g figures, to the photo and Describe prompts. Label reads and edit comments do not use it. The model names the line it used in `learned_used`, and the result card shows it. Settings lists each correction with a delete button and an off switch.

## Repeat meals

`rankMeals` lists each distinct meal by name, most likely first. Recent weeks count more, and so does the same time of day. A meal logged on a later day gives no time of day. Saved opens on the Usual list, which shows the first eight. Its search covers all meals ever logged.

- The row buttons log at once (`quickAdd`): one portion, a half, or a double. The bar with Undo is the way back. A tap on the name opens the editor.
- A half or a double keeps the single portion in `per`. `singlePortion` reads it, so the next repeat and a new favourite start from one portion. An edit to the entry removes `per`.

## Photo storage

Meal photos live in IndexedDB (`macro_photos`), not in localStorage. An entry or a favourite keeps only a `photoId`. The id is a hash of the picture, so a repeated meal does not store a second copy.

- **Both forms are valid.** If IndexedDB is not available, or takes more than 2.5 seconds, the entry keeps the picture inline as `imageData`. Use `hasPhoto`, `photoOf`, `usePhoto` and `PhotoThumb`. Do not read `imageData` directly.
- **The one-time move** (`movePhotos` in `App`) runs 4 seconds after open while inline pictures remain. It first saves a full copy of the tracker in the `snapshots` store. If the phone syncs, it also writes `macro-before-photo-move.json` to Drive, and it does not move anything until that succeeds. It reads each picture back before it rewrites the day.
- **Drive** gets each photo once, as `photo-<id>.jpg`, after a push of `macro.json`. A restored phone gets a photo from Drive when it first shows it.
- **Export JSON** puts the pictures back inside the file. An import moves them to the photo store.
- **Unused photos stay.** Nothing removes a photo whose entry was deleted. They are small, and a wrong clean-up loses data.
- **The `queue` store** holds photos that wait for an estimate. See "Photo queue".

## One photo button

Photo opens the camera immediately (2027-01-01). Julian does not select food or label.

- `analysePhoto` sends one request with the label instructions and the meal instructions. The model decides, does that one job, and puts `kind` in the reply. A separate detection request makes each photo slower, so do not add one.
- A label reply goes to `normaliseLabel` and the label calculator. A meal reply goes to `foodResult`.
- The detection request uses the effort from Settings, because the kind is not known before the reply. `analyseLabelImage` (always low effort) runs only when the user corrects a wrong decision.
- The button on the photo corrects a wrong decision. It uses the prompt for that one kind. The old result stays on the screen until the new one arrives.
- `turn` in `PhotoTab` makes an old reply harmless after a retake.
- The Saved photo button is on the camera page. The page stays open behind the picker. The native camera app cannot show this button, and Android can stop the browser while that app is open.

## Photo queue

`photoQueue` writes each meal photo to the phone when the request starts. A photo is `held` while its sheet is open, and it leaves the queue when the user saves or discards it. A photo in the queue that is not held gets its estimate in the background, one at a time. The app logs it on the day it was taken, with `unchecked: true`. To open the entry clears that flag.

- The queue runs when the app opens, comes to the front or comes online, and each minute. A web app cannot run after Android closes it, so an estimate that was cut off finishes on the next open.
- A network failure waits without a limit. Other failures stop after two tries, or five for an overloaded service, and Today shows Try again.
- The entry keeps the queue id as `qid`, so a close between the log and the removal cannot log a meal twice.
- A label leaves the queue when the open sheet shows it, because the user must enter the amount. If the user closes the sheet first, the app logs one serving with the mark "New label. Tap to set the amount."

## Google Drive sync

The tracker is one file, at `App Data/Macros/macro.json`, with the photos beside it. All of it is written through the **App Data relay**: a Google Apps Script web app in Julian's own account (`drive-relay/Code.gs`). The app POSTs `{app, action, ...}` as plain text (a simple request, so no CORS preflight) to the relay link, which ends `/exec?k=<key>`. The relay decides the folder from the app name and only touches `App Data/<app>`.

Why a relay (2026-10-01): the previous in-app Google sign-in (GIS token model, `drive.file`) cannot work in the background. A browser-only app gets an access token for an hour at most, has no refresh token, and needs a user tap to open Google's pop-up for a new one. The token was also kept in sessionStorage, so every restart of the PWA asked for sign-in again. A refresh token needs a server holding a client secret; Apps Script is that server, free and inside Julian's account, and it needs no token from the phone at all.

The relay link lives in localStorage as `app_data_relay`, shared with Receipts (same origin, same storage), so linking in either app links both. It is device-only: not in `BACKUP_KEYS`, never exported, never committed.

Auto-sync (`driveSync` in `macro.html`): `S.set` and `S.del` call `driveSync.mark(key)`. A change to a backed-up key (other than `drive_last_sync`) sets `drive_dirty` and debounces a push by 8 seconds. Dirty pushes also fire on `visibilitychange`, `pagehide`, `online`, and 3 seconds after open, so a push Android froze mid-flight is retried. A generation counter keeps a change made during a push from being marked clean. One push runs at a time.

The new-phone guard: a device only auto-syncs once it is known to hold the real data, meaning `drive_ready` is set or it has a `drive_last_sync` (it synced before, or restored, since the backup carries that key). Linking a device that has neither while Drive already has `macro.json` shows a choice: Restore or Sync now. Without this, an empty new phone would overwrite the backup a few seconds after linking.

Sync still overwrites the file and restore still replaces the device. Two phones in daily use would clobber each other; that has never been the setup.

Every backup carries `__app: 'macro'`, and both the Drive restore and the file import refuse a payload stamped for a different app, or one with no Macro data in it, before writing anything. Backups made before stamping have no marker and are still accepted, so the pre-migration Netlify export can still be imported. The `__` metadata keys are never written to storage, and the API key is stripped on the way out and ignored on the way in.

The relay was tested against a mock of the Apps Script (link, auto-push after a change, retry on reopen, new-phone restore), not against the live script, which needs Julian's account.

Reset (`S.wipe`) clears storage but puts the relay link back, so a reset device stays linked but not ready: it never auto-pushes its empty state, and Settings offers Restore. It still wipes the Receipts and Heavy data on the phone, because the three apps share the origin. The confirm text says so. On boot the app calls `navigator.storage.persist()` so Chrome does not evict the store under storage pressure.

## The model

Picked per device in Settings, AI model, stored as `ai_model` (outside `BACKUP_KEYS`, so it never syncs). Default `claude-opus-5-6`; also `claude-sonnet-5-6`. Only current-generation models are offered. `currentModel()` falls back to the default for any value no longer in the list, so a phone that had picked a retired model moves to the default by itself. `MODEL_SUCCESSOR` comes first: it moves a replaced model to its successor, so a Sonnet choice stays Sonnet. Adaptive thinking is left on (the default on both) and `output_config.effort` is picked in the same card, stored as `ai_effort`: low, medium (default) or high. Opus 5.6 cannot turn thinking off; `low` is the floor. Do not send `temperature`, `top_p` or `top_k`: the 5.5 and later models return a 400 for them.

Three things follow from that and are easy to break:

- **`max_tokens` covers thinking as well as the reply.** The base budgets are 12000 for vision calls and 10000 for text, sized for medium, and `anthropicCall` scales them by the effort (x0.5 low, x2 high). They look generous for a small JSON payload because most of it is headroom for thinking. Cutting them back truncates answers mid-JSON.
- **Thinking is the point, not a side effect.** It is what makes the model do the per-100g arithmetic properly instead of recalling a whole-item figure. Turning it off would undo the accuracy work.
- **`effort` is the latency dial.** `medium` since 2026-11-01, Julian's call for accuracy over speed (it was `low`). Raise it before touching prompts if estimates drift; lower it to `low` if logging feels too slow.

## AI requests stream

`anthropicCall` sends `stream: true` and reads the server-sent events (2026-12-08). Streaming does not make the model faster. It has two purposes. The app can show the stage (`Sending`, `Working it out`, `Writing the answer`) and a clock through `AiStatus`, and a stream keeps a mobile connection alive during a long wait. A reply that is not a stream (content type `application/json`) is still read. A stream that stops before `message_stop` is a network error, and the app tries one more time.

Three changes remove wait from the photo flow without a change to what the model sees:

- The request starts as soon as the 1600 px vision image exists. The saved 384 px copy is made from that image during the request. Before, the app decoded the camera original a second time before it sent the request.
- The add sheet opens a connection to `api.anthropic.com` (`preconnect`) while the camera is open.
- The add sheet ignores a tap on the dimmed background while a photo, a request or an estimate that is not saved is on screen. The X still closes it.

A label read that the user asks for always uses `low` effort (Julian, 2026-12-08). The first read of a photo uses the Settings effort, because it also detects the kind. See "One photo button". A label read copies printed numbers and the code does the maths, so more thinking only added wait. Meal photos and descriptions keep the Settings effort. Julian did not choose fast mode (`speed: "fast"`, about twice the price). None of this was timed against the live service, because the key is on the phone. If label reads start to misread numbers, remove the `'low'` argument in `analyseLabelImage` first.

## Averages must window on dates, not on entries

Julian weighs in every few days, not daily. So "the last 7 entries" is not "the last 7 days"; it is closer to three weeks. Two calculations made that mistake and were corrected on 10 August: the headline rolling average, and the weight chart's own trend line. Both now filter on a calendar window.

The symptom is worth recognising, because it is quiet: the headline kg/week disagreed with the kg/wk figures in the TDEE section, which were always date-based and always right. If those two numbers ever diverge again, an entry-based window has crept back in.

The related fix: the TDEE intake loop stops before the final weigh-in day. `daysSpan` is elapsed time between two weigh-ins, so the intake days have to match it. Counting the last day too produced impossible coverage like "15/14 days".

## Maintenance over time

`tdeeSeries` in the Trends view. For each day, `avgWeightAt` gives the 7-day trailing average weight at that day and at `TDEE_WINDOW` (21) days earlier, each needing two or more weigh-ins in its week; sum the food logged across the window; require at least 60% of those days logged; then `avgIntake - dKg * 7700 / 21`. Days that fail any of that are `null` and the line breaks there. The drawn line is a further `SMOOTH_DAYS` (14) average of the dots, and it is **centred** (7 days either side), not trailing: a trailing mean lagged the dots by about a week, on top of the dots already being trailing estimates. The intake charts keep their trailing average because that matches the headline rolling figures. The headline TDEE windows use the same `avgWeightAt` for their endpoints, falling back to the single reading only when a week is too sparse to average, so the chart and the headline are built from the same weights.

`KCAL_PER_KG` is the energy density of weight change and is set to 7,400, not the folk 7,700. The 7,700 comes from Wishnofsky (1958), who assumed the lost tissue is adipose at 87% fat, and it is the same constant as the "3,500 kcal per pound" rule. Hall (2008, *Int J Obes*) modelled it properly: fat stores about 9,440 kcal/kg and lean tissue about 1,815, and the blend depends on how much of the loss is lean, which the Forbes relationship ties to initial fat mass. His conclusion: 7,700 "approximately matches" people with more than about 30 kg of body fat and "overestimates" for anyone leaner. For someone of Julian's build the blend is roughly 7,300 to 7,400. The sensitivity is small in a 21-day window (a 400 kcal/kg change moves TDEE by about 10 kcal/day), which is why it is one constant and not a per-person model.

## Images sent to the model

`compressForVision` reads the image size from the header (`imageDims`), then decodes once to the largest size under `VISION_MAX_EDGE` (1600 px) and `VISION_MAX_AREA` (2400 visual tokens of 28x28 px), never upscaling, and encodes at JPEG 0.9. Tokens depend on pixel size only, not JPEG quality, so quality stays high and size is the cost dial. The model could read up to 2576 px / 4784 tokens, but that doubles the cost for little gain on food and labels. If the size cannot be read (HEIC), it falls back to 1568 px. The camera's `capture` uses `ImageCapture.takePhoto()` with a 6 second timeout and falls back to a full-resolution video frame at 0.95; `macro_last_capture` records which, shown in Diagnostics.

## Dates

Every storage key is a local `YYYY-MM-DD` from `dateStr()`. Do not use `toISOString().split('T')[0]` for a key: it is the UTC date, which in Australia is yesterday until about 10 am. That one mistake put a seeded "today" entry under the wrong day during testing and would do the same to a real log at dinner time. The headline TDEE windows used `toISOString` until 2026-12-08. In Australia that put the intake window one day early, so the headline figure moved by some kcal when it changed to `dateStr`. The loop in `buildSeries` still uses `toISOString`. Its dates and values agree with each other, and the only effect is that the intake charts stop at yesterday, which keeps a part-logged today out of the average. Do not change it without Julian's yes. New code must use `dateStr`.

The Trends tab works out each weigh-in timestamp and each day's calorie total one time (`wts`, `dayKcal`), then finds a 7-day window with a binary search. Do not put `new Date(...)` back inside a window loop: that made the tab about twice as slow to open on a long history.

## Storage

localStorage, about 5 MB. Photo meals carry a 384px copy at JPEG 0.8 (~25 KB), the only large thing stored. It is also what re-analysis after an edit sends to the model. Diagnostics shows storage used and the photo count. The cap is about 5 MB per origin, shared with Receipts; bigger saved photos need IndexedDB. `S.set` throws a tagged `quota` error when the store is full instead of swallowing it; `saveLog` catches that, retries the day without its images, and alerts. Before this a full store silently dropped the entry.

## Decisions that look wrong but are not

- **Label energy.** The model only transcribes raw kJ and kcal. The code does the kJ to kcal conversion. This is deliberate, because the model gets the arithmetic wrong. Do not have the model output kcal directly.
- **A "less than" value on a label is a reading.** `labelNum` takes the printed limit ("< 0.1g" is 0.1) and reads "nil" as 0. The app warns only when no column gives a number.
- **Portion maths** prefers the printed per-serving values over per-100g, to stop rounding drift. When the per-100g values of a saved item are edited, the editor also recalculates the per-serving values. If it did not, the old values would win.
- **All log writes read `logsRef`, not `logs`.** An AI recalculation can finish after its sheet closes. A write from the `logs` of an old render deletes the entries added since then.
- **Write to storage first, then set the state.** A full store throws. If the state changes first, the change looks saved and is not.
- **Today moves on at midnight.** The app checks the date each minute and when it comes to the front. It moves `viewDate` only if `viewDate` was the day that ended.
- **Save profile keeps an adjusted target** unless the calculator result changes with that save.
- **The recovery beacon and banner code** is effectively dead now that `getUserMedia` does not reload, but it is left in harmlessly.

## State that lives on the phone, not in the repo

- Julian's real history (weights, daily calories, favourites) and his Anthropic API key are in browser localStorage only, tied to the site address. The app cannot do any analysis without his key.
- **Storage does not follow a change of address.** Moving hosts strands the data on the old URL, and if that URL stops resolving the app cannot load to export it. Export first, always. This is why the GitHub Pages address is fixed.
- The one-time import (`macro-import-step1`, `step2`, `targets.json`) is already done. Re-running it would duplicate data.

## Pre-ship checklist

Before every ship: bump `BUILD_VERSION`, build (`build.js` enforces the parse, em dash and undefined-name checks), then push. The undefined-name check is there because a removed component shipped on 2026-12-29, and + failed on a phone with no API key. Confirm the new string in Settings, Diagnostics on the phone.
