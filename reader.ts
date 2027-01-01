// Lecture d'un front sur le disque : package.json, alias tsconfig, fichiers
// de src → analyzeFront. Séparé de host.ts pour servir aussi au script
// d'inspection et aux tests.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { basename, dirname, join, relative, resolve } from "node:path";
import ts from "typescript";
import type { FrontApp } from "./contract.ts";
import { analyzeFront, type Alias, type SourceFile } from "./analyze.ts";

const MAX_FILES = 4000;
const MAX_FILE_BYTES = 512 * 1024;
const STACK = ["react", "@tanstack/react-router", "@tanstack/react-query", "react-hook-form", "zod", "tailwindcss", "vite", "typescript"];

function sourceFiles(dir: string, out: string[] = []): string[] {
  if (out.length >= MAX_FILES) return out;
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) sourceFiles(path, out);
    else if (entry.isFile() && /\.(tsx?|jsx?)$/.test(entry.name)) out.push(path);
    if (out.length >= MAX_FILES) break;
  }
  return out;
}

function readJsonc(path: string): Record<string, unknown> | null {
  try {
    const parsed = ts.parseConfigFileTextToJson(path, readFileSync(path, "utf8"));
    return (parsed.config as Record<string, unknown>) ?? null;
  } catch {
    return null;
  }
}

/** Les alias d'import (compilerOptions.paths), exprimés relativement à src. */
export function readAliases(root: string, srcDir: string): Alias[] {
  const aliases: Alias[] = [];
  const srcAbs = resolve(root, srcDir);
  const visit = (file: string, depth: number) => {
    if (depth > 3 || !existsSync(file)) return;
    const config = readJsonc(file);
    if (!config) return;
    const options = (config.compilerOptions ?? {}) as { paths?: Record<string, string[]>; baseUrl?: string };
    const base = resolve(dirname(file), options.baseUrl ?? ".");
    for (const [pattern, targets] of Object.entries(options.paths ?? {})) {
      const target = targets[0];
      if (!target || !pattern.endsWith("*") || !target.endsWith("*")) continue;
      const targetAbs = resolve(base, target.slice(0, -1));
      const rel = relative(srcAbs, targetAbs);
      if (rel.startsWith("..")) continue;
      aliases.push({ prefix: pattern.slice(0, -1), target: rel.replace(/\\/g, "/") });
    }
    for (const reference of (config.references as { path: string }[] | undefined) ?? []) {
      const path = resolve(dirname(file), reference.path);
      visit(path.endsWith(".json") ? path : join(path, "tsconfig.json"), depth + 1);
    }
    if (typeof config.extends === "string" && config.extends.startsWith(".")) visit(resolve(dirname(file), config.extends), depth + 1);
  };
  visit(join(root, "tsconfig.json"), 0);
  visit(join(root, "tsconfig.app.json"), 0);
  // Sans réglage : la convention @/ → src.
  if (aliases.length === 0) aliases.push({ prefix: "@/", target: "" }, { prefix: "~/", target: "" });
  const unique = new Map(aliases.map((alias) => [alias.prefix, alias]));
  return [...unique.values()].sort((a, b) => b.prefix.length - a.prefix.length);
}

export async function readFront(root: string): Promise<FrontApp> {
  const srcDir = "src";
  const srcAbs = join(root, srcDir);
  if (!existsSync(srcAbs)) throw new Error(`Pas de dossier src dans ${root}`);
  let pkg: Record<string, unknown> = {};
  try {
    pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as Record<string, unknown>;
  } catch {
    // pas de package.json lisible : on analyse quand même
  }
  const deps = { ...(pkg.dependencies as object | undefined), ...(pkg.devDependencies as object | undefined) } as Record<string, string>;
  const stack = Object.fromEntries(STACK.filter((name) => deps[name]).map((name) => [name, deps[name]!]));

  const paths = sourceFiles(srcAbs).sort();
  const files = (
    await Promise.all(
      paths.map(async (path): Promise<SourceFile | null> => {
        try {
          if (statSync(path).size > MAX_FILE_BYTES) return null;
          return { path: relative(srcAbs, path).replace(/\\/g, "/"), text: await readFile(path, "utf8") };
        } catch {
          return null;
        }
      }),
    )
  ).filter((file): file is SourceFile => file !== null);

  const app = analyzeFront({
    root,
    srcDir,
    name: typeof pkg.name === "string" ? pkg.name : basename(root),
    stack,
    files,
    aliases: readAliases(root, srcDir),
    readAt: Date.now(),
  });
  if (paths.length >= MAX_FILES) app.warnings.push(`Plus de ${MAX_FILES} fichiers : la suite est ignorée.`);
  return app;
}
