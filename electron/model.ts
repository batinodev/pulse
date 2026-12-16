import { z } from "zod";
export const settings = z.strictObject({
  basalt: z.boolean().default(false),
  fg: z.boolean(),
  pool: z.boolean(),
  strip: z.boolean(),
  zero: z.boolean(),
  priority: z.boolean(),
  power: z.boolean(),
  cap: z.number().int().min(20).max(500),
  lod: z.enum(["Low", "Medium", "Ultra-Lite"]),
  mode: z.enum(["Balanced", "Aggressive"]),
  shared: z.number().int().min(0).max(16),
});
export type Settings = z.infer<typeof settings>;
export const defaults: Settings = {
  basalt: false,
  fg: true,
  pool: false,
  strip: false,
  zero: false,
  priority: true,
  power: false,
  cap: 60,
  lod: "Low",
  mode: "Balanced",
  shared: 0,
};
export const preset = z.strictObject({
  name: z.string().min(1).max(64),
  executable: z.string().regex(/^[\w .-]+$/),
  options: settings.omit({ zero: true, power: true, priority: true }).partial(),
});
export type Preset = z.infer<typeof preset>;
export type Proc = {
  id: number;
  name: string;
  key: string;
  window?: boolean;
  memory?: number;
};
export type Sample = {
  time: number;
  cpu: number;
  ram: number;
  total: number;
  gpu?: number;
  temp?: number;
  used?: number;
  size?: number;
  model?: string;
  driver?: string;
  clock?: number;
  frame?: number;
};
export type State = {
  games: string[];
  selected: string;
  options: Settings;
  presets: Preset[];
  logs: { time: string; key: string; detail: string; error: boolean }[];
  hardware?: import("./core/hardware").Hardware;
  library: import("./core/calibration").Profile[];
  active: string;
  rows: import("./core/tuning").Row[];
  plan?: ReturnType<typeof import("./core/calibration").calibrate>;
  installed: string[];
  timer: number;
  health: boolean;
  engine?: import("./core/engine").EngineStatus;
  review?: Proc[];
  masterResult?: { closed: string[]; remaining: string[]; delta: number };

  armed: boolean;
  running: number;
  frozen: string[];
  auto: string[];
  safe: string[];
  processes: Proc[];
  samples: Sample[];
  version: string;
  platform: string;
};
export type Bridge = {
  call: (
    action: string,
    arg?: unknown,
  ) => Promise<{
    success: boolean;
    message: string;
    details: State;
    error?: string;
  }>;
  listen: (fn: (s: State) => void) => void;
};
export function config(o: Settings) {
  const bias = { Low: 0.25, Medium: 0.5, "Ultra-Lite": 1 }[o.lod];
  return [
    ...(o.fg ? ["dxvk.maxFrameRate = " + o.cap] : []),
    ...(o.strip
      ? [
          "d3d11.samplerLodBias = " + bias,
          "d3d9.samplerLodBias = " + bias,
          "d3d11.maxTessFactor = " + (bias === 1 ? 8 : bias === 0.5 ? 16 : 32),
          "dxvk.enableGraphicsPipelineLibrary = Auto",
        ]
      : []),
    ...(o.pool
      ? [
          "dxvk.enableMemoryDefrag = True",
          "dxvk.trackPipelineLifetime = " +
            (o.mode === "Aggressive" ? "True" : "Auto"),
          "dxgi.maxSharedMemory = " + o.shared * 1024,
        ]
      : []),
  ].join("\n");
}
