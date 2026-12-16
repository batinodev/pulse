import os from "node:os";
import { readFile } from "node:fs/promises";
import { shell, win, run } from "./system";
export type Disk = {
  name: string;
  type: string;
  volumes: { letter: string; free: number }[];
};
export async function hardware() {
  const networks = Object.entries(os.networkInterfaces())
    .filter(([, ips]) => ips?.some((i) => !i.internal))
    .map(([n]) => n);
  const base = {
    cpu: os.cpus()[0]?.model.trim(),
    arch: os.machine(),
    threads: os.cpus().length,
    ram: Math.floor(os.totalmem() / 1048576),
    os: os.version() + " " + os.release(),
    networks,
    admin: false,
    cores: 0,
    disks: [] as Disk[],
    gpu: "",
    vram: 0,
    guids: [] as string[],
  };
  if (win) {
    const info = await shell(String.raw`
$r=@{admin=([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)}
try{$r.cores=(Get-CimInstance Win32_Processor|Measure-Object NumberOfCores -Sum).Sum}catch{}
if(!$r.cores){
try{
Add-Type -Name Topology -Namespace Pulse -MemberDefinition '
[System.Runtime.InteropServices.DllImport("kernel32.dll")] public static extern bool GetLogicalProcessorInformationEx(int rel,byte[] data,ref int length);
public static int Count(){
int len=0,n=0;
GetLogicalProcessorInformationEx(0,null,ref len);
if(len<=0)return 0;
byte[] data=new byte[len];
if(!GetLogicalProcessorInformationEx(0,data,ref len))return 0;
for(int i=0;i<len;){int size=BitConverter.ToInt32(data,i+4);if(size<8)return 0;i+=size;n++;}
return n;
}'
$r.cores=[Pulse.Topology]::Count()
}catch{}
}
try{$r.guids=@([Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()|Where-Object {$_.OperationalStatus -eq 'Up' -and $_.NetworkInterfaceType -ne 'Loopback'}|ForEach-Object {$_.Id})}catch{}
try{$r.disks=@(Get-PhysicalDisk|ForEach-Object {
$d=$_
$v=@()
try{$v=@(Get-Disk | Where-Object {($_.UniqueId -and $_.UniqueId -eq $d.UniqueId) -or ($_.Number -eq $d.DeviceId -and $_.SerialNumber -and $_.SerialNumber.Trim() -eq $d.SerialNumber.Trim())} | Get-Partition | Get-Volume | Where-Object {$_.DriveLetter -and $_.DriveType -eq 'Fixed' -and $_.FileSystem -eq 'NTFS'} | ForEach-Object {@{letter=[string]$_.DriveLetter;free=[math]::Floor($_.SizeRemaining/1MB)}})}catch{}
@{name=$d.FriendlyName;type=if($d.MediaType -eq 'HDD'){'HDD'}else{"$($d.BusType) $($d.MediaType)"};volumes=$v}
})}catch{}
try{$g=Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}\0*' -ErrorAction SilentlyContinue|Where-Object DriverDesc|Sort-Object 'HardwareInformation.qwMemorySize' -Descending|Select-Object -First 1
if($g){$r.gpu=$g.DriverDesc;$r.vram=[math]::Floor($g.'HardwareInformation.qwMemorySize'/1MB)}}catch{}
ConvertTo-Json -InputObject $r -Depth 6 -Compress`);
    return Object.assign(base, JSON.parse(info) as Partial<typeof base>);
  }
  base.admin = process.getuid?.() === 0;
  const lines = await run("/usr/bin/lscpu", "-p=CORE,SOCKET").catch(() => "");
  base.cores = new Set(lines.split("\n").filter((l) => /^\d/.test(l))).size;
  const data = await run(
    "/usr/bin/lsblk",
    "-Jd",
    "-o",
    "NAME,TYPE,TRAN,ROTA,MODEL",
  ).catch(() => '{"blockdevices":[]}');
  for (const d of JSON.parse(data).blockdevices)
    if (d.type === "disk")
      base.disks.push({
        name: d.model || d.name,
        type: d.rota ? "HDD" : (d.tran || "").toUpperCase() + " SSD",
        volumes: [],
      });
  base.os =
    (await readFile("/etc/os-release", "utf8").catch(() => "")).match(
      /PRETTY_NAME="?([^"\n]+)/,
    )?.[1] || base.os;
  return base;
}
export type Hardware = Awaited<ReturnType<typeof hardware>>;
