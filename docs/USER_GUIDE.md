# VacuMate

VacuMate is a local browser app for VacuGlide 2, with compact Live, Scripts, Sequencer and Experimental workspaces, advanced curves, valve timing, generators, recording, and local libraries. Runs in desktop Chrome/Chromium on Linux, Windows, and macOS. Linux is the initial development platform; Windows, macOS, physical controllers, and live device behavior still need verification.

Two read-only indicators beside Play show the reported Valve + and Valve − states: lime filled means open, hollow means closed, and ? means unknown. An amber ring marks a queued or in-flight valve request while retaining the last reported fill. Hover or focus for details; Settings controls optional tooltips. These are device reports, not physical sensor measurements.

Settings → Input bindings includes **Level offset (analog)** for MIDI CC controls and gamepad axes/triggers. Use + in the appropriate column to learn a control. Its default range is −50 to +50 percentage points; a centered axis gives zero. Minimum/maximum, inversion and gamepad dead zone are adjustable. The binding changes the active script’s playback offset and preserves stopped sections.

## Experimental workspace

Choose one tool from the navigator; every tool edits the same locally remembered experiment. Each section includes a short explanation of what it does and how to use it. **Preview experiment** creates a fixed result and timing report. **Apply preview** updates the applied experiment at the current time; **Test pattern** explicitly starts it. Individual effects can be enabled or disabled, and draft changes never update playback automatically.

- **Rhythm morphing:** blend two saved script snapshots or rhythm recipes, with Repeat/Stretch per source. Shared valve rules supply valve timing.
- **Valve phase:** shift each valve in milliseconds or degrees, optionally link them, mark an observed turning point and save timing settings with a calibration profile. Alignment is estimated; motor changes and interruptions require a fresh reference.
- **Tap tempo:** choose complete cycles or turning points, then use the tapped manual rhythm.
- **Randomness:** independent speed, timing, shape, valve and skipped-cycle amounts, with fresh or locked seeds and adjustable recovery ranges.
- **Intensity envelope:** click to add Bézier keys, drag keys/handles, or enter time and strength. Strength spans 0–200%; 100% leaves speed unchanged and existing stops stay stopped.
- **A/B testing:** capture A and B independently, choose equal windows and recovery, then preview/test the standalone comparison. Saved comparisons reopen with both snapshots.
- **Media sync:** import a funscript in Rhythm lab, choose a local video, enable linking and select its interval. Video provides the playback clock. Pause/buffering stops all motor speed; seeking waits for Play. Quick set deliberately pauses both clocks while holding its speed, then resumes both. Linked looping pauses motor output while the video rewinds. Imported event times stay fixed; timing randomness is unavailable while linked. Select the local video again after reopening.

The Experimental playback offset is separate from the saved recipe. Pacing reports model replacement of pending speed targets while retaining individual valve events. A curve can therefore have intermediate values that are not individually transmitted. Proposed slower/reduced-detail versions require explicit approval; linked slowdown applies to video and script together. Physical stroke alignment and native Windows behavior remain unverified.

## Standalone downloads (no Node.js needed)

Portable Linux x64 and Windows x64 ZIPs are generated in `dist/`. Extract the whole ZIP. On Linux, open **Start VacuMate.desktop** (your desktop may require Allow launching or executable permission); on Windows, open **VacuMate.exe**. Chrome or Chromium must be installed. The launcher opens the app at **http://localhost:4174** and serves its embedded files only on loopback. Closing the last VacuMate tab quits its server after approximately five seconds and a bounded motor-stop/open-valves cleanup attempt. Open the UI within 60 seconds of launching. Refresh requires a manual playback restart. Background and minimized tabs stay active. [Shutdown behavior and limits](SHUTDOWN.md) explains multiple tabs and failure handling. If opening the browser fails, use the displayed address manually.

For local Linux testing, every successful build also leaves an unpacked `dist/VacuMate-<version>-linux-x64/` folder. Open **Run latest.desktop** directly in `dist/` to start the newest successful build; `run-latest.sh` is the terminal equivalent. The `latest-linux` link updates after the Linux, Windows and source exports finish. Older version folders remain available. Your desktop may ask you to allow launching the desktop shortcut. If another version is already running, stop playback and quit its launcher first; the new launcher reports the mismatch instead of reopening the older app.

Each user runs their own copy and enters their own token. The launcher relays typed device commands through an authenticated local gateway and keeps temporary connection details in memory for cleanup after the UI disappears. Use one controlling server per physical device. Browser background timing behavior is unchanged. Patterns and settings stay in the browser at that address; export/import libraries to move from the development address on port 4173. Launching twice reopens the existing instance. An unrelated application occupying port 4174 produces an error instead of silently changing the storage address.

Build the downloadable ZIPs with `python scripts/build-launcher.py` on a development machine with Go 1.23+ and Python 3 installed. The Go WebSocket dependency is recorded in go.mod/go.sum; the build downloads it if it is not cached. Node development uses the locked ws dependency. The script runs launcher tests, cross-builds Linux and Windows x64 binaries, and writes ZIPs with a user guide and SHA-256 checksums. It also creates a clean source ZIP excluding Git history, internal planning notes, caches, and release files. Run `python scripts/package-source.py` to refresh only the source ZIP. Users need neither build tool. Windows is cross-built; native Windows launch and device testing remain required.

For launcher development, `go run .` starts it and opens Chrome/Chromium; `go run . -no-browser` starts only the server (`-no-browser` skips automatic browser opening). `go test ./...` checks embedded assets, allowed paths, headers, host validation, and request methods.

## Run with Node.js (development alternative)

Install Node.js 20.11 or later, then run in this folder:

```sh
npm ci
npm start
```

Open [VacuMate](http://localhost:4173). The app starts in **simulator mode**; it does not contact the vendor or a physical device until you choose Live mode and connect. The browser uses local assets without external fonts, analytics or CDNs. The Node server serves files and relays device commands for cleanup; editing and playback scheduling remain in the browser. Install its locked dependencies with npm ci before starting it.

`npm ci` installs the locked development dependencies. After installation, an alternative is `node server.mjs`. Set the `PORT` environment variable to use a port other than 4173. Keep the same hostname and port to keep access to the same browser storage; localhost and 127.0.0.1 are different origins.

## Workspaces

- **Live** contains motor speed, valve states, momentary valve controls, recording, and built-in device scripts. Adjusting a control takes over that parameter; **Return to script** restores automation.
- **Scripts** contains the animation editor. Open **Library** to choose, rename, import, or export scripts, then close it for more editing space. **Rename** edits the saved name inline and keeps its ID and keyframes; the loaded editor name follows when it has not been independently changed. Renaming does not stop playback. Select a speed keyframe or valve keyframe line to show its controls in the Selection panel. **Script settings** clears the selection and shows duration/resize controls. **Generator**, beside Library, opens the full-width generation workspace with its own preview.
- The Performance interface uses a graphite and lime palette, sidebar navigation, and a live motor-speed gauge. The compact connection form stays in the top header with VacuGlide 2 selected by default; Settings sits at the foot of the sidebar. The bottom playback bar keeps Quick set, Loop/Rate, and both Stop actions available in either workspace. Switching tabs preserves drafts, selection, and playback; it does not restart the engine. A held momentary valve button still releases when focus leaves it.
- **Settings** opens MIDI/keyboard/gamepad assignments and command pacing. **Diagnostics** is reachable there or from Live's session activity. **Back to workspace** returns to the previous main tab.

The desktop layout targets a 1366 × 768 laptop screen with room for browser chrome. The library and Selection panel scroll independently when needed. Smaller windows reflow; the main usability target remains desktop Chrome/Chromium.

## What works

- **Hold − open** and **Hold + open** in the motor speed card temporarily open only the named valve while pressed (mouse, touch, Space, or Enter). Each release restores that valve's previous manual value or current script state. Both can be held independently, including simultaneous touch holds. The other valve, motor speed, and Quick set remain unchanged. Manual changes supersede the held snapshot; releasing outside, losing focus, hiding the tab, Stop, or disconnect cancels holds. Late releases cannot restore old output.
- Motor speed and both valves, with requested values separate from API-confirmed state.
- Selection and playback of all 30 built-in script slots. Labels are slot numbers, not vendor-provided script names. The simulator represents this mode with a fixed placeholder speed rather than reproducing proprietary scripts.
- Stop while preserving valves, and Stop followed by both valve-open commands. The second action is the candidate for vacuum release; its physical effect remains unverified.
- Single custom pattern playback, looping enabled by default (uncheck **Loop** for one pass), and adjustable playback rate. **Script duration (s)** in Script settings changes stored duration from 0.25 seconds upward within representable time, with Keep keyframe times or Scale keyframes. This edit supports Undo/Redo.
- **One Script animation editor** replaces the arrangement and separate cycle sections. It uses motor-speed diamond keyframes, a shared time ruler, the advanced speed graph with Bézier handles, and dedicated valve timing lanes.
- Click a property or diamond to select a keyframe. Drag a diamond to change time, use the numeric inspector for exact values, or shape motor speed using the curve handles. Set the editing cursor and use **Add keyframe at cursor** to insert a sample on the selected property. Undo/Redo covers edits.
- **Zoom in/out**, **Visible range (s)**, **Scroll timeline**, and **Fit script** change the shared visible window for the keyframes, speed graph, and valve lanes. Click or drag the ruler handle, or enter **Edit cursor (s)**, to move the editing cursor offline without sending commands or seeking playback. The dashed cursor extends across the speed graph and valve lanes. Arrow keys move the focused handle by 0.1s, or 1s with Shift. **Play from cursor** explicitly starts/restarts playback there. **Follow playhead** starts enabled and switches off when you pan manually.
- **Middle-mouse pan:** zoom in, then hold the middle mouse button and drag horizontally over the ruler, keyframe row, speed graph, or valve lanes. Drag left to reveal later times; drag right for earlier times. The shared window stays within the script and manual panning turns Follow playhead off. It leaves keyframes, the editing cursor, playback, and unfinished inspector values unchanged. It also works during playback.
- Valve timing beneath the speed graph offers Combined or Separate lanes using the same events. **Click a section to select it** without splitting. **Double-click to split** at the pointer on the 50 ms grid, preserving its state. Choose a valve state to update that section and its label immediately, with one Undo action. Combined edits affect the selected interval; Separate edits affect only its named valve. Drag a boundary to change timing, use **Apply time** for numeric changes, **Split at cursor** for keyboard access, or Add/Delete keyframe. Selection alone changes neither the script nor device output. These actions work during playback and recording.
- Changing **Script duration (s)** automatically fits the timeline and valve lanes to the new length, including after zooming or using Fit script. The visible-range control changes zoom only.
- **Script duration (s)** defaults to **Keep keyframe times**: extending a script leaves events at their original times and holds the last values afterward. Shortening refuses to drop keys silently. Choose **Scale keyframes** to stretch/compress timing and curve handles instead. There is no fixed 30-minute or one-hour script duration cap; time must be finite and accurately representable.
- **Save script** uses the compatible version-1 pattern format and existing script library, with JSON library import/export. Older saved clip arrangements remain untouched in their separate browser-storage key; the retired arrangement interface is no longer displayed.
- Three independent tracks: speed in percent, stroke-plus valve open/closed, stroke-minus valve open/closed. Speed can interpolate linearly or use steps; valves use discrete events.
- Live valve controls use the same four combinations. Selecting a combination takes over both valves; each valve can be returned to the pattern separately. MIDI, keyboard, and gamepad mappings retain independent valve control.
- Manual takeover of one parameter while other pattern tracks continue; **Return to script** restores that parameter at the current playback position.
- **Advanced curves** retains the curves-style speed graph with draggable anchors and cubic Bézier tangent handles. Choose **Bézier handles** in the Curve menu; select a point to reveal its square handles. Drag either handle to shape the curve, use **Link handles** for a smooth tangent or unlink them for independent corners, and use **Smooth**, **Flatten**, **Undo**, and **Redo** while editing. Numeric anchor and handle controls provide precise keyboard-accessible editing. Valve tracks remain discrete open/closed steps.
- Pulse, ramp, and sine generators create editable tracks. Existing stepped and linear patterns retain their playback behavior. Bézier handles survive local saving and JSON export/import, and playback follows the displayed cubic curve. Handle time stays within its half of the neighboring segment to avoid backward time; speeds stay between 0 and 100%.
- Recording of effective app control intent, including pattern output and manual changes, into a new editable take. An original saved pattern is not overwritten until you explicitly save it.
- Local pattern save/load/delete; JSON export/import for a pattern or whole library. Import appends independent copies, validates data, and never starts playback. Backups exclude device credentials.
- The game-style Input bindings table supports multiple bindings per action and input type. Click **+** to add, a binding to replace it, **⋯** to edit its options, or **×** to remove it. Conflicts offer **Move binding** or **Cancel**. Escape cancels learning. Inputs resume after the captured gesture ends: button release, gamepad neutral, or 500 ms idle for MIDI CC; captured values are never replayed. Mapped valve Hold restores previous manual/current script control, including overlapping holds.
- **Show tooltips** in Settings starts on and remembers your preference locally. Hover, focus, or use a **?** help button for optional explanations. Disabling tooltips keeps labels, values, essential instructions, and status visible.
- Settings for MIDI Learn, keyboard assignments, gamepad button/axis mappings, speed ranges, inversion, valve toggle/hold behavior, and gamepad center dead zone. MIDI CC uses absolute values; relative encoders are not supported yet. Gamepad center uses the standard axis center; devices with unusual resting values need manual range/inversion setup or further calibration work.
- Diagnostics for API round trips, command queue depth, playback tick gaps, visibility changes, state age, and a downloadable report.

## Live editing and level offset

While an app script plays, move, add, or delete speed keyframes, drag Bézier handles, and edit valve timing. Valid changes apply while dragging without restarting the script clock or loop. Undo/Redo and **Save script** also work during playback and recording. One drag makes one Undo step. Follow playhead pauses its automatic panning during a drag and resumes its previous setting afterward.

Changing duration, replacing a script, and Undo/Redo across a duration change require stopping playback and recording. The initial keyframe remains anchored at zero. Stop, connection loss, switching workspaces, and losing focus end an active drag at its last valid position.

**Level offset** below the time navigator adjusts automated motor speed by −50 to +50 percentage points. For example, 40% with +15 pp becomes 55%. Values are bounded to 0–100%; intentional script 0% sections remain stopped. **Reset** returns the offset to zero. Offset persists across Stop/Play of the current script, resets when another script is loaded or the app reloads, and is excluded from saved/exported source scripts.

The dashed curve is the editable base script; the lime curve is the offset target. Keyframes and handles stay on the base curve. **Requested** shows the app's current requested motor speed, which can differ from the offset curve during a blend or manual override. Confirmed device values remain in Live control.

Live speed edits, offset adjustments, and Return to script blend toward the moving curve over one second. Repeated dragging cannot postpone that blend indefinitely. Intentional zero sections and Stop bypass the blend. Valves retain discrete open/closed timing. Manual speed and Quick set use their exact chosen values; editing and offset do not take control away from them. Actual device updates follow the shared command queue (500 ms by default), so visual feedback and physical motion can differ.

Recording a take captures effective app speed and valve requests, including offsets, blends, and manual overrides, as a separate stepped script. Undo/Redo changes future output without erasing earlier take history. Save script keeps the edited base script; finish and open the take separately to save its recorded output. Device built-in scripts have no editable browser curve or playback offset.

## Quick set

During script playback, press **Quick set** beside the Stop buttons to latch motor speed to the adjacent percentage (initially 11%). Press it again to blend motor speed back to the script at its current position over one second. Script time pauses and the current valve states hold while latched. Releasing Quick set resumes from that position. Moving the main speed slider cancels Quick set and resumes the clock with manual motor ownership. Adjusting the percentage while latched updates the override; the chosen percentage is saved locally, while the latch itself always starts off. Another manual motor-speed adjustment, Return to script, Stop, script restart/end, or connection loss clears the latch. Quick set is available during app script playback.

## Generator

Open **Generator** beside Library in Scripts. **Generate script** updates a separate preview and keeps the editor draft unchanged. Press it again to try another result. **Open in editor** transfers the displayed result for editing, saving, or playback and asks before replacing unsaved edits. Switching views keeps generator settings and the preview during this session; reloading the app resets them. Generation never starts playback or saves automatically.

- **Generator presets:** Gentle uses 10–35% active speed, shorter work bursts, longer pauses and cooldowns, and longer transition times. Balanced uses 25–65%; Intense uses 60–90%, longer work, shorter rests, and shorter transitions with sustained peaks. These are editable speed/timing presets, not measurements of physical intensity. The additional recipes are Calm Waves, Rolling Hills, Steady Pulse, Short Surges, Build & Recover, and Mixed Journey. Presets load editable structure, shape, active/recovery ranges, timings, Smoothness, and variation settings. They preserve the selected script length, seed/seed lock, and optional valve-generation choice. Editing recipe controls selects Custom.
- **Flowing waves** is the complete initial generator preset: 20–50% speed, 30-second average waves, centered asymmetry, 200% Smoothness, and General variance 20. Reopening Generator preserves your current choices; reloading the app starts with Flowing Waves again. Broad peaks and valleys use editable Bézier curves, stay inside Low/Max speed, and fit the exact script length. This mode has no flat holds or explicit recovery phases. Smooth loop joins speed and slope at the ends. Locked seeds reproduce the result.
- **Flowing variation:** General variance sets **Peak variation**, **Valley variation**, **Duration variation**, and **Rise/fall variation** together (0–100% each, initially 20). Advanced variation lets you tune each independently; zero disables that dimension. Manual edits show Custom variation; moving General variance links the values again. **Peak breadth** (initially 50%) shapes rounded tops independently. Optional **Slow build/recede** varies intensity across waves, using an independent strength (initially 25%) and cycle duration (initially 120 seconds); it starts off. Both the envelope and curve remain bounded. Smooth loop fits complete build/recede cycles to the script length and joins the curve cleanly.
- **Structures:** Continuous, Repeated bursts, Long + short bursts, and Build then recover. Long/short mode follows each long burst with a shorter burst at an adjustable fraction of the speed range. Set the number of bursts/pairs before each cooldown.
- **Timing:** Set script length, long/short burst duration, pauses, and cooldown duration. Pauses and cooldowns each have independent minimum/maximum speeds (initially 5–20%) and Hold random speed / Smooth variation modes. These ranges may overlap active speeds. Each recovery section eases from the preceding speed into its chosen range. End with cooldown reserves a final recovery section; timing variation can change its length while total script length stays exact. Transition time (s) sets the minimum duration of each rise and fall, including entries to and exits from recovery. Peak hold (s) sets the minimum time at each peak for every shape. Both start at 2 seconds in Balanced and replace the old Pulse-only Peak time percentage. Presets load their own editable timings. Timing variation only lengthens these minimums. Cycles grow beyond Period when needed, short bursts and recovery sections grow to fit, and spare time stays at the active low or recovery speed. The generator fits fewer complete cycles or bursts into the requested script duration. If even one full cycle and required final recovery cannot fit, an explanation appears and the previous preview and editor draft remain unchanged. Continuous mode ignores burst/rest scheduling.
- **Shapes:** Pulse, Rising ramp, Sine, Triangle, or Random curves. All generate explicit editable Bézier handles. Period controls rhythm; Peak hold creates a sustained top for every shape, including mixed shapes; the shape controls the rise and fall profile. Random curves vary that profile without adding brief internal spikes. Smoothness runs from 0 to 400%. Up to 100%, it rounds the Bézier segments. Above 100%, it joins the slopes within each rise and fall more smoothly. Smoothing preserves peak speed and the full peak hold duration; transition timing is controlled separately. Held recovery stays flat after its entry transition; smooth recovery remains within its range. Smooth loop starts on and joins endpoint motor speed and slope; it does not change the transport Loop switch or Stop behavior.
- **Interval variation:** **General variance** is a 1–100 dial: drag vertically or use arrow keys, Home, and End. In interval structures, it sets timing variation (half the dial value), speed variation (half the dial value), and shape-mixing probability (the dial value) together. Low values are subtle; high values create broader changes in burst/recovery lengths, cycle rhythm, peaks, recovery speeds, and shapes. Transition and peak hold times vary upward from their entered minimums. **Advanced variation** exposes those three values for fine-tuning; zero disables that dimension. Manual edits show **Custom variation**. Moving the main dial replaces those manual variation values and restores **Linked variation settings**. Shape mixing chooses a different shape with the configured probability each cycle, including Continuous mode. Active peaks stay within their maximum; independent recovery settings can be higher. Each Generate chooses and displays a fresh seed unless **Lock seed** is checked. The same locked seed and settings reproduce the same tracks. **New variation seed** changes the next seed manually. Fully fixed settings can produce identical curves even with different seeds.
- **Optional valves:** **Generate valve timing** starts enabled; turn it off to retain existing events, trimming only events beyond the new script end. It is the master switch and disables extra generation when off. Base rhythm can Alternate, Open together, or remain Both closed; interval recovery has its own valve setting. Base and extra valve settings leave the locked-seed speed curve unchanged.
- **Extra valve activity** starts off. Enable regular fixed gaps or seeded irregular gap ranges after each action. Choose a fixed duration or duration range independently, and allowed combinations (+ only, − only, both open, both closed). Initial irregular gaps are 3–8 seconds, durations 1–2 seconds, and allowed states are the two single-valve combinations. Gaps and actions need at least one script second; variable duration also varies action start times.
- Extra actions temporarily replace the full valve combination and restore the underlying rhythm at their end, including base changes within that interval. Actions never overlap. Whole-script placement is the default; Active sections only excludes explicit interval recovery and unused tails. Every Flowing Waves section, including valleys, is active. Actions clip at section/script ends; sub-second fragments are skipped. Endpoint valve restores also complete when a single pass ends, while manually owned valves are preserved.
- Extra action timing and state choice use separate seeded streams. Changing allowed states preserves scheduled times. Short actions can be skipped or combined by device command pacing, especially at higher playback rates; generated timings do not silently adapt to the device. Empty state selections, invalid ranges, or excess points keep the previous preview and draft intact with an error.

The preview shows the speed curve and both valve lanes; bright means open and dim means closed. The result summary shows burst count, observed peak speed, scheduled low/recovery time, any automatic timing extensions, and the seed used. Existing keyframe/resource limits apply; increase the period or reduce script length if generation would exceed them. Export/import retains generated tracks in the existing pattern format.

## Live connection

1. Stop simulator playback. Use **Quick connect** at the top of the app.
2. Use the **VacuGlide 2** selection, enter your device token (connection code), or choose a saved code from the dropdown. The app still starts with a simulator preview until you explicitly connect.
3. Connect. This only discovers the API cluster and reads state. It does not start or stop the device.
4. Operate controls deliberately during your own device test session.

Select **Remember** before connecting to save a successful connection code in this browser (up to 20, most recently used first). The dropdown shows masked labels; selecting one fills the password field and still requires Connect. Failed attempts and simulator connections are not saved. Use **Forget device** beside the dropdown to forget the selected code. Forgetting removes its saved copy without disconnecting the current session. Codes are stored in browser local storage, not encrypted. They stay separate from settings/library exports, diagnostics reports, the development server, source files, and release packages. Changing browser/profile or port uses a separate history. The browser sends typed commands to the local gateway; the server calls the vendor over HTTPS with `x-device-token`. The backend keeps session credentials in memory only, independent of the optional browser history. Cluster hosts are restricted to the documented vendor clusters. A compatible local gateway is required; opening the HTML through an unrelated static server does not enable live device control.

Commands follow the [official VacuGlide HTTP API](https://developers.autoblow.com/reference/http-api-v1-vacuglide/). The app streams direct speed/valve commands rather than uploading funscripts: the documented upload format does not include valve tracks, and funscript positions are converted into speeds by the service. The dedicated Funscript import workspace converts source positions into explicit motor-speed curves and optional valve events. [Import workflow and limits](FUNSCRIPT_IMPORT.md) covers tuning, Auto, heatmaps, passages and local video.

Selecting a built-in script closes both valves. Changing motor speed leaves built-in script mode and enters constant-speed mode. Those are API behaviors, not editable built-in tracks.

## Timing and connection behavior

The playback clock uses a Web Worker to reduce contention with editing and rendering. **Workers do not guarantee background execution.** A tick gap over 1.5 seconds halts app playback and attempts motor Stop while preserving valves. The user must press Play again; missed transitions are not replayed as a burst.

Keep the browser open and computer awake. Closing the controlling tab triggers backend Stop and valve-open cleanup. Use Stop before sleeping the computer. Network loss, computer sleep, a killed backend, or a request applied remotely after a local timeout can still prevent confirmed stop or release. A successful request acknowledges a command; it does not measure vacuum or prove exact physical timing.

Ordinary commands are serialized and spaced by the Settings interval (default 500 ms between request starts). This is a conservative starting configuration, **not a verified vendor limit**. Updates waiting for the same parameter are coalesced; fast valve transitions can therefore be skipped. Pattern rate and command pacing are separate settings. Stop removes queued movement and runs after the active request. A request already delivered to the remote service cannot be recalled, especially if its response times out. Rate-limit errors halt playback and provide a cooldown rather than retrying motion automatically.

Device connection loss halts the app clock, clears pending movement, marks actual state unknown, and requires explicit Play after reconnection. MIDI disconnection leaves current playback and manual values unchanged. Reconnection is available through **Reconnect** in the top quick-connect bar; it only reads state and does not restore motion.

Keyboard shortcuts work when this app has focus, outside editable fields. They are not global hotkeys. Gamepad access and MIDI permission depend on the browser and hardware. Gamepad background delivery must be checked separately from background pattern scheduling.

## Data and backups

Patterns, sequences, and settings live in localStorage for this browser origin. Clearing browser data removes them. Export libraries regularly; use exported files to move patterns between OSes or browser profiles. Storage limits: 100 patterns per library, 15,000 points per pattern, up to 10,000 points per track, finite script durations of at least 0.25 seconds, and 5 MB per import. Storage failure is reported rather than silently claiming a successful save. Malformed existing library data has a recovery export/reset screen.

Unsaved sequence edits, pattern edits, and recorded takes remain in memory. Sequence libraries permit 100 saved sequences, 2,000 clips per sequence, 150,000 source points per sequence, and 5 MB per import; repeats are stored compactly and do not consume additional source points. Browser quota failures are reported. Export sequence and pattern libraries separately. There is no fixed sequence duration ceiling beyond finite, accurately representable numeric time.

Uncommitted edits and recorded takes remain in memory. Open the take, save it to a library, and export a backup to retain it. Controller assignments are saved locally; transferring mappings between machines is not implemented yet. Use Learn again on the destination machine.

## Development checks

```sh
npm test
npm run check
```

`npm test` runs the API, queue, playback, input, persistence and server lifecycle tests against stubs, simulated vendor endpoints and disposable local server processes. Lifecycle tests require Go 1.23+ and permission to bind loopback sockets. It never uses a real device token. `npm run check` checks JavaScript syntax and references from the app to HTML controls.

See [device testing](DEVICE_TESTING.md) for the live hardware verification checklist.

## Experimental laboratory

The **Experimental** tab generates standalone finite tests from manual rhythm or imported `.funscript` files. Set a complete cycle in seconds (one return to the same turning point), a test duration and motor mode: Constant speed, Follow movement speed, or Calibrated stroke timing. Funscript values describe intended position, not motor percentages. The preview shows intended motion, motor output and both valve timelines; it sends no commands.

Direction rules, position zones and custom cycle pulses can be combined. Per valve, pulses override zones, which override direction rules. Inherit leaves the underlying rule in charge. A pulse returns to the current underlying state when it ends. An Earlier/Later millisecond offset shifts generated valve events.

Generate a preview, then explicitly **Test pattern**. Loop is on by default and adjustable. If timing exceeds current pacing, compare slower and reduced-activity versions, inspect exact valve times, and approve a version before Test. Slowing valve timing alone does not slow a constant-speed motor. Editing settings or pacing invalidates the preview approval; settings changes never modify a running test. Planned, dispatched and response times are available separately. Excessive dispatch delay halts a test.

Guided calibration uses explicitly started reference tests and manually marked visits to the same turning point. At least four marks give three observed cycles. Save observations in named local profiles; profiles can be exported/imported. Calibrated mode interpolates within observed coverage and asks for more calibration outside it. Profiles estimate behavior for a particular setup; they are not piston-position or pressure feedback.

Save results as ordinary editable scripts. **Open experiment** in the script library reopens the saved recipe and profile snapshot. Regenerating a recipe does not reproduce later manual curve edits; those remain in the saved script. Experimental timing is checked again when playing edited scripts or sequences, including loop boundaries. Physical alignment still requires observation and may drift after manual motor changes. Synchronized video and continuous live rhythm controls are deferred.

## Sequencer workspace

Use **Scripts** to create and save short scripts, then open **Sequencer** to arrange independent copies. Choose a script in the picker and **Add after selection**, or insert a pause. Drag clips to reorder them or use **Move earlier/later**. Duplicate, remove, adjust clip length, or set a repeat count; fractional repeats are supported. Select Repeat / trim or Stretch once per clip. Stretch maps speed and valve times together once across the placement. **Replace from library** updates only the selected placement, adopts the new script’s complete length unless its time is pinned, and shifts unpinned later clips.

The two checkboxes inside each clip have distinct symbols: **timer — Pin time** locks duration, and **pushpin — Pin position** fixes the current start. Both may be enabled together. Unpin time to resize, or unpin position to move. Replacing a time-pinned placement retains its duration and Repeat/Stretch mode. A duplicate retains its time lock and fit mode, but clears its position pin. Edits that overrun a pinned start are rejected. Shortening earlier material creates an automatic pause before the pinned start: zero automated speed and inherited valves.

The library picker shows a small speed-curve preview and duration. Both Scripts and Sequencer have a zoom slider between minus and plus; drag right to zoom in. Visible range, Fit and pan remain separate from actual script length.

Each placement after the first has a **Join before selected clip** setting. Direct joins add no time. A smooth speed transition adds its own duration between complete clips, easing from the preceding final speed to the incoming initial speed. Valves retain the preceding scripted state throughout that interval. Internal repeats remain unchanged. A transition before a position-pinned clip must fit before its fixed start; otherwise the edit is rejected. Pauses request 0% automated speed and inherit preceding valves; manual control retains priority. There is no fixed 30-minute ceiling.

**Play sequence** explicitly chooses the arrangement as the playback source. Switching workspace tabs or selecting a clip never starts, stops, or replaces playback. Stop and finish recording before switching playback documents. The global transport identifies the active source; Live controls, Quick set, held valves, recording, and return-to-script controls continue to work.

The Sequencer’s **Sequence level** slider shifts automated speed by −50 to +50 percentage points without saving that offset or changing placed scripts. Exact-zero sections stay stopped. The value survives Stop/Play and arrangement edits, and resets when a different playback document is loaded.

Add, remove, reorder, resize, replace, and edit transitions during playback. Playback keeps the current overall sequence timestamp, even if a different clip now occupies it. New nonzero speed targets blend briefly; exact zero stops immediately. If an edit moves the end to or behind the playhead, Loop wraps the timestamp into the shortened sequence; with Loop off, playback finishes. Removing every clip stops playback. Undo/Redo restores structure at the current time, preserving past recording and output; it never restarts stopped playback.

Zoom, overview, scrolling, middle-mouse pan, and Follow navigate long arrangements. Click or drag the ruler, or enter **Edit cursor (s)**, to move the independent editing cursor offline. **Play from cursor** explicitly seeks/starts playback. One resize drag makes one Undo step, and Follow pauses during dragging.

Save sequences separately from the script library. Exports contain the placed script copies and join settings, so recipients do not need your library. Import/export uses the existing 5 MB size limit. Existing saved scripts and connection codes remain separate. Per-clip level offsets, named markers, and selected-range looping are deferred.

## Modules and helper fallback

| Module | Responsibility |
|---|---|
| `src/app.js` | Interface, editor, library actions, and session diagnostics |
| `src/patterns.js` | Shared pattern validation, generation, interpolation, and recording samples |
| `src/sequencer.js` / `src/step-editor.js` | Compatibility utilities and the retired sequencer interface |
| `src/curves.js` | Cubic curve geometry and handle editing |
| `src/sequences.js` | Sequence validation, timed transitions, repeat/pause resolution, and persistence |
| `src/sequence-studio.js` | Sequencer workspace, arrangement gestures, selection, history, and sequence library |
| `src/script-timeline.js` | Unified property/keyframe timeline, zoom, cursor, and duration editing |
| `src/valve-editor.js` | Combined/separate valve lanes and event editing |
| `src/engine.js` | Playback clock state, parameter ownership, recording, and transport |
| `src/queue.js` | Serialized API delivery, coalescing, and Stop ordering |
| `src/api.js` | Live HTTP adapter and simulator |
| `src/inputs.js` | MIDI, keyboard, and gamepad adapters |
| `src/storage.js` | Local persistence |

If browser scheduling fails the device test, move engine execution, command delivery, and any affected input adapter into a local helper. Keep the UI and shared pattern files. A helper still cannot remove cloud latency or service rate limits.

### Bindings by tab

In Input settings, select a binding’s **⋯** options to choose its active tabs. Existing bindings remain **All tabs**. The same keyboard key, MIDI control or gamepad input can control different actions in different tabs—for example, motor speed in Live and Level offset in Scripts, Sequencer and Experimental. Select scope before pressing Learn input; Escape cancels learning.

Overlapping assignments offer **Move** or **Cancel**. Move transfers only the overlapping tabs. Moving part of an All tabs binding leaves an **All tabs except …** assignment, retaining its other contexts, including Settings and Diagnostics. These retained contexts are shown read-only in its options. Ordinary workspace bindings are inactive in Settings and Diagnostics.

Analog inputs wait for **pickup**: move the control through the current value before it takes effect. Waiting targets appear beside playback status. Offset affects whichever script, sequence or experiment is loaded for playback. Newly activated bindings and a different loaded playback source wait for pickup again. A held valve action releases when its binding becomes inactive, restoring previous control; release and press again to use the new action. Bindings that stay active continue across tabs.

### Keyboard and button steps

Use **Speed step + / −** and **Level shift step + / −** in Input settings for keyboard keys, MIDI buttons or gamepad controls. Each binding has a signed **Step** field beside it that saves automatically when you leave the field. The same field is available in its **⋯** options. Defaults are +5 and −5 percentage points; choose whole values from −100 to +100, excluding zero. Each fresh press applies one step. Speed stays within 0–100%; level shift stays within −50 to +50 percentage points and changes playback without taking manual motor ownership. Existing speed step bindings keep their original ±5 behavior until edited.

### Panel Editor mode and contextual help

Use **Editor mode** in the top bar to arrange the current workspace. Drag a panel’s top bar to another panel’s highlighted position. Drag its lower-right resize handle to change its height and column width. The handle supports arrow keys; panel top bars also support arrow keys and Move earlier/later buttons. Escape cancels an active drag. Panels remain locked during normal use.

**Save layout** stores the arrangement for that workspace in this browser and exits Editor mode. **Cancel** restores the preceding arrangement. **Reset layout** previews the default; Save makes it permanent. Switching workspace with unsaved changes offers Save, Discard or Keep editing. Layout editing preserves script drafts, generator values and running playback. Layouts reflow on smaller screens while retaining desktop preferences.

The Generator separates Recipe, Speed and length, Wave shape, Valve timing, Variation and seed, Preview and mode-specific recovery panels. Main controls use the available columns; expanded settings scroll inside their panel. Open the Library from Scripts to return to the editor and its library panel. Experimental keeps its focused tool navigator and shared output.

Help icons sit beside their field labels or panel titles. Hover or keyboard focus shows the named explanation; clicking pins it. Escape, an outside click or opening another hint dismisses it. Show tooltips in Input settings still enables or disables hints.

### Two Quick sets

Quick set 1 retains your saved speed (default 11%); Quick set 2 defaults to 25%. Each has its own saved speed and learnable keyboard, MIDI or gamepad action. A fresh press latches the selected preset. Pressing the other switches speeds while script/video clocks remain paused and valves hold their state. Pressing the active preset resumes playback. Editing the active speed changes output immediately; editing the other only changes its next-use value. Stop, manual motor takeover and connection loss clear the active preset.


## Settings and updates

The loaded version appears at the bottom left of the sidebar. Updating the extracted release folder does not reset browser data. Use the same browser profile and `http://localhost:4174` for standalone releases. Keybindings (including MIDI/gamepad mappings and custom steps), Quick set values, hints, command pacing, panel layouts, libraries, saved calibration and successful connection codes retain their existing storage keys. `http://127.0.0.1:4174`, another port, a private window or another browser profile uses separate storage. Clearing browser/site data removes these saved values.

Generator recipe controls now save automatically and restore after reload, independently of scripts and input mappings. Generated previews and live output do not resume automatically. Saved custom panel layouts remain unchanged. To use the improved responsive defaults, choose **Editor mode → Reset layout → Save layout** in that workspace; resetting panels does not touch bindings, connection history or generator parameters. Responsive defaults adapt to window size and future app versions until you save a custom arrangement.


## Import a funscript into Scripts

Choose **Scripts → Funscript import → Load funscript…**, or select a raw funscript through Library → Import. Tune Rhythm/Movement/Blend, strength, cap and smoothing; optional valve rules are independent. Compare source/output heatmaps, set a full/partial range and passage overrides, then **Save new script & open**. Saved scripts retain the complete source and recipe. Reopen import settings to reconvert into a new copy while keeping previous manual edits. Optional local video remains linked by filename and offset; reselect its file after reopening. See [Funscript import](FUNSCRIPT_IMPORT.md).


## Global momentary valve controls

**Hold − open** and **Hold + open** beside the bottom valve LEDs are available in every workspace. Press and hold to open only that valve; release restores its preceding manual value or current script control. The original Live buttons remain available. Overlapping holds restore control only after the final hold ends.

In **Settings → Input bindings**, use the dedicated **Hold − open** and **Hold + open** rows to learn keyboard, MIDI or gamepad controls. New bindings default to All tabs and always use momentary behavior. Stop, disconnection and focus loss clear holds. A tab-specific binding releases when it leaves its active tabs.

The Scripts level-shift curve also refreshes immediately for mapped inputs, alongside its value readout.


### Content-sized default panels

Default control panels fit their contents instead of stretching to fill the screen. On a wide Live view, Valves sits on the left, Motor speed in the middle, and Session activity above Device scripts on the right. Timeline panels retain an editing canvas. Saved custom panel sizes remain unchanged. To adopt updated defaults for a customized workspace, choose Editor mode → Reset layout → Save layout.

## Controller setup and motor limits

Start in the simulator. In Settings, enable MIDI and select the plus button under MIDI for Motor speed. Choose **Endless knob** for a relative MIDI control. Set the step per click and the minimum and maximum, then choose **Learn input**. Turn slowly two clicks clockwise, then two clicks counterclockwise when prompted. Wait for the saved message. Setup ignores movement commands. The app expects one repeatable MIDI control change value per direction. Extra values from fast turns are ignored until you teach them separately. If the controller sends positions, choose **Position** instead.

**Test knob** lets you try the current step size and range before saving. Stop playback first. Use the on-screen arrows without hardware, or turn the selected learned MIDI knob. For a saved binding, open its options with the three dots. The preview starts at zero and respects the app speed limit. It displays the incoming MIDI value and flags unrecognized signals. Controller actions stay paused while the test is open.

Choose **Reset to zero** to try restarting. Stop turning for half a second before choosing **Finish test** or pressing Escape. Finishing leaves the saved mapping unchanged. Use **Save binding options** to keep changes or **Learn input** to assign a new knob.

**Learn fast turns** is optional. If a knob sends different MIDI values when turned quickly, enable MIDI and open **Test knob** for its saved binding.

1. Choose **Learn fast turns**. Turn clockwise slowly at first, then make several fast clockwise turns.
2. Stop turning and select **Next direction**. Repeat counterclockwise.
3. Choose **Try signals** and verify both directions in the preview. Only repeated extra values unique to one direction are recognized. Values 0 and 64 are excluded from extra signals.
4. Choose **Save signals** to replace the extra values for this knob. Each recognized message changes speed by one configured step, regardless of its MIDI value. The saved range and step size stay unchanged.

**Cancel** discards the new signals. **Forget fast turns** removes saved extras immediately and keeps the original two slow clicks. If both directions always send the same two values as slow turns, the original binding already handles them.

After Stop or Release completes, a clockwise click starts at the configured minimum or one step if the minimum is zero. Counterclockwise clicks leave it stopped. A position control must reach its low end first. For an existing position binding, open its options, choose **Calibrate range**, move it through its full travel and save. Stop first.

**Motor limits** applies a ceiling to manual controls, Quick sets and app playback. The session timer starts with playback or positive manual speed. Setting manual speed to zero keeps the session timer running. Stop or Release ends it. The timer requests Stop through the app and depends on a running browser and working connection. Built-in scripts run on the device and can exceed the ceiling. Accept the warning separately each time to run one.

In Scripts, **Estimated commands** shows a blue stepped line for motor requests at the selected pacing, playback rate, level offset and speed cap. Zoom in to inspect individual steps. The estimate assumes no competing requests. Network delays, valve changes, live overrides and physical response can differ.

## Protecting and sharing work

**Settings → Backups and recovery** saves library scripts, sequences, controller bindings and preferences. Restore merges libraries, keeps conflicting copies and replaces settings. Backups can contain private filenames and source data. They exclude connection codes, local video files and unsaved drafts. Only restore trusted files. Previously remembered codes remain until you select each one and choose **Forget device**.

Script editor drafts are saved locally every three seconds while edited. Recover opens a copy. Delete snapshots you no longer need. Save finished takes by opening them in Scripts and saving the script. Back up regularly since browser storage can be cleared or fill up.

Use **Share copy** for a generic script with playable tracks only. Keep the original editable project for reconversion. If another tab changes the same script, export your current work before reloading.

## Precision speed controls

In Live, use **−1** or **+1** beside the motor speed to fine-tune by one percentage point. **−5** and **+5** make larger adjustments. Each press starts from the requested value and respects your maximum. For example, +5 at 38% with a 40% limit requests 40%.

During local script playback, these buttons take manual control of speed and leave the valves on their current controls. Choose **Return to script** to resume automated speed. As with the slider, changing speed during a built-in device script replaces it with constant speed. Use **Stop** or **Release** to end playback.

## Reading command history

Open **Settings → Diagnostics → Command history** to compare motor and valve requests with replies. Choose a control to filter the list. **Freeze view** pauses the display while playback and data collection continue. Clear history removes these rows without sending any commands.

- **Queue wait** measures time between requesting a change and dispatching it. **Round trip** measures time from dispatch to reply.
- **Skipped** means the request was replaced or cancelled before dispatch. Rapid slider changes can produce several skipped requests as the app keeps the latest value.
- **Matched** and **Different** compare the reported target with your request. **Unknown** means the reply lacked a usable value. **Failed** indicates a command error. These results cannot confirm physical movement.
- The display shows the newest 12 matching requests. The session report includes up to 200 recent requests regardless of the filter or freeze setting. Changing connections clears the history. Stop, Release, status checks and device script launches are outside this history.
