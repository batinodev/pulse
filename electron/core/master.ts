import { scan } from "./session";
import { shell, win } from "./system";
import type { Proc } from "../model";
const optional = new Set([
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
  "chromium",
  "battle.net",
  "ms-teams",
  "teams",
  "phoneexperiencehost",
  "microsoft.photos",
  "microsoft.media.player",
  "windowscalculator",
  "calculatorapp",
  "microsoftstickynotes",
  "clipchamp",
  "whatsapp",
  "zoom",
  "steam",
  "microsoft.windows.photos",
  "microsoft.windows.camera",
  "microsoft.windowsalarms",
  "microsoft.windows.soundrecorder",
  "microsoft.windowscommunicationsapps",
  "olk",
  "msteams",
  "microsoft.todo",
  "microsoftedge",
  "gamebar",
  "xboxpcapp",
  "xboxapp",
  "winstore.app",
  "music.ui",
  "video.ui",
  "microsoft.bingweather",
  "microsoft.bingnews",
  "paintdotnet",
  "snippingtool",
  "mspaint",
  "skype",
  "vlc",
  "deezer",
  "itunes",
]);
export const scanMaster = () => scan([...optional]);
export function candidates(
  processes: Proc[],
  safe: string[],
  held: string[],
  running: number,
) {
  const blocked = new Set(safe);
  for (const p of processes)
    if (held.includes(p.key) || p.id === running) blocked.add(p.name);
  return processes
    .filter(
      (p) =>
        optional.has(p.name) &&
        !blocked.has(p.name) &&
        p.window &&
        p.id > 1 &&
        p.key.startsWith(p.id + "-") &&
        /^\d+-\d+$/.test(p.key),
    )
    .sort((a, b) => (b.memory || 0) - (a.memory || 0));
}
export async function closeApps(
  selected: Proc[],
  safe: string[],
  held: string[],
  running: number,
) {
  if (!win || running) throw Error("Pulse Master");
  const fresh = candidates(await scanMaster(), safe, held, running);
  const targets = selected.filter((p) =>
    fresh.some((x) => x.key === p.key && x.name === p.name),
  );
  if (!targets.length) throw Error("Pulse Master");
  const data = targets
    .map((p) => "@{id=" + p.id + ";name='" + p.name + "';key='" + p.key + "'}")
    .join(",");
  const output = await shell(`
$apps=@(${data})
$sent=@()
foreach($app in $apps){
try{
$p=Get-Process -Id $app.id
$handle=$p.Handle
if($p.ProcessName -eq $app.name -and "$($p.Id)-$($p.StartTime.ToFileTimeUtc())" -eq $app.key -and $p.MainWindowHandle -ne 0 -and $p.CloseMainWindow()){$sent+=$app.key}
}catch{}
}
ConvertTo-Json -Compress -InputObject $sent`);
  const sent: string[] = JSON.parse(output);
  if (sent.length) await new Promise((resolve) => setTimeout(resolve, 2200));
  const processes = await scanMaster();
  const closed = targets.filter(
    (p) => sent.includes(p.key) && !processes.some((x) => x.key === p.key),
  );
  return {
    processes,
    closed: closed.map((p) => p.name),
    remaining: selected.filter((p) => !closed.includes(p)).map((p) => p.name),
  };
}
