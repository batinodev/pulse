import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, readFile, rm, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { profile, calibrate } from "../electron/core/calibration";
import { applyFile, restoreFile } from "../electron/core/files";
import { Journal } from "../electron/core/tuning";
import { dictionary } from "../src/language";
test("all preset tiers and translations", async () => {
  const ids = new Set();
  for (const file of await readdir("profiles/presets")) {
    if (file === "schema.json") continue;
    const p = profile.parse(
      JSON.parse(await readFile(join("profiles/presets", file), "utf8")),
    );
    assert(!ids.has(p.id));
    ids.add(p.id);
    for (const vram of [0, 4096, 6144, 8192, 12288])
      for (const ram of [8192, 16384, 32768]) {
        const a = calibrate(p, ram, vram, 4, 8);
        assert(a.workers > 0 && a.workers <= 4);
        assert(a.pool <= vram && a.maximum > a.initial);
        if (!vram) assert(!a.dxvk.includes("maxDeviceMemory"));
      }
  }
  assert(ids.size >= 10);
  for (const pair of Object.values(dictionary))
    assert(
      pair.length === 2 && pair.every((s) => s.trim() && !s.includes("�")),
    );
});
test("dxvk backup preserves original bytes, rejects conflicts and removes new files", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "pulse-files-"));
  t.after(() => rm(dir, { recursive: true }));
  const file = join(dir, "dxvk.conf");
  await applyFile(dir, "one");
  await restoreFile(dir);
  await assert.rejects(readFile(file));
  const bytes = Buffer.from([0, 255, 13, 10]);
  await writeFile(file, bytes);
  await applyFile(dir, "two");
  await assert.rejects(applyFile(dir, "three"));
  await writeFile(file, "external");
  await assert.rejects(restoreFile(dir));
  assert.equal(await readFile(file, "utf8"), "external");
  await writeFile(file, "two");
  await restoreFile(dir);
  assert.deepEqual(await readFile(file), bytes);
});
test("rollback survives restart and detects outside changes", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "pulse-journal-"));
  t.after(() => rm(dir, { recursive: true }));
  const file = join(dir, "system.pulse.bak");
  let value: number | string | null = null;
  const item = {
    id: "setting",
    target: 5,
    admin: false,
    group: 2,
    read: async () => value,
    write: async (v: typeof value) => {
      assert.ok(await readFile(file));
      value = v;
    },
  };
  const journal = new Journal(file);
  await journal.open([item]);
  await journal.change("setting");
  assert.equal(value, 5);
  const recovered = new Journal(file);
  await recovered.open([item]);
  value = 7;
  await assert.rejects(recovered.revert());
  assert.equal(value, 7);
  value = 5;
  await recovered.revert();
  assert.equal(value, null);
  await recovered.open([
    {
      ...item,
      write: async (v) => {
        value = v;
        if (v === 5) throw Error("write");
      },
    },
  ]);
  await assert.rejects(recovered.change("setting"));
  assert.equal(value, null);
  assert.deepEqual(JSON.parse(await readFile(file, "utf8")), {});
});
import { validate, verifyRoutes } from "../electron/core/routes";
test("IPC contracts reject unknown actions and malformed targets", () => {
  verifyRoutes();
  assert.throws(() => validate("shell", "dir"));
  assert.throws(() => validate("freeze", "0;exit"));
  assert.throws(() => validate("timer", 0.01));
  assert.throws(() => validate("apply", {}));
});
