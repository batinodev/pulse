import { execFile } from "node:child_process";
import { promisify } from "node:util";
import os from "node:os";
import {
  readFile,
  readdir,
  realpath,
  lstat,
  unlink,
  access,
} from "node:fs/promises";
import { join, resolve, basename } from "node:path";
import type { Sample } from "../model";
export const win = process.platform === "win32";
export const sys = join(process.env.SystemRoot || "C:\\Windows", "System32");
export const ps = join(sys, "WindowsPowerShell", "v1.0", "powershell.exe");
export const run = async (file: string, ...args: string[]) =>
  (
    await promisify(execFile)(file, args, { windowsHide: true, timeout: 60000 })
  ).stdout.trim();
export const shell = (code: string) =>
  run(
    ps,
    "-NoProfile",
    "-NonInteractive",
    "-Command",
    "[Console]::OutputEncoding=[Text.Encoding]::UTF8;$ErrorActionPreference='Stop';" +
      code,
  );
const read = (path: string) =>
  readFile(path, "utf8")
    .then((x) => x.trim())
    .catch(() => "");
export const list = (path: string) => readdir(path).catch(() => [] as string[]);
const num = (x?: string) => (x && Number.isFinite(+x) ? +x : undefined);
function cpu() {
  return os
    .cpus()
    .reduce(
      ([idle, total], c) => [
        idle + c.times.idle,
        total + Object.values(c.times).reduce((a, b) => a + b, 0),
      ],
      [0, 0],
    );
}
let last = cpu();
let adapter: Partial<Sample> | undefined;
async function gpu(): Promise<Partial<Sample>> {
  const row = await run(
    win ? join(sys, "nvidia-smi.exe") : "/usr/bin/nvidia-smi",
    "--query-gpu=name,driver_version,utilization.gpu,temperature.gpu,memory.used,memory.total,clocks.gr",
    "--format=csv,noheader,nounits",
  ).catch(() => "");
  if (row.includes(",")) {
    const [model, driver, load, temp, used, size, clock] = row
      .split("\n")[0]
      .split(/,\s*/);
    return {
      model,
      driver,
      gpu: num(load),
      temp: num(temp),
      used: num(used),
      size: num(size),
      clock: num(clock),
    };
  }
  if (win) {
    adapter ??= JSON.parse(
      await shell(
        'Get-CimInstance Win32_VideoController | Sort-Object AdapterRAM -Descending | Select-Object -First 1 @{n="model";e={$_.Name}},@{n="driver";e={$_.DriverVersion}},@{n="size";e={if($_.AdapterRAM -lt 4294967295){$_.AdapterRAM/1MB}}} | ConvertTo-Json -Compress',
      ),
    );
    const counters = await shell(
      '$g=Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine | Where-Object Name -like "*engtype_3D" | Measure-Object UtilizationPercentage -Sum;$m=Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUAdapterMemory | Measure-Object DedicatedUsage -Sum;@{gpu=if($g.Count){[math]::Min(100.0,$g.Sum)};used=if($m.Count){$m.Sum/1MB}} | ConvertTo-Json -Compress',
    ).catch(() => "{}");
    return { ...adapter, ...JSON.parse(counters) };
  }
  for (const id of (await list("/sys/class/drm")).filter((n) =>
    /^card\d+$/.test(n),
  )) {
    const path = "/sys/class/drm/" + id + "/device/";
    const driver = basename(await realpath(path + "driver").catch(() => ""));
    if (!driver) continue;
    const hw = path + "hwmon/" + (await list(path + "hwmon"))[0] + "/";
    const model = await run(
      "/usr/bin/lspci",
      "-s",
      basename(await realpath(path)),
    ).catch(() => "");
    return {
      model: model.split(": ").pop() || driver,
      driver: driver + " " + os.release(),
      gpu: num(await read(path + "gpu_busy_percent")),
      used:
        Number(await read(path + "mem_info_vram_used")) / 1048576 || undefined,
      size:
        Number(await read(path + "mem_info_vram_total")) / 1048576 || undefined,
      temp: Number(await read(hw + "temp1_input")) / 1000 || undefined,
    };
  }
  return {};
}
export async function sample(): Promise<Sample> {
  const data = await gpu().catch(() => ({}));
  const [idle, total] = cpu();
  const load = 100 * (1 - (idle - last[0]) / Math.max(1, total - last[1]));
  last = [idle, total];
  const available = win
    ? os.freemem()
    : Number(
        (await read("/proc/meminfo")).match(/MemAvailable:\s+(\d+)/)?.[1],
      ) * 1024 || os.freemem();
  return {
    ...data,
    time: Date.now(),
    cpu: Math.round(load * 10) / 10,
    total: os.totalmem() / 1048576,
    ram: (os.totalmem() - available) / 1048576,
  };
}
export async function purge() {
  const root = win
    ? process.env.LOCALAPPDATA
    : process.env.XDG_CACHE_HOME || join(os.homedir(), ".cache");
  if (!root) throw Error("No cache directory");
  const targets = win
    ? [
        "D3DSCache",
        "NVIDIA/DXCache",
        "NVIDIA/GLCache",
        "AMD/DxCache",
        "AMD/DxcCache",
        "AMD/VkCache",
        "AMD/GLCache",
        "Intel/ShaderCache",
        "Intel/Graphics/ShaderCache",
      ]
    : [
        "mesa_shader_cache",
        "mesa_shader_cache_db",
        "mesa_shader_cache_sf",
        "nvidia/GLCache",
        "AMD/VkCache",
      ];
  let bytes = 0,
    files = 0,
    skipped = 0;
  async function walk(dir: string) {
    if ((await realpath(dir).catch(() => "")) !== resolve(dir)) return;
    for (const name of await list(dir)) {
      const path = join(dir, name);
      try {
        const stat = await lstat(path);
        if (stat.isSymbolicLink()) {
          skipped++;
          continue;
        }
        if (stat.isDirectory()) await walk(path);
        else if (stat.isFile() && stat.nlink === 1) {
          await unlink(path);
          bytes += stat.size;
          files++;
        } else skipped++;
      } catch {
        skipped++;
      }
    }
  }
  if (win && root === join(os.homedir(), "AppData", "Local"))
    await walk(
      join(
        process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)",
        "Steam",
        "steamapps",
        "shadercache",
      ),
    );
  if (!win && root === join(os.homedir(), ".cache"))
    await walk(join(os.homedir(), ".local/share/Steam/steamapps/shadercache"));
  for (const target of targets) await walk(join(root, target));
  return { bytes, files, skipped };
}
export async function discover() {
  const roots = win
    ? [
        join(
          process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)",
          "Steam",
          "steamapps",
          "common",
        ),
        join(process.env.ProgramFiles || "C:\\Program Files", "Epic Games"),
      ]
    : [join(os.homedir(), ".local/share/Steam/steamapps/common")];
  const results: string[] = [];
  async function inspect(dir: string, depth: number) {
    for (const item of await readdir(dir, { withFileTypes: true }).catch(
      () => [],
    )) {
      const path = join(dir, item.name);
      if (item.isDirectory() && depth < 4) await inspect(path, depth + 1);
      if (
        item.isFile() &&
        (win ? /\.exe$/i : /\.x86(_64)?$/).test(item.name) &&
        !/(unins|redist|setup|crash|helper|easyanticheat)/i.test(item.name) &&
        (await access(path, win ? 0 : 1).then(
          () => true,
          () => false,
        ))
      )
        results.push(path);
    }
  }
  for (const root of roots) await inspect(root, 0);
  return results.sort();
}
