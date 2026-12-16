import { z } from "zod";
export const profile = z.strictObject({
  id: z.string().regex(/^[a-z0-9-]+$/),
  en: z.string().min(1),
  tr: z.string().min(1),
  title: z.string().min(1),
  cap: z.number().int().min(30).max(360),
  fraction: z.number().min(0.25).max(0.85),
  commit: z.number().int().min(8192).max(65536),
  reserve: z.number().int().min(1).max(4),
  engine: z.enum(["ue", "dxvk", "source", "native"]),
});
export type Profile = z.infer<typeof profile>;
export function calibrate(
  p: Profile,
  ram: number,
  vram: number,
  cores: number,
  threads: number,
) {
  const pool =
    vram > 0 ? Math.floor(Math.min(vram * p.fraction, ram * 0.4) / 64) * 64 : 0;
  const workers = Math.max(
    1,
    Math.min(threads - p.reserve, cores || threads, Math.floor(ram / 1536)),
  );
  const initial = Math.max(2048, Math.ceil((p.commit - ram) / 1024) * 1024);
  const maximum = Math.max(initial + 4096, Math.min(32768, initial * 2));
  const cap =
    p.engine === "source"
      ? p.cap
      : Math.min(
          p.cap,
          ram < 7500 || (vram > 0 && vram < 4000)
            ? 45
            : ram < 12000 || workers < 4
              ? 60
              : p.cap,
        );
  const flags =
    p.engine === "ue"
      ? [
          "-ExecCmds=t.MaxFPS " +
            cap +
            (pool ? ",r.Streaming.PoolSize " + pool : ""),
        ]
      : p.engine === "source"
        ? ["+fps_max", String(cap)]
        : [];
  return {
    pool,
    workers,
    initial,
    maximum,
    cap,
    flags,
    dxvk:
      [
        "dxvk.maxFrameRate = " + cap,
        "dxvk.numCompilerThreads = " + workers,
        ...(pool ? ["dxgi.maxDeviceMemory = " + pool] : []),
      ].join("\n") + "\n",
  };
}
