import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Engine, plans, indices } from "../electron/core/engine";
import { validate } from "../electron/core/routes";
import { candidates } from "../electron/core/master";
test("Power index parsing rejects ambiguous output", () => {
  assert.deepEqual(indices("0x00000000 AC 0x0000004B DC 0x0000003c"), [75, 60]);
  assert.throws(() => indices("0x00000000"));
  assert.throws(() => validate("engine", "custom"));
  assert.throws(() => validate("closeApps", ["12;34"]));
  assert.throws(() => validate("closeApps", []));
});
test("Master excludes protected apps, held apps, games, background children and services", () => {
  const processes = [
    "chrome",
    "msedge",
    "spotify",
    "explorer",
    "lsass",
    "firefox",
    "discord",
    "ms-teams",
  ].map((name, i) => ({
    name,
    id: 10 + i,
    key: 10 + i + "-1",
    window: i !== 6,
  }));
  assert.deepEqual(
    candidates(processes, ["chrome"], ["11-1"], 12).map((p) => p.name),
    ["firefox", "ms-teams"],
  );
});
test("Power mode transitions preserve both power sources and recover on write failure", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "pulse-power-"));
  t.after(() => rm(dir, { recursive: true }));
  const file = join(dir, "engine.pulse.bak");
  let active = plans.normal;
  let denied = false;
  const settings = new Map<string, number[]>();
  const exec = async (...args: string[]) => {
    const [op, plan, , key, value] = args;
    if (op === "/getactivescheme") return active;
    if (op === "/list") return Object.values(plans).join(" ");
    if (op === "/setactive") {
      active = plan;
      return "";
    }
    const id = plan + key;
    const pair =
      settings.get(id) ??
      (key === "PROCTHROTTLEMAX"
        ? [100, 100]
        : key === "PERFBOOSTMODE"
          ? [2, 2]
          : [5, 5]);
    if (op === "/qh") return pair.map((n) => "0x" + n.toString(16)).join(" ");
    if (denied && value === "60") throw Error("denied");
    pair[op === "/setacvalueindex" ? 0 : 1] = Number(value);
    settings.set(id, pair);
    return "";
  };
  const engine = new Engine(file, exec);
  await engine.switch("saver");
  assert.deepEqual((await engine.status()).max, [75, 60]);
  await engine.switch("performance");
  assert.equal(active, plans.performance);
  assert.deepEqual((await engine.status()).min, [100, 50]);
  assert.deepEqual(settings.get(plans.saver + "PROCTHROTTLEMAX"), [100, 100]);
  await new Engine(file, exec).restore();
  assert.equal(active, plans.normal);
  assert.deepEqual(settings.get(plans.performance + "PROCTHROTTLEMIN"), [5, 5]);
  denied = true;
  await assert.rejects(engine.switch("saver"));
  assert.deepEqual(settings.get(plans.saver + "PROCTHROTTLEMAX"), [100, 100]);
  assert.equal((await engine.status()).saved, false);
});
