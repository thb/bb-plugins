// Lecture des refs de ticket Tadah (FBX-12) dans un titre de thread ou un nom
// de branche. Fonctions pures, partagées par le serveur et le frontend.

// Une ref : la clé du board (2 à 6 capitales ou chiffres, une lettre en tête)
// puis le numéro de la tâche. Elle ne doit pas être collée à un autre mot.
const REF_PATTERN = /(?<![A-Za-z0-9])([A-Z][A-Z0-9]{1,5})-([1-9]\d{0,5})(?![A-Za-z0-9])/g;
const MAX_REFS_PER_TEXT = 3;

/** Les refs de ticket d'un texte, dans l'ordre, sans doublon (3 au plus). */
export function extractRefs(text: string): string[] {
  const refs: string[] = [];
  for (const match of text.matchAll(REF_PATTERN)) {
    const ref = `${match[1]}-${match[2]}`;
    if (!refs.includes(ref)) refs.push(ref);
    if (refs.length === MAX_REFS_PER_TEXT) break;
  }
  return refs;
}

/** La clé de board d'une ref (`FBX` pour `FBX-12`), ou null si ce n'en est pas une. */
export function refProjectKey(ref: string): string | null {
  const match = /^([A-Z][A-Z0-9]{1,5})-[1-9]\d{0,5}$/.exec(ref);
  return match ? match[1]! : null;
}

/** Un thread peut être rattaché à plusieurs tickets ; au-delà, la ligne de la sidebar déborde. */
export const MAX_LINKED_REFS = 4;

/**
 * Les refs d'un rattachement, validées : capitales, sans doublon, 4 au plus.
 * Rend le texte fautif à la place quand une valeur n'est pas une ref.
 */
export function parseLinkedRefs(values: readonly string[]): { refs: string[] } | { invalid: string } {
  const refs: string[] = [];
  for (const value of values) {
    const ref = value.trim().toUpperCase();
    if (refProjectKey(ref) === null) return { invalid: value };
    if (!refs.includes(ref)) refs.push(ref);
  }
  if (refs.length > MAX_LINKED_REFS) return { invalid: `${refs.length} refs (${MAX_LINKED_REFS} au plus)` };
  return { refs };
}

/** Les refs gardées dans les métadonnées d'un thread ; une valeur abîmée ne donne rien. */
export function linkedRefsOf(metadata: unknown): string[] {
  const refs = (metadata as { refs?: unknown } | null | undefined)?.refs;
  if (!Array.isArray(refs) || !refs.every((ref) => typeof ref === "string")) return [];
  const parsed = parseLinkedRefs(refs);
  return "refs" in parsed ? parsed.refs : [];
}

/** Ce qu'on lit d'un thread de la sidebar pour trouver son ticket. */
export interface ThreadLike {
  displayTitle: string;
  environment: { branchName: string | null } | null;
}

/**
 * Les refs candidates d'un thread. Un rattachement explicite (`bb tadah link`)
 * l'emporte et toutes ses refs comptent ; sinon ce sont celles du titre, sinon
 * celle de la branche (`bb/tdh-73-crm-selecteur` → `TDH-73`), dont on ne
 * montrera que la première connue de Tadah.
 */
export function threadRefs(thread: ThreadLike, linked: readonly string[] = []): string[] {
  if (linked.length > 0) return linked.slice(0, MAX_LINKED_REFS);
  const fromTitle = extractRefs(thread.displayTitle);
  if (fromTitle.length > 0) return fromTitle;
  const branch = thread.environment?.branchName;
  return branch ? extractRefs(branch.toUpperCase()).slice(0, 1) : [];
}
