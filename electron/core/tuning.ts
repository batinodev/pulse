import { join } from "node:path";
import { readFile, writeFile, rename } from "node:fs/promises";
import { z } from "zod";
import { win, shell, run, sys, list } from "./system";
import type { Hardware } from "./hardware";
type Value = number | string | null;
export type Row = {
  id: string;
  group: number;
  current: string;
  target: string;
  admin: boolean;
  saved: boolean;
  available: boolean;
};
type Setting = {
  id: string;
  group: number;
  admin: boolean;
  target: Value;
  read: () => Promise<Value>;
  write: (value: Value) => Promise<unknown>;
};
const record = z.record(
  z.string(),
  z.strictObject({
    before: z.union([
      z.number().int().nonnegative().max(4294967295),
      z.string(),
      z.null(),
    ]),
    after: z.union([z.number(), z.string(), z.null()]),
  }),
);
export class Journal {
  private data: z.infer<typeof record> = {};
  private items: Setting[] = [];
  constructor(private file: string) {}
  async open(items: Setting[]) {
    this.items = items;
    this.data = record.parse(
      JSON.parse(
        await readFile(this.file, "utf8").catch((e) => {
          if (e.code === "ENOENT") return "{}";
          throw e;
        }),
      ),
    );
  }
  hasChanges() {
    return Object.keys(this.data).length > 0;
  }
  private async save() {
    await writeFile(this.file + ".tmp", JSON.stringify(this.data), {
      flag: "wx",
      mode: 0o600,
    });
    await rename(this.file + ".tmp", this.file);
  }
  async rows() {
    const rows: Row[] = [];
    for (const i of this.items) {
      if (i.id === "page" && i.target === "?" && !this.data.page) continue;
      const current = await i.read().catch(() => undefined);
      rows.push({
        id: i.id,
        group: i.group,
        current: current === undefined ? "?" : String(current ?? "—"),
        target: String(i.target),
        admin: i.admin,
        saved: Object.hasOwn(this.data, i.id),
        available: current !== undefined,
      });
    }
    return rows;
  }
  async change(id: string, undo = false) {
    const item = this.items.find((i) => i.id === id);
    if (!item) throw Error("Unavailable: " + id);
    const current = await item.read();
    const saved = this.data[id];
    if (undo) {
      if (!saved) throw Error("No snapshot");
      if (current !== saved.before) {
        if (current !== saved.after) throw Error("Conflict: " + id);
        await item.write(saved.before);
        if ((await item.read()) !== saved.before) throw Error("Restore: " + id);
      }
      delete this.data[id];
      await this.save();
      return;
    }
    if (
      id === "page" &&
      (item.target === "?" ||
        typeof current !== "string" ||
        (!JSON.parse(current).auto && !JSON.parse(current).pages.length))
    )
      throw Error(id);
    if (saved || current === item.target) throw Error("Already configured");
    this.data[id] = { before: current, after: item.target };
    await this.save();
    try {
      await item.write(item.target);
      if ((await item.read()) !== item.target)
        throw Error("Verification: " + id);
    } catch (e) {
      if (id === "page") await item.write(current);
      await this.change(id, true);
      throw e;
    }
  }
  async revert() {
    const failed: string[] = [];
    for (const id of Object.keys(this.data).reverse())
      await this.change(id, true).catch(() => failed.push(id));
    if (failed.length) throw Error(failed.join(", "));
  }
}
export function settingsFor(h: Hardware) {
  const items: Setting[] = [];
  if (!win) {
    function scalar(id: string, path: string, target: string) {
      items.push({
        id,
        group: id === "swap" ? 2 : 3,
        admin: true,
        target,
        read: async () => (await readFile(path, "utf8")).trim(),
        write: async (value) => {
          if (typeof value !== "string" || !/^[a-z0-9_-]+$/.test(value))
            throw Error(id);
          await writeFile(path, value);
        },
      });
    }
    scalar("swap", "/proc/sys/vm/swappiness", "20");
    return items;
  }
  function registry(
    id: string,
    path: string,
    name: string,
    target: number,
    group = 3,
  ) {
    items.push({
      id,
      target,
      group,
      admin: path.startsWith("HKLM"),
      read: async () => {
        const result = await run(
          join(sys, "reg.exe"),
          "query",
          path,
          "/v",
          name,
        ).catch(async () => {
          await run(join(sys, "reg.exe"), "query", path);
          return "";
        });
        if (!result) return null;
        const v = result.match(/REG_DWORD\s+(0x[0-9a-f]+)/i);
        if (!v) throw Error(id);
        return Number(v[1]);
      },
      write: (value) => {
        if (value !== null && typeof value !== "number") throw Error(id);
        return run(
          join(sys, "reg.exe"),
          ...(value === null
            ? ["delete", path, "/v", name, "/f"]
            : [
                "add",
                path,
                "/v",
                name,
                "/t",
                "REG_DWORD",
                "/d",
                String(value),
                "/f",
              ]),
        );
      },
    });
  }
  const control = "HKLM\\SYSTEM\\CurrentControlSet\\Control\\";
  const service = "HKLM\\SYSTEM\\CurrentControlSet\\Services\\";
  const multimedia =
    "HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Multimedia\\SystemProfile";
  registry("hags", control + "GraphicsDrivers", "HwSchMode", 2);
  registry(
    "game",
    "HKCU\\Software\\Microsoft\\GameBar",
    "AutoGameModeEnabled",
    1,
  );
  registry("response", multimedia, "SystemResponsiveness", 0);
  registry("gpu", multimedia + "\\Tasks\\Games", "GPU Priority", 8);
  registry(
    "mouse",
    service + "mouclass\\Parameters",
    "MouseDataQueueSize",
    64,
    4,
  );
  registry(
    "keyboard",
    service + "kbdclass\\Parameters",
    "KeyboardDataQueueSize",
    64,
    4,
  );
  for (const guid of h.guids.filter((x) => /^\{[a-f0-9-]{36}\}$/i.test(x))) {
    const path = service + "Tcpip\\Parameters\\Interfaces\\" + guid;
    for (const n of ["TCPNoDelay", "TcpAckFrequency"])
      registry(n + " " + guid, path, n, 1, 4);
  }
  const fs = (...args: string[]) =>
    run(join(sys, "fsutil.exe"), "behavior", ...args, "disablelastaccess");
  items.push({
    id: "ntfs",
    group: 2,
    admin: true,
    target: 1,
    read: async () => {
      const m = (await fs("query")).match(/=\s*([0-3])/);
      if (!m) throw Error("NTFS");
      return +m[1];
    },
    write: (v) => {
      if (typeof v !== "number" || v > 3) throw Error("NTFS");
      return run(
        join(sys, "fsutil.exe"),
        "behavior",
        "set",
        "disablelastaccess",
        String(v),
      );
    },
  });
  return items;
}
export async function systemSettings(h: Hardware) {
  const items = settingsFor(h);
  if (win) {
    const power = (...args: string[]) =>
      run(join(sys, "powercfg.exe"), ...args);
    const plan = (await power("/getactivescheme").catch(() => "")).match(
      /[a-f0-9-]{36}/i,
    )?.[0];
    if (plan)
      for (const alias of ["CPMAXCORES", "CPMINCORES", "usb"])
        for (const mode of ["AC", "DC"]) {
          const id = alias + " " + mode + " " + plan;
          const usb = alias === "usb";
          const group = usb
            ? "2a737441-1930-4402-8d77-b2bebba308a3"
            : "SUB_PROCESSOR";
          const key = usb ? "48e6b7a6-50f5-4782-a5d4-53bb8f07e226" : alias;
          items.push({
            id,
            group: usb ? 4 : 3,
            admin: true,
            target: usb ? 0 : 100,
            read: async () => {
              const vals = (await power("/qh", plan, group, key)).match(
                /0x[0-9a-f]+/gi,
              );
              if (!vals || vals.length < 2) throw Error(alias);
              return Number(vals.at(mode === "AC" ? -2 : -1));
            },
            write: async (v) => {
              if (
                typeof v !== "number" ||
                v > 100 ||
                !(await power("/getactivescheme")).includes(plan)
              )
                throw Error(alias);
              await power(
                "/set" + mode + "valueindex",
                plan,
                group,
                key,
                String(v),
              );
              await power("/setactive", plan);
            },
          });
        }
  } else {
    const usb = "/sys/bus/usb/devices";
    for (const device of (await list(usb)).filter((n) =>
      /^\d+-[\d.]+:\d+\.\d+$/.test(n),
    )) {
      if (
        (
          await readFile(join(usb, device, "bInterfaceClass"), "utf8").catch(
            () => "",
          )
        ).trim() !== "03"
      )
        continue;
      const id = "hid " + device.split(":")[0];
      if (items.some((item) => item.id === id)) continue;
      const path = join(usb, device.split(":")[0], "power/control");
      items.push({
        id,
        group: 4,
        target: "on",
        admin: true,
        read: async () => (await readFile(path, "utf8")).trim(),
        write: async (v) => {
          if (v !== "on" && v !== "auto") throw Error(id);
          await writeFile(path, v);
        },
      });
    }
    const dir = "/sys/devices/system/cpu/cpufreq";
    for (const policy of (await list(dir)).filter((p) =>
      /^policy\d+$/.test(p),
    )) {
      const path = join(dir, policy, "scaling_governor");
      items.push({
        id: "governor " + policy,
        group: 3,
        admin: true,
        target: "performance",
        read: async () => (await readFile(path, "utf8")).trim(),
        write: async (v) => {
          if (typeof v !== "string" || !/^[a-z_-]+$/.test(v))
            throw Error(policy);
          await writeFile(path, v);
        },
      });
    }
  }
  return items;
}
export async function trim(h: Hardware) {
  if (!win) return run("/usr/sbin/fstrim", "-v", "/");
  const volumes = h.disks
    .filter((d) => / SSD$/.test(d.type))
    .flatMap((d) => d.volumes)
    .filter((v) => /^[A-Z]$/.test(v.letter));
  if (!volumes.length) throw Error("SSD");
  for (const v of volumes)
    await shell(
      "Optimize-Volume -DriveLetter " + v.letter + " -ReTrim -ErrorAction Stop",
    );
  return volumes.map((v) => v.letter).join(", ");
}
export async function clean() {
  const os = await import("node:os");
  const before = os.freemem();
  if (win)
    await shell(`Add-Type -Name Mem -Namespace Pulse -MemberDefinition '[System.Runtime.InteropServices.DllImport("psapi.dll")] public static extern bool EmptyWorkingSet(IntPtr h);'
if(![Pulse.Mem]::EmptyWorkingSet((Get-Process -Id ${process.pid}).Handle)){throw "EmptyWorkingSet"}`);
  else {
    await run("/usr/bin/sync");
    await writeFile("/proc/sys/vm/drop_caches", "1");
  }
  return ((os.freemem() - before) / 1048576).toFixed(2) + " MiB";
}
