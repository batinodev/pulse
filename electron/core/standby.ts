import { shell } from "./system";
export async function standby() {
  return shell(`Add-Type -Name Standby -Namespace Pulse -MemberDefinition '
[System.Runtime.InteropServices.DllImport("ntdll.dll")] static extern int RtlAdjustPrivilege(int privilege,bool enable,bool thread,out bool previous);
[System.Runtime.InteropServices.DllImport("ntdll.dll")] static extern int NtSetSystemInformation(int type,ref int command,int size);
public static void Purge(){
bool old;
if(RtlAdjustPrivilege(13,true,false,out old)!=0)throw new UnauthorizedAccessException();
try{
int command=4;
int status=NtSetSystemInformation(80,ref command,4);
if(status!=0)throw new InvalidOperationException(status.ToString());
}finally{bool ignored;RtlAdjustPrivilege(13,old,false,out ignored);}
}'
function ReadStandby {
$m=Get-CimInstance Win32_PerfFormattedData_PerfOS_Memory
[double]$m.StandbyCacheCoreBytes+$m.StandbyCacheNormalPriorityBytes+$m.StandbyCacheReserveBytes
}
$before=ReadStandby
[Pulse.Standby]::Purge()
Start-Sleep -Milliseconds 1200
[math]::Round(($before-(ReadStandby))/1MB,2).ToString()+' MiB'`);
}
