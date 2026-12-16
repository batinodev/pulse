import type { Hardware } from "./hardware";
import { shell, win } from "./system";
import { z } from "zod";
const page = z.object({
  letter: z.string().regex(/^[A-Z]$/),
  initial: z.number().int().min(0).max(1048576),
  maximum: z.number().int().min(0).max(1048576),
});
const snapshot = z.object({ auto: z.boolean(), pages: z.array(page).max(26) });
export function pageTarget(h: Hardware, initial: number, maximum: number) {
  if (!win) return;
  const drive = h.disks
    .filter((d) => /^(NVMe|SATA) SSD$/i.test(d.type))
    .sort(
      (a, b) => Number(/^NVMe/i.test(b.type)) - Number(/^NVMe/i.test(a.type)),
    )
    .flatMap((d) => d.volumes)
    .find((v) => v.free >= maximum + 10240 && /^[A-Z]$/.test(v.letter));
  const target = !drive
    ? "?"
    : JSON.stringify({
        auto: false,
        pages: [{ letter: drive.letter, initial, maximum }],
      });
  return {
    id: "page",
    admin: true,
    group: 2,
    target,
    read: async () => {
      const state = snapshot.parse(
        JSON.parse(
          await shell(String.raw`
$auto=(Get-CimInstance Win32_ComputerSystem).AutomaticManagedPagefile
$pages=@(Get-CimInstance Win32_PageFileSetting | Sort-Object Name | ForEach-Object {
if($_.Name -notmatch '^[A-Z]:\\pagefile\.sys$'){throw 'Path'}
@{letter=$_.Name.Substring(0,1).ToUpper();initial=$_.InitialSize;maximum=$_.MaximumSize}})
@{auto=$auto;pages=$pages}|ConvertTo-Json -Depth 4 -Compress`),
        ),
      );

      return JSON.stringify(state.auto ? { auto: true, pages: [] } : state);
    },
    write: async (v: string | number | null) => {
      if (typeof v !== "string") throw Error("page");
      const state = snapshot.parse(JSON.parse(v));
      const set =
        "Set-CimInstance -InputObject (Get-CimInstance Win32_ComputerSystem) -Property @{AutomaticManagedPagefile=$";
      if (state.auto) return shell(set + "true}");
      if (!state.pages.length) throw Error("page");
      const commands = state.pages
        .map(
          (p) => `
$name='${p.letter}:\\pagefile.sys'
$old=Get-CimInstance Win32_PageFileSetting|Where-Object Name -eq $name
$props=@{InitialSize=[uint32]${p.initial};MaximumSize=[uint32]${p.maximum}}
if($old){Set-CimInstance -InputObject $old -Property $props}else{$props.Name=$name;New-CimInstance Win32_PageFileSetting -Property $props|Out-Null}
`,
        )
        .join("\n");
      const names = state.pages
        .map((p) => "'" + p.letter + ":\\pagefile.sys'")
        .join(",");
      await shell(
        set +
          "false}\n" +
          commands +
          "\nGet-CimInstance Win32_PageFileSetting|Where-Object {@(" +
          names +
          ") -notcontains $_.Name}|Remove-CimInstance",
      );
    },
  };
}
