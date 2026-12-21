# Funscript import

Open **Scripts → Funscript import → Load funscript…**. The Library's Import button also recognizes raw `.funscript` and position-based JSON files. Media sync's **Open Funscript importer** button opens the dedicated workspace and file picker. Experimental Rhythm lab keeps its separate test importer.

1. Load a source. Auto selects **Adaptive** speed mapping and **Movement** interpretation so the motor speeds up and slows down with source movement speed.
2. Adjust strength, maximum speed and smoothing. Optional valve generation has independent +/− rules and delays. Review the aligned source/output heatmaps and converted curve. Source heatmap can show movement intensity or cycle rhythm.
3. Keep the whole source or choose a range. Drag on a heatmap and choose **Use selected range** to convert/test that section. Add non-overlapping passage overrides for local interpretation changes, with adjustable motor fades. Unchanged passage fields inherit global settings; Inherit whole-script settings clears their overrides. Undo/Redo applies to tuning, ranges, passages, Auto and Reset & Auto.
4. **Save new script & open** stores an editable copy in the ordinary Scripts library. **Export converted script** downloads a self-contained VacuMate JSON file. The editor's Reopen import settings button restores its source and recipe; reconversion makes a new copy. Save any hand-edited script you want to keep before replacing an editor draft.

Normal Auto preserves maximum speed, valve settings, video reference/offset and passage overrides. Reset & Auto restores tuning defaults and clears passages while retaining source, selection and video; it is undoable. Auto is a heuristic starting point, not measured physical synchronization. Maximum speed caps conversion; playback Level offset and manual overrides can change the eventual target. Rhythm uses inferred cycle activity; Movement uses distance per second; Blend combines them. Source holds stay stopped. Motor curves use bounded Bézier handles; flat stretches are compressed without changing the curve.

## Following Handy movement speed

A Handy funscript describes positions. VacuMate derives movement speed from the absolute distance between positions divided by elapsed time. Faster strokes or larger strokes at the same rhythm request more motor speed; direction alone does not change it. This follows changes in activity, not the Handy’s physical position.

**Adaptive** mapping measures the moving portions of the selected source range at uniform time intervals. It uses their 95th-percentile movement speed as the reference for your chosen maximum. Slower movement receives a proportional lower target; the fastest movement is capped. A few unusually fast strokes therefore do not suppress the rest of the curve. For example, movement rates of 100, 200 and 400 position units per second convert to approximately 15%, 30% and 60% with a 60% maximum and 100% strength. Smoothing and transition boundaries can change nearby values. A source with genuinely constant movement speed can still produce constant motor speed.

The **Speed variation** slider sits between the heatmaps and converted graph. It updates the graph and output heatmap automatically after a short preview delay, without pressing Update preview. **100%** keeps the proportional response; higher values lower slower sections more relative to the fastest sections; **0%** gives a steady moving speed at the chosen maximum (before Strength). Source stops stay stopped at every setting. This changes speed contrast, while Strength scales the overall output. The setting is saved in each recipe, survives normal Auto and Undo/Redo, and returns to 100% with Reset & Auto. Legacy mapping disables this slider until Adaptive is selected.

Rhythm and Blend remain available. Rhythm follows inferred cycle frequency and can stay constant when only stroke length changes. Strength above 100% can flatten peaks at the maximum; the preview reports an approximate percentage of sampled time at the chosen maximum. Reduce Strength if too much of the curve is capped. Maximum scales adaptive output rather than merely clipping a fixed scale. This is a relative mapping within each selected range, not a physical speed calibration across files.

Old saved recipes use **Legacy** mapping to retain their earlier conversion. Reopen import settings and press **Auto**, or choose **Adaptive** and **Movement**, to upgrade explicitly. Review and save the result as a new copy. Existing saved curves and manual edits remain intact. Auto still preserves maximum speed, valve choices, video timing and passage overrides. All source timestamps stay fixed; output detail and device delivery remain limited by command pacing.

## Valve generation presets

Enable **Generate valve changes**, then choose a **Valve preset**. Selecting a source-driven preset enables generation automatically. The two preview lanes below the speed graph show open states brightly and closed states darkly; changing a preset, spacing or delay automatically updates the preview. Motor conversion is independent of the valve choice.

- **Random state mix:** choose states randomly at eligible source turns, using the four weights as relative chances. A seed keeps the result reproducible; New variation chooses another seed.
- **Weighted state mix:** distribute source-turn sections across both closed, + only, − only and both open. Adjust all four weights; zero excludes a choice.
- **Alternate with source turns:** alternate the open valve at eligible source turning points.
- **Pulse together with source turns:** alternate both valves between open and closed at eligible source turning points.
- **Follow stroke direction:** open + for rising source positions and − for falling source positions, sampled at the valve interval.
- **Open during pauses:** close both during movement; open both during source pauses.
- **Open during slower movement:** open both when movement speed is at or below half the selected range's reference; close both during faster movement.
- **Custom rules:** retain independent per-valve direction/position/open/closed rules.

The Weighted and Random state mixes retain their selected state through pauses. The other source-driven presets open both valves during source pauses. Per-valve delays remain available and shift the generated requests, including pause openings. Presets, delays and spacing save with the recipe and survive normal Auto. Passage overrides can choose different presets or disable generation locally. Turning generation off leaves both valve tracks open.

**Random state mix** uses the same four adjustable weights as probabilities rather than balancing their counts. Zero still excludes a state, including during pauses. Random choices can repeat; short scripts may differ noticeably from the requested proportions. The reported generated time shares show the actual result. Change **Random seed**, or press **New variation**, to regenerate the valve lanes automatically without changing the source or motor curve. The seed saves with the recipe and survives normal Auto; Undo/Redo restores earlier variations. Pauses retain the current choice, both valve delays remain zero, and changes use the same source-turn spacing limits as the other turn presets.

**Weighted state mix** starts with weights 20 / 35 / 35 / 10 for both closed / + only / − only / both open. These are relative weights, so they do not have to total 100. At least one must be positive. A balanced allocation spreads the enabled choices through eligible source-turn sections rather than allowing unrestricted random streaks. The same source and settings reproduce the same result. A single positive weight deliberately produces that one state throughout.

Weights govern shares of generated sections, whose lengths can differ; the preview reports actual generated time shares for all four states. This is a requested-state distribution, not a physical pressure measurement. Zero-weight choices are excluded from the generated combined states, including during pauses. Weighted mode sets and locks both per-valve delays at zero to keep paired state changes aligned. Individual commands are still sent separately, so physical transitions can differ. Other presets retain independent delays. Weights can be overridden per passage and survive normal Auto, Undo/Redo and save/reopen.

Turn presets admit the first actual source turn after the minimum spacing rather than sampling turn parity on a fixed grid. The minimum considers your Valve action spacing, four app command intervals and the editable-event budget. Fast source turns are grouped; not every stroke produces a valve command. Pause and passage boundaries retain their timestamps and may create closer requests, especially with per-valve delays. Direction and speed presets use the disclosed sampling grid. Command queuing, network delay and physical valve behavior can prevent exact alignment; the preview represents requested states, not measured valve position or pressure.

Old recipes reopen with Custom rules, so existing converted tracks are unchanged. Reconvert and save a new copy to try a preset.

## Local video

Choose an optional local reference video and enable Link device playback to video. Native video controls provide visual preview without starting the device. **Play with video** or the regular Scripts Play button explicitly starts linked output when a device/simulator is connected. Quick set pauses both clocks while holding its selected speed; release resumes if the video is ready. Pause, buffering, seek and media failure stop motor output, and seeking requires manual restart. Looping uses the selected source range with its offset.

A positive video offset makes script events happen earlier in the video. Section imports retain their original source start; the saved recipe maps that start and offset into video time. A range extending past the video is rejected so it can be adjusted. Events shifted before video time zero cannot be previewed there. Re-convert or unlink video after changing script duration.

Saved scripts retain the video filename and timing reference. The video itself stays local: no upload, embedded media, object URL or video bytes enter library/script exports. Reselect the file after reopening the app. Expanded reference-video controls in Scripts can be collapsed to regain editor space. Curve edits remain available in the normal editor; import/video configuration changes require stopped device playback.

## Size, detail and storage

The importer accepts up to 100,000 strictly increasing integer timestamps with positions from 0 to 100, within a 20 MB source file. Original timestamps and positions are retained compactly in each saved recipe. Output is derived at a disclosed interval suited to the current command pacing and editable track limits; it does not reproduce every source action as a motor key. Valve rules use a disclosed base sampling grid, with exact passage boundaries retained. Rapid transitions can still be delayed by device command pacing; preview timestamps do not prove physical alignment. The pacing used for conversion is recorded; reopening and reconverting uses current app pacing in a new copy. Dense short stop boundaries may require selecting a shorter range; they are rejected explicitly rather than silently removed.

At a distant zoom, the normal editor shows a readable subset of key markers. Zooming reveals the remaining keys, and the Keyframe number field selects any key directly. This affects display only: all stored output keys and original source actions remain intact.

Browser storage has a quota. If a large library cannot be saved, existing scripts/settings remain unchanged; export the converted script or remove older copies. Exported recipes include their complete source, so repeated long copies need more storage. VacuMate library import accepts files up to 50 MB. Other workspaces retain their existing point/metadata limits; this importer does not raise the Experimental test parser's limits.

## Verification

The two-hour, 100,000-action variable-movement fixture retained every source action and produced 6,800 editable output keys at approximately 1,059 ms conversion bins. Browser checks cover loading/tuning, save/reopen, real JSON export, hand edits surviving reconversion, local video offsets and section timing, Quick set, safe stop/restart and mobile layout. Reported timings are development-machine measurements, not guarantees on other computers. Physical alignment, native Windows behavior and all video codecs remain unverified.
