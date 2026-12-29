// Finds, starts and stops one Chrome for the page check, with DevTools over a pipe.
import { spawn } from "node:child_process";
import { closeSync, existsSync, fstatSync, lstatSync, openSync, readdirSync, readSync, realpathSync, rmSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import timers from "node:timers/promises";
import { CdpPipe } from "./cdp_pipe.mjs";
import { Report } from "./report.mjs";

/**
 * Starts one Chrome with its sandbox on, a new temporary profile and a trimmed environment,
 * and stops it again, deleting the profile.
 *
 * Chrome talks to the check only over its DevTools pipe, so no other program can connect.
 * Its environment holds only the variables it needs to start, so no key variable reaches it.
 * Every request goes to the guard proxy, loopback included, and WebRTC stays off the local
 * network. The user agent is Chrome's own without the word Headless; nothing hides that the
 * browser is automated.
 *
 * Running Chromes are kept in LIVE. installCleanup() kills them and deletes their profiles
 * when the process exits or gets a signal, since Chrome leaves its profile behind when its
 * owner dies.
 */
export class ChromeSession {
  /**
   * Where Chrome or Chromium is usually installed, by platform, tried in order. Windows paths
   * name environment variables as %NAME%. findChrome() skips a path that turns out to be
   * snap's Chromium, or a script that starts it (Ubuntu's /usr/bin/chromium-browser): snap's
   * Chromium sees a private /tmp, so its profile would not be where the check deletes it.
   */
  static KNOWN = {
    darwin: [
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
      "/Applications/Chromium.app/Contents/MacOS/Chromium",
    ],
    linux: [
      "/usr/bin/google-chrome",
      "/usr/bin/google-chrome-stable",
      "/usr/bin/chromium",
      "/usr/bin/chromium-browser",
      "/opt/google/chrome/chrome",
    ],
    win32: [
      "%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe",
      "%ProgramFiles(x86)%\\Google\\Chrome\\Application\\chrome.exe",
      "%LOCALAPPDATA%\\Google\\Chrome\\Application\\chrome.exe",
      "%LOCALAPPDATA%\\Chromium\\Application\\chrome.exe",
    ],
  };

  /**
   * A %NAME% reference in a Windows path of KNOWN.
   */
  static ENV_REFERENCE = /%([^%]+)%/g;

  /**
   * Where snap installs its programs. A Chrome under it, or a script naming it, is snap's.
   */
  static SNAP_FOLDER = "/snap/";

  /**
   * How much of a found file is read to tell a script that starts snap's Chromium.
   */
  static SCRIPT_HEAD_BYTES = 4096;

  /**
   * The note findChrome() gives when the only Chrome found is snap's Chromium, or when
   * --chrome or CHROME names it.
   */
  static SNAP_NOTE = "Snap's Chromium isn't supported; install Google Chrome's .deb or Chrome for Testing, or give one with --chrome.";

  /**
   * How long Chrome may take to answer its first command, in milliseconds.
   */
  static START_TIMEOUT_MS = 20000;

  /**
   * How long stop() waits after SIGTERM, and again after SIGKILL, in milliseconds.
   */
  static STOP_GRACE_MS = 5000;

  /**
   * How long Browser.close may take, answer and exit together, in milliseconds.
   */
  static CLOSE_LIMIT_MS = 2000;

  /**
   * How long a failed start waits for Chrome's exit after its pipe closed, in milliseconds,
   * to say how it ended.
   */
  static EXIT_SETTLE_MS = 1000;

  /**
   * The oldest Chrome major version the page check runs on.
   */
  static MIN_MAJOR = 120;

  /**
   * The environment variables Chrome may get, when they are set. CHROME_DEVEL_SANDBOX holds
   * the path of Chrome's setuid sandbox helper, not a secret: on newer Ubuntu, Chrome for
   * Testing has no usable sandbox without it or an AppArmor profile. The display variables
   * are added only for a visible browser on Linux.
   */
  static ENV_NAMES = {
    posix: [
      "PATH",
      "HOME",
      "TMPDIR",
      "XDG_RUNTIME_DIR",
      "CHROME_DEVEL_SANDBOX",
    ],
    win32: [
      "PATH",
      "SystemRoot",
      "SystemDrive",
      "windir",
      "TEMP",
      "TMP",
      "USERPROFILE",
      "LOCALAPPDATA",
      "APPDATA",
      "ProgramData",
      "ProgramFiles",
      "ProgramFiles(x86)",
      "ProgramW6432",
      "NUMBER_OF_PROCESSORS",
      "PROCESSOR_ARCHITECTURE",
    ],
    linuxShowBrowser: [
      "DISPLAY",
      "WAYLAND_DISPLAY",
      "XAUTHORITY",
    ],
  };

  /**
   * Fixed variables every Chrome gets, so pages see the same language on every machine.
   */
  static FIXED_ENV = { LANG: "en_US.UTF-8" };

  /**
   * Fixed variables Chrome gets on macOS and Linux, so pages see the same time zone.
   */
  static POSIX_ENV = { TZ: "UTC" };

  /**
   * What Chrome's log says when it cannot start its sandbox.
   */
  static NO_SANDBOX = "No usable sandbox";

  /**
   * The advice given in place of a bare error when Chrome could not start its sandbox.
   */
  static SANDBOX_ADVICE = "Chrome could not start its sandbox, and the check never turns it off. On Linux, use Google Chrome from its .deb, add an AppArmor profile for this Chrome's path, or point CHROME_DEVEL_SANDBOX at a root-owned chrome_sandbox with mode 4755.";

  /**
   * The flags between the profile and the proxy, in order.
   */
  static COMMON_FLAGS = [
    "--no-first-run",
    "--no-default-browser-check",
    // No keychain prompt on macOS.
    "--use-mock-keychain",
    // No keyring on Linux.
    "--password-store=basic",
    "--disable-background-networking",
    "--disable-component-update",
    "--disable-sync",
    "--disable-default-apps",
    "--disable-extensions",
    "--no-pings",
    "--metrics-recording-only",
    "--disable-features=Translate,OptimizationHints,MediaRouter,AutofillServerCommunication",
    "--disable-gpu",
    "--deny-permission-prompts",
    "--mute-audio",
    "--lang=en-US",
    "--window-size=1280,900",
  ];

  /**
   * Flags the check never passes, since each would weaken a gate: the sandbox, CORS, the pipe
   * as the only way in, certificate checks, or the proxy's address checks.
   */
  static FORBIDDEN_FLAGS = [
    "--no-sandbox",
    "--disable-web-security",
    "--remote-debugging-port",
    "--ignore-certificate-errors",
    "--host-resolver-rules",
  ];

  /**
   * The start of every profile folder's name, under os.tmpdir(), never in the repository.
   */
  static PROFILE_PREFIX = "stage1-chrome-";

  /**
   * A profile folder older than this, in milliseconds (a day), was left by a killed run.
   */
  static STALE_PROFILE_MS = 86400000;

  /**
   * The name of Chrome's log file, inside its profile folder.
   */
  static LOG_FILE = "chrome.log";

  /**
   * How much of the end of Chrome's log a failed start keeps, in bytes.
   */
  static LOG_TAIL_BYTES = 2048;

  /**
   * The most characters of Chrome's last log line put in a start error's message.
   */
  static MAX_LOG_LINE = 300;

  /**
   * How many times a profile is deleted before giving up. Chrome's helper processes may
   * still be writing to it at the first try.
   */
  static DELETE_TRIES = 3;

  /**
   * The pause between two tries to delete a profile, in milliseconds.
   */
  static DELETE_PAUSE_MS = 200;

  /**
   * On Windows, how many times a profile is deleted before giving up: Chrome's helper
   * processes can hold their files a few seconds after it exits, and a busy file fails the
   * delete there. With the pause below, a file that stays busy costs about 3 seconds.
   */
  static WINDOWS_DELETE_TRIES = 10;

  /**
   * On Windows, the pause between two tries to delete a profile, in milliseconds.
   */
  static WINDOWS_DELETE_PAUSE_MS = 300;

  /**
   * The proxy port of browserInfo()'s throwaway Chrome. Nothing listens there, so that Chrome
   * reaches nothing.
   */
  static PROBE_PROXY_PORT = 9;

  /**
   * The signals installCleanup() handles; on Windows SIGBREAK (Ctrl+Break) too.
   */
  static SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"];

  /**
   * Binary path -> promise of { product, userAgent, major }, from browserInfo().
   */
  static INFO = new Map();

  /**
   * The sessions whose Chrome is running or starting, for the cleanup on exit and signals.
   */
  static LIVE = new Set();

  /**
   * Process -> { onSignal }, for each process installCleanup() has hooked.
   */
  static CLEANUP = new Map();

  /**
   * Keep the settings. start() launches Chrome.
   *
   * :param binary: The Chrome executable.
   * :param options: proxyPort (the guard proxy's port), showBrowser (true for a visible
   *   window, one site only) and spawn (child_process.spawn, or a stand-in in tests); for
   *   tests only, platform (process.platform), rm and rmSync (fs's, for deleting the
   *   profile) and warn (prints a line, to standard error by default).
   */
  constructor(binary, options = {}) {
    this.binary = binary;
    this.proxyPort = options.proxyPort;
    this.showBrowser = options.showBrowser === true;
    this.spawnImpl = options.spawn || spawn;
    this.platform = options.platform || process.platform;
    this.rmImpl = options.rm || rm;
    this.rmSyncImpl = options.rmSync || rmSync;
    this.warn = options.warn || ChromeSession.printWarning;
    // True once a profile left behind was reported, so it is said once.
    this.warned = false;
    this.child = null;
    this.pipe = null;
    this.profile = null;
    this.logPath = null;
    // The masked end of Chrome's log, set after a failed start or an unexpected exit.
    this.logTail = "";
    // Browser.getVersion's answer, once Chrome has started.
    this.version = null;
    this.running = false;
    this.stopping = false;
    this.hasExited = false;
    this.exitCode = null;
    this.exitSignal = null;
    this.spawnError = null;
    this.exitHandlers = [];
    // Functions to call once Chrome is gone, from waitExit().
    this.exitWaiters = [];
    this.stopped = null;
  }

  /**
   * Find the Chrome executable, as findChrome() does.
   *
   * :param explicit: The --chrome value, or null.
   * :param env: The environment, for CHROME and the Windows paths.
   * :param platform: The platform, such as "darwin".
   * :param exists: A function that says whether a path exists.
   * :param realpath: A function that gives a path with its links resolved.
   * :param reader: A function (file, bytes) that gives the start of a file as text.
   * :return: The path findChrome() gives, or null.
   */
  static locate(explicit, env = process.env, platform = process.platform, exists = existsSync, realpath = realpathSync, reader = ChromeSession.readHead) {
    return ChromeSession.findChrome(explicit, env, platform, exists, realpath, reader).binary;
  }

  /**
   * Find the Chrome executable: explicit when given and it exists; otherwise CHROME when
   * set and it exists; otherwise the first path of KNOWN that exists. Snap's Chromium is
   * never used: such a path is skipped, and one that was asked for is refused.
   *
   * :param explicit: The --chrome value, or null.
   * :param env: The environment, for CHROME and the Windows paths.
   * :param platform: The platform, such as "darwin".
   * :param exists: A function that says whether a path exists.
   * :param realpath: A function that gives a path with its links resolved.
   * :param reader: A function (file, bytes) that gives the start of a file as text.
   * :return: { binary, note }: the path, or null; note is SNAP_NOTE when snap's Chromium
   *   was the only Chrome found or the one asked for, else null.
   */
  static findChrome(explicit, env = process.env, platform = process.platform, exists = existsSync, realpath = realpathSync, reader = ChromeSession.readHead) {
    const result = {
      binary: null,
      note: null,
    };
    // A --chrome or CHROME that names no file finds nothing, so a run never uses another
    // Chrome than the one asked for.
    const asked = explicit ? explicit : (env.CHROME ? env.CHROME : null);
    if (asked !== null) {
      if (!exists(asked)) {
        return result;
      }
      if (ChromeSession.isSnap(asked, realpath, reader)) {
        result.note = ChromeSession.SNAP_NOTE;
      } else {
        result.binary = asked;
      }
      return result;
    }
    for (const candidate of ChromeSession.candidates(env, platform)) {
      if (!exists(candidate)) {
        continue;
      }
      if (ChromeSession.isSnap(candidate, realpath, reader)) {
        result.note = ChromeSession.SNAP_NOTE;
        continue;
      }
      result.binary = candidate;
      result.note = null;
      return result;
    }
    return result;
  }

  /**
   * Say whether a path is snap's Chromium: its real path is under SNAP_FOLDER, or it is a
   * script ("#!") that names SNAP_FOLDER in its first SCRIPT_HEAD_BYTES, as Ubuntu's
   * chromium-browser is.
   *
   * :param file: The path found.
   * :param realpath: A function that gives a path with its links resolved.
   * :param reader: A function (file, bytes) that gives the start of a file as text.
   * :return: True for snap's Chromium.
   */
  static isSnap(file, realpath, reader) {
    let real = file;
    try {
      real = String(realpath(file));
    } catch (error) {
      real = file;
    }
    if (real.startsWith(ChromeSession.SNAP_FOLDER)) {
      return true;
    }
    let head = "";
    try {
      head = String(reader(real, ChromeSession.SCRIPT_HEAD_BYTES) || "");
    } catch (error) {
      head = "";
    }
    return head.startsWith("#!") && head.includes(ChromeSession.SNAP_FOLDER);
  }

  /**
   * Read the start of a file as text.
   *
   * :param file: The file.
   * :param bytes: How many bytes at most.
   * :return: The text, or "" when it can't be read.
   */
  static readHead(file, bytes) {
    let fd = null;
    try {
      fd = openSync(file, "r");
      const buffer = Buffer.alloc(bytes);
      const read = readSync(fd, buffer, 0, bytes, 0);
      return buffer.subarray(0, read).toString("latin1");
    } catch (error) {
      return "";
    } finally {
      if (fd !== null) {
        closeSync(fd);
      }
    }
  }

  /**
   * List the usual Chrome paths for a platform, with Windows variables filled in.
   *
   * :param env: The environment.
   * :param platform: The platform.
   * :return: The paths, in order. A path whose variable is not set is left out.
   */
  static candidates(env, platform) {
    const paths = [];
    if (!Object.hasOwn(ChromeSession.KNOWN, platform)) {
      return paths;
    }
    for (const template of ChromeSession.KNOWN[platform]) {
      const filled = ChromeSession.expand(template, env);
      if (filled !== null) {
        paths.push(filled);
      }
    }
    return paths;
  }

  /**
   * Fill the %NAME% references of a path from the environment.
   *
   * :param template: The path.
   * :param env: The environment.
   * :return: The path, or null when a variable it names is not set.
   */
  static expand(template, env) {
    const state = { missing: false };
    const filled = template.replace(ChromeSession.ENV_REFERENCE, ChromeSession.lookup.bind(null, env, state));
    return state.missing ? null : filled;
  }

  /**
   * Give one variable's value, for expand().
   *
   * :param env: The environment.
   * :param state: An object whose missing field is set when the variable is not set.
   * :param match: The whole %NAME% reference.
   * :param name: The variable's name.
   * :return: The value, or "" when it is not set.
   */
  static lookup(env, state, match, name) {
    const value = env[name];
    if (typeof value !== "string" || value === "") {
      state.missing = true;
      return "";
    }
    return value;
  }

  /**
   * Build Chrome's environment: only the listed variables that are set, plus fixed values.
   * No other variable, so no CONFORMANCE_* key, ever reaches Chrome.
   *
   * :param source: The environment to copy from, such as process.env.
   * :param platform: The platform.
   * :param showBrowser: True for a visible window, which on Linux needs the display.
   * :return: The new environment object.
   */
  static environment(source, platform, showBrowser) {
    let names = ChromeSession.ENV_NAMES.posix;
    if (platform === "win32") {
      names = ChromeSession.ENV_NAMES.win32;
    } else if (platform === "linux" && showBrowser) {
      names = names.concat(ChromeSession.ENV_NAMES.linuxShowBrowser);
    }
    const env = {};
    for (const name of names) {
      if (source[name] !== undefined) {
        env[name] = source[name];
      }
    }
    Object.assign(env, ChromeSession.FIXED_ENV);
    if (platform !== "win32") {
      Object.assign(env, ChromeSession.POSIX_ENV);
    }
    return env;
  }

  /**
   * Build Chrome's command line, in order, ending with about:blank.
   *
   * :param options: profile (the new profile folder), proxyPort (the guard proxy's port),
   *   userAgent (Chrome's own user agent, or null) and showBrowser.
   * :return: The flags.
   * :raises Error: When the proxy port or profile is missing, since Chrome must never run
   *   without the proxy, or when a forbidden flag got in.
   */
  static flags(options) {
    const port = options.proxyPort;
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error(`Chrome needs the guard proxy's port, not ${port}.`);
    }
    if (typeof options.profile !== "string" || options.profile === "") {
      throw new Error("Chrome needs a profile folder.");
    }
    const flags = [];
    if (!options.showBrowser) {
      flags.push("--headless=new");
    }
    flags.push("--remote-debugging-pipe");
    flags.push(`--user-data-dir=${options.profile}`);
    for (const flag of ChromeSession.COMMON_FLAGS) {
      flags.push(flag);
    }
    flags.push(`--proxy-server=http://127.0.0.1:${port}`);
    // Loopback goes through the proxy too, so the proxy can refuse it.
    flags.push("--proxy-bypass-list=<-loopback>");
    // Keeps WebRTC off the local network: no UDP that the proxy does not carry.
    flags.push("--webrtc-ip-handling-policy=disable_non_proxied_udp");
    if (!options.showBrowser && options.userAgent) {
      flags.push(`--user-agent=${ChromeSession.plainUserAgent(options.userAgent)}`);
    }
    flags.push("about:blank");
    for (const flag of flags) {
      for (const forbidden of ChromeSession.FORBIDDEN_FLAGS) {
        if (flag === forbidden || flag.startsWith(`${forbidden}=`)) {
          throw new Error(`The check never starts Chrome with ${forbidden}.`);
        }
      }
    }
    return flags;
  }

  /**
   * Remove the word Headless from Chrome's user agent, as a visible Chrome sends it.
   *
   * :param userAgent: The user agent from Browser.getVersion.
   * :return: The same text with "HeadlessChrome/" written as "Chrome/".
   */
  static plainUserAgent(userAgent) {
    return userAgent.replaceAll("HeadlessChrome/", "Chrome/");
  }

  /**
   * Say why a Chrome version is too old for the page check.
   *
   * :param info: { major }, as browserInfo() gives it.
   * :return: The refusal message, or null when the version is new enough.
   */
  static versionProblem(info) {
    if (info.major >= ChromeSession.MIN_MAJOR) {
      return null;
    }
    return `Chrome ${info.major} is too old. The page check needs Chrome ${ChromeSession.MIN_MAJOR} or newer.`;
  }

  /**
   * Read the major version from Browser.getVersion's answer.
   *
   * :param version: The answer, with product (such as "Chrome/158.0.8127.108") and userAgent.
   * :return: The major version, or 0 when neither field shows one.
   */
  static majorOf(version) {
    const fromProduct = /\/(\d+)\./.exec(version.product || "");
    if (fromProduct !== null) {
      return Number(fromProduct[1]);
    }
    const fromAgent = /Chrome\/(\d+)\./.exec(version.userAgent || "");
    return fromAgent === null ? 0 : Number(fromAgent[1]);
  }

  /**
   * Learn a Chrome's product, user agent and major version, once per binary: the first call
   * starts a throwaway Chrome with the same flags and environment, its proxy at a closed
   * port, asks Browser.getVersion, stops it and deletes its profile. A failure is not
   * remembered, so a later call tries again.
   *
   * :param binary: The Chrome executable.
   * :param spawnImpl: child_process.spawn, or a stand-in in tests.
   * :return: { product, userAgent, major }. The user agent still says HeadlessChrome.
   * :raises Error: With code "chrome-start" when the throwaway Chrome does not start.
   */
  static async browserInfo(binary, spawnImpl = spawn) {
    let promise = ChromeSession.INFO.get(binary);
    if (promise === undefined) {
      promise = ChromeSession.readInfo(binary, spawnImpl);
      ChromeSession.INFO.set(binary, promise);
      promise.catch(ChromeSession.forgetInfo.bind(null, binary, promise));
    }
    return promise;
  }

  /**
   * Start a throwaway Chrome, ask its version and stop it.
   *
   * :param binary: The Chrome executable.
   * :param spawnImpl: The spawn function.
   * :return: { product, userAgent, major }.
   * :raises Error: With code "chrome-start" when it does not start.
   */
  static async readInfo(binary, spawnImpl) {
    const probe = new ChromeSession(binary, {
      proxyPort: ChromeSession.PROBE_PROXY_PORT,
      showBrowser: false,
      spawn: spawnImpl,
    });
    try {
      const version = await probe.launch(null);
      return {
        product: version.product,
        userAgent: version.userAgent,
        major: ChromeSession.majorOf(version),
      };
    } finally {
      await probe.stop();
    }
  }

  /**
   * Forget a failed browserInfo() answer, unless a newer one replaced it.
   *
   * :param binary: The Chrome executable.
   * :param promise: The failed promise.
   */
  static forgetInfo(binary, promise) {
    if (ChromeSession.INFO.get(binary) === promise) {
      ChromeSession.INFO.delete(binary);
    }
  }

  /**
   * Kill every running Chrome and delete its profile when the process exits or gets SIGINT,
   * SIGTERM or SIGHUP, and on Windows SIGBREAK; on a signal it then calls onSignal() and
   * exits with 128 plus the signal's number (130 for Ctrl+C). The handlers are installed
   * once per process; the first hook given is kept, and a later call without one never
   * removes it.
   *
   * :param onSignal: A synchronous function to run on a signal after Chrome is killed, such
   *   as the last key scan, or null. It must report its own errors: one it throws is
   *   ignored, so the exit still happens.
   * :param owner: The process to hook, or a stand-in in tests.
   * :param platform: The platform, which decides the signals.
   */
  static installCleanup(onSignal = null, owner = process, platform = process.platform) {
    let state = ChromeSession.CLEANUP.get(owner);
    if (state === undefined) {
      state = { onSignal: null };
      ChromeSession.CLEANUP.set(owner, state);
      owner.once("exit", ChromeSession.killAll);
      for (const name of ChromeSession.signalsFor(platform)) {
        owner.once(name, ChromeSession.signalled.bind(null, owner, name));
      }
    }
    if (typeof onSignal === "function" && state.onSignal === null) {
      state.onSignal = onSignal;
    }
  }

  /**
   * List the signals installCleanup() handles on a platform.
   *
   * :param platform: The platform.
   * :return: SIGNALS, with SIGBREAK added on Windows.
   */
  static signalsFor(platform) {
    const names = ChromeSession.SIGNALS.slice();
    if (platform === "win32") {
      names.push("SIGBREAK");
    }
    return names;
  }

  /**
   * Handle a signal: kill every Chrome, run the hook, and exit with 128 plus its number.
   *
   * :param owner: The process.
   * :param name: The signal's name.
   */
  static signalled(owner, name) {
    ChromeSession.killAll();
    const state = ChromeSession.CLEANUP.get(owner);
    if (state !== undefined && state.onSignal !== null) {
      try {
        state.onSignal();
      } catch (error) {
        // The hook reports its own errors; the process must still end.
      }
    }
    const number = os.constants.signals[name];
    // A signal this platform has no number for still ends the run, as a failure.
    owner.exit(typeof number === "number" ? 128 + number : 1);
  }

  /**
   * Kill every running Chrome at once and delete its profile.
   */
  static killAll() {
    for (const session of Array.from(ChromeSession.LIVE)) {
      session.killNow();
    }
  }

  /**
   * Delete profile folders that runs killed before they could clean up.
   *
   * :param now: The time now, in milliseconds since the epoch.
   * :param folder: The folder that holds the profiles, os.tmpdir() unless a test gives one.
   * :return: The paths deleted. Only folders named PROFILE_PREFIX* and last changed more
   *   than STALE_PROFILE_MS ago are deleted, never a running session's.
   */
  static deleteStaleProfiles(now = Date.now(), folder = os.tmpdir()) {
    const deleted = [];
    let entries = [];
    try {
      entries = readdirSync(folder, { withFileTypes: true });
    } catch (error) {
      return deleted;
    }
    const live = new Set();
    for (const session of ChromeSession.LIVE) {
      live.add(session.profile);
    }
    for (const entry of entries) {
      // A link is never followed: only real folders with the prefix count.
      if (!entry.isDirectory() || !entry.name.startsWith(ChromeSession.PROFILE_PREFIX)) {
        continue;
      }
      const full = path.join(folder, entry.name);
      if (live.has(full)) {
        continue;
      }
      let changed = null;
      try {
        changed = lstatSync(full).mtimeMs;
      } catch (error) {
        continue;
      }
      if (now - changed > ChromeSession.STALE_PROFILE_MS && ChromeSession.removeSync(full)) {
        deleted.push(full);
      }
    }
    return deleted;
  }

  /**
   * Delete a folder now, trying deleteTries() times with deletePause() between tries.
   *
   * :param target: The folder.
   * :param platform: The platform, for the tries and the pause.
   * :param remove: fs.rmSync, or a stand-in in tests.
   * :return: True when it is gone.
   */
  static removeSync(target, platform = process.platform, remove = rmSync) {
    const tries = ChromeSession.deleteTries(platform);
    for (let attempt = 1; attempt <= tries; attempt += 1) {
      try {
        remove(target, ChromeSession.deleteOptions());
        return true;
      } catch (error) {
        if (attempt < tries) {
          ChromeSession.waitSync(ChromeSession.deletePause(platform));
        }
      }
    }
    return false;
  }

  /**
   * Give fs.rm's options for deleting a profile, without fs.rm's own retries: they retry
   * each folder level's whole subtree with a growing pause, so one file that stays busy
   * could cost minutes. The tries are counted here instead.
   *
   * :return: The options.
   */
  static deleteOptions() {
    return {
      recursive: true,
      force: true,
    };
  }

  /**
   * Say how many times a profile is deleted before giving up. On Windows a file a helper
   * process still holds fails with EBUSY or EPERM for a few seconds, so it gets more tries.
   *
   * :param platform: The platform.
   * :return: The number of tries.
   */
  static deleteTries(platform) {
    return platform === "win32" ? ChromeSession.WINDOWS_DELETE_TRIES : ChromeSession.DELETE_TRIES;
  }

  /**
   * Give the pause between two tries to delete a profile.
   *
   * :param platform: The platform.
   * :return: Milliseconds.
   */
  static deletePause(platform) {
    return platform === "win32" ? ChromeSession.WINDOWS_DELETE_PAUSE_MS : ChromeSession.DELETE_PAUSE_MS;
  }

  /**
   * Print one line to standard error.
   *
   * :param line: The line.
   */
  static printWarning(line) {
    process.stderr.write(`${line}\n`);
  }

  /**
   * Say once that the profile folder could not be deleted, so the person running the check
   * can delete it.
   */
  warnLeft() {
    if (this.warned || this.profile === null) {
      return;
    }
    this.warned = true;
    try {
      this.warn(Report.shown(`Chrome's profile folder ${this.profile} could not be deleted; delete it by hand.`));
    } catch (error) {
      // A broken printer must not stop the cleanup.
    }
  }

  /**
   * Wait without returning to the event loop, for cleanup while the process exits.
   *
   * :param ms: Milliseconds.
   */
  static waitSync(ms) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  }

  /**
   * Build the Error a failed start throws.
   *
   * :param message: What went wrong, in one sentence.
   * :param tail: The end of Chrome's log, as written.
   * :return: An Error with code "chrome-start" and logTail, the tail masked. Its message adds
   *   SANDBOX_ADVICE when the log says Chrome had no usable sandbox, and otherwise Chrome's
   *   last log line.
   */
  static startError(message, tail) {
    const shown = ChromeSession.shownTail(tail);
    let text = message;
    if (tail.includes(ChromeSession.NO_SANDBOX)) {
      text = `${message} ${ChromeSession.SANDBOX_ADVICE}`;
    } else {
      const last = ChromeSession.lastLine(shown);
      if (last !== "") {
        text = `${message} Chrome's last output: ${last}`;
      }
    }
    const error = new Error(text);
    error.code = "chrome-start";
    error.logTail = shown;
    return error;
  }

  /**
   * Mask keys and escape control characters in a log, line by line.
   *
   * :param tail: The log text.
   * :return: The text as reports show it, with its line breaks kept.
   */
  static shownTail(tail) {
    const lines = [];
    for (const line of tail.split("\n")) {
      lines.push(Report.shown(line));
    }
    return lines.join("\n");
  }

  /**
   * Find the last line of a log that is not blank.
   *
   * :param text: The log text.
   * :return: The line, trimmed and cut to MAX_LOG_LINE characters, or "" for none.
   */
  static lastLine(text) {
    const lines = text.split("\n");
    for (let index = lines.length - 1; index >= 0; index -= 1) {
      const line = lines[index].trim();
      if (line !== "") {
        return line.slice(0, ChromeSession.MAX_LOG_LINE);
      }
    }
    return "";
  }

  /**
   * Start Chrome and wait until it answers over the pipe.
   *
   * :return: { product, userAgent }, as Browser.getVersion gives them. Headless, the user
   *   agent has no word Headless.
   * :raises Error: With code "chrome-start" when Chrome is too old, does not start, or does
   *   not answer within START_TIMEOUT_MS; its logTail holds the masked end of Chrome's log.
   */
  async start() {
    const info = await ChromeSession.browserInfo(this.binary, this.spawnImpl);
    const problem = ChromeSession.versionProblem(info);
    if (problem !== null) {
      throw ChromeSession.startError(problem, "");
    }
    const version = await this.launch(this.showBrowser ? null : info.userAgent);
    return {
      product: version.product,
      userAgent: version.userAgent,
    };
  }

  /**
   * Make the profile, spawn Chrome and wait for Browser.getVersion.
   *
   * :param userAgent: Chrome's own user agent for --user-agent, or null for none.
   * :return: Browser.getVersion's answer.
   * :raises Error: With code "chrome-start" when Chrome does not start; the profile is
   *   deleted by then.
   */
  async launch(userAgent) {
    if (this.profile !== null) {
      throw new Error("A ChromeSession starts only once.");
    }
    this.profile = await mkdtemp(path.join(os.tmpdir(), ChromeSession.PROFILE_PREFIX));
    this.logPath = path.join(this.profile, ChromeSession.LOG_FILE);
    ChromeSession.LIVE.add(this);
    let version = null;
    try {
      this.spawnChild(userAgent);
      version = await this.pipe.send("Browser.getVersion", {}, undefined, ChromeSession.START_TIMEOUT_MS);
    } catch (error) {
      throw await this.failedStart(error);
    }
    if (this.stopping || this.hasExited) {
      throw await this.failedStart(new Error("Chrome was stopped while it started"));
    }
    this.version = version;
    this.running = true;
    return version;
  }

  /**
   * Spawn Chrome with its log file, flags and environment, and open the pipe.
   *
   * :param userAgent: The user agent for --user-agent, or null.
   * :raises Error: When the flags cannot be built or the pipe was not opened.
   */
  spawnChild(userAgent) {
    const args = ChromeSession.flags({
      profile: this.profile,
      proxyPort: this.proxyPort,
      userAgent: userAgent,
      showBrowser: this.showBrowser,
    });
    const log = openSync(this.logPath, "a");
    try {
      this.child = this.spawnImpl(this.binary, args, {
        stdio: ["ignore", log, log, "pipe", "pipe"],
        env: ChromeSession.environment(process.env, process.platform, this.showBrowser),
        windowsHide: !this.showBrowser,
      });
    } finally {
      // Chrome has its own copy of the log file's descriptor.
      closeSync(log);
    }
    this.child.on("exit", this.exited.bind(this));
    this.child.on("error", this.spawnFailed.bind(this));
    if (!this.child.stdio || !this.child.stdio[3] || !this.child.stdio[4]) {
      throw new Error("Chrome's DevTools pipe was not opened");
    }
    this.pipe = new CdpPipe(this.child.stdio[3], this.child.stdio[4]);
  }

  /**
   * Note that Chrome exited, wake waitExit(), and tell the exit handlers when it was not
   * being stopped.
   *
   * :param code: The exit code, or null.
   * :param signal: The signal that ended it, or null.
   */
  exited(code, signal) {
    if (this.hasExited) {
      return;
    }
    this.hasExited = true;
    this.exitCode = code;
    this.exitSignal = signal;
    this.wakeWaiters();
    const unexpected = this.running && !this.stopping;
    this.running = false;
    if (unexpected) {
      this.logTail = ChromeSession.shownTail(this.readTail());
      for (const handler of this.exitHandlers.slice()) {
        handler(code, signal);
      }
    }
    if (this.pipe !== null) {
      this.pipe.close();
    }
  }

  /**
   * Note that Chrome could not be spawned, or that a signal could not reach it.
   *
   * :param error: The child process's error.
   */
  spawnFailed(error) {
    if (this.running) {
      return;
    }
    this.spawnError = error;
    this.wakeWaiters();
    if (this.pipe !== null) {
      this.pipe.close();
    }
  }

  /**
   * Wake everyone waiting in waitExit(), since Chrome is gone.
   */
  wakeWaiters() {
    const waiters = this.exitWaiters;
    this.exitWaiters = [];
    for (const waiter of waiters) {
      waiter();
    }
  }

  /**
   * Clean up after a failed start and build its error.
   *
   * :param error: What made the start fail.
   * :return: The Error to throw, with code "chrome-start".
   */
  async failedStart(error) {
    if (error !== null && error.code === "closed" && !this.isGone()) {
      // The pipe closed, so Chrome is probably exiting: wait a moment to learn how.
      await this.waitExit(ChromeSession.EXIT_SETTLE_MS);
    }
    const cause = this.startCause(error);
    this.stopping = true;
    await this.endChild();
    if (this.pipe !== null) {
      this.pipe.close();
    }
    const tail = this.readTail();
    await this.removeProfile();
    ChromeSession.LIVE.delete(this);
    const failure = ChromeSession.startError(`Chrome did not start: ${cause}.`, tail);
    this.logTail = failure.logTail;
    return failure;
  }

  /**
   * Say in a few words why Chrome did not start.
   *
   * :param error: What made the start fail.
   * :return: The cause, such as "it exited with code 1".
   */
  startCause(error) {
    if (this.spawnError !== null) {
      return `${this.binary} could not be run (${this.spawnError.code || this.spawnError.message})`;
    }
    if (this.hasExited && this.exitSignal) {
      return `it was ended by ${this.exitSignal}`;
    }
    if (this.hasExited) {
      return `it exited with code ${this.exitCode}`;
    }
    if (error !== null && error.code === "timeout") {
      return `it did not answer within ${ChromeSession.START_TIMEOUT_MS / 1000} s`;
    }
    if (error !== null && error.code === "closed") {
      return "its DevTools pipe closed";
    }
    return error !== null && error.message ? error.message : String(error);
  }

  /**
   * Say whether Chrome is gone: it exited, or never ran.
   *
   * :return: True when there is no running process.
   */
  isGone() {
    return this.child === null || this.hasExited || this.spawnError !== null;
  }

  /**
   * Kill Chrome if it still runs, and wait up to STOP_GRACE_MS for it to exit.
   */
  async endChild() {
    if (this.isGone()) {
      return;
    }
    this.signal("SIGKILL");
    await this.waitExit(ChromeSession.STOP_GRACE_MS);
  }

  /**
   * Send Chrome a signal.
   *
   * :param name: The signal, such as "SIGTERM".
   */
  signal(name) {
    try {
      this.child.kill(name);
    } catch (error) {
      // The process is already gone.
    }
  }

  /**
   * Wait for Chrome to exit, for at most a time.
   *
   * :param ms: The most milliseconds to wait.
   * :return: A promise of true once Chrome is gone, or false when the time ran out.
   */
  waitExit(ms) {
    if (this.isGone()) {
      return Promise.resolve(true);
    }
    return new Promise(this.raceExit.bind(this, ms));
  }

  /**
   * Resolve with false after ms, or with true when Chrome goes first.
   *
   * :param ms: The most milliseconds to wait.
   * :param resolve: The promise's resolve function.
   */
  raceExit(ms, resolve) {
    const timer = setTimeout(resolve, ms, false);
    this.exitWaiters.push(ChromeSession.endWait.bind(null, timer, resolve));
  }

  /**
   * End one wait because Chrome is gone.
   *
   * :param timer: The wait's timer.
   * :param resolve: The wait's resolve function.
   */
  static endWait(timer, resolve) {
    clearTimeout(timer);
    resolve(true);
  }

  /**
   * Register a handler for Chrome exiting while the session runs, not while it stops.
   *
   * :param handler: A function that takes (code, signal). It must not throw.
   */
  onExit(handler) {
    this.exitHandlers.push(handler);
  }

  /**
   * Stop Chrome and delete its profile: Browser.close (2 seconds for the answer and the
   * exit), then SIGTERM, then SIGKILL after STOP_GRACE_MS. Calling it again waits for the
   * same stop.
   *
   * :return: A promise that resolves once Chrome is gone and its profile deleted.
   */
  stop() {
    if (this.stopped === null) {
      this.stopped = this.stopNow();
    }
    return this.stopped;
  }

  /**
   * Do the work of stop() once.
   */
  async stopNow() {
    this.stopping = true;
    if (!this.isGone()) {
      const started = Date.now();
      if (this.pipe !== null && !this.pipe.closed) {
        try {
          await this.pipe.send("Browser.close", {}, undefined, ChromeSession.CLOSE_LIMIT_MS);
        } catch (error) {
          // Chrome often exits before its answer arrives.
        }
      }
      const left = Math.max(ChromeSession.CLOSE_LIMIT_MS - (Date.now() - started), 0);
      if (!(await this.waitExit(left))) {
        this.signal("SIGTERM");
        if (!(await this.waitExit(ChromeSession.STOP_GRACE_MS))) {
          this.signal("SIGKILL");
          await this.waitExit(ChromeSession.STOP_GRACE_MS);
        }
      }
    }
    this.running = false;
    if (this.pipe !== null) {
      this.pipe.close();
    }
    await this.removeProfile();
    ChromeSession.LIVE.delete(this);
  }

  /**
   * Delete the profile folder, trying deleteTries() times with deletePause() between
   * tries; a folder still there is reported in one line.
   *
   * :return: True when it is gone or there was none.
   */
  async removeProfile() {
    if (this.profile === null) {
      return true;
    }
    const tries = ChromeSession.deleteTries(this.platform);
    for (let attempt = 1; attempt <= tries; attempt += 1) {
      try {
        await this.rmImpl(this.profile, ChromeSession.deleteOptions());
        return true;
      } catch (error) {
        if (attempt < tries) {
          await timers.setTimeout(ChromeSession.deletePause(this.platform));
        }
      }
    }
    this.warnLeft();
    return false;
  }

  /**
   * Kill Chrome at once and delete its profile without returning to the event loop, for
   * when the process exits or gets a signal. Every error is caught.
   */
  killNow() {
    this.stopping = true;
    this.running = false;
    if (!this.isGone()) {
      this.signal("SIGKILL");
    }
    try {
      if (this.pipe !== null) {
        this.pipe.close();
      }
    } catch (error) {
      // A close handler failed; the process is ending anyway.
    }
    if (this.profile !== null && !ChromeSession.removeSync(this.profile, this.platform, this.rmSyncImpl)) {
      this.warnLeft();
    }
    ChromeSession.LIVE.delete(this);
  }

  /**
   * Read the end of Chrome's log file.
   *
   * :return: Up to LOG_TAIL_BYTES of its end, as written, or "" when it cannot be read.
   */
  readTail() {
    if (this.logPath === null) {
      return "";
    }
    let fd = null;
    try {
      fd = openSync(this.logPath, "r");
      const size = fstatSync(fd).size;
      const length = Math.min(size, ChromeSession.LOG_TAIL_BYTES);
      const buffer = Buffer.alloc(length);
      const read = readSync(fd, buffer, 0, length, size - length);
      return buffer.subarray(0, read).toString("utf8");
    } catch (error) {
      return "";
    } finally {
      if (fd !== null) {
        closeSync(fd);
      }
    }
  }

  /**
   * Give the DevTools pipe of the running Chrome.
   *
   * :return: The CdpPipe, or null before start().
   */
  get cdp() {
    return this.pipe;
  }

  /**
   * Give Chrome's product name and version, such as "Chrome/158.0.8127.108".
   *
   * :return: The product, or null before start().
   */
  get product() {
    return this.version === null ? null : this.version.product;
  }
}
