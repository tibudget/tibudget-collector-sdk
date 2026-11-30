import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, writeFile, copyFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const childEnvironment = { ...process.env, npm_config_audit: "false", npm_config_fund: "false" };
// Child Node processes are CLI tools, not workers of the parent test runner.
delete childEnvironment.NODE_TEST_CONTEXT;

function command(cwd, executable, args) {
  const result = spawnSync(executable, args, {
    cwd, encoding: "utf8", env: childEnvironment
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, `${executable}: ${result.stdout}\n${result.stderr}`);
  return result.stdout.trim();
}

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), "collector-release-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const remote = join(root, "remote.git");
  const work = join(root, "work");
  await mkdir(work);
  command(root, "git", ["init", "--bare", remote]);
  command(work, "git", ["init", "-b", "main"]);
  command(work, "git", ["config", "user.name", "Release test"]);
  command(work, "git", ["config", "user.email", "release@example.invalid"]);
  await mkdir(join(work, "scripts"));
  await mkdir(join(work, "src"));
  for (const file of ["release.mjs", "verify-release.mjs"]) {
    await copyFile(new URL(`../scripts/${file}`, import.meta.url), join(work, "scripts", file));
  }
  const metadata = {
    name: "release-fixture", version: "1.0.0", author: "Test", private: true,
    scripts: { check: 'node -e ""', test: 'node -e ""', build: "node scripts/build.mjs", prepack: "npm run build && npm run check && npm test" }
  };
  await writeFile(join(work, "package.json"), JSON.stringify(metadata));
  await writeFile(join(work, "package-lock.json"), JSON.stringify({
    name: metadata.name, version: metadata.version, lockfileVersion: 3,
    packages: { "": { name: metadata.name, version: metadata.version } }
  }));
  await writeFile(join(work, "src/version.js"), 'export const SDK_VERSION = "1.0.0";\n');
  await writeFile(join(work, "package.json"), JSON.stringify({ ...metadata, type: "module" }));
  await writeFile(join(work, ".gitignore"), "node_modules/\ndist/\n*.tgz\n");
  await writeFile(join(work, "scripts/build.mjs"), `
import { readFileSync, writeFileSync } from "node:fs";
const p = JSON.parse(readFileSync("package.json"));
writeFileSync("src/version.js", "export const SDK_VERSION = " + JSON.stringify(p.version) + ";");
`);
  command(work, "git", ["add", "."]);
  command(work, "git", ["commit", "-m", "Initial"]);
  command(work, "git", ["remote", "add", "origin", remote]);
  command(work, "git", ["tag", "v1.0.0"]);
  command(work, "git", ["push", "origin", "main", "v1.0.0"]);
  return { work, remote };
}

function release(work, args) {
  return spawnSync(process.execPath, ["scripts/release.mjs", ...args], {
    cwd: work, encoding: "utf8", env: childEnvironment
  });
}

test("release commits matching metadata and atomically pushes the branch and annotated tag", async t => {
  const { work, remote } = await fixture(t);
  const result = release(work, ["1.0.1"]);
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  command(work, process.execPath, ["scripts/verify-release.mjs", "v1.0.1"]);
  assert.equal(command(work, "git", ["status", "--porcelain"]), "");
  assert.equal(command(work, "git", ["cat-file", "-t", "v1.0.1"]), "tag");
  assert.equal(command(remote, "git", ["rev-parse", "main"]), command(remote, "git", ["rev-parse", "v1.0.1^{}"]));
  assert.equal(JSON.parse(await readFile(join(work, "package.json"))).version, "1.0.1");
});

test("release refuses dirty trees, existing tags, invalid versions and missing noninteractive versions", async t => {
  const { work } = await fixture(t);
  for (const args of [["1.0.0"], ["1.0.2-beta.1"], ["--help"], []]) {
    const result = release(work, args);
    assert.equal(result.status, 1);
    assert.equal(command(work, "git", ["status", "--porcelain"]), "");
  }
  await writeFile(join(work, "untracked.txt"), "unfinished");
  const result = release(work, ["1.0.1"]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /working tree must be clean/);
});

test("release refuses unpushed commits and leaves failed verification unpublished", async t => {
  const { work, remote } = await fixture(t);
  const path = join(work, "package.json");
  const metadata = JSON.parse(await readFile(path));
  metadata.scripts.test = 'node -e "process.exit(1)"';
  await writeFile(path, JSON.stringify(metadata));
  command(work, "git", ["add", "."]);
  command(work, "git", ["commit", "-m", "Failing check"]);
  assert.match(release(work, ["1.0.1"]).stderr, /synchronize branch/);
  command(work, "git", ["push", "origin", "main"]);
  assert.equal(release(work, ["1.0.1"]).status, 1);
  assert.equal(command(remote, "git", ["tag", "--list", "v1.0.1"]), "");
  assert.equal(JSON.parse(await readFile(path)).version, "1.0.1");
});

test("metadata verification rejects a tag or lockfile that differs from the package", async t => {
  const { work } = await fixture(t);
  const result = spawnSync(process.execPath, ["scripts/verify-release.mjs", "v9.0.0"], { cwd: work, env: childEnvironment });
  assert.equal(result.status, 1);
  const path = join(work, "package-lock.json");
  const lock = JSON.parse(await readFile(path));
  lock.packages[""].version = "9.0.0";
  await writeFile(path, JSON.stringify(lock));
  assert.equal(spawnSync(process.execPath, ["scripts/verify-release.mjs", "v1.0.0"], { cwd: work, env: childEnvironment }).status, 1);
});

test("interactive release proposes the next remote patch and accepts an edited version", async t => {
  for (const answer of ["\n", "2.0.0\n"]) {
    const { work } = await fixture(t);
    command(work, "git", ["tag", "v1.2.8"]);
    command(work, "git", ["push", "origin", "v1.2.8"]);
    command(work, "git", ["tag", "v9.0.0"]);
    const result = spawnSync(process.execPath, ["--input-type=module", "--eval",
      "process.stdin.isTTY = true; await import('./scripts/release.mjs');"], {
      cwd: work, encoding: "utf8", env: childEnvironment, input: answer
    });
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    assert.match(result.stdout, /Version to release \[1\.2\.9\]/);
    const expected = answer.trim() || "1.2.9";
    assert.equal(JSON.parse(await readFile(join(work, "package.json"))).version, expected);
  }
});

test("a rejected atomic push leaves the remote unchanged and prints a recovery command", async t => {
  const { work, remote } = await fixture(t);
  const original = command(remote, "git", ["rev-parse", "main"]);
  await writeFile(join(remote, "hooks/pre-receive"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  const result = release(work, ["1.0.1"]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /git push --atomic origin HEAD:refs\/heads\/main refs\/tags\/v1\.0\.1/);
  assert.equal(command(remote, "git", ["rev-parse", "main"]), original);
  assert.equal(command(remote, "git", ["tag", "--list", "v1.0.1"]), "");
  assert.equal(command(work, "git", ["cat-file", "-t", "v1.0.1"]), "tag");
});
