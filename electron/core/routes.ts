import { z } from "zod";
import { settings, defaults } from "../model";
const none = z.undefined();
const key = z.string().min(1).max(32768);
const processKey = z.string().regex(/^\d+-\d+$/);
const routes = {
  engine: z.enum(["performance", "normal", "saver"]),
  restoreEngine: none,
  master: none,
  closeApps: z.array(processKey).min(1).max(100),
  read: none,
  min: none,
  max: none,
  close: none,
  health: none,
  scan: none,
  admin: none,
  launch: none,
  pick: none,
  discover: none,
  select: key,
  arm: none,
  options: settings,
  preset: z.string().regex(/^[a-z0-9-]*$/),
  install: none,
  remove: none,
  release: none,
  revert: none,
  clear: none,
  apply: key,
  undo: key,
  clean: none,
  standby: none,
  trim: none,
  purge: none,
  timer: z.union([z.literal(0), z.literal(0.5), z.literal(1)]),
  safe: processKey,
  auto: processKey,
  freeze: processKey,
  resume: processKey,
  isolate: processKey,
};
export function validate(action: string, arg: unknown) {
  if (
    !Object.hasOwn(routes, action) ||
    !routes[action as keyof typeof routes].safeParse(arg).success
  )
    throw Error("IPC");
}
export function verifyRoutes() {
  for (const [action, parser] of Object.entries(routes)) {
    if (parser.safeParse(null).success) throw Error(action);
    const arg =
      action === "engine"
        ? "normal"
        : action === "closeApps"
          ? ["10-100"]
          : parser === key
            ? "system"
            : parser === processKey
              ? "10-100"
              : action === "timer"
                ? 0
                : action === "preset"
                  ? ""
                  : action === "options"
                    ? defaults
                    : undefined;
    validate(action, arg);
  }
}
