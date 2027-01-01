// L'onglet « ticket » du panneau de droite : le contenu d'un ticket Tadah,
// comme le panneau de détail de Tadah, en lecture seule.
import { useState } from "react";
import type { ReactNode } from "react";
import {
  experimental_copyToClipboard,
  experimental_Icon as Icon,
  experimental_useRpcKeyedQuery,
  experimental_useRpcQuery,
  experimental_useSidebarThreads,
  Markdown,
  UrlLink,
} from "@get-bb/plugin-sdk/app";
import type { ExperimentalThreadActionTabProps, ExperimentalThreadTabProps } from "@get-bb/plugin-sdk/app";
import { rpcContract, type Ticket, type TicketDetail } from "./contract.ts";
import { formatDate, formatHours, plainTaskLinks, readRefParam, rowTickets } from "./format.ts";
import { threadRefs } from "./refs.ts";
import { statusStyle } from "./status.ts";

/** Les tickets d'un thread, lus comme la sidebar les lit. */
function useThreadTickets(threadId: string): Ticket[] {
  const thread = experimental_useSidebarThreads().threads.find((candidate) => candidate.id === threadId);
  const links = experimental_useRpcKeyedQuery({
    contract: rpcContract,
    method: "links",
    keys: [threadId],
  }).data;
  const linked = links?.[threadId]?.refs ?? [];
  const refs = thread ? threadRefs(thread, linked) : linked;
  const tickets = experimental_useRpcKeyedQuery({
    contract: rpcContract,
    method: "tickets",
    keys: refs,
    enabled: refs.length > 0,
  }).data;
  return rowTickets(refs, linked.length > 0, tickets);
}

/** Le lanceur « Ticket Tadah » du panneau n'apparaît que pour un thread qui a un ticket. */
export function useTicketTabVisible({ threadId }: ExperimentalThreadTabProps): boolean {
  return useThreadTickets(threadId).length > 0;
}

export function TicketTab({ threadId, params }: ExperimentalThreadActionTabProps) {
  const fromBadge = readRefParam(params);
  const tickets = useThreadTickets(threadId);
  const [chosen, setChosen] = useState<string | null>(null);
  const ref = fromBadge ?? (tickets.some((ticket) => ticket.ref === chosen) ? chosen : tickets[0]?.ref) ?? null;
  if (!ref) {
    return (
      <Message>
        Ce thread n'est rattaché à aucun ticket. Rattache-le avec <code>bb tadah link SGR-129</code>.
      </Message>
    );
  }
  return (
    <div className="flex h-full min-h-0 flex-col">
      {!fromBadge && tickets.length > 1 ? (
        <div className="flex shrink-0 flex-wrap gap-1 border-b border-border px-4 py-2" role="tablist">
          {tickets.map((ticket) => (
            <button
              key={ticket.ref}
              type="button"
              role="tab"
              aria-selected={ticket.ref === ref}
              onClick={() => setChosen(ticket.ref)}
              className={`rounded px-1.5 text-xs font-medium leading-5 tabular-nums ring-1 ring-inset ${
                statusStyle(ticket.status).className
              } ${ticket.ref === ref ? "" : "opacity-60 hover:opacity-100"}`}
            >
              {ticket.ref}
            </button>
          ))}
        </div>
      ) : null}
      <TicketView key={ref} ticketRef={ref} />
    </div>
  );
}

function TicketView({ ticketRef }: { ticketRef: string }) {
  const { data, error, isLoading, isFetching, refetch } = experimental_useRpcQuery({
    contract: rpcContract,
    method: "ticket",
    input: { ref: ticketRef },
  });
  if (!data) {
    if (isLoading) return <Message>Lecture de {ticketRef} dans Tadah…</Message>;
    return <Message retry={refetch}>{error?.message ?? `Impossible de lire ${ticketRef}.`}</Message>;
  }
  if (data.outcome === "absent") return <Message>Tadah ne connaît pas de ticket {ticketRef}.</Message>;
  if (data.outcome === "unavailable") return <Message retry={refetch}>{data.message}</Message>;
  return <TicketDetails ticket={data.ticket} refreshing={isFetching} refresh={refetch} />;
}

function TicketDetails({
  ticket,
  refreshing,
  refresh,
}: {
  ticket: TicketDetail;
  refreshing: boolean;
  refresh: () => Promise<void>;
}) {
  const style = statusStyle(ticket.status);
  const [copied, setCopied] = useState(false);
  const fields = [
    ["Estimé", formatHours(ticket.estimation)],
    ["Passé", formatHours(ticket.timeSpent)],
    ["Début", formatDate(ticket.plannedStart)],
    ["Fin", formatDate(ticket.plannedEnd)],
    ["Terminé", formatDate(ticket.completedAt)],
  ].filter((field): field is [string, string] => field[1] !== null);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 flex-col gap-2 border-b border-border px-4 py-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            title="Copier la ref"
            onClick={() => {
              void experimental_copyToClipboard({ text: ticket.ref }).then((ok) => {
                setCopied(ok);
                if (ok) setTimeout(() => setCopied(false), 1500);
              });
            }}
            className="rounded px-1 font-mono text-xs tabular-nums text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            {copied ? "Copié" : ticket.ref}
          </button>
          <span
            className={`rounded px-1.5 text-[11px] font-medium leading-5 text-foreground ring-1 ring-inset ${style.className}`}
          >
            {style.label}
          </span>
          {ticket.archived ? <span className="text-[11px] text-muted-foreground">archivé</span> : null}
          <span className="ml-auto flex items-center gap-1">
            <button
              type="button"
              title="Relire dans Tadah"
              aria-label="Relire dans Tadah"
              disabled={refreshing}
              onClick={() => void refresh()}
              className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50"
            >
              <Icon name="RotateCcw" className={`size-3.5${refreshing ? " animate-spin" : ""}`} aria-hidden />
            </button>
            {ticket.url ? (
              <UrlLink
                href={ticket.url}
                className="flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                Ouvrir dans Tadah
                <Icon name="ExternalLink" className="size-3" aria-hidden />
              </UrlLink>
            ) : null}
          </span>
        </div>
        <h2 className="text-base font-medium leading-snug text-foreground">{ticket.title || "Sans titre"}</h2>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
          <span className="text-muted-foreground">
            {ticket.project}
            {ticket.section ? ` · ${ticket.section}` : ""}
          </span>
          {fields.map(([label, value]) => (
            <span key={label} className="flex items-center gap-1.5">
              <span className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</span>
              <span className="tabular-nums text-foreground">{value}</span>
            </span>
          ))}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        {ticket.notes.trim() ? (
          <Markdown content={plainTaskLinks(ticket.notes)} className="text-sm" />
        ) : (
          <p className="text-sm text-muted-foreground">Pas de notes.</p>
        )}
      </div>
    </div>
  );
}

function Message({ children, retry }: { children: ReactNode; retry?: () => Promise<void> }) {
  return (
    <div className="flex flex-col items-start gap-2 p-4 text-sm text-muted-foreground">
      <p>{children}</p>
      {retry ? (
        <button
          type="button"
          onClick={() => void retry()}
          className="rounded border border-border px-2 py-0.5 text-xs text-foreground hover:bg-muted"
        >
          Réessayer
        </button>
      ) : null}
    </div>
  );
}

