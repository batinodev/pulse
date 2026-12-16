import { readFile, lstat, writeFile, rename, unlink } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { z } from "zod";
const hash = (data: Buffer | string) =>
  createHash("sha256").update(data).digest("hex");
const backup = z.strictObject({
  before: z.string().nullable(),
  after: z.string(),
});
async function content(path: string) {
  const stat = await lstat(path).catch((e) => {
    if (e.code === "ENOENT") return null;
    throw e;
  });
  if (!stat) return null;
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > 1048576)
    throw Error("Unsafe file");
  return readFile(path);
}
export async function applyFile(folder: string, text: string) {
  const path = join(folder, "dxvk.conf");
  const old = await content(path);
  const file = path + ".pulse.bak";
  await writeFile(
    file,
    JSON.stringify({
      before: old?.toString("base64") ?? null,
      after: hash(text),
    }),
    { flag: "wx", mode: 0o600 },
  );
  try {
    await writeFile(path + ".pulse.tmp", text, { flag: "wx" });
    await rename(path + ".pulse.tmp", path);
  } catch (e) {
    await unlink(file);
    throw e;
  }
}
export async function restoreFile(folder: string) {
  const path = join(folder, "dxvk.conf");
  const file = path + ".pulse.bak";
  const data = await content(file);
  if (!data) return false;
  const saved = backup.parse(JSON.parse(data.toString()));
  const current = await content(path);
  if (!current || hash(current) !== saved.after)
    throw Error("Conflict: dxvk.conf");
  if (saved.before === null) await unlink(path);
  else {
    await writeFile(path + ".pulse.tmp", Buffer.from(saved.before, "base64"), {
      flag: "wx",
    });
    await rename(path + ".pulse.tmp", path);
  }
  await unlink(file);
  return true;
}
