// A worker reduces main-thread contention. It does not guarantee background timing.
setInterval(() => postMessage('tick'), 50);
