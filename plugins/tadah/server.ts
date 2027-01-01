// bb-plugin-tadah — backend.
//
// Répond au frontend (app.tsx) : pour chaque ref de ticket d'un thread, son
// statut dans Tadah. Le serveur garde le dernier état connu (tadah.ts), le
// relit toutes les cinq minutes tant que la sidebar l'affiche, relit les
// tickets d'un thread dès que son agent rend la main, et prévient les clients
// quand un statut change.
// Le rattachement d'un thread à ses tickets (`bb tadah link`) vit dans les
// métadonnées du thread, sous l'espace du plugin : `{ refs: ["SGR-129"] }`.
// Lecture seule côté Tadah : le plugin n'y modifie rien.
import { setTimeout as sleep } from "node:timers/promises";
import { cliCommand, defineCli, PluginCliError, type BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { linkTag, rpcContract, ticketTag, type ThreadLink, type TicketDetailRow, type TicketRow } from "./contract.ts";
import { extractRefs, linkedRefsOf, MAX_LINKED_REFS, parseLinkedRefs } from "./refs.ts";
import {
  DEFAULT_API_URL,
  DEFAULT_APP_URL,
  fetchTicketDetail,
  fetchTickets,
  TadahError,
  TicketStore,
  type TadahConfig,
} from "./tadah.ts";

export { rpcContract };

const DEFAULT_POLL_MINUTES = 5;
const MISSING_TOKEN =
  "Colle un jeton d'API Tadah (Tadah → Settings → Integrations) dans les réglages du plugin.";

/** `experimental_listPluginMetadata` prend 200 threads au plus par appel. */
const METADATA_BATCH = 200;

function describeRow(ref: string, row: TicketRow | undefined): string {
  if (row?.outcome === "found") return `${ref} · ${row.ticket.status} — ${row.ticket.title}`;
  if (row?.outcome === "absent") return `${ref} · inconnu de Tadah`;
  return `${ref} · statut indisponible (${row?.message ?? "pas de réponse"})`;
}

interface Config extends TadahConfig {
  appUrl: string;
  pollMs: number;
}

function readConfig(values: {
  apiToken?: unknown;
  apiUrl?: unknown;
  appUrl?: unknown;
  pollMinutes?: unknown;
}): Config {
  const token = typeof values.apiToken === "string" ? values.apiToken.trim() : "";
  const url = typeof values.apiUrl === "string" ? values.apiUrl.trim() : "";
  const appUrl = typeof values.appUrl === "string" ? values.appUrl.trim() : "";
  const minutes = typeof values.pollMinutes === "number" ? values.pollMinutes : DEFAULT_POLL_MINUTES;
  return {
    token,
    baseUrl: url || DEFAULT_API_URL,
    appUrl: appUrl || DEFAULT_APP_URL,
    pollMs: Math.min(60, Math.max(1, minutes)) * 60_000,
  };
}

/** Une ligne de détail dont le message d'erreur peut être montré tel quel. */
function unavailable(cause: unknown): TicketDetailRow {
  return {
    outcome: "unavailable",
    message: cause instanceof TadahError ? cause.message : "Lecture de Tadah impossible",
  };
}

export default async function plugin(bb: BbPluginApi) {
  const settings = bb.settings.define({
    apiToken: {
      type: "string",
      label: "Jeton d'API Tadah",
      description: "Jeton personnel `tdh_…`, créé dans Tadah → Settings → Integrations. Il reste sur le serveur bb.",
      secret: true,
    },
    apiUrl: {
      type: "string",
      label: "URL de l'API Tadah",
      default: DEFAULT_API_URL,
    },
    appUrl: {
      type: "string",
      label: "URL de l'app Tadah",
      description: "Pour le lien « Ouvrir dans Tadah » de l'onglet d'un ticket.",
      default: DEFAULT_APP_URL,
    },
    pollMinutes: {
      type: "number",
      label: "Relecture (minutes)",
      description:
        "Délai entre deux relectures de tous les tickets affichés, de 1 à 60. Les tickets d'un thread sont de toute façon relus dès que son agent rend la main.",
      experimental_schema: z.number().int().min(1).max(60),
      default: DEFAULT_POLL_MINUTES,
    },
  });
  let config = readConfig(await settings.get());
  if (!config.token) bb.status.needsConfiguration(MISSING_TOKEN);

  const store = new TicketStore({
    load(refs, signal) {
      if (!config.token) throw new TadahError(MISSING_TOKEN);
      return fetchTickets(config, fetch, refs, signal);
    },
    onChange(refs) {
      bb.rpc.experimental_invalidate(refs.map(ticketTag));
    },
  });
  bb.onDispose(() => store.dispose());

  settings.onChange((next) => {
    const previous = config;
    config = readConfig(next);
    if (config.token === previous.token && config.baseUrl === previous.baseUrl) {
      // Seuls les liens « Ouvrir dans Tadah » dépendent de l'URL de l'app.
      if (config.appUrl !== previous.appUrl) bb.rpc.experimental_invalidateAll();
      return;
    }
    store.reset();
    bb.rpc.experimental_invalidateAll();
  });

  async function readLinks(threadIds: readonly string[]): Promise<Record<string, ThreadLink>> {
    const links: Record<string, ThreadLink> = Object.fromEntries(threadIds.map((id) => [id, { refs: [] }]));
    for (let start = 0; start < threadIds.length; start += METADATA_BATCH) {
      const { threads } = await bb.sdk.threads.experimental_listPluginMetadata({
        threadIds: threadIds.slice(start, start + METADATA_BATCH),
      });
      for (const { threadId, metadata } of threads) links[threadId] = { refs: linkedRefsOf(metadata) };
    }
    return links;
  }

  bb.rpc.register(rpcContract, {
    tickets: ({ keys }) => store.read(keys),
    links: ({ keys }) => readLinks(keys),
    async ticket({ ref }): Promise<TicketDetailRow> {
      if (!config.token) return { outcome: "unavailable", message: MISSING_TOKEN };
      try {
        const signal = AbortSignal.timeout(15_000);
        const ticket = await fetchTicketDetail(config, fetch, ref, config.appUrl, signal);
        return ticket ? { outcome: "found", ticket } : { outcome: "absent" };
      } catch (cause) {
        return unavailable(cause);
      }
    },
  });
  // Tant qu'un client affiche une ref, elle fait partie des relectures.
  bb.rpc.experimental_whileWatched("tickets", (read, signal) => {
    if ("key" in read) store.watch(read.key, signal);
  });

  const threadOption = {
    type: "string",
    description: "Id du thread (par défaut : le thread courant)",
    aliases: ["thread-id", "id"],
  } as const;
  function targetThread(option: string | undefined, current: string | undefined): string {
    const threadId = option ?? current;
    if (!threadId) {
      throw new PluginCliError("aucun thread visé", {
        code: "thread_required",
        hint: "Hors d'un thread, ajoute --thread <id>.",
      });
    }
    return threadId;
  }
  async function writeLink(threadId: string, refs: string[]): Promise<void> {
    try {
      await bb.sdk.threads.updatePluginMetadata(
        refs.length > 0 ? { threadId, set: { refs } } : { threadId, remove: ["refs"] },
      );
    } catch (cause) {
      throw new PluginCliError(`thread ${threadId} : ${cause instanceof Error ? cause.message : String(cause)}`, {
        code: "thread_update_failed",
      });
    }
    bb.rpc.experimental_invalidate([linkTag(threadId)]);
  }

  bb.cli.register(
    defineCli({
      name: "tadah",
      summary: "Rattacher un thread à ses tickets Tadah (badge de la sidebar)",
      commands: {
        link: cliCommand({
          summary: "Rattacher un thread à un ou plusieurs tickets ; remplace le rattachement précédent",
          positionals: [
            {
              name: "refs",
              description: `Refs de ticket, ex. SGR-129 (${MAX_LINKED_REFS} au plus)`,
              variadic: true,
            },
          ],
          options: { thread: threadOption },
          async run(input, ctx) {
            const threadId = targetThread(input.options.thread, ctx.threadId);
            const parsed = parseLinkedRefs(input.positionals.refs);
            if ("invalid" in parsed || parsed.refs.length === 0) {
              throw new PluginCliError(
                "invalid" in parsed ? `ref invalide : ${parsed.invalid}` : "aucune ref donnée",
                { code: "invalid_ref", hint: "Une ref est la clé du board et un numéro : SGR-129, FBX-12." },
              );
            }
            await writeLink(threadId, parsed.refs);
            const rows = await store.read(parsed.refs);
            return {
              exitCode: 0,
              stdout: [`${threadId} rattaché à :`, ...parsed.refs.map((ref) => `  ${describeRow(ref, rows[ref])}`)].join("\n"),
            };
          },
        }),
        unlink: cliCommand({
          summary: "Retirer le rattachement d'un thread (le badge retombe sur son titre ou sa branche)",
          options: { thread: threadOption },
          async run(input, ctx) {
            const threadId = targetThread(input.options.thread, ctx.threadId);
            await writeLink(threadId, []);
            return { exitCode: 0, stdout: `${threadId} n'est plus rattaché à un ticket.` };
          },
        }),
        show: cliCommand({
          summary: "Afficher les tickets auxquels un thread est rattaché, avec leur statut",
          options: { thread: threadOption },
          async run(input, ctx) {
            const threadId = targetThread(input.options.thread, ctx.threadId);
            const refs = (await readLinks([threadId]))[threadId]?.refs ?? [];
            if (refs.length === 0) return { exitCode: 0, stdout: `${threadId} n'est rattaché à aucun ticket.` };
            const rows = await store.read(refs);
            return { exitCode: 0, stdout: refs.map((ref) => describeRow(ref, rows[ref])).join("\n") };
          },
        }),
      },
    }),
  );

  // Un agent qui rend la main vient souvent de changer le statut de son ticket.
  bb.events.on("thread.idle", async ({ thread }) => {
    const linked = (await readLinks([thread.id]))[thread.id]?.refs ?? [];
    await store.refreshWatched(linked.length > 0 ? linked : extractRefs(thread.title ?? ""));
  });

  bb.background.service("refresh", {
    async start(signal) {
      while (!signal.aborted) {
        try {
          await sleep(config.pollMs, undefined, { signal });
        } catch {
          return;
        }
        await store.refreshWatched();
      }
    },
  });
}
