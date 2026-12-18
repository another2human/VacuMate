# Closing VacuMate

Both the standalone Go launcher and the Node development server follow the same rules. Open a VacuMate UI within 60 seconds of startup or the server exits. The startup message shows the address and deadline.

Closing the last tab/window starts an approximately five-second reconnect grace. The backend immediately revokes the controlling UI and begins cleanup: finish or time out the admitted request, stop the motor, open the plus valve and open the minus valve. Cleanup attempts all three commands even if one fails. Then the server exits and releases its port. Each vendor request has an eight-second timeout; with one admitted request and three cleanup calls, cleanup can take about 32 seconds. The five-second grace and cleanup run concurrently.

A refresh within the grace keeps the server running, but does not cancel cleanup. Reconnect your device and press Play yourself. If the server has already exited, relaunch it. Closing the controlling tab stops output even if an idle UI remains open; that remaining UI must connect and explicitly restart. Closing an idle tab does not stop another UI's playback. Background tabs and minimized windows remain attached; they keep the server running.

Existing unsaved-change prompts still apply. Canceling a close keeps that UI open. Browser-local libraries, settings and connection history stay at their existing origin/profile. The launcher never quits unrelated browser or terminal processes. Ctrl+C or normal termination signals perform the same cleanup before server exit; forcing termination cannot do so.

## Device command ownership

All live device operations use an authenticated local WebSocket session. Transport ping/pong detects a broken connection without relying on background JavaScript timers. Normal tab closure is detected by the closed transport; a silent transport failure may take up to about 20 seconds to detect before cleanup begins. The browser continues to schedule playback; this is not a new background playback engine.

The local gateway has fixed commands, same-origin and exact-host checks, validated vendor cluster destinations, bounded message sizes and queues, and no arbitrary URL proxy. Backend connection credentials stay in RAM and are removed after cleanup. They are never put in URLs or cleanup logs. The separate optional browser history still remembers successful connection codes according to its existing setting.

Only one UI can own a device within a server. Pending commands from a disconnected owner are rejected. A new UI cannot claim that device until cleanup finishes. A missing or incompatible local gateway blocks live writes and asks for the latest launcher; there is no browser-direct fallback.

Use only one server instance per physical device. Multiple tabs on that instance are supported. Independent development and standalone servers on different ports cannot arbitrate each other's output. Cross-process ownership is outside this version.

## Limits and testing

Shutdown is a best-effort cleanup, not a hardware emergency stop. A disconnected device, sleeping computer, killed backend, or delayed remote command can prevent confirmed motor stop or valve release. The cleanup log records each request's success/failure without connection codes. Request success does not measure vacuum or prove physical state.

Automated tests use fake vendor endpoints and disposable Node/Go processes. They exercise startup expiry, UI ownership, multiple tabs, refresh, pending writes, cleanup failure, process exit and port reuse. Real hardware and native Windows behavior need separate verification. Windows is cross-built. No device requests are made by the simulator.
