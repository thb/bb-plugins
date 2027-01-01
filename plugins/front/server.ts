// bb-plugin-front — backend.
//
// Demande à la machine (entrée host, host.ts) d'analyser un front React
// (src/**), garde les « fonctionnalités » enregistrées dans le stockage du
// plugin, et sert la page « Front » (app.tsx) et la commande `bb front`.
// Ne touche jamais au code de l'app.
import { defineRpcContract, PLUGIN_CLI_OUTPUT_MAX_BYTES, type BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { hostContract, type FrontApp } from "./contract";
import {
  autoFeatures,
  buildFeatureView,
  buildIndex,
  featureToText,
  findSmells,
  mergeFeatures,
  RULES,
  smellsToText,
  symbolTags,
  type Feature,
  type SmellRule,
} from "./graph";

export type { FrontApp } from "./contract";
export type { Feature } from "./graph";

export type AppRef = {
  id: string;
  name: string;
  root: string;
  hostId: string;
  origin: "settings" | "project";
  project: string | null;
};

export type AppPayload = { ref: AppRef; app: FrontApp; saved: Feature[] };

const featureInputSchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/).optional(),
  name: z.string().trim().min(1).max(120),
  description: z.string().max(10_000).default(""),
  entries: z.array(z.string().trim().min(1).max(300)).max(50).default([]),
  folders: z.array(z.string().trim().min(1).max(120)).max(30).default([]),
});
type FeatureInput = z.infer<typeof featureInputSchema>;

export const rpcContract = defineRpcContract({
  apps: {
    input: z.object({ refresh: z.boolean().optional() }).nullable(),
    output: z.custom<AppRef[]>((value) => Array.isArray(value)),
  },
  app: {
    input: z.object({ appId: z.string(), refresh: z.boolean().optional() }),
    output: z.custom<AppPayload>((value) => typeof value === "object" && value !== null),
  },
  source: {
    input: z.object({ appId: z.string(), path: z.string().min(1).max(500) }),
    output: z.object({ path: z.string(), content: z.string() }),
  },
  saveFeature: {
    input: z.object({ appId: z.string(), feature: featureInputSchema }),
    output: z.custom<{ feature: Feature; saved: Feature[] }>((value) => typeof value === "object" && value !== null),
  },
  deleteFeature: {
    input: z.object({ appId: z.string(), featureId: z.string() }),
    output: z.custom<Feature[]>((value) => Array.isArray(value)),
  },
});

const appSettingSchema = z.record(
  z.string(),
  z.union([z.string(), z.object({ path: z.string(), hostId: z.string().optional() })]),
);

const projectsSchema = z.array(
  z.object({
    id: z.string(),
    name: z.string(),
    sources: z.array(z.object({ hostId: z.string().nullish(), path: z.string().nullish() })).default([]),
  }),
);

function unwrapList(value: unknown, key: string): unknown {
  if (Array.isArray(value)) return value;
  if (typeof value === "object" && value !== null && key in value) return (value as Record<string, unknown>)[key];
  return [];
}

export function slugify(text: string): string {
  return (
    text
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 64) || "fonctionnalite"
  );
}

function basename(path: string): string {
  return path.replace(/\/+$/, "").split("/").pop() ?? path;
}

const APPS_CACHE_MS = 60_000;
const APP_CACHE_MS = 5_000;

export default async function plugin(bb: BbPluginApi) {
  const settings = bb.settings.define({
    apps: {
      type: "string",
      label: "Fronts React",
      experimental_multiline: true,
      experimental_schema: z.string().refine((value) => {
        try {
          return appSettingSchema.safeParse(JSON.parse(value)).success;
        } catch {
          return false;
        }
      }, 'Un objet JSON : { "nom": "~/chemin/du-front" }'),
      default: "{}",
    },
    discover: {
      type: "boolean",
      label: "Chercher aussi les fronts React dans les dossiers des projets bb",
      default: true,
    },
  });

  const host = bb.hosts.experimental_client({ contract: hostContract });

  // ── Apps ────────────────────────────────────────────────────────────────

  let appsCache: { at: number; value: AppRef[] } | null = null;

  async function listApps(refresh = false): Promise<AppRef[]> {
    if (!refresh && appsCache && Date.now() - appsCache.at < APPS_CACHE_MS) return appsCache.value;
    const { apps: appsText, discover } = await settings.get();
    const projects = projectsSchema.parse(unwrapList(await bb.sdk.projects.list(), "projects"));

    const hostCounts = new Map<string, number>();
    for (const project of projects) {
      for (const source of project.sources) {
        if (source.hostId) hostCounts.set(source.hostId, (hostCounts.get(source.hostId) ?? 0) + 1);
      }
    }
    const defaultHost = [...hostCounts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

    const refs: AppRef[] = [];
    const usedIds = new Set<string>();
    const uniqueId = (wanted: string) => {
      let id = slugify(wanted);
      for (let n = 2; usedIds.has(id); n++) id = `${slugify(wanted)}-${n}`;
      usedIds.add(id);
      return id;
    };

    let configured: z.infer<typeof appSettingSchema> = {};
    try {
      configured = appSettingSchema.parse(JSON.parse(appsText));
    } catch {
      bb.log.warn("réglage apps illisible, ignoré");
    }
    for (const [name, value] of Object.entries(configured)) {
      const path = typeof value === "string" ? value : value.path;
      const hostId = (typeof value === "string" ? undefined : value.hostId) ?? defaultHost;
      if (!hostId) continue;
      refs.push({ id: uniqueId(name), name, root: path, hostId, origin: "settings", project: null });
    }

    if (discover) {
      const seedsByHost = new Map<string, Map<string, string>>();
      for (const project of projects) {
        for (const source of project.sources) {
          if (!source.hostId || !source.path) continue;
          const seeds = seedsByHost.get(source.hostId) ?? new Map<string, string>();
          seeds.set(source.path, project.name);
          seedsByHost.set(source.hostId, seeds);
        }
      }
      const known = new Set(refs.map((ref) => ref.root.replace(/^~/, "")));
      await Promise.all(
        [...seedsByHost].map(async ([hostId, seeds]) => {
          try {
            const found = await host.call("discover", { seeds: [...seeds.keys()] }, { hostId });
            for (const { root } of found) {
              if ([...known].some((path) => root.endsWith(path))) continue;
              const project = [...seeds].find(([seed]) => root === seed || root.startsWith(`${seed}/`))?.[1] ?? null;
              const base = basename(root);
              const name = project && !base.startsWith(project) ? `${project}-${base}` : base;
              refs.push({ id: uniqueId(name), name, root, hostId, origin: "project", project });
            }
          } catch (cause) {
            bb.log.warn(`discover ${hostId} : ${cause instanceof Error ? cause.message : String(cause)}`);
          }
        }),
      );
    }
    appsCache = { at: Date.now(), value: refs };
    return refs;
  }

  async function findApp(appId: string): Promise<AppRef> {
    const apps = await listApps();
    const ref =
      apps.find((app) => app.id === appId) ??
      apps.find((app) => app.name === appId) ??
      (await listApps(true)).find((app) => app.id === appId || app.name === appId);
    if (!ref) throw new Error(`Front inconnu : ${appId}. Fronts : ${apps.map((app) => app.id).join(", ") || "aucun"}`);
    return ref;
  }

  const appCache = new Map<string, { at: number; app: FrontApp }>();

  async function readApp(ref: AppRef, refresh = false): Promise<FrontApp> {
    const cached = appCache.get(ref.id);
    if (!refresh && cached && Date.now() - cached.at < APP_CACHE_MS) return cached.app;
    const app = await host.call("read", { root: ref.root }, { hostId: ref.hostId, timeoutMs: 120_000 });
    appCache.set(ref.id, { at: Date.now(), app });
    return app;
  }

  // ── Fonctionnalités enregistrées ────────────────────────────────────────

  const storageKey = (appId: string) => `features:${appId}`;

  async function loadSaved(appId: string): Promise<Feature[]> {
    const stored = await bb.storage.kv.get<Feature[]>(storageKey(appId));
    return Array.isArray(stored) ? stored : [];
  }

  async function saveFeature(appId: string, input: FeatureInput): Promise<{ feature: Feature; saved: Feature[] }> {
    const saved = await loadSaved(appId);
    const id = input.id ?? slugify(input.name);
    const feature: Feature = {
      id,
      name: input.name,
      description: input.description,
      entries: [...new Set(input.entries)],
      folders: [...new Set(input.folders)],
      auto: false,
      updatedAt: Date.now(),
    };
    const next = [...saved.filter((existing) => existing.id !== id), feature].sort((a, b) => a.name.localeCompare(b.name));
    await bb.storage.kv.set(storageKey(appId), next);
    return { feature, saved: next };
  }

  async function deleteFeature(appId: string, featureId: string): Promise<Feature[]> {
    const next = (await loadSaved(appId)).filter((feature) => feature.id !== featureId);
    await bb.storage.kv.set(storageKey(appId), next);
    return next;
  }

  bb.rpc.register(rpcContract, {
    apps: async (input) => listApps(input?.refresh === true),
    app: async ({ appId, refresh }) => {
      if (refresh) await listApps(true);
      const ref = await findApp(appId);
      const [app, saved] = await Promise.all([readApp(ref, refresh === true), loadSaved(ref.id)]);
      return { ref, app, saved };
    },
    source: async ({ appId, path }) => {
      const ref = await findApp(appId);
      return host.call("source", { root: ref.root, path }, { hostId: ref.hostId });
    },
    saveFeature: async ({ appId, feature }) => saveFeature((await findApp(appId)).id, feature),
    deleteFeature: async ({ appId, featureId }) => deleteFeature((await findApp(appId)).id, featureId),
  });

  // ── CLI ────────────────────────────────────────────────────────────────

  const parts = ["routes", "tree", "state", "data", "smells"] as const;
  const usage = [
    "Usage :",
    "  bb front apps                                  fronts React connus (id, chemin)",
    "  bb front features <app>                        fonctionnalités : enregistrées, puis une par dossier src/features/*",
    "  bb front routes <app>                          toutes les routes : URL, fichier, composant, search params",
    "  bb front show <app> <fonctionnalité|/url|Composant> [routes|tree|state|data|smells]",
    "                                                 la fonctionnalité : routes, arbre, état, données, diagnostics",
    "  bb front symbol <app> <Nom|module#Nom>         un composant / hook / query en détail",
    "  bb front smells <app> [règle]                  tous les diagnostics du front",
    "  bb front save <app> <json>                     enregistre une fonctionnalité :",
    '        {"id":"demandes","name":"…","description":"…","entries":["/demandes","/demandes/$projectId"],"folders":["projectSteps"]}',
    "  bb front delete <app> <id>                     supprime une fonctionnalité enregistrée",
    "Ajouter --json pour une sortie JSON.",
  ].join("\n");

  bb.cli.register({
    name: "front",
    summary: "Le front React (TanStack) d'une app, par fonctionnalité",
    commands: [
      { name: "apps", summary: "Fronts React connus", usage: "bb front apps [--json]" },
      { name: "features", summary: "Fonctionnalités", usage: "bb front features <app> [--json]" },
      { name: "routes", summary: "Toutes les routes", usage: "bb front routes <app> [--json]" },
      { name: "show", summary: "Une fonctionnalité", usage: "bb front show <app> <fonctionnalité|/url|Composant> [routes|tree|state|data|smells] [--json]" },
      { name: "symbol", summary: "Un symbole en détail", usage: "bb front symbol <app> <Nom> [--json]" },
      { name: "smells", summary: "Diagnostics", usage: "bb front smells <app> [règle] [--json]" },
      { name: "save", summary: "Enregistre une fonctionnalité (JSON)", usage: "bb front save <app> <json>" },
      { name: "delete", summary: "Supprime une fonctionnalité", usage: "bb front delete <app> <id>" },
    ],
    async run(argv) {
      const flags = new Set(argv.filter((arg) => arg.startsWith("--")));
      const args = argv.filter((arg) => !arg.startsWith("--"));
      const json = flags.has("--json");
      const [command = "apps", appId, ...rest] = args;
      const reply = (value: unknown, text: string) => ({ exitCode: 0, stdout: bound(json ? JSON.stringify(value) : text) });
      const fail = (message: string) => ({ exitCode: 1, stderr: message });
      if (command === "help" || flags.has("--help") || argv.includes("-h")) return { exitCode: 0, stdout: usage };

      try {
        if (command === "apps") {
          const apps = await listApps(true);
          return reply(
            apps,
            apps.length === 0
              ? 'Aucun front React. Déclarer : bb plugin config front set apps \'{"nom": "~/chemin/du-front"}\''
              : apps.map((app) => `${app.id.padEnd(28)} ${app.root}${app.project ? `  (projet ${app.project})` : ""}`).join("\n"),
          );
        }
        if (!appId) return fail(usage);
        const ref = await findApp(appId);
        const app = await readApp(ref, true);
        const index = buildIndex(app);

        switch (command) {
          case "features": {
            const features = mergeFeatures(index, await loadSaved(ref.id));
            return reply(
              features,
              features
                .map((feature) => `${feature.auto ? " " : "★"} ${feature.id.padEnd(24)} ${feature.entries.join(", ") || "(sans route)"}${feature.name !== feature.id ? `  — ${feature.name}` : ""}`)
                .join("\n") + "\n\n★ enregistrée · sinon un dossier src/features/*",
            );
          }
          case "routes": {
            const lines = index.routes.map((route) => {
              const info = route.route!;
              const component = info.component ? index.byId.get(info.component)?.name : route.renders[0]?.name;
              const search = info.search.map((entry) => entry.name).join(",");
              return `${info.url.padEnd(36)} ${(component ?? "-").padEnd(26)} ${info.layout ? "layout " : ""}${info.beforeLoad ? "beforeLoad " : ""}${info.loader ? "loader " : ""}${search ? `?${search}` : ""}  ${route.module}`;
            });
            return reply(index.routes.map((route) => route.route), lines.join("\n"));
          }
          case "show": {
            const target = rest[0];
            if (!target) return fail(usage);
            const part = (rest[1] ?? "all") as (typeof parts)[number] | "all";
            if (part !== "all" && !parts.includes(part)) return fail(`Partie inconnue : ${part}. Parties : ${parts.join(", ")}`);
            const features = mergeFeatures(index, await loadSaved(ref.id));
            const feature =
              features.find((candidate) => candidate.id === target || candidate.name === target) ??
              ({ id: "adhoc", name: target, description: "", entries: [target], folders: [], auto: false, updatedAt: null } satisfies Feature);
            const view = buildFeatureView(index, feature);
            if (view.roots.length === 0) return fail(`Rien trouvé pour ${target}. Voir bb front features ${ref.id} / bb front routes ${ref.id}.`);
            return reply(
              { feature, routes: view.routes.map((entry) => entry.route.route), roots: view.roots, state: view.state, smells: view.smells },
              featureToText(index, view, part),
            );
          }
          case "symbol": {
            const name = rest[0];
            const matches = app.symbols.filter((symbol) => symbol.name === name || symbol.id === name);
            if (matches.length === 0) return fail(`Symbole inconnu : ${name}`);
            const text = matches
              .map((symbol) => {
                const lines = [`${symbol.name} (${symbol.kind}${symbol.exported ? ", exporté" : ""}) — ${symbol.module}:${symbol.line}-${symbol.endLine}  ${symbolTags(symbol).join(" ")}`];
                if (symbol.doc) lines.push(symbol.doc);
                if (symbol.props.length) lines.push(`props : ${symbol.props.join(", ")}${symbol.propsType ? `  (${symbol.propsType})` : ""}`);
                const parents = [...(index.renderedBy.get(symbol.id) ?? [])].map((id) => index.byId.get(id)?.name ?? id);
                if (parents.length) lines.push(`rendu par : ${parents.join(", ")}`);
                const users = [...(index.hookUsers.get(symbol.id) ?? []), ...(index.queryUsers.get(symbol.id) ?? [])].map((id) => index.byId.get(id)?.name ?? id);
                if (users.length) lines.push(`utilisé par : ${[...new Set(users)].join(", ")}`);
                for (const hook of symbol.hooks) {
                  lines.push(`  ${hook.name}${hook.queries.length ? `(${hook.queries.map((id) => index.byId.get(id)?.name).join(", ")})` : ""}${hook.inlineKey ? ` clé ${hook.inlineKey}` : ""}  l.${hook.line}`);
                }
                for (const state of symbol.state) lines.push(`  état ${state.name} = ${state.init}`);
                for (const effect of symbol.effects) lines.push(`  effet l.${effect.line} deps [${effect.deps?.join(", ") ?? "—"}]${effect.setters.length ? ` → ${effect.setters.join(", ")}` : ""}`);
                const children = [...new Set(symbol.renders.filter((render) => render.target).map((render) => render.name))];
                if (children.length) lines.push(`rend : ${children.join(", ")}`);
                if (symbol.queryKey) lines.push(`clé : ${symbol.queryKey.key}${symbol.staleTime ? `  staleTime ${symbol.staleTime}` : ""}`);
                for (const endpoint of symbol.endpoints) lines.push(`  ${endpoint.method} ${endpoint.path}`);
                for (const key of symbol.invalidatedKeys) lines.push(`  invalide ${key.key}`);
                if (symbol.route) lines.push(`route ${symbol.route.url} (${symbol.route.id}) search: ${symbol.route.search.map((entry) => entry.name).join(", ") || "—"}`);
                return lines.join("\n");
              })
              .join("\n\n");
            return reply(matches, text);
          }
          case "smells": {
            const rule = rest[0] as SmellRule | undefined;
            if (rule && !(rule in RULES)) return fail(`Règle inconnue : ${rule}. Règles : ${Object.keys(RULES).join(", ")}`);
            const smells = findSmells(index).filter((smell) => !rule || smell.rule === rule);
            const counts = new Map<string, number>();
            for (const smell of smells) counts.set(smell.rule, (counts.get(smell.rule) ?? 0) + 1);
            const header = [...counts].map(([name, count]) => `${name} ${count}`).join(" · ");
            return reply(smells, `${header}\n\n${smellsToText(index, smells)}`);
          }
          case "save": {
            let parsed: unknown;
            try {
              parsed = JSON.parse(rest.join(" "));
            } catch {
              return fail(`JSON illisible.\n${usage}`);
            }
            const input = featureInputSchema.safeParse(parsed);
            if (!input.success) return fail(`Fonctionnalité invalide : ${input.error.message}`);
            const folders = new Set(autoFeatures(index).map((feature) => feature.id));
            const badFolders = input.data.folders.filter((folder) => !folders.has(folder));
            if (badFolders.length) return fail(`Dossiers inconnus : ${badFolders.join(", ")}. Dossiers : ${[...folders].join(", ")}`);
            const probe = buildFeatureView(index, { ...input.data, id: "probe", auto: false, updatedAt: null });
            if (probe.unresolved.length) return fail(`Entrées introuvables : ${probe.unresolved.join(", ")} (une URL de route, un id de route, ou un nom de composant)`);
            const { feature } = await saveFeature(ref.id, input.data);
            return reply(feature, `Enregistrée : ${feature.id} (${probe.components.length} composants). Page Front de la sidebar pour la voir.`);
          }
          case "delete": {
            const id = rest[0];
            if (!id) return fail(usage);
            if (!(await loadSaved(ref.id)).some((feature) => feature.id === id)) return fail(`Fonctionnalité enregistrée inconnue : ${id}`);
            await deleteFeature(ref.id, id);
            return reply({ deleted: id }, `Supprimée : ${id}`);
          }
        }
        return fail(usage);
      } catch (cause) {
        return fail(cause instanceof Error ? cause.message : String(cause));
      }
    },
  });
}

function bound(text: string): string {
  const max = PLUGIN_CLI_OUTPUT_MAX_BYTES - 64;
  if (Buffer.byteLength(text) <= max) return text;
  return `${Buffer.from(text).subarray(0, max).toString()}\n… (tronqué : demander une partie — routes, tree, state, data, smells — ou ouvrir la page Front)`;
}
