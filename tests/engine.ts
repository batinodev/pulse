import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtemp,
  writeFile,
  mkdir,
  readFile,
  rm,
  realpath,
  readdir,
  link,
} from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { defaults, config, preset, settings } from "../electron/model";
import { purge, win, sample } from "../electron/core/system";
import { hold } from "../electron/core/session";
test("standby module set emits no overrides", () =>
  assert.equal(config({ ...defaults, fg: false }), ""));
test("cap and bias match DXVK limits", () => {
  const c = config({
    ...defaults,
    strip: true,
    lod: "Ultra-Lite",
    pool: true,
    shared: 3,
  });
  assert.match(c, /d3d11.samplerLodBias = 1/);
  assert.match(c, /dxvk.maxFrameRate = 60/);
  assert.match(c, /dxgi.maxSharedMemory = 3072/);
});
test("presets cannot provide commands, OS actions or paths", () => {
  for (const options of [
    { priority: true },
    { zero: true },
    { power: true },
    { command: "x" },
    { cap: 1000 },
  ])
    assert.throws(() => preset.parse({ name: "x", executable: "x", options }));
  assert.throws(() =>
    preset.parse({ name: "x", executable: "../x", options: {} }),
  );
  assert.throws(() => settings.parse({ ...defaults, cap: 0 }));
});
test("community profiles validate", async () => {
  for (const file of await readdir("profiles/community"))
    preset.parse(
      JSON.parse(await readFile(join("profiles/community", file), "utf8")),
    );
});
test("refuse critical process", async () => {
  await assert.rejects(hold({ id: 1, name: "system", key: "1-1" }, () => {}));
});
test("sample live host", async () => {
  const data = await sample();
  assert.ok(
    data.total >= data.ram && data.ram > 0 && data.cpu >= 0 && data.cpu <= 100,
  );
});
test("purge counts deleted bytes and skips hard links and siblings", async () => {
  const base = await realpath(await mkdtemp(join(tmpdir(), "pulse-cache-")));
  const key = win ? "LOCALAPPDATA" : "XDG_CACHE_HOME";
  const old = process.env[key];
  try {
    const dir = join(base, win ? "D3DSCache" : "mesa_shader_cache");
    await mkdir(dir);
    await writeFile(join(dir, "test"), "123456");
    await writeFile(join(base, "outside"), "safe");
    await link(join(base, "outside"), join(dir, "alias"));
    process.env[key] = base;
    const result = await purge();
    assert.equal(result.bytes, 6);
    assert.equal(result.files, 1);
    assert.equal(await readFile(join(dir, "alias"), "utf8"), "safe");
  } finally {
    if (old === undefined) delete process.env[key];
    else process.env[key] = old;
    await rm(base, { recursive: true });
  }
});
import "./extra";
import "./power";
