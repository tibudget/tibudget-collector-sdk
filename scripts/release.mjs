import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";

const directory = fileURLToPath(new URL("../", import.meta.url));

function run(command, args, capture = false) {
  const result = spawnSync(command, args, {
    cwd: directory,
    encoding: "utf8",
    stdio: capture ? ["ignore", "pipe", "pipe"] : "inherit"
  });
  if (result.error || result.status !== 0) {
    throw new Error(`${command} ${args.join(" ")} failed.${capture ? ` ${result.stderr || ""}` : ""}`, { cause: result.error });
  }
  return capture ? result.stdout.trim() : "";
}

function parts(version) {
  if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version)) {
    throw new Error(`Invalid version: ${version}. Use a stable version such as 2.1.0.`);
  }
  const values = version.split(".").map(Number);
  if (!values.every(Number.isSafeInteger)) throw new Error("Version components are too large.");
  return values;
}

function compare(left, right) {
  const a = parts(left);
  const b = parts(right);
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

function clean() {
  if (run("git", ["status", "--porcelain", "--untracked-files=all"], true)) {
    throw new Error("Commit and push your changes before releasing; the working tree must be clean.");
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length > 1) throw new Error("Usage: npm run release -- [X.Y.Z]");
  clean();
  const branch = run("git", ["symbolic-ref", "--quiet", "--short", "HEAD"], true);
  run("git", ["fetch", "origin", `+refs/heads/${branch}:refs/remotes/origin/${branch}`, "--tags"]);
  const originalCommit = run("git", ["rev-parse", "HEAD"], true);
  if (originalCommit !== run("git", ["rev-parse", `refs/remotes/origin/${branch}`], true)) {
    throw new Error(`Push or synchronize branch ${branch} with origin before releasing.`);
  }
  // Query origin directly: local-only tags must not determine the published version.
  const remoteTags = run("git", ["ls-remote", "--tags", "--refs", "origin"], true)
    .split("\n").map(line => line.split("refs/tags/")[1]).filter(Boolean);
  const versions = remoteTags.filter(tag => /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(tag))
    .map(tag => tag.slice(1)).sort(compare);
  const latest = versions.at(-1);
  const metadata = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
  parts(metadata.version);
  let proposed = metadata.version;
  if (latest) {
    const next = parts(latest);
    next[2] += 1;
    proposed = next.join(".");
    if (compare(metadata.version, proposed) > 0) proposed = metadata.version;
  }
  let version = args[0];
  if (!version) {
    if (!process.stdin.isTTY) throw new Error("Interactive input requires a terminal. Use npm run release -- X.Y.Z.");
    const terminal = createInterface({ input: process.stdin, output: process.stdout });
    try {
      console.log(`Latest remote release tag: ${latest ? `v${latest}` : "none"}`);
      version = (await terminal.question(`Version to release [${proposed}]: `)).trim() || proposed;
    } finally {
      terminal.close();
    }
  }
  parts(version);
  if ((latest && compare(version, latest) <= 0) || compare(version, metadata.version) < 0) {
    throw new Error("Choose a version newer than the remote release tags and at least the current package version.");
  }
  const tag = `v${version}`;
  if (run("git", ["tag", "--list", tag], true) || remoteTags.includes(tag)) {
    throw new Error(`Tag ${tag} already exists. Choose another version.`);
  }
  clean();
  console.log(`Preparing ${tag} on ${branch}. The release commit and tag will be pushed to origin.`);
  run("npm", ["ci"]);
  clean();
  if (run("git", ["rev-parse", "HEAD"], true) !== originalCommit) {
    throw new Error("HEAD changed during verification; release cancelled.");
  }
  run("npm", ["version", version, "--no-git-tag-version", "--ignore-scripts", "--allow-same-version"]);
  // prepack builds the bundle, checks syntax, runs Node/QuickJS tests and generates docs.
  run("npm", ["pack"]);
  run(process.execPath, ["scripts/verify-release.mjs", tag]);
  const allowed = new Set(["package.json", "package-lock.json", "src/version.js"]);
  const changed = run("git", ["diff", "--name-only", "HEAD"], true).split("\n").filter(Boolean);
  if (changed.some(path => !allowed.has(path)) || run("git", ["ls-files", "--others", "--exclude-standard"], true)) {
    throw new Error("Verification changed unexpected files. Review the working tree before retrying.");
  }
  run("git", ["add", "--", ...allowed]);
  run("git", ["commit", "--allow-empty", "-m", `Release ${tag}`]);
  clean();
  run("git", ["tag", "-a", tag, "-m", `Release ${tag}`]);
  try {
    // Atomic push prevents publishing a tag without its branch commit (or the reverse).
    run("git", ["push", "--atomic", "origin", `HEAD:refs/heads/${branch}`, `refs/tags/${tag}`]);
  } catch (error) {
    console.error(`The local release commit and ${tag} remain available. After resolving the push failure, retry:\ngit push --atomic origin HEAD:refs/heads/${branch} refs/tags/${tag}`);
    throw error;
  }
  const remote = run("git", ["remote", "get-url", "origin"], true);
  const repository = remote.match(/github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?$/)?.[1];
  console.log(`Pushed ${tag}. GitHub Actions will verify and publish the SDK package to npm.`);
  if (repository) console.log(`https://github.com/${repository}/actions/workflows/publish.yml\nhttps://www.npmjs.com/package/${metadata.name}/v/${version}`);
}

main().catch(error => {
  console.error(`Release failed: ${error.message}`);
  console.error("No automatic rollback was performed. Review git status and local tags before retrying.");
  process.exitCode = 1;
});
