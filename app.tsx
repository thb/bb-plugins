// bb-plugin-tadah — frontend : le badge de ticket sur chaque ligne de thread,
// et l'onglet « ticket » du panneau de droite qu'un clic sur le badge ouvre.
//
// Les tickets d'un thread sont ceux auxquels il est rattaché (`bb tadah link`),
// sinon la ref lue dans son titre (FBX-12), sinon celle du nom de sa branche ;
// chaque badge prend la couleur du statut du ticket dans Tadah.
// bb n'affiche la ligne de métadonnées que si l'expérience `threadRowMetadata`
// est active et l'option Organize → Rows → Metadata cochée.
//
// La sidebar n'a pas de panneau à elle : seul le thread affiché en a un. Le
// clic passe donc par l'action de thread « Ouvrir le ticket », qui reçoit le
// panneau du thread affiché ; pour un autre thread, elle l'affiche d'abord.
import { useEffect, useMemo, useRef } from "react";
import type { MouseEvent } from "react";
import {
  definePluginApp,
  experimental_useRpcKeyedQuery,
  experimental_useSidebarThreads,
  experimental_useThreadActions,
  useBbContext,
} from "@get-bb/plugin-sdk/app";
import type {
  ExperimentalPanelController,
  ExperimentalThreadRowMetadataDataInput,
  ExperimentalThreadRowMetadataProps,
  PluginSidebarThread,
  PluginThreadActionDataInput,
  PluginThreadActionTarget,
} from "@get-bb/plugin-sdk/app";
import { MAX_KEYS, rpcContract, type ThreadLink, type Ticket, type TicketRow } from "./contract.ts";
import { rowTickets } from "./format.ts";
import { threadRefs, type ThreadLike } from "./refs.ts";
import { statusStyle } from "./status.ts";
import { TicketTab, useTicketTabVisible } from "./ticket-panel.tsx";

interface RowData {
  /** Rattachements par id de thread. */
  links: Record<string, ThreadLink> | undefined;
  /** Lignes de ticket par ref. */
  tickets: Record<string, TicketRow> | undefined;
}

const TICKET_TAB = { id: "ticket", context: { kind: "thread" }, availability: "action" } as const;
const OPEN_ACTION_ID = "open-ticket";
const OPEN_ACTION_KEY = `tadah/${OPEN_ACTION_ID}`;

/** Le thread affiché, suivi par les hooks de l'app pour l'action de thread. */
let focusedThreadId: string | null = null;
/**
 * Le ticket à ouvrir quand bb aura affiché son thread : ouvrir le ticket d'un
 * autre thread navigue d'abord vers lui, puis ouvre l'onglet dans son panneau.
 */
let pendingOpen: { threadId: string; ref: string; at: number } | null = null;
/**
 * Les onglets du thread qu'on quitte. Le panneau passé à l'action suit le
 * thread affiché, mais avec un temps de retard après la navigation : on
 * n'ouvre l'onglet qu'une fois sa liste d'onglets changée (1 s au plus).
 */
let leaving: { tabs: string; at: number } | null = null;
const SURFACE_SWITCH_MAX_MS = 1_000;
/** Au-delà, la navigation n'a pas abouti : on oublie la demande. */
const PENDING_TTL_MS = 10_000;

/** Une liste de clés qui ne change que si son contenu change. */
function useStableKeys(values: Iterable<string>): string[] {
  const joined = [...new Set(values)].slice(0, MAX_KEYS).join(" ");
  return useMemo(() => (joined ? joined.split(" ") : []), [joined]);
}

/** Les rattachements puis les tickets de ces threads, en deux lectures groupées. */
function useTicketData(threads: readonly ThreadLike[], threadIds: readonly string[]): RowData {
  const ids = useStableKeys(threadIds);
  const links = experimental_useRpcKeyedQuery({
    contract: rpcContract,
    method: "links",
    keys: ids,
    enabled: ids.length > 0,
  }).data;
  const refs = useStableKeys(
    threads.flatMap((thread, index) => threadRefs(thread, links?.[threadIds[index]!]?.refs)),
  );
  const tickets = experimental_useRpcKeyedQuery({
    contract: rpcContract,
    method: "tickets",
    keys: refs,
    enabled: refs.length > 0,
  }).data;
  return { links, tickets };
}

function ticketsOf(thread: ThreadLike & { id: string }, data: RowData | undefined): Ticket[] {
  const linked = data?.links?.[thread.id]?.refs ?? [];
  return rowTickets(threadRefs(thread, linked), linked.length > 0, data?.tickets);
}

/** La cible d'action de thread d'une ligne de la sidebar. */
function actionTarget(thread: PluginSidebarThread): PluginThreadActionTarget {
  return {
    id: thread.id,
    projectId: thread.projectId,
    parentThreadId: thread.parentThreadId,
    parentNotifications: thread.parentNotifications,
    archivedAt: thread.archivedAt,
    pinnedAt: thread.pinnedAt,
    sectionId: thread.sectionId,
    isUnread: thread.isUnread,
    status: thread.status,
    environment: thread.environment?.id ? { id: thread.environment.id, path: thread.environment.path } : null,
  };
}

/** Vrai si le dernier `run` de l'action a bien ouvert l'onglet. */
let lastOpenAccepted = false;

function openTicketTab(panel: ExperimentalPanelController, ref: string): boolean {
  lastOpenAccepted = panel.openTab({ tab: TICKET_TAB, params: { ref }, title: ref });
  return lastOpenAccepted;
}
/** Le panneau du thread affiché peut monter un peu après la navigation. */
const RETRY_EVERY_MS = 150;

// ── Badges de la sidebar ───────────────────────────────────────────────────

function useRowData({ threads }: ExperimentalThreadRowMetadataDataInput): RowData {
  return useTicketData(
    threads,
    threads.map((thread) => thread.id),
  );
}

function TicketBadges({ thread, data }: ExperimentalThreadRowMetadataProps<RowData>) {
  const tickets = ticketsOf(thread, data);
  const [entry] = experimental_useThreadActions(actionTarget(thread), { keys: [OPEN_ACTION_KEY] });
  const { threadId: currentThreadId } = useBbContext();
  const entryRef = useRef(entry);
  entryRef.current = entry;

  // Ouvrir le ticket d'un autre thread l'a d'abord affiché : une fois bb sur
  // ce thread, la ligne relance l'action, qui reçoit alors son panneau. Le
  // panneau peut monter un peu après : on réessaie avec l'action à jour.
  useEffect(() => {
    const pending = pendingOpen;
    if (!pending || pending.threadId !== thread.id || currentThreadId !== thread.id) return;
    pendingOpen = null;
    focusedThreadId = thread.id;
    let stopped = false;
    const attempt = () => {
      const current = entryRef.current;
      const done = current ? current.action.run(pending.ref) : Promise.resolve();
      void done.then(() => {
        if (stopped || (current && lastOpenAccepted)) return;
        if (Date.now() - pending.at < PENDING_TTL_MS) setTimeout(attempt, RETRY_EVERY_MS);
      });
    };
    attempt();
    return () => {
      stopped = true;
    };
  }, [thread.id, currentThreadId]);

  if (tickets.length === 0) return null;
  const open = (ref: string) => void entry?.action.run(ref);
  if (tickets.length === 1) return <TicketBadge ticket={tickets[0]!} onOpen={open} />;
  return (
    <span className="inline-flex shrink-0 items-center gap-1">
      {tickets.map((ticket, index) => (
        // Après un ticket du même board, le numéro suffit : SGR-110 109 111.
        <TicketBadge
          key={ticket.ref}
          ticket={ticket}
          onOpen={open}
          short={index > 0 && boardKey(tickets[index - 1]!.ref) === boardKey(ticket.ref)}
        />
      ))}
    </span>
  );
}

function boardKey(ref: string): string {
  return ref.slice(0, ref.lastIndexOf("-"));
}

function TicketBadge({
  ticket,
  onOpen,
  short = false,
}: {
  ticket: Ticket;
  onOpen: (ref: string) => void;
  short?: boolean;
}) {
  const style = statusStyle(ticket.status);
  const status = `${style.label}${ticket.archived ? " (archivé)" : ""}`;
  const description = `${ticket.ref} · ${status} — ${ticket.title}`;

  function onClick(event: MouseEvent) {
    // ⌘-clic, clic milieu… : le lien de la ligne garde son comportement.
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    event.stopPropagation();
    onOpen(ticket.ref);
  }

  return (
    <span
      title={`${description}\nClic : ouvrir le ticket`}
      aria-label={description}
      onClick={onClick}
      className={`inline-flex shrink-0 cursor-pointer items-center rounded px-1 text-[10px] font-medium leading-4 tabular-nums text-foreground ring-1 ring-inset hover:ring-2 ${
        style.className
      }${ticket.archived ? " opacity-60" : ""}`}
    >
      {short ? ticket.ref.slice(ticket.ref.lastIndexOf("-") + 1) : ticket.ref}
    </span>
  );
}

// ── Action de thread « Ouvrir le ticket » ──────────────────────────────────

type ActionData = { tickets: Map<string, Ticket[]> };

function useActionData({ threadIds }: PluginThreadActionDataInput): ActionData {
  const { threadId } = useBbContext();
  const all = experimental_useSidebarThreads().threads;
  const byId = useMemo(() => new Map(all.map((thread) => [thread.id, thread])), [all]);
  const threads = threadIds.flatMap((id) => {
    const thread = byId.get(id);
    return thread ? [thread] : [];
  });
  const data = useTicketData(
    threads,
    threads.map((thread) => thread.id),
  );

  useEffect(() => {
    focusedThreadId = threadId;
  }, [threadId]);

  return useMemo(
    () => ({ tickets: new Map(threads.map((thread) => [thread.id, ticketsOf(thread, data)])) }),
    // `threads` change d'identité à chaque rendu ; ses ids et les données suffisent.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [threads.map((thread) => thread.id).join(" "), data.links, data.tickets],
  );
}

export default definePluginApp((app) => {
  app.slots.experimental_threadRowMetadata<RowData>({
    id: "ticket",
    order: 0,
    useData: useRowData,
    component: TicketBadges,
  });
  app.slots.experimental_tab({
    ...TICKET_TAB,
    title: "Ticket Tadah",
    icon: "tadah/ticket",
    layout: "flush",
    component: TicketTab,
    useVisible: useTicketTabVisible,
  });
  app.slots.experimental_threadAction<ActionData>({
    id: OPEN_ACTION_ID,
    title: "Ouvrir le ticket Tadah",
    icon: "tadah/ticket",
    group: "tadah",
    useData: useActionData,
    item({ thread, data, navigate, experimental_panel }) {
      const tickets = data?.tickets.get(thread.id) ?? [];
      if (tickets.length === 0) return null;
      return {
        label: tickets.length === 1 ? `Ouvrir ${tickets[0]!.ref}` : "Ouvrir un ticket Tadah",
        icon: "tadah/ticket",
        choices:
          tickets.length > 1
            ? { items: tickets.map((ticket) => ({ id: ticket.ref, label: `${ticket.ref} — ${ticket.title}` })) }
            : undefined,
        run({ value }) {
          const ref = tickets.find((ticket) => ticket.ref === value)?.ref ?? tickets[0]!.ref;
          if (thread.id === focusedThreadId) {
            if (
              leaving &&
              JSON.stringify(experimental_panel.getTabs()) === leaving.tabs &&
              Date.now() - leaving.at < SURFACE_SWITCH_MAX_MS
            ) {
              lastOpenAccepted = false;
              return;
            }
            leaving = null;
            openTicketTab(experimental_panel, ref);
            return;
          }
          leaving = { tabs: JSON.stringify(experimental_panel.getTabs()), at: Date.now() };
          pendingOpen = { threadId: thread.id, ref, at: Date.now() };
          navigate.toThread(thread.id);
        },
      };
    },
  });
});
