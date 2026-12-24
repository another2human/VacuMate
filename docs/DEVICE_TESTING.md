# First live device test

Implementation exists, but live feasibility is still an open milestone. No device token was available during development, and no physical device commands were sent.

## Prepare

Start the app in Chrome/Chromium, keep the computer awake, and export anything you want to retain. Check the simulator first. Put the VacuGlide in its documented online mode and connect through Quick connect at the top. Connecting sends only discovery and state reads. If live access fails due to browser CORS, token rejection, or an unsupported cluster, preserve the displayed error and stop at that finding.

## Saved connection codes

After a successful live connection with Remember selected, reload the app and confirm its masked code appears in Quick connect. Selecting it must fill the password field without connecting or starting playback. Use Connect explicitly. No Enable live checkbox is required. Repeat a code to verify it moves to the top without duplication. Use × to forget it and verify it stays removed after reload; the current session remains connected. Failed attempts and simulator connections must not add codes. If browser storage is unavailable, connection should still work and report that the code could not be remembered. Confirm library exports and diagnostics omit the saved codes.

## Direct controls and valve semantics

- Inspect the reported initial mode, speed, and valve booleans. A pre-existing device script may already be running; connecting does not stop it.
- Test a small speed adjustment and each valve independently, using the GUI controls. Check Hold − open and Hold + open separately and together. Releasing one should restore only that valve, and Stop/disconnect/focus loss must cancel holds. Note the observable effect of plus and minus separately.
- Test **Stop, keep valves**. Confirm motor behavior and whether valve states remain unchanged.
- Test **Stop & open valves**. Confirm both API-reported valve states and the physical result. The app does not have a vacuum sensor; do not mark release verified from response booleans alone.
- Select a built-in script. Verify that both valves close, then inspect manual valve adjustment. Change speed and confirm that the device switches to constant-speed mode.

## Pattern timing

Use a slow pulse or ramp first. Verify speed and both valve tracks. Adjust one parameter manually and confirm that the other tracks continue. Return the manual parameter to the pattern. Test Loop and a rate change.

Keep command pacing at 500 ms initially. Export a diagnostics report. Compare intended events with physical behavior, including skipped valve transitions, latency variation, and any 429 responses. Increase requested rate only as part of deliberate testing. Do not equate simulator behavior or request completion time with physical timing accuracy.

## Live editing and offset

Select a valve section without splitting it, double-click to split once, and change its state to verify immediate labels and Undo/Redo in both lane views. During playback, drag a speed anchor and a Bézier handle, add/delete a speed key, and move a valve boundary across the playhead. Verify the clock and loop continue. Repeat while recording a take; test Undo/Redo and Save script. Inspect the recorded take separately from the saved base script.

Adjust Level offset above and below zero and use Reset. Verify the requested speed blends over one second, stays bounded, and preserves script zero sections. Compare the dashed base curve, lime offset target, requested values, confirmed state, and physical response. Offset must not change exact manual or Quick set values. Returning control to the script should blend toward the latest edited/offset curve. Stop must still request zero immediately through the normal Stop path.

Verify offset persists across Stop/Play of the same script and resets when loading another. Confirm duration changes and Undo/Redo across duration changes remain unavailable during playback/recording. Disconnect during a drag and verify late pointer events cannot resume playback.

## Generated variation and valve activity

Verify the initial Flowing Waves preset and all six new controls. Generate with a locked seed, then enable extra valve actions and confirm the speed curve stays unchanged. Check regular/irregular gaps, fixed/ranged durations, allowed states, and active-only placement. Observe return to the underlying rhythm after each action, including an action crossing a base event and one clipped at script end. Test a single pass and verify endpoint valve restoration without overriding manually owned valves. Compare script requests, confirmed state, and physical response at the selected command pace and playback rate. Simulator results do not prove physical timing.

## Background playback and inputs

Run the same known pattern with the tab selected, another tab selected, and the window minimized. Each background test should last beyond five minutes. Record Chrome version, OS, computer power mode, command pacing, selected pattern rate, largest tick gap, and observed physical behavior.

Test each input separately. MIDI Learn must save mappings across a reload; keyboard shortcuts must not activate when typing a pattern name. Check gamepad axes at rest, calibrated speed range/inversion, buttons, and hidden-tab input delivery. Unplug MIDI: playback and manual values should continue with onscreen controls available.

## Connection loss

Test loss of the device connection during a pattern. The app must halt its clock and clear queued motion. Actual physical state may be unknown. Restore connectivity and use Reconnect. Playback must wait for an explicit Play action and must not replay old commands. Separately test rate limiting only if encountered naturally; the app must halt and respect the reported cooldown without automatic motion retries.

## Decision after testing

Record observed results rather than a blanket pass. A dependable timing range and working background behavior allow browser-first development to continue. Scheduling gaps, missing background input, or page lifecycle interruptions trigger a helper design discussion. Cloud API timing limitations may instead require a reduced usable pattern rate, even with a helper.

Repeat on Windows and macOS when those systems and the selected controller are available. An untested platform remains unverified.

## Input settings and editing cursor (0.15)

Learn multiple keyboard/MIDI/gamepad bindings, verify Move/Cancel conflicts, cancel with Escape, and reload to verify saved assignments. Continuous learning gestures must not send commands; wait for release/neutral or 500 ms MIDI CC idle, then make a new gesture. Check that unplugging or losing focus clears holds, that two controls holding the same valve restore only after the final release, and that Stop/manual valve edits prevent stale restoration. Repeat with actual hardware.

Toggle Show tooltips off/on and reload. Check hover, focus, help buttons, disabled controls, and dynamically rebuilt generator/editor controls. Essential status and errors remain visible.

Without live hardware, click/drag the editing ruler and enter a time. Repeat while zoomed/panned and during simulator playback/recording. The edit cursor must move across speed and valve lanes without starting or seeking playback. Verify middle pan, keyframe/curve drags, valve selection/split, and Follow after ruler dragging.

## Sequencer (0.16)

In the simulator, arrange independent saved scripts with direct joins, partial repeats, pauses, and added smooth transitions. Confirm total duration includes each transition and valves hold the preceding scripted state until the incoming clip begins. Verify initial pauses preserve the captured valve state and explicit terminal valve restores carry into later pauses.

During playback, add/remove/reorder/resize/replace clips and edit a current transition. The overall timestamp must stay fixed apart from normal elapsed time and Loop wrapping. Test the exact-end equality boundary, Loop off, removing all clips, and Undo after wrapping or Stop. Check offset, manual speed, Quick set, multiple valve holds, recording, and paced delivery. Cursor movement must not seek; Play from cursor must.

Save, export, reload, and import sequences including joins and independent scripts. Test storage/import failures with disposable data and confirm existing libraries and codes survive. Check laptop layout, keyboard access, tooltips, zoom/overview/pan/Follow, resize capture, and one Undo entry per drag. Switching tabs and selecting clips must not switch the active source. Repeat playback and controller checks with physical hardware; simulator tests do not establish device delivery or physical response.


## Experimental calibration and timing (v0.17)

Start with the simulator. Generate manual and imported-source tests, compare overloaded candidates, verify explicit approval/Test, loop edges, Quick set pause/hold and Stop. Verify named profiles and saved experiment reopening. For an explicitly started physical reference test, mark repeat visits to the same turning point and compare multiple observations. Record setup/load, motor percentage, cycle period, phase drift and command delays separately. Check a short conservative test before longer runs. Calibration is an estimate; the API does not expose piston position. After manual motor control or reconnect, alignment is unconfirmed; restart/adjust it deliberately. Windows launcher builds require native testing.

## Transport valve indicators (v0.17.2)

Check the circled + and − indicators beside Play against device reports after manual, scripted, built-in and external changes. With delayed commands, verify the amber ring retains the last reported fill. Stop & open should acknowledge + and − separately. Check holds/releases, Quick set, errors and reconnection; disconnected or absent/nonboolean fields must show ?. Turn tooltips off and verify accessible names remain. Software and simulator checks do not prove physical valve position.

## Shared Experimental tools (v0.18)

In the simulator, combine script/recipe Morph sources, Repeat/Stretch, independent seeded variation and a strength envelope. Verify draft changes remain separate from the reviewed output, Apply keeps time, Loop handles shortened output, and manual takeover/holds remain active. Exercise envelope add/drag/handles, numeric values and Undo/Redo. Capture distinct A/B configurations, vary window/recovery and reopen the saved comparison.

Use a locally generated test video and funscript first. Confirm output starts only after media playback succeeds. Check linked time, normal Pause, buffering, seek/explicit restart, Quick set pause/resume, main-slider cancellation, both Stops, end/loop, rate and disconnection. Stopping or switching connections while media start is pending must prevent later output. Imported event timestamps remain fixed while linked. File selection alone must not start a device.

For phase testing, collect observed profile samples and mark a known turning point. Compare estimated phase against repeated observation; check invalidation after speed takeover, Quick set, seek/restart and changes to motor output. Valve-only Apply should preserve a valid reference. Calibration coverage does not establish exact physical alignment. Repeat these observations with physical hardware and on native Windows before making those claims.


## Shutdown cleanup (v0.21.0)

Before a real-device test, verify the simulator and fake-vendor lifecycle suite. On hardware, verify Stop and both valve-open requests independently, then close the controlling UI while an idle tab remains and confirm physical output stops. Repeat after refreshing and after closing the final UI. Reconnect and explicitly restart; output must not resume by itself. Test minimized/background playback separately from closure. Record the observed physical state independently of command acknowledgments. Never assume a killed backend, sleeping PC or unavailable network can deliver cleanup. Use only one controlling server per device. See SHUTDOWN.md for timeouts and limitations.


## Dedicated funscript conversion (v0.22.0)

Verify source and converted-output views with the simulator before live output. Conversion interprets positions as motor intensity/rhythm; it does not measure piston position. Inspect strength/cap, chosen range, optional valve rules and reported output spacing. The cap applies to conversion; Level offset and manual overrides can alter eventual speed. Check local video section origin/offset, Stop, pause/buffer/seek, looping and Quick set before any physical alignment assessment. Test output requests and observed stroke/valve behavior separately; native Windows and physical synchronization remain unverified. See FUNSCRIPT_IMPORT.md for limits and storage behavior.
