import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const host = "data:text/javascript," + encodeURIComponent(`
  export const io = {}, exec = (...args) => io.exec(...args);
  export const home = () => "", settings = () => ({}), window = () => ({ platform: "linux" });
`);
const hook = registerHooks({
  resolve: (name, ctx, next) => name === "herdr" ? { url: host, shortCircuit: true } : next(name, ctx),
});
const { listDir } = await import("../mods/kumi-files/disk.js").finally(() => hook.deregister());
const { io } = await import(host);

for (const shell of ["sh", "dash", "bash", "zsh"]) {
  const flags = shell === "zsh" ? ["--emulate", "sh"] : [];
  if (shell !== "sh" && spawnSync(shell, [...flags, "-c", ":"]).error) continue;

  test(`${shell}: missing, not a directory, empty and unreadable are distinct`, async t => {
    const dir = mkdtempSync(join(tmpdir(), "kumi-list-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    io.exec = async (program, args, { on }) => {
      assert.equal(program, "sh");
      assert.equal(on, "remote");
      const { status, stdout, stderr } = spawnSync(shell, [...flags, ...args], { encoding: "utf8" });
      return { code: status, stdout, stderr };
    };
    const list = path => listDir(path, "remote");
    assert.deepEqual(await list(dir), { entries: [], more: false });
    const file = join(dir, "plain"), locked = join(dir, "locked folder"), child = join(locked, "sub", "child");
    writeFileSync(file, "");
    mkdirSync(child, { recursive: true });
    symlinkSync("absent", join(dir, "broken"));
    assert.deepEqual((await list(dir)).entries.map(e => [e.name, e.dir, e.broken]), [
      ["locked folder", true, false], ["broken", false, true], ["plain", false, false],
    ]);
    for (const missing of [file, join(dir, "absent"), join(file, "sub"), join(dir, "broken")]) {
      await assert.rejects(list(missing), /no longer exists/i);
    }
    if (process.getuid?.() === 0 || process.platform === "win32") return;
    try {
      for (const mode of [0o111, 0o444, 0o000]) {
        chmodSync(locked, mode);
        await assert.rejects(list(locked), /permission/i);
      }
      await assert.rejects(list(child), /permission/i);
    } finally { chmodSync(locked, 0o755); }
  });
}

test("a remote without sh falls back to PowerShell and keeps unknown errors distinct", async () => {
  for (const [code, stderr, expected] of [[3, "", /no longer exists/i], [4, "", /permission/i], [1, "I/O failure", /I\/O failure/]]) {
    io.exec = async (program, _args, { on }) => {
      assert.equal(on, "remote");
      if (program === "sh") throw new Error("cannot start sh: program not found");
      assert.equal(program, "powershell");
      return { code, stderr };
    };
    await assert.rejects(listDir("C:/some folder", "remote"), expected);
  }
});
