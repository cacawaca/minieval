/** Running a shell command with a time limit, and stopping everything it started. */
import { spawn, spawnSync } from 'node:child_process';

const WINDOWS = process.platform === 'win32';
const MAX_OUTPUT = 10 * 1024 * 1024;
const PIPE_GRACE = 2000;

const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
let consoleDecoder;

/** Text of an error message. cmd.exe writes its own messages in the code page of the console, not in UTF-8. */
function decodeMessage(bytes) {
  try { return utf8.decode(bytes); } catch { /* not UTF-8 */ }
  if (WINDOWS && !consoleDecoder) {
    const page = /\d+/.exec(spawnSync('chcp.com', { windowsHide: true, encoding: 'latin1' }).stdout ?? '')?.[0];
    try { consoleDecoder = new TextDecoder(page === '866' ? 'ibm866' : `windows-${page}`); } catch { /* a code page Node cannot decode */ }
  }
  return (consoleDecoder ?? new TextDecoder()).decode(bytes);
}

/** Commands that are running now; stopped by stopAll() when minieval itself is interrupted. */
const running = new Set();
export function stopAll() {
  for (const child of running) killTree(child);
  running.clear();
}

/** Kills the shell and its children. Synchronous, so it also works while Node is exiting. */
function killTree(child) {
  if (!child.pid) return;
  if (WINDOWS) {
    if (child.exitCode === null && child.signalCode === null) spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    return;
  }
  try { process.kill(-child.pid, 'SIGKILL'); } catch { /* the group is already gone */ }
}

/**
 * Runs `command` in the system shell with `input` on stdin.
 * Input and output are UTF-8. Resolves to { code, stdout, stderr, ms, timedOut, tooLong, notUtf8, leftBehind }; never rejects.
 */
export function runShell(command, { input = '', timeout = 60_000, env = {}, cwd } = {}) {
  return new Promise((resolve) => {
    const began = performance.now();
    // PYTHONIOENCODING: on Windows, Python would otherwise read and write pipes in a legacy code page.
    // detached on POSIX: an own process group, so that the whole group can be killed.
    const child = spawn(command, { shell: true, cwd, env: { PYTHONIOENCODING: 'utf-8', ...process.env, ...env }, detached: !WINDOWS, windowsHide: true });
    running.add(child);
    const result = { code: null, stdout: '', stderr: '', ms: 0, timedOut: false, tooLong: false, notUtf8: false, leftBehind: false };
    const chunks = { stdout: [], stderr: [] };
    let size = 0;
    let grace = null;

    const finish = () => {
      clearTimeout(timer);
      clearTimeout(grace);
      running.delete(child);
      child.stdout.destroy();
      child.stderr.destroy();
      const stdout = Buffer.concat(chunks.stdout);
      try { result.stdout = utf8.decode(stdout); } catch { result.notUtf8 = true; result.stdout = stdout.toString('utf8'); }
      result.stdout = result.stdout.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
      result.stderr = decodeMessage(Buffer.concat(chunks.stderr)).replace(/\r\n/g, '\n');
      result.ms = Math.round(performance.now() - began);
      resolve(result);
    };
    const timer = setTimeout(() => { result.timedOut = true; killTree(child); }, timeout);

    for (const name of ['stdout', 'stderr']) {
      child[name].on('data', (chunk) => {
        size += chunk.length;
        if (size <= MAX_OUTPUT) chunks[name].push(chunk);
        else if (!result.tooLong) { result.tooLong = true; killTree(child); }
      });
    }
    child.on('error', (e) => { chunks.stderr.push(Buffer.from(e.message)); if (child.pid === undefined) finish(); });
    child.on('exit', (code) => {
      result.code = code;
      clearTimeout(timer);
      // Normally `close` follows at once. When it does not, a background child still holds the output.
      // POSIX: it is in our process group and can be killed. Windows: once its parents have exited, nothing
      // links it to us, and guessing could kill a stranger, so it is only reported.
      grace = setTimeout(() => {
        if (WINDOWS) { result.leftBehind = true; finish(); } else killTree(child);
      }, PIPE_GRACE);
    });
    child.on('close', finish);
    child.stdin.on('error', () => {}); // the command may exit without reading its input
    child.stdin.end(input);
  });
}
