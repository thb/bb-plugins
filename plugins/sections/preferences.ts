// Layout preferences of the thread list. This is a readable copy of the
// `shared/preferences.ts` module in bb's bundled `thread-list` plugin (bb 0.52).
// The vendored frontend (vendor/thread-list.js) reads and writes these keys
// through the listPreferences / setPreference / resetPreference RPCs, so the
// key names, schemas and defaults must stay identical to bb's.
import { z } from "zod";

const MAX_ID = 1024;
const MAX_ITEMS = 10_000;
const id = z.string().min(1).max(MAX_ID);
const idList = z.array(id).max(MAX_ITEMS);
export const MAX_ROW_ACTIONS = 3;

const LEGACY_ROW_ACTIONS: Record<string, string> = {
  split: "bb--core/split",
  copyLink: "bb--core/copyLink",
  read: "bb--core/read",
  pin: "bb--core/pin",
  // The bundled list's own "Move to section" action. In this plugin it is
  // registered as sections/move; both keys are accepted.
  move: "sections/move",
  rename: "bb--core/rename",
  archive: "bb--core/archive",
};

function migrateRowActionKey(key: string): string {
  if (Object.hasOwn(LEGACY_ROW_ACTIONS, key)) return LEGACY_ROW_ACTIONS[key]!;
  if (key === "thread-list/move") return "sections/move";
  if (key.startsWith("core/")) return `bb--${key}`;
  return key;
}

const rowActionKey = z
  .string()
  .transform(migrateRowActionKey)
  .pipe(z.string().regex(/^[^/\s]+\/[^/\s]+$/, { message: "Row actions are thread action keys: <owner>/<id>" }));

type Preference<S extends z.ZodType> = { schema: S; defaultValue: z.output<S>; description: string };
function pref<S extends z.ZodType>(schema: S, defaultValue: z.output<S>, description: string): Preference<S> {
  return { schema, defaultValue, description };
}

export const PREFERENCES = {
  showProviderIcons: pref(z.boolean(), true, "Show each thread's agent provider icon before its title."),
  showRowMetadata: pref(z.boolean(), false, "Show plugin metadata, such as pull request status, on each thread row."),
  showEmptyProjects: pref(z.boolean(), true, "Show project groups that have no visible threads when organized by project."),
  threadLifecycles: pref(
    z
      .array(z.enum(["active", "archived"]))
      .min(1)
      .max(2)
      .refine((v) => new Set(v).size === v.length),
    ["active"],
    "Thread lifecycles shown in the list: active, archived, or both. At least one is required.",
  ),
  organizationMode: pref(
    z.enum(["project", "chronological", "machine"]),
    "chronological",
    "How the list groups threads: by project, chronologically with custom sections, or by machine.",
  ),
  environmentGrouping: pref(
    z.union([z.literal("auto"), z.boolean()]),
    "auto",
    "Whether sibling threads sharing a worktree collapse into one row. auto groups them in every organization except chronological.",
  ),
  groupByReadStatus: pref(
    z.boolean(),
    false,
    "List threads that show an unread dot above the rest, keeping the selected sort within each group.",
  ),
  chronologicalSort: pref(z.enum(["updated", "created", "alpha", "none"]), "updated", "Sort field for the chronological organization."),
  sortDirection: pref(z.enum(["default", "ascending", "descending"]), "default", "Sort direction; default keeps the field's natural direction."),
  sectionOrder: pref(idList, ["pinned", "projects", "threads"], "Top-level order when organized by project."),
  manualSectionOrder: pref(idList, ["pinned", "sections", "threads"], "Top-level order when organized chronologically."),
  machineSectionOrder: pref(idList, ["pinned", "machines", "threads"], "Top-level order when organized by machine."),
  hiddenGroups: pref(
    z
      .array(z.union([z.literal("threads"), id.regex(/^(project|section|machine):\S+$/)]))
      .max(MAX_ITEMS)
      .transform((v) => [...new Set(v)]),
    [],
    "Groups moved into More: threads, project:<id>, section:<id>, or machine:<id>.",
  ),
  rowActions: pref(
    z
      .array(rowActionKey)
      .max(MAX_ITEMS)
      .transform((v) => [...new Set(v)])
      .refine((v) => v.length <= MAX_ROW_ACTIONS, { message: `Choose at most ${MAX_ROW_ACTIONS} row actions` }),
    ["bb--core/archive"],
    `Up to ${MAX_ROW_ACTIONS} quick actions shown on a thread row's hover, as thread action keys: bb--core/split, bb--core/copyLink, bb--core/read, bb--core/pin, sections/move, bb--core/rename, bb--core/archive, or a plugin's <pluginId>/<actionId>.`,
  ),
  collapsedSections: pref(z.array(z.enum(["pinned", "threads"])).max(MAX_ITEMS), [], "Built-in sections (pinned, threads) that are collapsed."),
  collapsedProjects: pref(idList, [], "Project ids whose rows are collapsed."),
  collapsedThreads: pref(idList, [], "Thread ids whose child threads are collapsed."),
  collapsedEnvironments: pref(idList, [], "Environment ids whose rows are collapsed."),
  collapsedThreadSections: pref(idList, [], "Custom section ids that are collapsed."),
  collapsedMachines: pref(idList, [], "Machine ids whose rows are collapsed."),
} as const;

export type PreferenceKey = keyof typeof PREFERENCES;
export const PREFERENCE_KEYS = Object.keys(PREFERENCES) as [PreferenceKey, ...PreferenceKey[]];

export function isPreferenceKey(key: string): key is PreferenceKey {
  return Object.hasOwn(PREFERENCES, key);
}

export function preferenceDefault(key: PreferenceKey): unknown {
  return PREFERENCES[key].defaultValue;
}

export function describePreference(key: PreferenceKey): string {
  return PREFERENCES[key].description;
}

export type ParseResult = { success: true; value: unknown } | { success: false; message: string };

export function parsePreference(key: PreferenceKey, value: unknown): ParseResult {
  const parsed = (PREFERENCES[key].schema as z.ZodType).safeParse(value);
  return parsed.success
    ? { success: true, value: parsed.data }
    : { success: false, message: parsed.error.issues.map((issue) => issue.message).join("; ") };
}

/** Stored row actions drop unknown keys instead of invalidating the whole list. */
export function parseStoredPreference(key: PreferenceKey, value: unknown): ParseResult {
  if (key !== "rowActions" || !Array.isArray(value)) return parsePreference(key, value);
  const known = value.flatMap((entry) => {
    const parsed = rowActionKey.safeParse(entry);
    return parsed.success ? [parsed.data] : [];
  });
  return parsePreference(key, [...new Set(known)].slice(0, MAX_ROW_ACTIONS));
}

export const preferencesShape = z.object(
  Object.fromEntries(PREFERENCE_KEYS.map((key) => [key, PREFERENCES[key].schema])) as {
    [K in PreferenceKey]: (typeof PREFERENCES)[K]["schema"];
  },
);
