# Funscript import

Open **Scripts → Funscript import → Load funscript…**. The Library's Import button also recognizes raw `.funscript` and position-based JSON files. Media sync's **Open Funscript importer** button opens the dedicated workspace and file picker. Experimental Rhythm lab keeps its separate test importer.

1. Load a source. Auto recommends Rhythm, Movement or Blend and explains the starting choice.
2. Adjust strength, maximum speed and smoothing. Optional valve generation has independent +/− rules and delays. Review the aligned source/output heatmaps and converted curve. Source heatmap can show movement intensity or cycle rhythm.
3. Keep the whole source or choose a range. Drag on a heatmap and choose **Use selected range** to convert/test that section. Add non-overlapping passage overrides for local interpretation changes, with adjustable motor fades. Unchanged passage fields inherit global settings; Inherit whole-script settings clears their overrides. Undo/Redo applies to tuning, ranges, passages, Auto and Reset & Auto.
4. **Save new script & open** stores an editable copy in the ordinary Scripts library. **Export converted script** downloads a self-contained VacuMate JSON file. The editor's Reopen import settings button restores its source and recipe; reconversion makes a new copy. Save any hand-edited script you want to keep before replacing an editor draft.

Normal Auto preserves maximum speed, valve settings, video reference/offset and passage overrides. Reset & Auto restores tuning defaults and clears passages while retaining source, selection and video; it is undoable. Auto is a heuristic starting point, not measured physical synchronization. Maximum speed caps conversion; playback Level offset and manual overrides can change the eventual target. Rhythm uses inferred cycle activity; Movement uses distance per second; Blend combines them. Source holds stay stopped. Motor curves use bounded Bézier handles; flat stretches are compressed without changing the curve.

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
