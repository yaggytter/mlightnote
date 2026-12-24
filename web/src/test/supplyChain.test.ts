import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Supply-chain rules that a routine update can quietly undo (APP_DESIGN.md §16.6).
const ROOT = path.resolve(__dirname, "../../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

interface LockEntry {
  resolved?: string;
  integrity?: string;
  link?: boolean;
  dependencies?: Record<string, string>;
}
const locked = JSON.parse(read("package-lock.json")).packages as Record<string, LockEntry>;
const packages = Object.entries(locked).filter(([name, p]) => name.includes("node_modules/") && !p.link);

/** Looks a dependency up the way Node does: nearest node_modules first. */
function isLocked(from: string, name: string): boolean {
  const parts = from.split("/node_modules/");
  return parts.some((_, i) => `${parts.slice(0, parts.length - i).join("/node_modules/")}/node_modules/${name}` in locked) || `node_modules/${name}` in locked;
}

describe("supply chain", () => {
  it("locks every package to the npm registry with a checksum", () => {
    const loose = packages.filter(([, p]) => !p.resolved?.startsWith("https://registry.npmjs.org/") || !p.integrity);
    expect(loose.map(([name]) => name)).toEqual([]);
  });

  it("has no gaps in the lockfile, which npm audit would silently skip", () => {
    const missing = packages.flatMap(([from, p]) => Object.keys(p.dependencies ?? {}).filter((d) => !isLocked(from, d)).map((d) => `${from} -> ${d}`));
    expect(missing).toEqual([]);
  });

  it("never runs dependencies' install scripts", () => {
    expect(read(".npmrc")).toMatch(/^ignore-scripts=true$/m);
  });

  it("depends on exact versions", () => {
    const manifests = ["package.json", "web/package.json"].map((f) => JSON.parse(read(f)));
    const versions = manifests.flatMap((m) => Object.values<string>({ ...m.dependencies, ...m.devDependencies }));
    expect(versions.filter((v) => !/^\d+\.\d+\.\d+$/.test(v))).toEqual([]);
  });

  it("pins CI actions to a commit and base images to a digest", () => {
    const actions = [...read(".github/workflows/ci.yml").matchAll(/uses:\s*(\S+)/g)].map((m) => m[1]);
    expect(actions.filter((a) => !/@[0-9a-f]{40}$/.test(a))).toEqual([]);
    const images = [...read("deploy/web.Dockerfile").matchAll(/^FROM\s+(\S+)/gm)].map((m) => m[1]);
    expect(images.filter((i) => !/@sha256:[0-9a-f]{64}$/.test(i))).toEqual([]);
  });
});
