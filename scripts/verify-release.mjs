import { readFile } from "node:fs/promises";
import { SDK_VERSION } from "../src/version.js";

const read = async path => JSON.parse(await readFile(new URL(`../${path}`, import.meta.url), "utf8"));
const metadata = await read("package.json");
const lock = await read("package-lock.json");
const tag = process.argv[2];
if (!tag || !/^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(tag)
  || tag !== `v${metadata.version}` || SDK_VERSION !== metadata.version
  || lock.version !== metadata.version || lock.packages[""].version !== metadata.version) {
  throw new Error("Release tag, package, lockfile and SDK_VERSION must have matching stable versions.");
}
console.log(`Verified SDK release metadata for ${tag}.`);
