// Lecture des tickets dans Tadah, et la mémoire que le serveur du plugin en
// garde. Tadah n'a pas d'API REST ouverte aux jetons : on passe par son
// serveur MCP (`POST /mcp`, sans session), avec un jeton d'API personnel.
// Lecture seule : seuls les tools list_projects, list_items et get_item servent.
// La liste d'un board pèse lourd (jusqu'à 200 Ko) : on ne la demande que pour
// lire plusieurs tickets du même board d'un coup.
import { z } from "zod";
import type { Ticket, TicketDetail, TicketRow } from "./contract.ts";
import { refProjectKey } from "./refs.ts";

export const DEFAULT_API_URL = "https://api.tadah.dev";
export const DEFAULT_APP_URL = "https://tadah.dev";

export interface TadahConfig {
  baseUrl: string;
  token: string;
}

/** Une erreur dont le message peut être montré tel quel. */
export class TadahError extends Error {
  override name = "TadahError";
}

export interface FetchResponseLike {
  ok: boolean;
  status: number;
  text(): Promise<string>;
}
export type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal },
) => Promise<FetchResponseLike>;

// ── Appel d'un tool MCP ────────────────────────────────────────────────────

const toolEnvelopeSchema = z.object({
  result: z
    .object({
      content: z.array(z.object({ type: z.string(), text: z.string().optional() })).default([]),
      structuredContent: z.unknown().optional(),
      isError: z.boolean().optional(),
    })
    .optional(),
  error: z.object({ message: z.string() }).optional(),
});

interface ToolResult {
  isError: boolean;
  /** Le texte du résultat : le message, quand `isError`. */
  text: string;
  data: unknown;
}

/** Le corps est du JSON, ou un flux SSE dont la dernière ligne `data:` porte le JSON. */
function parseBody(body: string): unknown {
  const trimmed = body.trim();
  if (trimmed.startsWith("{")) return JSON.parse(trimmed);
  const data = trimmed
    .split(/\r?\n/)
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trim());
  if (data.length === 0) throw new SyntaxError("no JSON in the response");
  return JSON.parse(data[data.length - 1]!);
}

async function callTool(
  config: TadahConfig,
  fetchImpl: FetchLike,
  name: string,
  args: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<ToolResult> {
  let response: FetchResponseLike;
  try {
    response = await fetchImpl(`${config.baseUrl.replace(/\/+$/, "")}/mcp`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${config.token}`,
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
      signal,
    });
  } catch (cause) {
    throw new TadahError(`Tadah injoignable (${cause instanceof Error ? cause.message : String(cause)})`);
  }
  if (response.status === 401) throw new TadahError("Tadah refuse le jeton d'API (401)");
  if (!response.ok) throw new TadahError(`Tadah a répondu ${response.status}`);

  let envelope: z.infer<typeof toolEnvelopeSchema>;
  try {
    envelope = toolEnvelopeSchema.parse(parseBody(await response.text()));
  } catch {
    throw new TadahError("Réponse de Tadah illisible");
  }
  if (envelope.error) throw new TadahError(`Tadah : ${envelope.error.message}`);
  if (!envelope.result) throw new TadahError("Réponse de Tadah illisible");
  return {
    isError: envelope.result.isError === true,
    text: envelope.result.content.map((part) => part.text ?? "").join("\n"),
    data: envelope.result.structuredContent,
  };
}

function parseData<Schema extends z.ZodType>(schema: Schema, tool: string, result: ToolResult): z.infer<Schema> {
  if (result.isError) throw new TadahError(`Tadah (${tool}) : ${result.text}`);
  const parsed = schema.safeParse(result.data);
  if (!parsed.success) throw new TadahError(`Réponse de Tadah inattendue (${tool})`);
  return parsed.data;
}

// ── Lecture des tickets ────────────────────────────────────────────────────

const projectsSchema = z.object({
  projects: z.array(z.object({ id: z.string(), name: z.string(), key: z.string() })),
});
const itemSchema = z.object({
  ref: z.string().nullable(),
  status: z.string().nullish(),
  description: z.string().nullish(),
  archived: z.boolean().nullish(),
  /** Nom du board. */
  project: z.string().nullish(),
});
const itemsSchema = z.object({ count: z.number(), total: z.number(), items: z.array(itemSchema) });

/** Plafond de list_items : au-delà, on lit les refs manquantes une à une. */
const ITEMS_LIMIT = 1000;
/** Jusqu'à ce nombre de refs d'un même board, on les lit une à une (get_item). */
const SINGLE_READS_PER_BOARD = 2;

function toTicket(ref: string, project: string, item: z.infer<typeof itemSchema>): Ticket {
  return {
    ref,
    status: item.status ?? "TODO",
    title: item.description ?? "",
    project: item.project ?? project,
    archived: item.archived === true,
  };
}

/** Un ticket par get_item ; null si Tadah ne connaît pas la ref. */
async function fetchTicket(
  config: TadahConfig,
  fetchImpl: FetchLike,
  ref: string,
  project: string,
  signal?: AbortSignal,
): Promise<Ticket | null> {
  const single = await callTool(config, fetchImpl, "get_item", { id: ref }, signal);
  if (single.isError && single.text.startsWith("Not found")) return null;
  return toTicket(ref, project, parseData(itemSchema, "get_item", single));
}

const detailSchema = itemSchema.extend({
  id: z.string(),
  project_id: z.string(),
  section: z.string().nullish(),
  notes: z.string().nullish(),
  estimation: z.number().nullish(),
  time_spent: z.number().nullish(),
  planned_start: z.string().nullish(),
  planned_end: z.string().nullish(),
  completed_at: z.string().nullish(),
  created_at: z.string().nullish(),
  updated_at: z.string().nullish(),
});

/** L'adresse de la tâche dans l'app Tadah : le board, panneau de détail ouvert. */
export function taskUrl(appUrl: string, projectId: string, itemId: string): string | null {
  const base = appUrl.trim().replace(/\/+$/, "");
  if (!/^https?:\/\//.test(base)) return null;
  const query = new URLSearchParams({ project: projectId, detail: itemId });
  return `${base}/board?${query.toString()}`;
}

/** Tout le contenu d'un ticket (get_item, notes comprises) ; null si Tadah ne connaît pas la ref. */
export async function fetchTicketDetail(
  config: TadahConfig,
  fetchImpl: FetchLike,
  ref: string,
  appUrl: string,
  signal?: AbortSignal,
): Promise<TicketDetail | null> {
  const key = refProjectKey(ref);
  if (key === null) return null;
  const result = await callTool(config, fetchImpl, "get_item", { id: ref }, signal);
  if (result.isError && result.text.startsWith("Not found")) return null;
  const item = parseData(detailSchema, "get_item", result);
  return {
    ...toTicket(ref, key, item),
    section: item.section || null,
    notes: item.notes ?? "",
    estimation: item.estimation ?? null,
    timeSpent: item.time_spent ?? null,
    plannedStart: item.planned_start ?? null,
    plannedEnd: item.planned_end ?? null,
    completedAt: item.completed_at ?? null,
    createdAt: item.created_at ?? null,
    updatedAt: item.updated_at ?? null,
    url: taskUrl(appUrl, item.project_id, item.id),
  };
}

/**
 * L'état de chaque ref demandée : son ticket, ou null si Tadah ne la connaît
 * pas. Un ou deux tickets d'un board se lisent un à un ; au-delà, un appel
 * pour la liste des boards puis un par board (une ref dont la clé n'est celle
 * d'aucun board ne coûte alors rien). Lève TadahError si Tadah ne répond pas.
 */
export async function fetchTickets(
  config: TadahConfig,
  fetchImpl: FetchLike,
  refs: readonly string[],
  signal?: AbortSignal,
): Promise<Map<string, Ticket | null>> {
  const tickets = new Map<string, Ticket | null>();
  const refsByKey = new Map<string, string[]>();
  for (const ref of new Set(refs)) {
    const key = refProjectKey(ref);
    if (key === null) tickets.set(ref, null);
    else refsByKey.set(key, [...(refsByKey.get(key) ?? []), ref]);
  }
  const groups = [...refsByKey];
  const singles = groups.filter(([, wanted]) => wanted.length <= SINGLE_READS_PER_BOARD);
  const boards = groups.filter(([, wanted]) => wanted.length > SINGLE_READS_PER_BOARD);
  await Promise.all(
    singles.flatMap(([key, wanted]) =>
      wanted.map(async (ref) => tickets.set(ref, await fetchTicket(config, fetchImpl, ref, key, signal))),
    ),
  );
  if (boards.length === 0) return tickets;

  const { projects } = parseData(
    projectsSchema,
    "list_projects",
    await callTool(config, fetchImpl, "list_projects", { include_archived: true }, signal),
  );
  await Promise.all(
    boards.map(async ([key, wanted]) => {
      const project = projects.find((candidate) => candidate.key === key);
      if (!project) {
        for (const ref of wanted) tickets.set(ref, null);
        return;
      }
      const page = parseData(
        itemsSchema,
        "list_items",
        await callTool(
          config,
          fetchImpl,
          "list_items",
          { project_id: project.id, include_archived: true, limit: ITEMS_LIMIT },
          signal,
        ),
      );
      const byRef = new Map(page.items.map((item) => [item.ref, item]));
      for (const ref of wanted) {
        const item = byRef.get(ref);
        if (item) {
          tickets.set(ref, toTicket(ref, project.name, item));
        } else if (page.total > page.count) {
          // Board plus grand que la page : la ref est peut-être au-delà.
          tickets.set(ref, await fetchTicket(config, fetchImpl, ref, project.name, signal));
        } else {
          tickets.set(ref, null);
        }
      }
    }),
  );
  return tickets;
}

// ── Mémoire des tickets ────────────────────────────────────────────────────

export interface TicketStoreOptions {
  /** Lit ces refs dans Tadah ; lève une erreur si la lecture échoue. */
  load(refs: string[], signal: AbortSignal): Promise<Map<string, Ticket | null>>;
  /** Refs dont la ligne servie a changé : à relire par les clients. */
  onChange(refs: string[]): void;
  now?: () => number;
  /** Délai avant de relire les refs qu'un client recommence à afficher. */
  watchDelayMs?: number;
}

/** Âge au-delà duquel une lecture relance Tadah en arrière-plan. */
export const FRESH_MS = 300_000;
/** Une ref que Tadah ne connaît pas (« UTF-8 ») n'est redemandée qu'après ce délai. */
export const ABSENT_FRESH_MS = 1_800_000;
/** Après un échec, on ne relance pas Tadah à chaque lecture. */
const FAILURE_BACKOFF_MS = 10_000;
const LOAD_TIMEOUT_MS = 15_000;
/** Une ref que plus personne ne regarde est oubliée après ce délai. */
const FORGET_MS = 3_600_000;
/** Les refs d'une sidebar arrivent une à une : on attend un peu pour les lire ensemble. */
const WATCH_DELAY_MS = 100;

/**
 * Garde le dernier état connu de chaque ref. Une lecture répond de mémoire dès
 * qu'elle le peut et rafraîchit en arrière-plan ; un changement est signalé par
 * `onChange` pour que les clients relisent la ligne.
 */
export class TicketStore {
  private readonly entries = new Map<string, { ticket: Ticket | null; at: number }>();
  /** Dernière ligne rendue pour chaque ref, pour ne signaler que les vrais changements. */
  private readonly served = new Map<string, string>();
  /** Nombre de clients qui affichent chaque ref. */
  private readonly watched = new Map<string, number>();
  private watchTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly queue = new Set<string>();
  /** Refs de la lecture en cours. */
  private loading = new Set<string>();
  private running: Promise<void> | null = null;
  private lastError: string | null = null;
  private failedAt = Number.NEGATIVE_INFINITY;
  /** Change à chaque reset : une lecture partie avant ne compte plus. */
  private generation = 0;
  private readonly abort = new AbortController();
  private readonly options: TicketStoreOptions;
  private readonly now: () => number;

  constructor(options: TicketStoreOptions) {
    this.options = options;
    this.now = options.now ?? Date.now;
  }

  /** Une ligne par clé demandée. */
  async read(keys: readonly string[]): Promise<Record<string, TicketRow>> {
    const now = this.now();
    const missing = keys.filter((key) => !this.entries.has(key));
    if (missing.length > 0) {
      if (now - this.failedAt >= FAILURE_BACKOFF_MS) await this.refresh(keys);
    } else if (keys.some((key) => now - this.entries.get(key)!.at > FRESH_MS)) {
      void this.refresh(keys);
    }
    const rows: Record<string, TicketRow> = {};
    for (const key of keys) {
      const row = this.row(key);
      rows[key] = row;
      this.served.set(key, JSON.stringify(row));
    }
    return rows;
  }

  /**
   * Une ref est affichée par un client jusqu'à ce que `signal` s'interrompe.
   * Si ce qu'on en sait a vieilli (fenêtre restée cachée, serveur relancé), on
   * la relit sans attendre la prochaine relecture périodique.
   */
  watch(key: string, signal: AbortSignal): void {
    if (signal.aborted) return;
    this.watched.set(key, (this.watched.get(key) ?? 0) + 1);
    signal.addEventListener(
      "abort",
      () => {
        const count = (this.watched.get(key) ?? 1) - 1;
        if (count > 0) this.watched.set(key, count);
        else this.watched.delete(key);
      },
      { once: true },
    );
    if (this.isStale(key) && this.watchTimer === null) {
      this.watchTimer = setTimeout(() => {
        this.watchTimer = null;
        const stale = [...this.watched.keys()].filter((ref) => this.isStale(ref));
        if (stale.length > 0) void this.refresh(stale);
      }, this.options.watchDelayMs ?? WATCH_DELAY_MS);
    }
  }

  /**
   * Relit dans Tadah les refs affichées (rien à faire si personne ne regarde).
   * Avec `only`, seulement celles-là : les tickets du thread qui vient de bouger.
   */
  async refreshWatched(only?: readonly string[]): Promise<void> {
    const now = this.now();
    if (only) {
      const refs = only.filter((ref) => this.watched.has(ref));
      if (refs.length > 0) await this.refresh(refs);
      return;
    }
    for (const [ref, entry] of this.entries) {
      if (!this.watched.has(ref) && now - entry.at > FORGET_MS) {
        this.entries.delete(ref);
        this.served.delete(ref);
      }
    }
    const refs = [...this.watched.keys()].filter((ref) => {
      const entry = this.entries.get(ref);
      return !entry || entry.ticket !== null || now - entry.at > ABSENT_FRESH_MS;
    });
    if (refs.length > 0) await this.refresh(refs);
  }

  /** Oublie tout : la configuration a changé. */
  reset(): void {
    this.generation += 1;
    this.entries.clear();
    this.served.clear();
    this.queue.clear();
    this.lastError = null;
    this.failedAt = Number.NEGATIVE_INFINITY;
  }

  dispose(): void {
    this.abort.abort();
    if (this.watchTimer !== null) clearTimeout(this.watchTimer);
    this.watchTimer = null;
  }

  /** Jamais lue ou trop ancienne, et pas déjà en cours de lecture. */
  private isStale(key: string): boolean {
    if (this.queue.has(key) || this.loading.has(key)) return false;
    const entry = this.entries.get(key);
    return !entry || this.now() - entry.at > FRESH_MS;
  }

  private row(key: string): TicketRow {
    const entry = this.entries.get(key);
    if (!entry) return { outcome: "unavailable", message: this.lastError ?? "Pas encore lu dans Tadah" };
    return entry.ticket ? { outcome: "found", ticket: entry.ticket } : { outcome: "absent" };
  }

  /** Les demandes qui arrivent pendant une lecture partent ensemble dans la suivante. */
  private refresh(refs: Iterable<string>): Promise<void> {
    for (const ref of refs) this.queue.add(ref);
    this.running ??= this.drain().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async drain(): Promise<void> {
    while (this.queue.size > 0 && !this.abort.signal.aborted) {
      const batch = [...this.queue];
      this.queue.clear();
      this.loading = new Set(batch);
      const generation = this.generation;
      let loaded: Map<string, Ticket | null> | null = null;
      let error: string | null = null;
      try {
        const signal = AbortSignal.any([this.abort.signal, AbortSignal.timeout(LOAD_TIMEOUT_MS)]);
        loaded = await this.options.load(batch, signal);
      } catch (cause) {
        error = cause instanceof TadahError ? cause.message : "Lecture de Tadah impossible";
      }
      this.loading = new Set();
      if (generation !== this.generation) continue;
      if (loaded) {
        const at = this.now();
        for (const ref of batch) this.entries.set(ref, { ticket: loaded.get(ref) ?? null, at });
        this.lastError = null;
      } else {
        this.lastError = error;
        this.failedAt = this.now();
      }
      const changed = batch.filter((ref) => {
        const before = this.served.get(ref);
        return before !== undefined && before !== JSON.stringify(this.row(ref));
      });
      if (changed.length > 0) {
        try {
          this.options.onChange(changed);
        } catch {
          // Le plugin a été rechargé entre-temps : plus personne à prévenir.
        }
      }
    }
  }
}
