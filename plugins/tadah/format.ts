// Fonctions pures du badge et de l'onglet « ticket » : sans dépendance au
// runtime bb, pour être testées seules.
import type { Ticket, TicketRow } from "./contract.ts";
import { refProjectKey } from "./refs.ts";

/** Les paramètres d'un onglet ouvert depuis un badge : `{ ref: "SGR-129" }`. */
export function readRefParam(params: unknown): string | null {
  const ref = (params as { ref?: unknown } | null | undefined)?.ref;
  return typeof ref === "string" && refProjectKey(ref) !== null ? ref : null;
}

/**
 * Les tickets à montrer pour un thread : tous ceux d'un rattachement, sinon le
 * premier que Tadah connaît parmi les refs du titre ou de la branche.
 */
export function rowTickets(refs: string[], linked: boolean, tickets: Record<string, TicketRow> | undefined): Ticket[] {
  const found = refs.flatMap((ref) => {
    const row = tickets?.[ref];
    return row?.outcome === "found" ? [row.ticket] : [];
  });
  return linked ? found : found.slice(0, 1);
}

/**
 * Tadah lie une tâche depuis des notes avec `[label](task:uuid)` : bb ne sait
 * pas ouvrir ce lien, on garde le libellé en gras.
 */
export function plainTaskLinks(markdown: string): string {
  return markdown.replace(/\[([^\]\n]+)\]\(task:[0-9a-f-]+\)/gi, "**$1**");
}

/** Des heures décimales, comme Tadah les écrit : 45 min, 2h, 1h30. */
export function formatHours(hours: number | null): string | null {
  if (hours === null || !Number.isFinite(hours) || hours <= 0) return null;
  const minutes = Math.round(hours * 60);
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m > 0 ? `${h}h${String(m).padStart(2, "0")}` : `${h}h`;
}

/** Une date ISO (jour seul ou horodatage) en « 12 nov. 2026 ». */
export function formatDate(value: string | null): string | null {
  if (!value) return null;
  const day = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00`) : new Date(value);
  if (Number.isNaN(day.getTime())) return null;
  return day.toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });
}
