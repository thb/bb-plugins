// bb-plugin-mockups — backend.
//
// Garde les maquettes (un source texte, cf. dsl.ts) dans le stockage du
// plugin, avec leurs versions précédentes et les retours laissés sur la page.
// Sert la page « Mockups » (app.tsx) et la commande `bb mockups` que les
// agents utilisent pour dessiner. Chaque écriture prévient les pages ouvertes.
import { readFile } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";
import {
  cliCommand,
  defineCli,
  defineRpcContract,
  PLUGIN_CLI_OUTPUT_MAX_BYTES,
  PluginCliError,
  type BbPluginApi,
} from "@get-bb/plugin-sdk";
import { z } from "zod";
import { catalogText, formatDiagnostics, parseMockup, slugify, summarize, type Diagnostic } from "./dsl";

export type Author = "agent" | "page" | "chat";

export type MockupRecord = {
  id: string;
  title: string;
  /** Projet bb de rattachement (id), ou null. */
  project: string | null;
  source: string;
  createdAt: number;
  updatedAt: number;
  updatedBy: Author;
};

export type MockupMeta = Omit<MockupRecord, "source"> & { screens: number; errors: number; warnings: number };

export type Feedback = {
  id: string;
  screen: string;
  /** Ligne du source de l'élément visé ; null pour l'écran entier. */
  line: number | null;
  element: string | null;
  text: string;
  createdAt: number;
  resolved: boolean;
};

export type Version = { at: number; by: Author; source: string };
export type VersionInfo = { index: number; at: number; by: Author; lines: number };
export type ProjectRef = { id: string; name: string };

const MAX_SOURCE = 200_000;
const MAX_HISTORY_BYTES = 200_000;
const MAX_VERSIONS = 30;
const CHANGED = "mockups-changed";

const idSchema = z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/, "id : minuscules, chiffres et tirets (64 max)");

export const rpcContract = defineRpcContract({
  list: {
    input: z.null(),
    output: z.custom<{ mockups: MockupMeta[]; projects: ProjectRef[] }>((value) => typeof value === "object" && value !== null),
  },
  get: {
    input: z.object({ id: z.string() }),
    output: z.custom<{ mockup: MockupRecord; feedback: Feedback[]; versions: VersionInfo[] } | null>(() => true),
  },
  save: {
    input: z.object({
      id: idSchema.optional(),
      source: z.string().max(MAX_SOURCE),
      project: z.string().nullable().optional(),
      by: z.enum(["page", "chat"]),
      /** updatedAt connu de l'éditeur : refuse d'écraser une version plus récente. */
      baseUpdatedAt: z.number().optional(),
    }),
    output: z.custom<{ mockup: MockupRecord; diagnostics: Diagnostic[] }>((value) => typeof value === "object" && value !== null),
  },
  remove: {
    input: z.object({ id: z.string() }),
    output: z.object({ removed: z.boolean() }),
  },
  addFeedback: {
    input: z.object({
      id: z.string(),
      screen: z.string().max(64),
      line: z.number().int().nullable(),
      element: z.string().max(200).nullable(),
      text: z.string().trim().min(1).max(4000),
    }),
    output: z.custom<Feedback[]>((value) => Array.isArray(value)),
  },
  setFeedbackResolved: {
    input: z.object({ id: z.string(), feedbackId: z.string(), resolved: z.boolean() }),
    output: z.custom<Feedback[]>((value) => Array.isArray(value)),
  },
  deleteFeedback: {
    input: z.object({ id: z.string(), feedbackId: z.string() }),
    output: z.custom<Feedback[]>((value) => Array.isArray(value)),
  },
  restore: {
    input: z.object({ id: z.string(), index: z.number().int().min(0) }),
    output: z.custom<MockupRecord>((value) => typeof value === "object" && value !== null),
  },
});

const projectsSchema = z.array(z.object({ id: z.string(), name: z.string() }).passthrough());

function unwrapList(value: unknown, key: string): unknown {
  if (Array.isArray(value)) return value;
  if (typeof value === "object" && value !== null && key in value) return (value as Record<string, unknown>)[key];
  return [];
}

function randomId(): string {
  return Math.random().toString(36).slice(2, 10);
}

export default async function plugin(bb: BbPluginApi) {
  // ── Stockage ──────────────────────────────────────────────────────────

  const key = {
    mockup: (id: string) => `mockup:${id}`,
    history: (id: string) => `history:${id}`,
    feedback: (id: string) => `feedback:${id}`,
  };

  const loadMockup = async (id: string) => (await bb.storage.kv.get<MockupRecord>(key.mockup(id))) ?? null;
  const loadHistory = async (id: string) => (await bb.storage.kv.get<Version[]>(key.history(id))) ?? [];
  const loadFeedback = async (id: string) => (await bb.storage.kv.get<Feedback[]>(key.feedback(id))) ?? [];

  async function listMockups(): Promise<MockupMeta[]> {
    const keys = await bb.storage.kv.list("mockup:");
    const records = await Promise.all(keys.map((name) => bb.storage.kv.get<MockupRecord>(name)));
    return records
      .filter((record): record is MockupRecord => record !== undefined && record !== null)
      .map(({ source, ...meta }) => {
        const doc = parseMockup(source);
        return {
          ...meta,
          screens: doc.screens.length,
          errors: doc.diagnostics.filter((diagnostic) => diagnostic.level === "error").length,
          warnings: doc.diagnostics.filter((diagnostic) => diagnostic.level === "warning").length,
        };
      })
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async function listProjects(): Promise<ProjectRef[]> {
    try {
      return projectsSchema.parse(unwrapList(await bb.sdk.projects.list(), "projects")).map(({ id, name }) => ({ id, name }));
    } catch (cause) {
      bb.log.warn(`projets illisibles : ${cause instanceof Error ? cause.message : String(cause)}`);
      return [];
    }
  }

  async function resolveProject(value: string | null | undefined): Promise<string | null> {
    if (!value) return null;
    const projects = await listProjects();
    const lower = value.toLowerCase();
    const match = projects.find((project) => project.id === value) ?? projects.find((project) => project.name.toLowerCase() === lower);
    if (!match) throw new Error(`Projet inconnu : ${value}. Projets : ${projects.map((project) => project.name).join(", ") || "aucun"}`);
    return match.id;
  }

  function versionInfo(history: Version[]): VersionInfo[] {
    return history.map((version, index) => ({ index, at: version.at, by: version.by, lines: version.source.split("\n").length }));
  }

  async function findMockup(id: string): Promise<MockupRecord> {
    const record = await loadMockup(id);
    if (record) return record;
    const all = await listMockups();
    const byTitle = all.find((meta) => meta.title.toLowerCase() === id.toLowerCase());
    if (byTitle) return (await loadMockup(byTitle.id))!;
    throw new Error(`Maquette inconnue : ${id}. Maquettes : ${all.map((meta) => meta.id).join(", ") || "aucune"}`);
  }

  type SaveInput = { id?: string; source: string; project?: string | null; by: Author; baseUpdatedAt?: number };

  async function saveMockup(input: SaveInput): Promise<{ mockup: MockupRecord; diagnostics: Diagnostic[] }> {
    const doc = parseMockup(input.source);
    const errors = doc.diagnostics.filter((diagnostic) => diagnostic.level === "error");
    if (errors.length > 0) throw new Error(`Source invalide :\n${formatDiagnostics(errors).join("\n")}`);
    if (doc.screens.length === 0) throw new Error('Aucun écran : ajouter au moins screen <id> "Titre"');
    const id = input.id ?? slugify(doc.title ?? doc.screens[0]!.title);
    idSchema.parse(id);
    const previous = await loadMockup(id);
    if (previous && input.baseUpdatedAt !== undefined && previous.updatedAt !== input.baseUpdatedAt) {
      throw new Error("La maquette a changé depuis l'ouverture de l'éditeur (un agent l'a peut-être modifiée). Recharger avant d'enregistrer.");
    }
    const now = Date.now();
    const project = input.project === undefined ? (previous?.project ?? null) : await resolveProject(input.project);
    const mockup: MockupRecord = {
      id,
      title: doc.title ?? previous?.title ?? doc.screens[0]!.title,
      project,
      source: input.source,
      createdAt: previous?.createdAt ?? now,
      updatedAt: now,
      updatedBy: input.by,
    };
    if (previous && previous.source !== input.source) {
      // Les versions précédentes, les plus récentes d'abord, dans la limite d'une ligne de stockage.
      const history = [{ at: previous.updatedAt, by: previous.updatedBy, source: previous.source }, ...(await loadHistory(id))];
      const kept: Version[] = [];
      let bytes = 0;
      for (const version of history) {
        bytes += version.source.length;
        if (bytes > MAX_HISTORY_BYTES || kept.length >= MAX_VERSIONS) break;
        kept.push(version);
      }
      await bb.storage.kv.set(key.history(id), kept);
    }
    await bb.storage.kv.set(key.mockup(id), mockup);
    bb.realtime.publish(CHANGED, { id });
    return { mockup, diagnostics: doc.diagnostics };
  }

  async function removeMockup(id: string): Promise<boolean> {
    const record = await loadMockup(id);
    if (!record) return false;
    await Promise.all([bb.storage.kv.delete(key.mockup(id)), bb.storage.kv.delete(key.history(id)), bb.storage.kv.delete(key.feedback(id))]);
    bb.realtime.publish(CHANGED, { id });
    return true;
  }

  async function writeFeedback(id: string, feedback: Feedback[]): Promise<Feedback[]> {
    await bb.storage.kv.set(key.feedback(id), feedback);
    bb.realtime.publish(CHANGED, { id });
    return feedback;
  }

  async function restoreVersion(id: string, index: number, by: Author): Promise<MockupRecord> {
    const history = await loadHistory(id);
    const version = history[index];
    if (!version) throw new Error(`Pas de version ${index} pour ${id} (${history.length} versions)`);
    return (await saveMockup({ id, source: version.source, by })).mockup;
  }

  // ── RPC (la page) ─────────────────────────────────────────────────────

  bb.rpc.register(rpcContract, {
    list: async () => {
      const [mockups, projects] = await Promise.all([listMockups(), listProjects()]);
      return { mockups, projects };
    },
    get: async ({ id }) => {
      const mockup = await loadMockup(id);
      if (!mockup) return null;
      const [feedback, history] = await Promise.all([loadFeedback(id), loadHistory(id)]);
      return { mockup, feedback, versions: versionInfo(history) };
    },
    save: (input) => saveMockup(input),
    remove: async ({ id }) => ({ removed: await removeMockup(id) }),
    addFeedback: async ({ id, screen, line, element, text }) => {
      await findMockup(id);
      const feedback = await loadFeedback(id);
      feedback.push({ id: randomId(), screen, line, element, text, createdAt: Date.now(), resolved: false });
      return writeFeedback(id, feedback);
    },
    setFeedbackResolved: async ({ id, feedbackId, resolved }) => {
      const feedback = await loadFeedback(id);
      const entry = feedback.find((candidate) => candidate.id === feedbackId);
      if (!entry) throw new Error(`Retour inconnu : ${feedbackId}`);
      entry.resolved = resolved;
      return writeFeedback(id, feedback);
    },
    deleteFeedback: async ({ id, feedbackId }) => writeFeedback(id, (await loadFeedback(id)).filter((entry) => entry.id !== feedbackId)),
    restore: ({ id, index }) => restoreVersion(id, index, "page"),
  });

  // ── CLI (les agents) ──────────────────────────────────────────────────

  const json = { type: "boolean", description: "Sortie JSON" } as const;
  const ok = (stdout: string) => ({ exitCode: 0, stdout: bound(stdout) });
  const fail = (cause: unknown, hint?: string): never => {
    throw new PluginCliError(cause instanceof Error ? cause.message : String(cause), { hint });
  };

  async function readSource(options: { file?: string; source?: string }, cwd: string | undefined): Promise<string> {
    if (options.source !== undefined) return options.source;
    if (!options.file) return fail('Donner le source : --file <chemin> ou --source "$(cat chemin)"');
    const path = isAbsolute(options.file) ? options.file : resolve(cwd ?? process.cwd(), options.file);
    try {
      return await readFile(path, "utf8");
    } catch (cause) {
      return fail(
        `Lecture impossible : ${path} (${cause instanceof Error ? cause.message : String(cause)})`,
        'Si le fichier est sur une autre machine : --source "$(cat chemin)"',
      );
    }
  }

  const sourceOptions = {
    file: { type: "string", description: "Fichier du source de la maquette (relatif au dossier courant)", short: "f" },
    source: { type: "string", description: 'Le source lui-même, ex. --source "$(cat maquette.txt)"' },
  } as const;

  bb.cli.register(
    defineCli({
      name: "mockups",
      summary: "Maquettes fil de fer : écrans, composants, parcours cliquables",
      description: "Les maquettes s'affichent dans la page Mockups de la sidebar. Le langage : bb mockups elements.",
      commands: {
        list: cliCommand({
          summary: "Les maquettes enregistrées",
          options: { project: { type: "string", description: "Filtrer sur un projet bb (id ou nom)" }, json },
          async run({ options }) {
            const [mockups, projects] = await Promise.all([listMockups(), listProjects()]);
            const project = options.project ? await resolveProject(options.project).catch(fail) : null;
            const shown = project ? mockups.filter((meta) => meta.project === project) : mockups;
            if (options.json) return ok(JSON.stringify(shown));
            if (shown.length === 0) return ok("Aucune maquette. Créer : bb mockups save <id> --file maquette.txt");
            const projectName = (id: string | null) => projects.find((candidate) => candidate.id === id)?.name ?? "";
            return ok(
              shown
                .map(
                  (meta) =>
                    `${meta.id.padEnd(28)} ${meta.title} — ${meta.screens} écran(s)${meta.project ? ` · ${projectName(meta.project)}` : ""} · ${new Date(meta.updatedAt).toLocaleString("fr-FR")} (${meta.updatedBy})`,
                )
                .join("\n"),
            );
          },
        }),
        show: cliCommand({
          summary: "Une maquette : écrans, liens, notes, retours et problèmes (ou son source)",
          positionals: [{ name: "id", description: "Id de la maquette", required: true }],
          options: { source: { type: "boolean", description: "Afficher le source" }, json },
          async run({ positionals, options }) {
            const mockup = await findMockup(positionals.id).catch(fail);
            if (options.source) return ok(mockup.source);
            const doc = parseMockup(mockup.source);
            const feedback = (await loadFeedback(mockup.id)).filter((entry) => !entry.resolved);
            if (options.json) return ok(JSON.stringify({ mockup, doc, feedback }));
            const lines = [`[${mockup.id}] ${summarize(doc)}`];
            if (feedback.length > 0) lines.push("", `${feedback.length} retour(s) à traiter : bb mockups feedback ${mockup.id}`);
            return ok(lines.join("\n"));
          },
        }),
        elements: cliCommand({
          summary: "Le langage des maquettes : éléments et syntaxe",
          async run() {
            return ok(catalogText());
          },
        }),
        check: cliCommand({
          summary: "Vérifie un source sans l'enregistrer",
          options: { ...sourceOptions, json },
          constraints: [{ kind: "exactly-one", options: ["file", "source"] }],
          async run({ options }, ctx) {
            const doc = parseMockup(await readSource(options, ctx.cwd));
            if (options.json) return ok(JSON.stringify({ diagnostics: doc.diagnostics, screens: doc.screens.map((screen) => screen.id) }));
            const hasErrors = doc.diagnostics.some((diagnostic) => diagnostic.level === "error");
            return { exitCode: hasErrors ? 1 : 0, stdout: bound(summarize(doc)) };
          },
        }),
        save: cliCommand({
          summary: "Crée ou remplace une maquette (la version précédente est gardée)",
          positionals: [{ name: "id", description: "Id (minuscules, chiffres, tirets) ; sans id : tiré du titre" }],
          options: {
            ...sourceOptions,
            project: { type: "string", description: "Projet bb (id ou nom) ; par défaut celui du thread" },
            json,
          },
          constraints: [{ kind: "exactly-one", options: ["file", "source"] }],
          async run({ positionals, options }, ctx) {
            const source = await readSource(options, ctx.cwd);
            const existing = positionals.id ? await loadMockup(positionals.id) : null;
            // Le projet du thread n'est qu'un défaut : un projet que la liste ne connaît pas (Personal) est ignoré.
            const project =
              options.project ?? (existing ? undefined : ctx.projectId ? await resolveProject(ctx.projectId).catch(() => null) : null);
            const { mockup, diagnostics } = await saveMockup({ id: positionals.id, source, project, by: "agent" }).catch(fail);
            if (options.json) return ok(JSON.stringify({ id: mockup.id, title: mockup.title, diagnostics }));
            const doc = parseMockup(mockup.source);
            return ok(
              [
                `${existing ? "Mise à jour" : "Enregistrée"} : ${mockup.id} — ${mockup.title} (${doc.screens.length} écran(s)). Page Mockups de la sidebar pour la voir.`,
                ...formatDiagnostics(diagnostics),
              ].join("\n"),
            );
          },
        }),
        delete: cliCommand({
          summary: "Supprime une maquette, ses versions et ses retours",
          positionals: [{ name: "id", description: "Id de la maquette", required: true }],
          async run({ positionals }) {
            if (!(await removeMockup(positionals.id))) fail(`Maquette inconnue : ${positionals.id}`);
            return ok(`Supprimée : ${positionals.id}`);
          },
        }),
        feedback: cliCommand({
          summary: "Les retours laissés sur la page (à traiter par défaut)",
          positionals: [{ name: "id", description: "Id de la maquette", required: true }],
          options: { all: { type: "boolean", description: "Inclure les retours traités" }, json },
          async run({ positionals, options }) {
            const mockup = await findMockup(positionals.id).catch(fail);
            const feedback = (await loadFeedback(mockup.id)).filter((entry) => options.all || !entry.resolved);
            if (options.json) return ok(JSON.stringify(feedback));
            if (feedback.length === 0) return ok("Aucun retour à traiter.");
            return ok(
              feedback
                .map(
                  (entry) =>
                    `${entry.resolved ? "✓" : "•"} ${entry.id}  [${entry.screen}${entry.element ? ` › ${entry.element}` : ""}${entry.line ? `, l.${entry.line}` : ""}]\n    ${entry.text.replace(/\n/g, "\n    ")}`,
                )
                .join("\n"),
            );
          },
        }),
        resolve: cliCommand({
          summary: "Marque un retour comme traité",
          positionals: [
            { name: "id", description: "Id de la maquette", required: true },
            { name: "feedback", description: "Id du retour (bb mockups feedback)", required: true },
          ],
          async run({ positionals }) {
            const feedback = await loadFeedback(positionals.id);
            const entry = feedback.find((candidate) => candidate.id === positionals.feedback);
            if (!entry) return fail(`Retour inconnu : ${positionals.feedback}`);
            entry.resolved = true;
            await writeFeedback(positionals.id, feedback);
            return ok(`Traité : ${positionals.feedback}`);
          },
        }),
        history: cliCommand({
          summary: "Les versions précédentes d'une maquette",
          positionals: [{ name: "id", description: "Id de la maquette", required: true }],
          options: { json },
          async run({ positionals, options }) {
            const versions = versionInfo(await loadHistory(positionals.id));
            if (options.json) return ok(JSON.stringify(versions));
            if (versions.length === 0) return ok("Aucune version précédente.");
            return ok(
              versions
                .map((version) => `${String(version.index).padStart(2)}  ${new Date(version.at).toLocaleString("fr-FR")}  ${version.by.padEnd(5)}  ${version.lines} lignes`)
                .join("\n"),
            );
          },
        }),
        restore: cliCommand({
          summary: "Revient à une version précédente (la version actuelle est gardée)",
          positionals: [
            { name: "id", description: "Id de la maquette", required: true },
            { name: "index", description: "Numéro donné par bb mockups history", required: true },
          ],
          async run({ positionals }) {
            const index = Number(positionals.index);
            if (!Number.isInteger(index) || index < 0) return fail(`Numéro de version invalide : ${positionals.index}`);
            const mockup = await restoreVersion(positionals.id, index, "agent").catch(fail);
            return ok(`Restaurée : ${mockup.id} (version ${index}).`);
          },
        }),
      },
    }),
  );
}

function bound(text: string): string {
  const max = PLUGIN_CLI_OUTPUT_MAX_BYTES - 64;
  if (Buffer.byteLength(text) <= max) return text;
  return `${Buffer.from(text).subarray(0, max).toString()}\n… (tronqué)`;
}
