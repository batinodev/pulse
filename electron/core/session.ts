import { spawn } from "node:child_process";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { readFile, stat, readlink } from "node:fs/promises";
import os from "node:os";
import { list, ps, run, shell, sys, win } from "./system";
import type { Proc } from "../model";
const names = [
  "chrome",
  "firefox",
  "msedge",
  "brave",
  "opera",
  "discord",
  "spotify",
  "slack",
  "telegram",
  "epicgameslauncher",
  "goggalaxy",
  "steamwebhelper",
  "chromium",
  "icue",
  "lghub",
  "razercentral",
  "battle.net",
];
export async function scan(targets = names): Promise<Proc[]> {
  if (win) {
    const json =
      await shell(`Add-Type -Name Owner -Namespace Pulse -MemberDefinition '
[System.Runtime.InteropServices.DllImport("advapi32.dll")] public static extern bool OpenProcessToken(IntPtr h,uint flags,out IntPtr token);
[System.Runtime.InteropServices.DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr h);
[System.Runtime.InteropServices.DllImport("kernel32.dll")] public static extern IntPtr OpenProcess(uint flags,bool inherit,int id);
public static string Sid(int id){
IntPtr h=OpenProcess(4096,false,id);
try{return GetSid(h);}finally{CloseHandle(h);}
}
private static string GetSid(IntPtr h){
IntPtr token;
if(!OpenProcessToken(h,8,out token))return "";
try{using(var identity=new System.Security.Principal.WindowsIdentity(token)){return identity.User.Value;}}finally{CloseHandle(token);}
}'
$me=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value;$session=(Get-Process -Id $PID).SessionId;ConvertTo-Json -Compress -InputObject @(Get-Process -Name ${targets
        .map((n) => {
          if (!/^[a-z0-9.-]+$/.test(n)) throw Error("Name");
          return n;
        })
        .join(
          ",",
        )} -ErrorAction SilentlyContinue | Where-Object {$_.SessionId -eq $session -and $_.Path -and [Pulse.Owner]::Sid($_.Id) -eq $me} | ForEach-Object {@{id=$_.Id;window=($_.MainWindowHandle -ne 0);memory=[math]::Round($_.WorkingSet64/1MB);name=$_.ProcessName.ToLowerInvariant();key="$($_.Id)-$($_.StartTime.ToFileTimeUtc())"}})`);
    return JSON.parse(json || "[]");
  }
  const found: Proc[] = [];
  for (const n of await list("/proc")) {
    if (!/^\d+$/.test(n) || +n <= 1) continue;
    try {
      const dir = "/proc/" + n;
      const name = (await readlink(dir + "/exe"))
        .split("/")
        .pop()!
        .toLowerCase();
      if (!names.includes(name) || (await stat(dir)).uid !== process.getuid!())
        continue;
      const tick = (await readFile(dir + "/stat", "utf8"))
        .split(") ")
        .pop()!
        .split(" ")[19];
      found.push({ id: +n, name, key: n + "-" + tick });
    } catch {
      continue;
    }
  }
  return found;
}
const native = `Add-Type -Name PulseNative -Namespace SystemApi -MemberDefinition '
[System.Runtime.InteropServices.DllImport("ntdll.dll")] public static extern int NtSuspendProcess(IntPtr h);
[System.Runtime.InteropServices.DllImport("ntdll.dll")] public static extern int NtResumeProcess(IntPtr h);
[System.Runtime.InteropServices.DllImport("ntdll.dll")] public static extern int NtSetInformationProcess(IntPtr h,int type,ref int value,int length);
'`;
export async function hold(
  p: Proc,
  onEnd: (ok: boolean) => void,
  isolate = false,
) {
  if (!names.includes(p.name) || !/^\d+-\d+$/.test(p.key) || p.id <= 1)
    throw Error("Invalid target");
  const code = `$ErrorActionPreference='Stop'
${native}
$p=Get-Process -Id ${p.id}
$h=$p.Handle
if($p.ProcessName -ne '${p.name}' -or "$($p.Id)-$($p.StartTime.ToFileTimeUtc())" -ne '${p.key}'){exit 2}
if($${isolate ? "true" : "false"}){
$original=$p.ProcessorAffinity.ToInt64()
$mask=$original -band (-bnot [long]3)
if(!$mask -or $mask -eq $original){exit 5}
$p.ProcessorAffinity=[IntPtr]$mask
try{[Console]::WriteLine('held');[Console]::ReadLine()|Out-Null}finally{if(!$p.HasExited -and $p.ProcessorAffinity.ToInt64() -eq $mask){$p.ProcessorAffinity=[IntPtr]$original}}
exit 0
}
if([SystemApi.PulseNative]::NtSuspendProcess($h) -ne 0){exit 3}
try{[Console]::WriteLine('held');[Console]::ReadLine() | Out-Null}finally{if(!$p.HasExited -and [SystemApi.PulseNative]::NtResumeProcess($h) -ne 0){exit 4}}`;
  const linux = `import signal,os,sys
pid=int(sys.argv[1])
fd=os.pidfd_open(pid)
def fields():
 return open('/proc/%d/stat'%pid).read().rsplit(') ',1)[1].split()
assert fields()[19]==sys.argv[2] and fields()[0] not in ('T','t')
signal.pidfd_send_signal(fd,signal.SIGSTOP)
try:
 print('held',flush=True)
 sys.stdin.readline()
finally:
 try: signal.pidfd_send_signal(fd,signal.SIGCONT)
 except ProcessLookupError: pass`;
  const child = win
    ? spawn(ps, ["-NoProfile", "-NonInteractive", "-Command", code], {
        windowsHide: true,
      })
    : spawn("/usr/bin/python3", [
        "-I",
        "-c",
        linux,
        String(p.id),
        p.key.split("-")[1],
      ]);
  child.stderr.resume();
  child.stdin.on("error", () => {});
  const done = new Promise<boolean>((resolve) => {
    child.once("close", (c) => resolve(c === 0));
    child.once("error", () => resolve(false));
  });
  await new Promise<void>((resolve, reject) => {
    createInterface({ input: child.stdout }).once("line", (line) => {
      if (line === "held") resolve();
      else child.stdin.end();
    });
    void done.then(() => reject(Error("Suspension unavailable for " + p.name)));
  });
  void done.then(onEnd);
  return async () => {
    child.stdin.end();
    if (!(await done)) throw Error(p.name);
  };
}
export async function performancePlan() {
  const tool = win ? join(sys, "powercfg.exe") : "/usr/bin/powerprofilesctl";
  const current = async () =>
    win
      ? (await run(tool, "/getactivescheme")).match(/[a-f0-9-]{36}/i)?.[0]
      : await run(tool, "get");
  const set = (id: string) => run(tool, win ? "/setactive" : "set", id);
  const old = await current();
  if (!old) throw Error("Cannot read power plan");
  const target = win ? "8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c" : "performance";
  if (old !== target) await set(target);
  return async () => {
    if (old !== target && (await current()) === target) await set(old);
  };
}
export async function priority(id: number) {
  if (win)
    return shell(`$p=Get-Process -Id ${id}
$p.PriorityClass='High'
${native}
[int]$io=3
if([SystemApi.PulseNative]::NtSetInformationProcess($p.Handle,33,[ref]$io,4) -ne 0){return 'High CPU · I/O request denied'}
'High CPU and I/O'`);
  os.setPriority(id, -10);
  await run("/usr/bin/ionice", "-c", "2", "-n", "0", "-p", String(id));
  return "Nice -10 · best effort I/O 0";
}
export function present(
  id: number,
  update: (n: number) => void,
  warn: () => void,
) {
  const child = spawn(
    "PresentMon.exe",
    [
      "--process_id",
      String(id),
      "--output_stdout",
      "--no_console_stats",
      "--terminate_on_proc_exit",
    ],
    { windowsHide: true },
  );
  let index = -1,
    stopped = false;
  child.stderr.resume();
  createInterface({ input: child.stdout }).on("line", (line) => {
    const cols = line.split(",").map((x) => x.trim());
    if (index < 0)
      index = cols.findIndex((x) =>
        /^(msbetweenpresents|cpuframetime|frametime)$/i.test(x),
      );
    else if (+cols[index] > 0) update(+cols[index]);
  });
  child.on("error", () => {});
  child.on("close", () => {
    if (!stopped) warn();
  });
  return () => {
    stopped = true;
    child.kill();
  };
}
