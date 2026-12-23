// Runs in serve-sim before its own code: it ends with the server that started it, also when that was killed. Else it
// would go on, and a recording with it.
process.stdin.on("end", () => process.kill(process.pid, "SIGTERM")).resume();
