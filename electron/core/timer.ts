import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { ps, win } from "./system";
export async function requestTimer(interval: number, onExit: () => void) {
  if (!win || ![0.5, 1].includes(interval)) throw Error("Timer");
  const child = spawn(
    ps,
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      `
$ErrorActionPreference='Stop'
Add-Type -Name Timer -Namespace Pulse -MemberDefinition '
[System.Runtime.InteropServices.DllImport("ntdll.dll")] public static extern int NtSetTimerResolution(uint request,bool enable,out uint actual);'
[uint32]$actual=0
if([Pulse.Timer]::NtSetTimerResolution(${interval * 10000},$true,[ref]$actual) -ne 0){exit 1}
try{[Console]::WriteLine($actual);[Console]::ReadLine()|Out-Null}finally{[Pulse.Timer]::NtSetTimerResolution(${interval * 10000},$false,[ref]$actual)|Out-Null}`,
    ],
    { windowsHide: true },
  );
  child.stderr.resume();
  child.stdin.on("error", () => {});
  const done = new Promise<void>((resolve) => {
    child.once("close", () => resolve());
    child.once("error", () => resolve());
  });
  const actual = await new Promise<number>((resolve, reject) => {
    const timeout = setTimeout(() => {
      child.stdin.end();
      reject(Error("Timer"));
    }, 10000);
    createInterface({ input: child.stdout }).once("line", (line) => {
      clearTimeout(timeout);
      if (+line > 0) resolve(+line / 10000);
      else child.stdin.end();
    });
    void done.then(() => {
      clearTimeout(timeout);
      reject(Error("Timer"));
    });
  });
  void done.then(onExit);
  return {
    actual,
    release: async () => {
      child.stdin.end();
      await done;
    },
  };
}
