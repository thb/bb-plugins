import { cliCommand, defineCli, PluginCliError, type BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { rpcContract, sectionDefaultsMapSchema, sectionDefaultsSchema, type SectionDefaults, type SectionDefaultsMap } from "./contract.ts";
import {
  describePreference,
  isPreferenceKey,
  parsePreference,
  parseStoredPreference,
  PREFERENCE_KEYS,
  preferenceDefault,
  type PreferenceKey,
} from "./preferences.ts";

const PREFERENCE_PREFIX = "preference:";
const SECTION_DEFAULTS_KEY = "section-defaults";
const IMPORT_MARKER = "migration:thread-list-preferences:v1";
const REALTIME_CHANNEL = "preferences";
const PERSONAL_PROJECT_ID = "proj_personal";

class PreferenceValidationError extends Error {
  constructor(
    readonly key: PreferenceKey,
    readonly detail: string,
  ) {
    super(`Invalid value for ${key}: ${detail}`);
    this.name = "PreferenceValidationError";
  }
}

const json = { type: "boolean", description: "Emit machine-readable JSON" } as const;
const str = (description: string) => ({ type: "string", description }) as const;
const flag = (description: string) => ({ type: "boolean", description }) as const;

const sectionSchema = z.object({ id: z.string(), name: z.string() }).passthrough();
const projectSchema = z.object({ id: z.string(), name: z.string() }).passthrough();

function unwrapList(value: unknown, key: string): unknown {
  if (Array.isArray(value)) return value;
  if (value && typeof value === "object" && Array.isArray((value as Record<string, unknown>)[key])) {
    return (value as Record<string, unknown>)[key];
  }
  return [];
}

function parseCliValue(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

export default async function sectionsPlugin(bb: BbPluginApi) {
  // ── Layout preferences (same contract as bb's bundled thread list) ──────────
  const kvKey = (key: PreferenceKey) => `${PREFERENCE_PREFIX}${key}`;

  async function readPreference(key: PreferenceKey): Promise<unknown> {
    const stored = await bb.storage.kv.get(kvKey(key));
    if (stored === undefined) return preferenceDefault(key);
    const parsed = parseStoredPreference(key, stored);
    if (parsed.success) return parsed.value;
    bb.log.warn(`stored preference ${key} is invalid (${parsed.message}); using the default`);
    return preferenceDefault(key);
  }

  async function readAllPreferences(): Promise<Record<PreferenceKey, unknown>> {
    const entries = await Promise.all(PREFERENCE_KEYS.map(async (key) => [key, await readPreference(key)] as const));
    return Object.fromEntries(entries) as Record<PreferenceKey, unknown>;
  }

  async function writePreference(key: PreferenceKey, value: unknown, origin: string | null): Promise<unknown> {
    const parsed = parsePreference(key, value);
    if (!parsed.success) throw new PreferenceValidationError(key, parsed.message);
    await bb.storage.kv.set(kvKey(key), parsed.value as never);
    bb.realtime.publish(REALTIME_CHANNEL, { key, value: parsed.value, origin });
    return parsed.value;
  }

  async function resetPreference(key: PreferenceKey): Promise<unknown> {
    await bb.storage.kv.delete(kvKey(key));
    const value = preferenceDefault(key);
    bb.realtime.publish(REALTIME_CHANNEL, { key, value, origin: null });
    return value;
  }

  /** On first start, copy the bundled thread list's layout so the switch is seamless. */
  async function importThreadListPreferences(): Promise<string[]> {
    if ((await bb.storage.kv.get(IMPORT_MARKER)) === true) return [];
    let source: Record<string, unknown>;
    try {
      source = await bb.sdk.plugins.callRpc({
        pluginId: "thread-list",
        method: "listPreferences",
        input: null,
        outputSchema: z.object({ preferences: z.record(z.string(), z.unknown()) }).transform((v) => v.preferences),
      });
    } catch (error) {
      bb.log.warn(`could not read the bundled thread list's preferences: ${error instanceof Error ? error.message : String(error)}`);
      return [];
    }
    const imported: string[] = [];
    for (const key of PREFERENCE_KEYS) {
      if ((await bb.storage.kv.get(kvKey(key))) !== undefined) continue;
      if (!(key in source)) continue;
      const parsed = parseStoredPreference(key, source[key]);
      if (!parsed.success) continue;
      if (JSON.stringify(parsed.value) === JSON.stringify(preferenceDefault(key))) continue;
      await bb.storage.kv.set(kvKey(key), parsed.value as never);
      imported.push(key);
    }
    await bb.storage.kv.set(IMPORT_MARKER, true);
    return imported;
  }

  function requirePreferenceKey(key: string): PreferenceKey {
    if (isPreferenceKey(key)) return key;
    throw new PluginCliError(`Unknown preference: ${key}`, {
      code: "unknown_preference",
      hint: `Known preferences: ${PREFERENCE_KEYS.join(", ")}.`,
    });
  }

  // ── Section defaults ───────────────────────────────────────────────────────
  async function readSectionDefaults(): Promise<SectionDefaultsMap> {
    const stored = await bb.storage.kv.get(SECTION_DEFAULTS_KEY);
    if (stored === undefined) return {};
    const parsed = sectionDefaultsMapSchema.safeParse(stored);
    if (parsed.success) return parsed.data;
    bb.log.warn(`stored section defaults are invalid (${parsed.error.message}); ignoring them`);
    return {};
  }

  async function writeSectionDefaults(map: SectionDefaultsMap): Promise<void> {
    await bb.storage.kv.set(SECTION_DEFAULTS_KEY, sectionDefaultsMapSchema.parse(map) as never);
  }

  async function listSections() {
    return z.array(sectionSchema).parse(unwrapList(await bb.sdk.threadSections.list(), "sections"));
  }

  async function listProjects() {
    const projects = z.array(projectSchema).parse(unwrapList(await bb.sdk.projects.list(), "projects"));
    if (!projects.some((p) => p.id === PERSONAL_PROJECT_ID)) projects.push({ id: PERSONAL_PROJECT_ID, name: "Personal" });
    return projects;
  }

  async function resolveSection(query: string) {
    const sections = await listSections();
    const exact = sections.find((s) => s.id === query);
    if (exact) return exact;
    const wanted = normalize(query);
    const matches = sections.filter((s) => normalize(s.name) === wanted);
    if (matches.length === 1) return matches[0]!;
    const partial = sections.filter((s) => normalize(s.name).startsWith(wanted));
    if (matches.length === 0 && partial.length === 1) return partial[0]!;
    throw new PluginCliError(`No single section matches "${query}"`, {
      code: "unknown_section",
      hint: `Sections: ${sections.map((s) => `${s.name} (${s.id})`).join(", ")}`,
    });
  }

  async function resolveProject(query: string): Promise<string> {
    if (["personal", "perso", "none"].includes(query.toLowerCase())) return PERSONAL_PROJECT_ID;
    const projects = await listProjects();
    const match = projects.find((p) => p.id === query) ?? projects.find((p) => normalize(p.name) === normalize(query));
    if (match) return match.id;
    throw new PluginCliError(`Unknown project: ${query}`, {
      code: "unknown_project",
      hint: `Projects: ${projects.map((p) => `${p.name} (${p.id})`).join(", ")}`,
    });
  }

  async function describeDefaults(): Promise<string> {
    const [map, sections, projects] = await Promise.all([readSectionDefaults(), listSections(), listProjects()]);
    const projectName = (id: string | undefined) => (id ? (projects.find((p) => p.id === id)?.name ?? `${id} (missing)`) : "—");
    const rows = sections.map((s) => {
      const d = map[s.id] ?? {};
      const model = d.providerId || d.model ? [d.providerId, d.model, d.reasoningLevel].filter(Boolean).join(" / ") : "—";
      return [s.name, s.id, projectName(d.projectId), model, d.tadahProject ?? "—"];
    });
    const header = ["Section", "Id", "Project", "Model", "Tadah"];
    const widths = header.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i]!.length)));
    const line = (cells: string[]) => cells.map((c, i) => c.padEnd(widths[i]!)).join("  ").trimEnd();
    return [line(header), ...rows.map(line)].join("\n");
  }

  bb.rpc.register(rpcContract, {
    async listPreferences() {
      return { preferences: (await readAllPreferences()) as never };
    },
    async setPreference({ key, value, origin }) {
      return { key, value: await writePreference(key, value, origin ?? null) };
    },
    async resetPreference({ key }) {
      return { key, value: await resetPreference(key) };
    },
    async sectionDefaults({ sectionId }) {
      const defaults = (await readSectionDefaults())[sectionId];
      return { defaults: defaults && Object.keys(defaults).length > 0 ? defaults : null };
    },
  });

  bb.cli.register(
    defineCli({
      name: bb.pluginId,
      summary: "Sidebar thread list whose sections open New thread on their own project, model and Tadah project",
      description:
        "`defaults` sets what a section's + (New thread in this section) preselects. `prefs` reads and writes the list's layout, like `bb thread-list prefs`. A section or project can be named by id or by name.",
      commands: {
        "defaults list": cliCommand({
          summary: "Show every section with its default project, model and Tadah project",
          options: { json },
          async run(input) {
            if (input.options.json) return { exitCode: 0, stdout: JSON.stringify(await readSectionDefaults()) };
            return { exitCode: 0, stdout: await describeDefaults() };
          },
        }),
        "defaults set": cliCommand({
          summary: "Set a section's default project, model or Tadah project (other fields are kept)",
          positionals: [{ name: "section", description: "Section id or name", required: true }],
          options: {
            project: str("Project id or name; personal for the Personal folder"),
            provider: str("Agent provider id, e.g. claude-code or codex"),
            model: str("Model id, e.g. claude-opus-5-6"),
            reasoning: str("Reasoning level, e.g. medium, high, xhigh"),
            tadah: str("Tadah project key, e.g. FBX"),
            json,
          },
          async run(input) {
            const section = await resolveSection(input.positionals.section);
            const map = await readSectionDefaults();
            const next: SectionDefaults = { ...map[section.id] };
            const o = input.options;
            if (o.project !== undefined) next.projectId = await resolveProject(o.project);
            if (o.provider !== undefined) next.providerId = o.provider;
            if (o.model !== undefined) next.model = o.model;
            if (o.reasoning !== undefined) next.reasoningLevel = o.reasoning;
            if (o.tadah !== undefined) next.tadahProject = o.tadah.toUpperCase();
            if ((next.model || next.reasoningLevel) && !next.providerId) {
              throw new PluginCliError("A model or reasoning level needs a provider", {
                code: "missing_provider",
                hint: "Add --provider claude-code (or codex, …).",
              });
            }
            const parsed = sectionDefaultsSchema.safeParse(next);
            if (!parsed.success) {
              throw new PluginCliError(parsed.error.issues.map((i) => i.message).join("; "), { code: "invalid_section_defaults" });
            }
            map[section.id] = parsed.data;
            await writeSectionDefaults(map);
            return {
              exitCode: 0,
              stdout: input.options.json ? JSON.stringify({ sectionId: section.id, defaults: parsed.data }) : `${section.name}: ${JSON.stringify(parsed.data)}`,
            };
          },
        }),
        "defaults unset": cliCommand({
          summary: "Remove some or all of a section's defaults",
          positionals: [{ name: "section", description: "Section id or name", required: true }],
          options: {
            project: flag("Remove the default project"),
            model: flag("Remove the default provider, model and reasoning level"),
            tadah: flag("Remove the Tadah project"),
            all: flag("Remove every default of the section"),
          },
          async run(input) {
            const section = await resolveSection(input.positionals.section);
            const map = await readSectionDefaults();
            const o = input.options;
            if (!o.project && !o.model && !o.tadah && !o.all) {
              throw new PluginCliError("Say what to remove", { code: "nothing_to_unset", hint: "--project, --model, --tadah or --all" });
            }
            const next: SectionDefaults = o.all ? {} : { ...map[section.id] };
            if (o.project) delete next.projectId;
            if (o.model) {
              delete next.providerId;
              delete next.model;
              delete next.reasoningLevel;
            }
            if (o.tadah) delete next.tadahProject;
            if (Object.keys(next).length === 0) delete map[section.id];
            else map[section.id] = next;
            await writeSectionDefaults(map);
            return { exitCode: 0, stdout: `${section.name}: ${JSON.stringify(next)}` };
          },
        }),
        "defaults show": cliCommand({
          summary: "Show the defaults of a thread's section (default: the current thread)",
          options: { thread: str("Thread id (default: the current thread)"), json },
          async run(input, ctx) {
            const threadId = input.options.thread ?? ctx.threadId;
            if (!threadId) throw new PluginCliError("No thread given", { code: "missing_thread", hint: "Pass --thread <id>." });
            const thread = z
              .object({ sectionId: z.string().nullable().optional() })
              .passthrough()
              .parse(await bb.sdk.threads.get({ threadId }));
            const sectionId = thread.sectionId ?? null;
            const defaults = sectionId ? ((await readSectionDefaults())[sectionId] ?? null) : null;
            if (input.options.json) return { exitCode: 0, stdout: JSON.stringify({ threadId, sectionId, defaults }) };
            if (!sectionId) return { exitCode: 0, stdout: `${threadId} is not in a section.` };
            const section = (await listSections()).find((s) => s.id === sectionId);
            return { exitCode: 0, stdout: `${section?.name ?? sectionId}: ${JSON.stringify(defaults ?? {})}` };
          },
        }),
        "prefs list": cliCommand({
          summary: "List every layout preference and its current value",
          options: { json },
          async run(input) {
            const all = await readAllPreferences();
            if (input.options.json) return { exitCode: 0, stdout: JSON.stringify(all) };
            return {
              exitCode: 0,
              stdout: PREFERENCE_KEYS.map((key) => `${key}\t${JSON.stringify(all[key])}\t${describePreference(key)}`).join("\n"),
            };
          },
        }),
        "prefs get": cliCommand({
          summary: "Print one layout preference",
          positionals: [{ name: "key", description: "Preference name", required: true }],
          options: { json },
          async run(input) {
            const key = requirePreferenceKey(input.positionals.key);
            const value = await readPreference(key);
            return { exitCode: 0, stdout: input.options.json ? JSON.stringify({ key, value }) : JSON.stringify(value) };
          },
        }),
        "prefs set": cliCommand({
          summary: "Set one layout preference",
          positionals: [
            { name: "key", description: "Preference name", required: true },
            { name: "value", description: `JSON value, e.g. '"machine"' or '["pinned","threads"]'`, required: true },
          ],
          options: { json },
          async run(input) {
            const key = requirePreferenceKey(input.positionals.key);
            try {
              const value = await writePreference(key, parseCliValue(input.positionals.value), null);
              return { exitCode: 0, stdout: input.options.json ? JSON.stringify({ key, value }) : `${key} = ${JSON.stringify(value)}` };
            } catch (error) {
              if (error instanceof PreferenceValidationError) {
                throw new PluginCliError(error.message, { code: "invalid_preference_value", hint: describePreference(key) });
              }
              throw error;
            }
          },
        }),
        "prefs reset": cliCommand({
          summary: "Restore one layout preference to its default",
          positionals: [{ name: "key", description: "Preference name", required: true }],
          options: { json },
          async run(input) {
            const key = requirePreferenceKey(input.positionals.key);
            const value = await resetPreference(key);
            return { exitCode: 0, stdout: input.options.json ? JSON.stringify({ key, value }) : `${key} = ${JSON.stringify(value)}` };
          },
        }),
      },
    }),
  );

  const imported = await importThreadListPreferences();
  if (imported.length > 0) bb.log.info(`imported the bundled thread list's preferences: ${imported.join(", ")}`);
}
