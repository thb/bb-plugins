// Le contrat RPC entre le serveur du plugin et son frontend. Aucun import Node
// ici : ce fichier part aussi dans le bundle du frontend.
import { defineRpcContract } from "@get-bb/plugin-sdk";
import { z } from "zod";

/** Les statuts d'une tâche Tadah, dans l'ordre du board. */
export const TICKET_STATUSES = [
  "TODO",
  "IN_DESIGN",
  "IN_DEV",
  "IN_QA",
  "IN_PROD",
  "WAITING",
  "REDO",
] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

export const ticketSchema = z.object({
  /** La ref lisible, ex. `FBX-12`. */
  ref: z.string(),
  /** Un des TICKET_STATUSES ; une chaîne libre pour survivre à un statut ajouté dans Tadah. */
  status: z.string(),
  title: z.string(),
  /** Nom du board. */
  project: z.string(),
  archived: z.boolean(),
});
export type Ticket = z.infer<typeof ticketSchema>;

export const ticketRowSchema = z.discriminatedUnion("outcome", [
  z.object({ outcome: z.literal("found"), ticket: ticketSchema }),
  /** Tadah ne connaît pas cette ref (ou ce n'en est pas une : « UTF-8 »). */
  z.object({ outcome: z.literal("absent") }),
  /** Pas de jeton, ou Tadah injoignable et rien en mémoire. */
  z.object({ outcome: z.literal("unavailable"), message: z.string() }),
]);
export type TicketRow = z.infer<typeof ticketRowSchema>;

/** Le contenu d'un ticket, pour l'onglet du panneau de droite. */
export const ticketDetailSchema = ticketSchema.extend({
  /** Section du board (titre du séparateur au-dessus), null hors section. */
  section: z.string().nullable(),
  /** Notes en markdown. */
  notes: z.string(),
  /** Heures. */
  estimation: z.number().nullable(),
  /** Heures. */
  timeSpent: z.number().nullable(),
  /** Dates ISO (AAAA-MM-JJ). */
  plannedStart: z.string().nullable(),
  plannedEnd: z.string().nullable(),
  /** Horodatages ISO. */
  completedAt: z.string().nullable(),
  createdAt: z.string().nullable(),
  updatedAt: z.string().nullable(),
  /** La tâche ouverte dans Tadah ; null si l'URL de l'app n'est pas connue. */
  url: z.string().nullable(),
});
export type TicketDetail = z.infer<typeof ticketDetailSchema>;

export const ticketDetailRowSchema = z.discriminatedUnion("outcome", [
  z.object({ outcome: z.literal("found"), ticket: ticketDetailSchema }),
  z.object({ outcome: z.literal("absent") }),
  z.object({ outcome: z.literal("unavailable"), message: z.string() }),
]);
export type TicketDetailRow = z.infer<typeof ticketDetailRowSchema>;

export const MAX_KEYS = 1000;

export function ticketTag(ref: string): string {
  return `ticket:${ref}`;
}

/** Les tickets auxquels un thread est rattaché (`bb tadah link`) ; vide sans rattachement. */
export const threadLinkSchema = z.object({ refs: z.array(z.string()) });
export type ThreadLink = z.infer<typeof threadLinkSchema>;

export function linkTag(threadId: string): string {
  return `link:${threadId}`;
}

export const rpcContract = defineRpcContract({
  /** Lecture par clé : une ref de ticket → sa ligne. */
  tickets: {
    input: z.object({ keys: z.array(z.string()).max(MAX_KEYS) }),
    output: z.record(z.string(), ticketRowSchema),
    keyTags: (key) => [ticketTag(key)],
  },
  /** Le contenu d'un ticket, relu dès que son statut change. */
  ticket: {
    input: z.object({ ref: z.string().max(20) }).strict(),
    output: ticketDetailRowSchema,
    tags: ({ ref }) => [ticketTag(ref)],
  },
  /** Lecture par clé : un id de thread → son rattachement. */
  links: {
    input: z.object({ keys: z.array(z.string()).max(MAX_KEYS) }),
    output: z.record(z.string(), threadLinkSchema),
    keyTags: (key) => [linkTag(key)],
  },
});
