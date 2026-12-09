/**
 * @file Frees the local dev ports used by `npm start`.
 * AEM listens on port 3000. The Magento proxy listens on 127.0.0.1:3001.
 *
 * Usage: node scripts/kill-dev-ports.mjs [port ...]
 */

/** Node built-ins */
import { execFile } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

/** Internal modules */
import { LOCAL_DEV } from './constants.js';

const execFileAsync = promisify(execFile);

/**
 * Remote addresses `netstat` prints for a socket that is still listening.
 * Matched instead of the word "LISTENING", which is translated on non-English Windows.
 * @type {Readonly<Set<string>>}
 */
const LISTENING_REMOTES = new Set(['0.0.0.0:0', '[::]:0', '*:0', '*:*']);

/**
 * Signal sent to a process holding a dev port.
 * @type {NodeJS.Signals}
 */
const KILL_SIGNAL = 'SIGKILL';

/**
 * Ports occupied by `npm start`: AEM, then the GraphQL / media proxy.
 * @type {readonly number[]}
 */
const DEFAULT_PORTS = Object.freeze([
  Number(new URL(LOCAL_DEV.DEFAULT_ORIGIN).port),
  LOCAL_DEV.PROXY_PORT,
]);

/**
 * Reads port numbers from CLI args, or returns the default dev ports.
 * @param {readonly string[]} args CLI arguments after the script path.
 * @returns {number[]} Ports to free.
 */
export function resolvePorts(args) {
  if (args.length === 0) return [...DEFAULT_PORTS];
  return args.map((arg) => {
    const port = Number(arg);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error(`Invalid port: ${arg}`);
    }
    return port;
  });
}

/**
 * Parses Windows `netstat -ano -p tcp` output for PIDs listening on `port`.
 * @param {string} output Raw netstat stdout.
 * @param {number} port TCP port to match.
 * @returns {number[]} Listening process ids.
 */
export function parseWindowsListeningPids(output, port) {
  const suffix = `:${port}`;
  const pids = new Set();
  output.split(/\r?\n/).forEach((line) => {
    const parts = line.trim().split(/\s+/);
    if (parts.length < 5) return;
    const localAddress = parts[1];
    const remoteAddress = parts[2];
    const pid = Number(parts[parts.length - 1]);
    if (!localAddress?.endsWith(suffix) || !LISTENING_REMOTES.has(remoteAddress)) return;
    if (Number.isInteger(pid) && pid > 0) pids.add(pid);
  });
  return [...pids];
}

/**
 * Parses a whitespace-separated PID list (`lsof -t`).
 * @param {string} output Command stdout.
 * @returns {number[]} Process ids.
 */
export function parsePidList(output) {
  return [...new Set(
    output.split(/\s+/).map(Number).filter((pid) => Number.isInteger(pid) && pid > 0),
  )];
}

/**
 * Parses `ss -lptn` output for `pid=` fields.
 * @param {string} output Command stdout.
 * @returns {number[]} Process ids.
 */
export function parseSsPids(output) {
  return [...new Set(
    [...output.matchAll(/pid=(\d+)/g)].map((match) => Number(match[1])),
  )];
}

/**
 * Text of a failed child process, preferring stderr.
 * @param {Error & { stderr?: Buffer | string }} error Exec error.
 * @returns {string} Error text.
 */
function commandErrorText(error) {
  const stderr = error.stderr ? error.stderr.toString().trim() : '';
  return stderr || error.message;
}

/**
 * Returns true when the process was already gone.
 * @param {string} message Kill command output.
 * @returns {boolean} Whether the PID no longer exists.
 */
function isAlreadyGone(message) {
  return /not found|no such process/i.test(message);
}

/**
 * Absolute path under `%SystemRoot%\System32`.
 * Git Bash rewrites `PATH`, so a bare `netstat` / `taskkill` name does not resolve.
 * @param {...string} parts Path segments after `System32`.
 * @returns {string} Executable path.
 */
function system32(...parts) {
  const root = process.env.SystemRoot || 'C:\\Windows';
  return path.join(root, 'System32', ...parts);
}

/**
 * WSL commands used when mirrored networking hides a listener from Windows `netstat`.
 * @type {Readonly<{
 *   EXE: string,
 *   HOST_PROCESS: string,
 *   EXEC_FLAG: string,
 *   SHELL: string,
 *   SHELL_FLAG: string,
 *   KILL: string,
 *   KILL_FLAG: string,
 * }>}
 */
const WSL = Object.freeze({
  EXE: 'wsl.exe',
  HOST_PROCESS: 'wslhost.exe',
  EXEC_FLAG: '-e',
  SHELL: 'sh',
  SHELL_FLAG: '-c',
  KILL: 'kill',
  KILL_FLAG: '-9',
});

/**
 * Where a listening process was found.
 * @type {Readonly<{WINDOWS: string, WSL: string}>}
 */
const PORT_OWNER = Object.freeze({
  WINDOWS: 'windows',
  WSL: 'wsl',
});

/**
 * Returns process ids listening on `port` according to the host OS.
 * @param {number} port TCP port.
 * @returns {Promise<number[]>} Listening process ids.
 */
async function findListeningPids(port) {
  if (process.platform === 'win32') {
    const { stdout } = await execFileAsync(
      system32('netstat.exe'),
      ['-ano', '-p', 'tcp'],
      { windowsHide: true },
    );
    return parseWindowsListeningPids(stdout, port);
  }

  try {
    const { stdout } = await execFileAsync('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-t']);
    return parsePidList(stdout);
  } catch (error) {
    if (error.code === 1) return [];
    if (error.code !== 'ENOENT') throw error;
  }

  const { stdout } = await execFileAsync('ss', ['-lptn', `sport = :${port}`]);
  return parseSsPids(stdout);
}

/**
 * Stops a process that is holding a dev port.
 * @param {number} pid Process id.
 * @returns {Promise<void>}
 */
async function killListeningPid(pid) {
  if (process.platform === 'win32') {
    await execFileAsync(system32('taskkill.exe'), ['/PID', String(pid), '/F'], { windowsHide: true });
    return;
  }
  process.kill(pid, KILL_SIGNAL);
}

/**
 * True when at least one WSL distro is already running.
 * An idle `wsl.exe` call would boot a distro, so this check comes first.
 * @returns {Promise<boolean>} Whether a distro is running.
 */
async function isWslRunning() {
  if (process.platform !== 'win32') return false;
  try {
    const { stdout } = await execFileAsync(
      system32('tasklist.exe'),
      ['/FI', `IMAGENAME eq ${WSL.HOST_PROCESS}`, '/NH'],
      { windowsHide: true },
    );
    return stdout.toLowerCase().includes(WSL.HOST_PROCESS);
  } catch {
    return false;
  }
}

/**
 * Returns WSL process ids listening on `port`.
 * Mirrored networking makes those binds fail on Windows while `netstat` stays empty.
 * @param {number} port TCP port.
 * @returns {Promise<number[]>} Listening process ids inside the default WSL distro.
 */
async function findWslListeningPids(port) {
  if (!(await isWslRunning())) return [];
  try {
    const { stdout } = await execFileAsync(system32(WSL.EXE), [
      WSL.EXEC_FLAG,
      WSL.SHELL,
      WSL.SHELL_FLAG,
      `ss -ltnp | grep -E ':${port}([^0-9]|$)' || true`,
    ], { windowsHide: true });
    return parseSsPids(stdout);
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    console.error(`Could not inspect WSL for port ${port}: ${commandErrorText(error)}`);
    return [];
  }
}

/**
 * Stops a WSL process listening on a dev port.
 * @param {number} pid Process id inside the default WSL distro.
 * @returns {Promise<void>}
 */
async function killWslPid(pid) {
  await execFileAsync(system32(WSL.EXE), [
    WSL.EXEC_FLAG,
    WSL.KILL,
    WSL.KILL_FLAG,
    String(pid),
  ], { windowsHide: true });
}

/**
 * Stops whatever is listening on the given ports.
 * @param {readonly number[]} [ports=DEFAULT_PORTS] Ports to free.
 * @returns {Promise<number>} Number of ports that could not be freed.
 */
export async function freeDevPorts(ports = DEFAULT_PORTS) {
  const stopped = new Set();
  let failures = 0;

  await ports.reduce(async (previous, port) => {
    await previous;
    const holders = [
      ...(await findListeningPids(port))
        .filter((pid) => pid !== process.pid)
        .map((pid) => ({ pid, owner: PORT_OWNER.WINDOWS, kill: killListeningPid })),
      ...(await findWslListeningPids(port))
        .map((pid) => ({ pid, owner: PORT_OWNER.WSL, kill: killWslPid })),
    ];
    if (holders.length === 0) {
      console.info(`Port ${port} is already free`);
      return;
    }

    await holders.reduce(async (previousHolder, holder) => {
      await previousHolder;
      const key = `${holder.owner}:${holder.pid}`;
      if (stopped.has(key)) return;
      try {
        await holder.kill(holder.pid);
        stopped.add(key);
        console.info(`Freed port ${port} (${holder.owner} pid ${holder.pid})`);
      } catch (error) {
        const message = commandErrorText(error);
        if (isAlreadyGone(message)) {
          console.info(`Port ${port} is already free`);
          return;
        }
        failures += 1;
        console.error(`Could not stop ${holder.owner} pid ${holder.pid} on port ${port}: ${message}`);
      }
    }, Promise.resolve());
  }, Promise.resolve());

  return failures;
}

/**
 * True when this file is the process entry point, so importing it does not kill ports.
 * @returns {boolean} Whether the CLI should run.
 */
function isDirectRun() {
  const entry = process.argv[1] ? path.basename(process.argv[1]) : '';
  return entry === path.basename(fileURLToPath(import.meta.url));
}

if (isDirectRun()) {
  try {
    const failures = await freeDevPorts(resolvePorts(process.argv.slice(2)));
    if (failures > 0) process.exitCode = 1;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
