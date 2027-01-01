// Les couleurs des statuts de Tadah, partagées par le badge et l'onglet.
// Le texte garde la couleur du thème : lisible en clair comme en sombre.
import type { TicketStatus } from "./contract.ts";

const STATUS_STYLES: Record<TicketStatus, { label: string; className: string }> = {
  TODO: { label: "TODO", className: "bg-yellow-500/25 ring-yellow-500/50" },
  IN_DESIGN: { label: "IN DESIGN", className: "bg-purple-500/25 ring-purple-500/50" },
  IN_DEV: { label: "IN DEV", className: "bg-blue-500/25 ring-blue-500/50" },
  IN_QA: { label: "IN Q/A", className: "bg-teal-500/25 ring-teal-500/50" },
  IN_PROD: { label: "IN PROD", className: "bg-green-500/25 ring-green-500/50" },
  WAITING: { label: "WAITING", className: "bg-gray-500/20 ring-gray-500/40" },
  REDO: { label: "REDO", className: "bg-red-500/25 ring-red-500/50" },
};

/** Libellé et classes d'un statut ; un statut inconnu de ce plugin reste lisible, en gris. */
export function statusStyle(status: string): { label: string; className: string } {
  return (
    (STATUS_STYLES as Record<string, { label: string; className: string }>)[status] ?? {
      label: status,
      className: "bg-gray-500/20 ring-gray-500/40",
    }
  );
}
