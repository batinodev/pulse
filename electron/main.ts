import { freemem } from "node:os";
import { Engine, Mode } from "./core/engine";
import { candidates, closeApps, scanMaster } from "./core/master";
import { validate, verifyRoutes } from "./core/routes";
import { standby } from "./core/standby";
import { requestTimer } from "./core/timer";
import { hardware } from "./core/hardware";
import { calibrate, profile } from "./core/calibration";
import {
  systemSettings,
  Journal,
  clean as cleanMemory,
  trim,
} from "./core/tuning";
import { pageTarget } from "./core/memory";
import { applyFile, restoreFile } from "./core/files";
import { shell } from "./core/system";
import { existsSync } from "node:fs";
import { app, BrowserWindow, dialog, ipcMain } from "electron";
import { join, dirname, basename } from "node:path";
import { readFileSync, readdirSync, writeFileSync, renameSync } from "node:fs";
import { mkdtemp, writeFile, unlink, rmdir, stat } from "node:fs/promises";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { z } from "zod";
import { config, defaults, preset, settings, State } from "./model";
import { sample, win, purge, discover } from "./core/system";
import { hold, performancePlan, priority, scan, present } from "./core/session";
const engine = new Engine(join(app.getPath("userData"), "engine.pulse.bak"));
async function readEngine() {
  if (win) s.engine = await engine.status().catch(() => undefined);
}
const file = join(app.getPath("userData"), "profiles.json");
const schema = z.object({
  profiles: z.record(z.string(), z.string()).default({}),
  games: z.array(z.string()),
  selected: z.string(),
  options: z.record(z.string(), settings),
  safe: z.array(z.string()),
});
let saved: z.infer<typeof schema> = {
  profiles: {},
  games: [],
  selected: "",
  options: {},
  safe: [],
};
try {
  saved = schema.parse(JSON.parse(readFileSync(file, "utf8")));
} catch {}
const folder = join(app.getAppPath(), "profiles/community");
const library = join(app.getAppPath(), "profiles/presets");
const journal = new Journal(join(app.getPath("userData"), "system.pulse.bak"));
const s: State = {
  ...saved,
  library: readdirSync(library)
    .filter((n) => n.endsWith(".json") && n !== "schema.json")
    .map((n) =>
      profile.parse(JSON.parse(readFileSync(join(library, n), "utf8"))),
    ),
  timer: 0,
  active: saved.profiles[saved.selected] ?? "",
  rows: [],
  installed: [],
  health: false,
  options: saved.options[saved.selected] ?? defaults,
  presets: readdirSync(folder)
    .filter((x) => x.endsWith(".json"))
    .map((x) =>
      preset.parse(JSON.parse(readFileSync(join(folder, x), "utf8"))),
    ),
  samples: [],
  logs: [],
  platform: win ? "Windows" : "Linux",
  version: app.getVersion(),
  armed: false,
  running: 0,
  processes: [],
  frozen: [],
  auto: [],
};
let window: BrowserWindow;
let restore: (() => Promise<void>) | undefined;
let stop: (() => void) | undefined;
let clean: (() => Promise<void>) | undefined;
let frame = 0,
  stamp = 0;
const held = new Map<string, () => Promise<void>>();
function emit() {
  if (
    window &&
    !window.isDestroyed() &&
    !window.webContents.isCrashed() &&
    !window.webContents.isLoadingMainFrame()
  )
    window.webContents.send("state", s);
}
function log(key: string, detail = "", error = false) {
  s.logs = [
    ...s.logs.slice(-399),
    { time: new Date().toTimeString().slice(0, 8), key, detail, error },
  ];
  emit();
}
function reason(e: unknown) {
  return (e instanceof Error ? e.message : String(e))
    .split("\n")
    .filter((l) => !l.includes("Command failed"))
    .join(" ")
    .slice(0, 220);
}
function warn(e: unknown) {
  log("failed", reason(e), true);
}
function plan() {
  const h = s.hardware;
  const p = s.library.find((p) => p.id === s.active);
  if (!p) s.active = "";
  if (h && p)
    s.plan = calibrate(
      p,
      h.ram,
      s.samples.at(-1)?.size || h.vram,
      h.cores,
      h.threads,
    );
  else s.plan = undefined;
}
async function refresh() {
  s.health = false;
  verifyRoutes();
  await readEngine();
  s.hardware = await hardware();
  plan();
  const items = await systemSettings(s.hardware);
  const generic = calibrate(
    s.library.find((x) => x.id === "world") ?? s.library[0],
    s.hardware.ram,
    s.hardware.vram,
    s.hardware.cores,
    s.hardware.threads,
  );
  const page = pageTarget(
    s.hardware,
    s.plan?.initial ?? generic.initial,
    s.plan?.maximum ?? generic.maximum,
  );
  if (page) items.push(page);
  await journal.open(items);
  s.rows = await journal.rows();
  s.installed = [...new Set(s.games.map((g) => dirname(g)))].filter((d) =>
    existsSync(join(d, "dxvk.conf.pulse.bak")),
  );
  s.health = true;
}
function save() {
  saved = {
    profiles: { ...saved.profiles, [s.selected]: s.active },
    games: s.games,
    selected: s.selected,
    options: { ...saved.options, [s.selected]: s.options },
    safe: s.safe,
  };
  writeFileSync(file + ".tmp", JSON.stringify(saved));
  renameSync(file + ".tmp", file);
}
async function freeze(key: string, isolate = false) {
  if (held.has(key)) throw Error(key);
  const p = (await scan()).find((x) => x.key === key);
  if (!p || p.id === s.running || s.safe.includes(p.name))
    throw Error("Process no longer eligible");
  const release = await hold(
    p,
    (ok) => {
      held.delete(key);
      s.frozen = [...held.keys()];
      log(ok ? "resume" : "failed", p.name + " · " + p.id, !ok);
    },
    isolate,
  );
  held.set(key, release);
  s.frozen = [...held.keys()];
  log(isolate ? "isolate" : "freeze", p.name + " · " + p.id);
}
let timer: Awaited<ReturnType<typeof requestTimer>> | undefined;
async function reset() {
  await timer?.release();
  timer = undefined;
  s.timer = 0;
  stop?.();
  stop = undefined;
  stamp = 0;
  await Promise.all([...held.values()].map((fn) => fn()));
  if (restore) {
    await restore();
    await readEngine();
    restore = undefined;
    log("release");
  }
}
async function finish() {
  s.running = 0;
  if (clean) {
    await clean().catch(warn);
    clean = undefined;
  }
  await reset();
  log("ended");
}
async function launch() {
  if (s.running || restore || !s.games.includes(s.selected))
    throw Error("Select a game or finish the current session");
  const path = s.selected;
  if ((win && !/\.exe$/i.test(path)) || !(await stat(path)).isFile())
    throw Error("Invalid executable");
  if (!s.hardware || s.hardware.admin) throw Error("UAC");
  const o = s.options;
  const env = { ...process.env };
  const selected = s.library.find((p) => p.id === s.active);
  const text = s.armed
    ? selected
      ? selected.engine === "dxvk"
        ? s.plan!.dxvk
        : ""
      : config(o)
    : "";
  const flags = s.armed && s.plan ? s.plan.flags : [];

  try {
    const basalt = s.armed && o.basalt && !win;
    if (text || basalt) {
      const dir = await mkdtemp(join(dirname(path), ".pulse-"));
      const target = join(dir, "dxvk.conf");
      clean = async () => {
        if (text) await unlink(target).catch(() => {});
        if (basalt) await unlink(join(dir, "vkBasalt.conf")).catch(() => {});
        await rmdir(dir);
      };
      if (basalt) {
        const file = join(dir, "vkBasalt.conf");
        await writeFile(file, "effects = cas\ncasSharpness = 0.35\n", {
          flag: "wx",
        });
        env.ENABLE_VKBASALT = "1";
        env.VKBASALT_CONFIG_FILE = file;
      }
      if (text) {
        await writeFile(target, text, { flag: "wx" });
        env.DXVK_CONFIG_FILE = target;
        if (!selected && o.fg) {
          env.DXVK_HUD = "fps,frametimes";
          env.DXVK_FRAME_RATE = String(o.cap);
        }
        if (!selected && o.strip) {
          env.MESA_GLTHREAD = "true";
          env.mesa_glthread = "true";
        }
        log("config", text.replaceAll("\n", " · "));
      }
    }
    const game = spawn(path, flags, {
      cwd: dirname(path),
      env,
      stdio: "ignore",
    });
    await once(game, "spawn");
    s.running = game.pid!;
    game.once("exit", () => queue(finish));
    game.unref();
    log("launch", basename(path) + " · " + s.running);
    if (win)
      stop = present(
        s.running,
        (n) => {
          frame = n;
          stamp = Date.now();
        },
        () => log("noFrame"),
      );
    if (s.armed && o.zero) {
      if (o.priority && game.exitCode === null)
        await priority(s.running)
          .then((x) => log(x.includes("denied") ? "ioDenied" : "priority"))
          .catch(warn);
      if (o.power && game.exitCode === null)
        try {
          restore = await performancePlan();
          await readEngine();
          log("power");
        } catch (e) {
          warn(e);
        }
      for (const key of s.auto)
        if (game.exitCode === null) await freeze(key).catch(warn);
    }
  } catch (e) {
    await finish();
    throw e;
  }
}
async function act(action: string, arg: unknown) {
  const key = String(arg);
  if (action === "min") return window.minimize();
  if (action === "max")
    return window.isMaximized() ? window.unmaximize() : window.maximize();
  if (action === "close") return window.close();
  if (action === "read") return;
  if (action === "engine" || action === "restoreEngine") {
    if (!win || s.running || restore) throw Error("powercfg");
    try {
      if (action === "engine") await engine.switch(key as Mode);
      else await engine.restore();
    } finally {
      await refresh();
    }
    if (action === "engine") log(key);
    return;
  }
  if (action === "master" || action === "closeApps") {
    if (!win || s.running || !s.hardware || s.hardware.admin)
      throw Error("Pulse Master");
    if (action === "master") {
      s.review = candidates(await scanMaster(), s.safe, s.frozen, s.running);
      s.masterResult = undefined;
      return;
    }
    const ids = new Set(arg as string[]);
    const targets = s.review?.filter((p) => ids.has(p.key));
    if (!targets || targets.length !== ids.size) throw Error("Pulse Master");
    const before = freemem();
    const { closed, remaining } = await closeApps(
      targets,
      s.safe,
      s.frozen,
      s.running,
    );
    s.review = undefined;
    s.masterResult = {
      closed,
      remaining,
      delta: Math.round((freemem() - before) / 1048576),
    };
    if (closed.length) log("closedApps", closed.join(", "));
    if (remaining.length) log("stillOpen", remaining.join(", "));
    log("delta", s.masterResult.delta + " MiB");
    return;
  }
  if (action === "timer") {
    if (!win || ![0, 0.5, 1].includes(Number(arg))) throw Error("Timer");
    await timer?.release();
    timer = undefined;
    s.timer = 0;
    if (arg !== 0) {
      timer = await requestTimer(Number(arg), () => {
        s.timer = 0;
        emit();
      });
      s.timer = timer.actual;
    }
    return;
  }
  if (action === "health") return refresh();
  if (action === "revert") {
    if (s.running) throw Error("PID " + s.running);
    await reset();
    await refresh();
    const results = await Promise.allSettled([
      journal.revert(),
      ...s.installed.map((d) =>
        s.hardware?.admin ? Promise.reject(Error("UAC")) : restoreFile(d),
      ),
    ]);
    if (win) results.push(...(await Promise.allSettled([engine.restore()])));
    await refresh();
    const failure = results.find((r) => r.status === "rejected");
    if (failure) throw failure.reason;
    return;
  }
  if (action === "admin" && win && !s.running && !s.hardware?.admin) {
    const quote = (v: string) => "'" + v.replaceAll("'", "''") + "'";
    await reset();
    app.releaseSingleInstanceLock();
    try {
      await shell(
        "Start-Process -Verb RunAs -FilePath " +
          quote(process.execPath) +
          (app.isPackaged
            ? ""
            : " -ArgumentList " + quote('"' + app.getAppPath() + '"')),
      );
      app.quit();
    } catch (e) {
      app.requestSingleInstanceLock();
      throw e;
    }
    return;
  }

  if (action === "scan") {
    s.processes = await scan();
    s.auto = s.auto.filter((k) => s.processes.some((p) => p.key === k));
    return;
  }
  if (action === "resume") {
    const resume = held.get(key);
    if (!resume) throw Error(key);
    return resume();
  }
  if (action === "release") {
    await reset();

    return;
  }
  if (action === "isolate" && win) return freeze(key, true);
  if (action === "freeze") return freeze(key);
  if (action === "launch") return launch();
  if (action === "clear") {
    s.logs = [];
    return;
  }
  if (s.running) throw Error("Session settings locked until game exit");
  switch (action) {
    case "preset": {
      if (key && !s.library.some((p) => p.id === key)) throw Error(key);
      s.active = key;
      s.armed = !!key;
      s.options = { ...s.options, zero: !!key, priority: !!key };
      await refresh();
      break;
    }
    case "apply":
    case "undo": {
      const preview = s.rows.find((r) => r.id === key);
      await refresh();
      if (
        !preview ||
        !s.rows.some(
          (r) =>
            r.id === key &&
            r.current === preview.current &&
            r.target === preview.target,
        )
      )
        throw Error("Conflict: " + key);
      const row = s.rows.find((r) => r.id === key);
      if (!row || !row.available || (row.admin && !s.hardware?.admin))
        throw Error(key);
      try {
        await journal.change(key, action === "undo");
      } finally {
        s.rows = await journal.rows();
      }
      break;
    }
    case "install":
    case "remove": {
      if (
        !s.selected ||
        !s.games.includes(s.selected) ||
        !s.hardware ||
        s.hardware.admin
      )
        throw Error("UAC");
      const dir = dirname(s.selected);
      if (action === "install" && s.plan) await applyFile(dir, s.plan.dxvk);
      else if (action !== "remove" || !(await restoreFile(dir)))
        throw Error("DXVK");
      await refresh();
      break;
    }
    case "standby":
      if (!win || !s.hardware?.admin) throw Error("UAC");
      log("standbyDelta", await standby());
      break;
    case "clean":
      log("delta", await cleanMemory());
      break;
    case "trim":
      if (!s.hardware?.admin) throw Error("UAC");
      log("trim", await trim(s.hardware));
      break;
    case "arm":
      s.armed = !s.armed;
      if (!s.armed) await reset();

      break;
    case "options":
      s.options = settings.parse(arg);

      break;
    case "safe":
    case "auto": {
      const p = s.processes.find((x) => x.key === key);
      if (!p) throw Error(key);
      if (action === "safe") {
        if (s.safe.includes(p.name))
          s.safe = s.safe.filter((x) => x !== p.name);
        else {
          for (const x of s.processes.filter((x) => x.name === p.name)) {
            await held.get(x.key)?.();
            s.auto = s.auto.filter((k) => k !== x.key);
          }
          s.safe.push(p.name);
        }
      } else if (!s.safe.includes(p.name))
        s.auto = s.auto.includes(key)
          ? s.auto.filter((x) => x !== key)
          : [...s.auto, key];
      break;
    }
    case "pick": {
      const result = await dialog.showOpenDialog(window, {
        properties: ["openFile"],
        filters: win ? [{ name: "Game", extensions: ["exe"] }] : [],
      });
      if (result.canceled) return "cancel";
      const path = result.filePaths[0];
      s.games = [...new Set([...s.games, path])];
      select(path);
      await refresh();
      break;
    }
    case "select":
      if (!s.games.includes(key)) throw Error(key);
      select(key);
      await refresh();
      break;
    case "discover": {
      const found = await discover();
      s.games = [...new Set([...s.games, ...found])];
      log("discover", String(found.length));
      break;
    }
    case "purge": {
      if (!s.hardware || s.hardware.admin) throw Error("UAC");
      const r = await purge();
      log(
        "bytes",
        (r.bytes / 1048576).toFixed(2) +
          " MiB · " +
          r.files +
          " / " +
          r.skipped,
      );
      break;
    }
    default:
      throw Error("Unknown operation");
  }
  save();
}
function select(path: string) {
  s.selected = path;
  s.options = saved.options[path] ?? {
    ...defaults,
    ...s.presets.find(
      (p) => p.executable.toLowerCase() === basename(path).toLowerCase(),
    )?.options,
  };
  s.active = saved.profiles[path] ?? "";
  s.plan = undefined;
  s.armed = false;
  plan();
}
let pending = Promise.resolve();
function queue(task: () => Promise<unknown>) {
  pending = pending
    .then(task)
    .then(() => {})
    .catch(warn);
  return pending;
}
async function tick() {
  const start = Date.now();
  const data = await sample();
  if (Date.now() - stamp < 1500) data.frame = frame;
  s.samples = [...s.samples.filter((x) => x.time > data.time - 60000), data];
  emit();
  setTimeout(tick, Math.max(200, 1000 - (Date.now() - start)));
}
let quitting = false;
if (!app.requestSingleInstanceLock()) app.quit();
else
  app.whenReady().then(() => {
    window = new BrowserWindow({
      width: 1320,
      height: 880,
      minWidth: 1040,
      minHeight: 740,
      frame: false,
      backgroundColor: "#0E0F11",
      webPreferences: {
        preload: join(__dirname, "preload.js"),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    window.webContents.on("will-navigate", (e) => e.preventDefault());
    ipcMain.handle("action", async (e, a, arg) => {
      if (
        e.senderFrame !== window.webContents.mainFrame ||
        typeof a !== "string"
      )
        return { success: false, message: "failed" };
      let error: string | undefined;
      await queue(async () => {
        try {
          validate(a, arg);
          const result = await act(a, arg);
          if (result === "cancel") return;
          if (
            ![
              "read",
              "engine",
              "closeApps",
              "min",
              "max",
              "close",
              "clear",
              "discover",
              "trim",
              "purge",
              "clean",
              "standby",
              "isolate",
              "launch",
              "freeze",
              "resume",
            ].includes(a)
          )
            log(a, ["apply", "undo", "preset"].includes(a) ? String(arg) : "");
        } catch (e) {
          error = reason(e) || a;
          log("failed", a + " · " + error, true);
        }
      });
      return {
        success: !error,
        message: error ? "failed" : a,
        details: s,
        error,
      };
    });
    window.on("close", (e) => {
      if (quitting) return;
      e.preventDefault();
      if (s.running) {
        window.minimize();
        log("locked");
        return;
      }
      void queue(async () => {
        if (s.running) return;
        await reset();
        quitting = true;
        window.close();
      });
    });
    app.on("second-instance", () => {
      window.restore();
      window.focus();
    });
    window.webContents.on("render-process-gone", () => {
      void queue(reset);
    });
    void window.loadFile(join(app.getAppPath(), "dist/index.html"));
    void queue(async () => {
      await refresh();
      log("health");
    });
    if (win) {
      const poll = async () => {
        await queue(async () => {
          if (s.engine?.id !== (await engine.active())) await refresh();
        });
        setTimeout(poll, 15000);
      };
      setTimeout(poll, 15000);
    }
    void tick();
  });
