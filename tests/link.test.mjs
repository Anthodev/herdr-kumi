import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";

const root = fileURLToPath(new URL("../", import.meta.url));
const powerTools = [
  "hide-names", "toast-names", "pane-menu", "machine-stats", "back-and-forward",
  "quick-actions", "project-search", "go-to", "go-to-file", "editor-links",
  "file-editor", "agent-usage", "powertools-settings",
];

function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), "kumi install "));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  return {
    home,
    install(...mods) {
      for (const mod of mods) {
        const dir = join(home, "mods", mod);
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, "mod.json"), "{}");
      }
    },
    run() {
      return execFileSync("sh", [join(root, "link.sh")], {
        env: { ...process.env, HERDR_APP_HOME: home },
        encoding: "utf8",
      });
    },
  };
}

test("links the checkout version under Kumi's own name", t => {
  const { home, run } = fixture(t);
  const version = join(home, "kumi-version");
  run();
  assert.equal(readlinkSync(version), join(root, "VERSION"));
  assert.equal(readFileSync(version, "utf8"), readFileSync(join(root, "VERSION"), "utf8"));
  rmSync(version);
  writeFileSync(version, "keep this file");
  run();
  assert.equal(readFileSync(version, "utf8"), "keep this file");
});

test("suggests the missing companions by upstream project and leaves them uninstalled", t => {
  const { home, install, run } = fixture(t);
  install("hide-names");
  const report = run();
  assert.match(report, /Missing companion mods/);
  assert.match(report, /Herdr Power Tools.*https:\/\/github\.com\/stefanoginella\/herdr-powertools.*\n.*toast-names/);
  assert.match(report, /Herdr Roundup.*https:\/\/github\.com\/carstenlucke\/herdr-roundup.*\n.*roundup-preview/);
  assert.doesNotMatch(report, /\b(?:hide-names|herdr-jj|gitlab-reviews)\b/);
  assert.throws(() => readFileSync(join(home, "mods", "roundup-preview", "mod.json")), { code: "ENOENT" });
  for (const [file, title] of [["herdr-kumi.json", "kumi"], ["herdr-kumi-glass.json", "kumi Glass"]]) {
    const link = join(home, "layouts", file);
    assert.equal(readlinkSync(link), join(root, "layouts", file));
    assert.equal(JSON.parse(readFileSync(link, "utf8")).title, title);
  }
});

test("does not suggest anything when all companions are installed, without suggesting the Jujutsu or GitLab panels", t => {
  const { home, install, run } = fixture(t);
  install(...powerTools, "roundup-preview");
  writeFileSync(join(home, "keys.json"), "existing keys");
  assert.doesNotMatch(run(), /Missing companion mods|herdr-jj|gitlab-reviews/);
  assert.equal(readFileSync(join(home, "keys.json"), "utf8"), "existing keys");
});
