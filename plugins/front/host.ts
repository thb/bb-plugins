// Entrée host : tourne sur la machine, trouve les fronts React et les
// analyse. Lecture seule — rien n'est exécuté, rien n'est écrit.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, normalize, relative, resolve } from "node:path";
import { experimental_defineHostEntry } from "@get-bb/plugin-sdk/host";
import { hostContract, type FrontApp } from "./contract.ts";
import { readFront } from "./reader.ts";

function expandHome(path: string): string {
  if (path === "~") return homedir();
  if (path.startsWith("~/")) return join(homedir(), path.slice(2));
  return path;
}

const SKIP = new Set(["node_modules", "dist", "build", "coverage", "vendor", "tmp", "public"]);

function readPackage(path: string): Record<string, unknown> | null {
  try {
    return JSON.parse(readFileSync(join(path, "package.json"), "utf8")) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function isReactFront(path: string): string | null {
  const pkg = readPackage(path);
  if (!pkg || !existsSync(join(path, "src"))) return null;
  const deps = { ...(pkg.dependencies as object | undefined), ...(pkg.devDependencies as object | undefined) } as Record<string, string>;
  if (!deps.react || deps["react-native"] || deps.expo) return null;
  return typeof pkg.name === "string" ? pkg.name : null;
}

function childDirs(path: string): string[] {
  try {
    return readdirSync(path, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith(".") && !SKIP.has(entry.name))
      .map((entry) => join(path, entry.name));
  } catch {
    return [];
  }
}

function discover(seeds: string[]): { root: string; name: string }[] {
  const found = new Map<string, string>();
  const check = (path: string) => {
    const name = isReactFront(path);
    if (name !== null) found.set(path, name);
    return name !== null;
  };
  for (const seed of seeds) {
    const path = expandHome(seed);
    if (!existsSync(path)) continue;
    if (check(path)) continue;
    for (const child of childDirs(path)) {
      if (check(child)) continue;
      for (const grandChild of childDirs(child)) check(grandChild);
    }
  }
  return [...found].map(([root, name]) => ({ root, name })).sort((a, b) => a.root.localeCompare(b.root));
}

async function read(rootInput: string): Promise<FrontApp> {
  return readFront(expandHome(rootInput));
}

const MAX_SOURCE_BYTES = 1024 * 1024;

async function source(rootInput: string, path: string): Promise<{ path: string; content: string }> {
  const root = resolve(expandHome(rootInput));
  const full = resolve(root, normalize(path));
  // Jamais hors du front.
  if (relative(root, full).startsWith("..")) throw new Error("Chemin hors du front");
  if (statSync(full).size > MAX_SOURCE_BYTES) throw new Error("Fichier trop gros");
  return { path: relative(root, full), content: await readFile(full, "utf8") };
}

export default experimental_defineHostEntry({
  contract: hostContract,
  handlers: {
    discover: ({ seeds }) => discover(seeds),
    read: ({ root }) => read(root),
    source: ({ root, path }) => source(root, path),
  },
});
