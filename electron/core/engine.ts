import { join } from "node:path";
import { run, sys } from "./system";
import { Journal } from "./tuning";

export const plans = {
  performance: "8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c",
  normal: "381b4222-f694-41f0-9685-ff5bb260df2e",
  saver: "a1841308-3541-4fab-bc81-f71556f20b4a",
};
export type Mode = keyof typeof plans;
const modes = Object.keys(plans) as Mode[];
const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
const command = (...args: string[]) => run(join(sys, "powercfg.exe"), ...args);
const policies = {
  performance: {
    PROCTHROTTLEMIN: [100, 50],
    PROCTHROTTLEMAX: [100, 100],
    PERFBOOSTMODE: [2, 2],
  },
  saver: {
    PROCTHROTTLEMIN: [5, 5],
    PROCTHROTTLEMAX: [75, 60],
    PERFBOOSTMODE: [0, 0],
  },
};
export function indices(output: string) {
  const values = output.match(/0x[\da-f]+/gi);
  if (!values || values.length < 2) throw Error("powercfg");
  return values.slice(-2).map(Number);
}
export class Engine {
  private journal: Journal;
  constructor(
    file: string,
    private exec = command,
  ) {
    this.journal = new Journal(file);
  }
  async active() {
    const id = (await this.exec("/getactivescheme"))
      .toLowerCase()
      .match(/[\da-f-]{36}/)?.[0];
    if (!id || !uuid.test(id)) throw Error("powercfg");
    return id;
  }
  private async activate(id: unknown) {
    if (typeof id !== "string" || !uuid.test(id)) throw Error("GUID");
    await this.exec("/setactive", id);
    if ((await this.active()) !== id) throw Error("powercfg");
  }
  private async limits(id: string, key: string) {
    return indices(await this.exec("/qh", id, "SUB_PROCESSOR", key));
  }
  private async open(mode: Mode) {
    const settings = (["performance", "saver"] as const).flatMap((name) =>
      Object.entries(policies[name]).flatMap(([key, pair]) =>
        pair.map((target, index) => {
          const plan = plans[name];
          const source = index ? "dc" : "ac";
          return {
            id: name + "." + key + "." + source,
            admin: false,
            group: 0,
            target,
            read: async () => (await this.limits(plan, key))[index],
            write: async (value: unknown) => {
              if (typeof value !== "number" || value < 0 || value > 100)
                throw Error(key);
              await this.exec(
                "/set" + source + "valueindex",
                plan,
                "SUB_PROCESSOR",
                key,
                String(value),
              );
            },
          };
        }),
      ),
    );
    await this.journal.open([
      ...settings,
      {
        id: "active",
        admin: false,
        group: 0,
        target: plans[mode],
        read: () => this.active(),
        write: (value) => this.activate(value),
      },
    ]);
    return settings.filter((item) => item.id.startsWith(mode + "."));
  }
  async status() {
    const id = await this.active();
    const list = (await this.exec("/list")).toLowerCase();
    const available = modes.filter((m) => list.includes(plans[m]));
    const mode = modes.find((m) => plans[m] === id);
    const [min, max] = await Promise.all(
      ["PROCTHROTTLEMIN", "PROCTHROTTLEMAX"].map((k) =>
        this.limits(id, k).catch(() => [] as number[]),
      ),
    );
    await this.open("normal");
    return { id, mode, available, min, max, saved: this.journal.hasChanges() };
  }
  async restore() {
    await this.open("normal");
    if (!this.journal.hasChanges()) return;
    await this.journal.revert();
    await this.activate(await this.active());
  }
  async switch(mode: Mode) {
    const before = await this.status();
    if (!before.available.includes(mode)) throw Error("powercfg");
    const items = await this.open(mode);
    for (const item of items) await item.read();
    if (before.saved) await this.restore();
    await this.open(mode);
    try {
      for (const item of items)
        if ((await item.read()) !== item.target)
          await this.journal.change(item.id);
      if ((await this.active()) !== plans[mode])
        await this.journal.change("active");
      else await this.activate(plans[mode]);
      for (const item of items)
        if ((await item.read()) !== item.target) throw Error(item.id);
    } catch (error) {
      await this.restore();
      throw error;
    }
  }
}
export type EngineStatus = Awaited<ReturnType<Engine["status"]>>;
