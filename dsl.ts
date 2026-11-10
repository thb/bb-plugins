// Le langage des maquettes : un texte indenté, une ligne par élément.
//
//   mockup "Planification des interventions"
//   > Ce que la maquette cherche à vérifier.
//
//   component CarteDemande ref statut
//     card
//       text "{ref}" bold
//       badge "{statut}" warn
//
//   screen liste "Demandes à planifier" desktop
//     header
//       title "Planning"
//       spacer
//       button "Planifier" primary -> planifier note="Grisé tant que rien n'est coché ?"
//     row grow
//       sidebar
//         search "Filtrer"
//         use CarteDemande "BDC-0142" "À planifier" -> detail
//       main
//         tabs "Jour" "*Semaine" "Mois"
//         calendar week grow
//
// Partagé par le serveur (validation, résumé pour la CLI) et la page (rendu).
// Pur : pas d'import Node ni React.

export type Level = "error" | "warning";
export type Diagnostic = { line: number; level: Level; message: string };

export type WfNode = {
  kind: string;
  labels: string[];
  props: Record<string, string>;
  flags: string[];
  link: string | null;
  repeat: number;
  notes: string[];
  /** Numéro de la pastille d'annotation, par écran ; null sans note. */
  noteNumber: number | null;
  children: WfNode[];
  /** Ligne du source (1-based) ; pour une instance de composant, la ligne du `use`. */
  line: number;
  /** Composant d'où vient le nœud, s'il en vient. */
  from: string | null;
  /** Sur la racine d'une instance (`use Nom`) : le nom du composant. */
  instance?: string;
  /** Chemin unique dans l'écran (« 0.2.1 »). */
  key: string;
};

export type Device = "desktop" | "laptop" | "tablet" | "mobile";

export type Screen = {
  id: string;
  title: string;
  device: Device;
  width: number;
  height: number;
  /** Hauteur figée (flag `fixed`) : le contenu qui dépasse est coupé. */
  fixed: boolean;
  extends: string | null;
  notes: string[];
  children: WfNode[];
  /** modal, drawer, toast : posés par-dessus l'écran. */
  overlays: WfNode[];
  line: number;
};

export type MockupDoc = {
  title: string | null;
  description: string;
  screens: Screen[];
  components: string[];
  diagnostics: Diagnostic[];
};

export const DEVICES: Record<Device, { width: number; height: number; label: string }> = {
  desktop: { width: 1280, height: 800, label: "Ordinateur" },
  laptop: { width: 1440, height: 900, label: "Grand écran" },
  tablet: { width: 820, height: 1180, label: "Tablette" },
  mobile: { width: 390, height: 844, label: "Mobile" },
};

export type CatalogEntry = { kind: string; container: boolean; group: string; summary: string; example: string };

// Le catalogue fait foi : la page sait rendre chacun, la CLI et la skill le listent.
export const CATALOG: CatalogEntry[] = [
  // Mise en page
  { kind: "row", container: true, group: "Mise en page", summary: "Ligne flexible (gap=, align=start|center|end|between|stretch, wrap)", example: 'row align=between' },
  { kind: "col", container: true, group: "Mise en page", summary: "Colonne (gap=, align=)", example: "col gap=8" },
  { kind: "grid", container: true, group: "Mise en page", summary: "Grille de cols=N colonnes égales", example: "grid cols=3" },
  { kind: "header", container: true, group: "Mise en page", summary: "Barre du haut", example: "header" },
  { kind: "footer", container: true, group: "Mise en page", summary: "Barre du bas", example: "footer" },
  { kind: "sidebar", container: true, group: "Mise en page", summary: "Colonne latérale (w=240 par défaut, flag right)", example: "sidebar w=280" },
  { kind: "main", container: true, group: "Mise en page", summary: "Zone principale, prend la place restante", example: "main" },
  { kind: "card", container: true, group: "Mise en page", summary: "Carte encadrée, titre facultatif", example: 'card "Demande BDC-0142"' },
  { kind: "panel", container: true, group: "Mise en page", summary: "Bloc avec bandeau de titre", example: 'panel "Ouvrages"' },
  { kind: "section", container: true, group: "Mise en page", summary: "Groupe titré, sans cadre", example: 'section "Prestations"' },
  { kind: "form", container: true, group: "Mise en page", summary: "Formulaire (colonne de champs)", example: "form" },
  { kind: "toolbar", container: true, group: "Mise en page", summary: "Barre d'outils encadrée", example: "toolbar" },
  { kind: "scroll", container: true, group: "Mise en page", summary: "Zone qui défile (h=240 par défaut)", example: "scroll h=300" },
  { kind: "popover", container: true, group: "Mise en page", summary: "Petit panneau flottant, sur place", example: 'popover "Filtres"' },
  // Calques
  { kind: "modal", container: true, group: "Calques", summary: "Fenêtre modale par-dessus l'écran (w=480)", example: 'modal "Confirmer la planification"' },
  { kind: "drawer", container: true, group: "Calques", summary: "Panneau latéral par-dessus l'écran (w=400, flag left)", example: 'drawer "Détail de la demande"' },
  { kind: "toast", container: false, group: "Calques", summary: "Notification en bas à droite (success, danger)", example: 'toast "Intervention planifiée" success' },
  // Texte
  { kind: "title", container: false, group: "Texte", summary: "Titre de page", example: 'title "Planning"' },
  { kind: "subtitle", container: false, group: "Texte", summary: "Sous-titre", example: 'subtitle "Semaine 46"' },
  { kind: "text", container: false, group: "Texte", summary: "Paragraphe (muted, bold, small) ; sans texte : lines=N barres", example: 'text "3 ouvrages · 2 prestations" muted' },
  { kind: "label", container: false, group: "Texte", summary: "Petit libellé", example: 'label "Statut"' },
  { kind: "link", container: false, group: "Texte", summary: "Lien", example: 'link "Voir la demande" -> detail' },
  { kind: "kbd", container: false, group: "Texte", summary: "Touche de clavier", example: 'kbd "⌘K"' },
  // Actions et champs
  { kind: "button", container: false, group: "Actions et champs", summary: "Bouton (primary, ghost, danger, disabled, small, icon=Nom)", example: 'button "Planifier" primary icon=CalendarPlus' },
  { kind: "input", container: false, group: "Actions et champs", summary: 'Champ texte : libellé, placeholder=, value=, error="…"', example: 'input "Référence" placeholder="BDC-…"' },
  { kind: "textarea", container: false, group: "Actions et champs", summary: "Zone de texte (rows=3)", example: 'textarea "Commentaire" rows=4' },
  { kind: "select", container: false, group: "Actions et champs", summary: "Liste déroulante (value=)", example: 'select "Équipe" value="Équipe A"' },
  { kind: "search", container: false, group: "Actions et champs", summary: "Champ de recherche", example: 'search "Rechercher une demande"' },
  { kind: "date", container: false, group: "Actions et champs", summary: "Champ date (value=)", example: 'date "Le" value="12/11/2026"' },
  { kind: "checkbox", container: false, group: "Actions et champs", summary: "Case à cocher (checked)", example: 'checkbox "Toutes les prestations" checked' },
  { kind: "radio", container: false, group: "Actions et champs", summary: "Bouton radio (checked)", example: 'radio "Par ouvrage" checked' },
  { kind: "toggle", container: false, group: "Actions et champs", summary: "Interrupteur (on)", example: 'toggle "Afficher le week-end" on' },
  { kind: "dropzone", container: false, group: "Actions et champs", summary: "Zone de dépôt de fichier", example: 'dropzone "Déposer le BDC (PDF)"' },
  // Navigation
  { kind: "tabs", container: false, group: "Navigation", summary: "Onglets ; * devant l'onglet actif", example: 'tabs "Jour" "*Semaine" "Mois"' },
  { kind: "nav", container: false, group: "Navigation", summary: "Liens horizontaux ; * devant l'actif", example: 'nav "Demandes" "*Planning" "Équipes"' },
  { kind: "menu", container: false, group: "Navigation", summary: "Menu vertical ; * devant l'actif", example: 'menu "Demandes" "*Planning" "Équipes"' },
  { kind: "breadcrumb", container: false, group: "Navigation", summary: "Fil d'Ariane", example: 'breadcrumb "Demandes" "BDC-0142"' },
  { kind: "steps", container: false, group: "Navigation", summary: "Étapes ; * devant l'étape en cours", example: 'steps "Commande" "*Planification" "Intervention"' },
  { kind: "pagination", container: false, group: "Navigation", summary: "Pagination", example: "pagination" },
  // Données
  { kind: "list", container: true, group: "Données", summary: 'Liste : libellés, ou rows=N lignes vides, ou des `item` ; * = sélectionné', example: 'list "BDC-0142" "*BDC-0143"' },
  { kind: "item", container: true, group: "Données", summary: "Ligne de liste (* ou selected) ; peut contenir des éléments", example: 'item "BDC-0142" selected' },
  { kind: "table", container: true, group: "Données", summary: "Tableau : libellés = colonnes ; des `tr`, ou rows=N lignes vides", example: 'table "Ouvrage" "Prestation" "Qté" rows=5' },
  { kind: "tr", container: false, group: "Données", summary: "Ligne de tableau, une cellule par libellé (selected)", example: 'tr "Rue des Lilas" "Marquage" "12 m"' },
  { kind: "stat", container: false, group: "Données", summary: "Indicateur : libellé puis valeur", example: 'stat "À planifier" "14"' },
  { kind: "badge", container: false, group: "Données", summary: "Pastille (info, success, warn, danger)", example: 'badge "En retard" danger' },
  { kind: "avatar", container: false, group: "Données", summary: "Avatar (initiales)", example: 'avatar "TB"' },
  { kind: "icon", container: false, group: "Données", summary: "Icône Lucide par son nom", example: "icon Calendar" },
  { kind: "progress", container: false, group: "Données", summary: "Barre de progression (value=0..100)", example: "progress value=60" },
  { kind: "chart", container: false, group: "Données", summary: "Graphique (bar, line, area, pie)", example: "chart bar h=180" },
  { kind: "calendar", container: false, group: "Données", summary: "Calendrier (month, week, day ; events=N)", example: "calendar week events=6" },
  { kind: "gantt", container: false, group: "Données", summary: "Planning en barres : une ligne par libellé (ou rows=N), days=7", example: 'gantt "Équipe A" "Équipe B"' },
  { kind: "map", container: false, group: "Données", summary: "Carte avec repères (pins=N)", example: "map pins=5 h=260" },
  { kind: "image", container: false, group: "Données", summary: "Image (boîte barrée)", example: 'image "Photo du constat" h=160' },
  // États
  { kind: "empty", container: false, group: "États", summary: "État vide : message, puis indice", example: 'empty "Aucune demande à planifier" "Tout est planifié 🎉"' },
  { kind: "skeleton", container: false, group: "États", summary: "Chargement (lines=3)", example: "skeleton lines=4" },
  { kind: "tooltip", container: false, group: "États", summary: "Infobulle", example: 'tooltip "2 conflits ce jour-là"' },
  { kind: "placeholder", container: false, group: "États", summary: "Zone hachurée « à définir »", example: 'placeholder "Carte des ouvrages" h=200' },
  // Divers
  { kind: "divider", container: false, group: "Divers", summary: "Séparateur (libellé facultatif)", example: 'divider "ou"' },
  { kind: "spacer", container: false, group: "Divers", summary: "Espace qui pousse la suite au bout (ou w=/h= fixes)", example: "spacer" },
];

const KINDS = new Map(CATALOG.map((entry) => [entry.kind, entry]));
export const OVERLAY_KINDS = new Set(["modal", "drawer", "toast"]);
export const isKnownKind = (kind: string) => KINDS.has(kind);
export const isContainer = (kind: string) => KINDS.get(kind)?.container ?? true;

// ── Lexique ───────────────────────────────────────────────────────────────

type Token =
  | { type: "str"; value: string }
  | { type: "word"; value: string }
  | { type: "kv"; key: string; value: string }
  | { type: "link"; target: string };

function readQuoted(text: string, start: number): { value: string; end: number } | null {
  const quote = text[start];
  let value = "";
  for (let i = start + 1; i < text.length; i++) {
    const char = text[i]!;
    if (char === "\\" && i + 1 < text.length) {
      const next = text[i + 1]!;
      value += next === "n" ? "\n" : next;
      i++;
      continue;
    }
    if (char === quote) return { value, end: i + 1 };
    value += char;
  }
  return null;
}

/** Découpe une ligne (sans son indentation) en jetons. */
export function tokenize(text: string): { tokens: Token[]; error: string | null } {
  const tokens: Token[] = [];
  let i = 0;
  while (i < text.length) {
    const char = text[i]!;
    if (char === " " || char === "\t") {
      i++;
      continue;
    }
    if (char === "/" && text[i + 1] === "/") break;
    if (char === '"' || char === "'") {
      const quoted = readQuoted(text, i);
      if (!quoted) return { tokens, error: "guillemet non fermé" };
      tokens.push({ type: "str", value: quoted.value });
      i = quoted.end;
      continue;
    }
    if (char === "-" && text[i + 1] === ">") {
      i += 2;
      while (text[i] === " ") i++;
      if (text[i] === '"' || text[i] === "'") {
        const quoted = readQuoted(text, i);
        if (!quoted) return { tokens, error: "guillemet non fermé" };
        tokens.push({ type: "link", target: quoted.value });
        i = quoted.end;
      } else {
        let target = "";
        while (i < text.length && !/\s/.test(text[i]!)) target += text[i++];
        if (!target) return { tokens, error: "« -> » sans écran cible" };
        tokens.push({ type: "link", target });
      }
      continue;
    }
    let word = "";
    while (i < text.length && !/\s/.test(text[i]!)) {
      if (text[i] === "=" && word && /^[a-zA-Z_][\w-]*$/.test(word)) {
        i++;
        if (text[i] === '"' || text[i] === "'") {
          const quoted = readQuoted(text, i);
          if (!quoted) return { tokens, error: "guillemet non fermé" };
          tokens.push({ type: "kv", key: word, value: quoted.value });
          i = quoted.end;
        } else {
          let value = "";
          while (i < text.length && !/\s/.test(text[i]!)) value += text[i++];
          tokens.push({ type: "kv", key: word, value });
        }
        word = "";
        break;
      }
      word += text[i++];
    }
    if (word) tokens.push({ type: "word", value: word });
  }
  return { tokens, error: null };
}

// ── Lignes → arbre brut ───────────────────────────────────────────────────

type RawLine = {
  kind: string;
  labels: string[];
  props: Record<string, string>;
  flags: string[];
  link: string | null;
  repeat: number;
  children: RawLine[];
  line: number;
  indent: number;
};

function lineToRaw(tokens: Token[], line: number, indent: number): RawLine | null {
  const [head, ...rest] = tokens;
  if (!head || head.type !== "word") return null;
  const raw: RawLine = { kind: head.value, labels: [], props: {}, flags: [], link: null, repeat: 1, children: [], line, indent };
  for (const token of rest) {
    if (token.type === "str") raw.labels.push(token.value);
    else if (token.type === "kv") raw.props[token.key] = token.value;
    else if (token.type === "link") raw.link = token.target;
    else if (/^x\d+$/.test(token.value)) raw.repeat = Math.min(50, Math.max(1, Number(token.value.slice(1))));
    else raw.flags.push(token.value);
  }
  return raw;
}

// ── Analyse ───────────────────────────────────────────────────────────────

type ComponentDef = { name: string; params: string[]; body: RawLine[]; line: number };

const MAX_DEPTH = 8;

function substitute(text: string, args: Record<string, string>): string {
  return text.replace(/\{([\w-]+)\}/g, (match, name: string) => (name in args ? args[name]! : match));
}

export function parseMockup(source: string): MockupDoc {
  const diagnostics: Diagnostic[] = [];
  const seenDiagnostics = new Set<string>();
  const report = (line: number, level: Level, message: string) => {
    const key = `${line}|${message}`;
    if (seenDiagnostics.has(key)) return;
    seenDiagnostics.add(key);
    diagnostics.push({ line, level, message });
  };
  const error = (line: number, message: string) => report(line, "error", message);
  const warn = (line: number, message: string) => report(line, "warning", message);

  let title: string | null = null;
  const description: string[] = [];
  const roots: RawLine[] = [];
  const stack: RawLine[] = [];

  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  lines.forEach((text, index) => {
    const line = index + 1;
    const expanded = text.replace(/\t/g, "  ");
    const trimmed = expanded.trim();
    if (!trimmed || trimmed.startsWith("//")) return;
    const indent = expanded.length - expanded.trimStart().length;
    if (indent === 0 && trimmed.startsWith(">")) {
      description.push(trimmed.replace(/^>\s?/, ""));
      return;
    }
    const { tokens, error: lexError } = tokenize(trimmed);
    if (lexError) {
      error(line, lexError);
      return;
    }
    const raw = lineToRaw(tokens, line, indent);
    if (!raw) {
      error(line, "une ligne commence par le nom d'un élément (ex. button, card, row)");
      return;
    }
    while (stack.length > 0 && stack[stack.length - 1]!.indent >= indent) stack.pop();
    const parent = stack[stack.length - 1];
    if (parent) parent.children.push(raw);
    else if (indent > 0 && roots.length === 0) {
      error(line, "indentation inattendue avant tout écran");
      return;
    } else roots.push(raw);
    stack.push(raw);
  });

  // Racines : mockup, component, screen.
  const components = new Map<string, ComponentDef>();
  const screenRaws: RawLine[] = [];
  for (const raw of roots) {
    if (raw.kind === "mockup") {
      title = raw.labels[0] ?? title;
      for (const child of raw.children) {
        if (child.kind === "note") description.push(child.labels.join(" "));
      }
    } else if (raw.kind === "component") {
      const [name, ...params] = raw.flags;
      if (!name || !/^[A-Za-z][\w-]*$/.test(name)) {
        error(raw.line, "component <Nom> [param…] : nom attendu");
        continue;
      }
      if (components.has(name)) warn(raw.line, `composant ${name} défini deux fois : le second remplace le premier`);
      if (raw.children.length === 0) warn(raw.line, `composant ${name} vide`);
      components.set(name, { name, params, body: raw.children, line: raw.line });
    } else if (raw.kind === "screen") {
      screenRaws.push(raw);
    } else {
      error(raw.line, `« ${raw.kind} » hors d'un écran : commencer par screen <id> "Titre"`);
    }
  }

  // Développe un sous-arbre brut en nœuds, composants compris.
  const expand = (raw: RawLine, depth: number, from: string | null, args: Record<string, string>, slot: WfNode[] | null): WfNode[] => {
    const labels = raw.labels.map((label) => substitute(label, args));
    const props = Object.fromEntries(Object.entries(raw.props).map(([key, value]) => [key, substitute(value, args)]));
    const notes: string[] = [];
    if (props.note) {
      notes.push(props.note);
      delete props.note;
    }

    if (raw.kind === "slot") return slot ?? [];

    const expandChildren = (nodes: RawLine[], childFrom: string | null, childArgs: Record<string, string>, childSlot: WfNode[] | null) => {
      const out: WfNode[] = [];
      for (const child of nodes) {
        if (child.kind === "note") continue;
        out.push(...expand(child, depth, childFrom, childArgs, childSlot));
      }
      return out;
    };
    const childNotes = raw.children.filter((child) => child.kind === "note").map((child) => substitute(child.labels.join(" "), args));
    notes.push(...childNotes);

    if (raw.kind === "use") {
      const name = raw.flags[0];
      const def = name ? components.get(name) : undefined;
      if (!name || !def) {
        warn(raw.line, name ? `composant inconnu : ${name}` : "use <Composant> : nom attendu");
        return [
          {
            kind: "placeholder",
            labels: [name ? `${name} ?` : "use ?"],
            props: {},
            flags: [],
            link: raw.link,
            repeat: raw.repeat,
            notes,
            noteNumber: null,
            children: [],
            line: raw.line,
            from,
            key: "",
          },
        ];
      }
      if (depth >= MAX_DEPTH) {
        warn(raw.line, `composant ${name} : trop d'imbrications (boucle ?)`);
        return [];
      }
      const instanceArgs: Record<string, string> = {};
      def.params.forEach((param, index) => {
        const value = props[param] ?? labels[index];
        if (value !== undefined) instanceArgs[param] = value;
      });
      const instanceSlot = expandChildren(raw.children, from, args, slot);
      const body = def.body.filter((child) => child.kind !== "note").flatMap((child) => expand(child, depth + 1, name, instanceArgs, instanceSlot));
      const overrides = Object.fromEntries(Object.entries(props).filter(([key]) => !def.params.includes(key)));
      const flags = raw.flags.slice(1);
      let root: WfNode;
      if (body.length === 1) {
        root = body[0]!;
        root.props = { ...root.props, ...overrides };
        root.flags = [...new Set([...root.flags, ...flags])];
        root.link = raw.link ?? root.link;
        root.repeat = raw.repeat > 1 ? raw.repeat : root.repeat;
        root.notes = [...root.notes, ...notes];
      } else {
        root = { kind: "col", labels: [], props: overrides, flags, link: raw.link, repeat: raw.repeat, notes, noteNumber: null, children: body, line: raw.line, from: name, key: "" };
      }
      // Les nœuds d'une instance pointent vers la ligne du `use` : c'est là qu'on la modifie.
      const relocate = (node: WfNode) => {
        node.line = raw.line;
        node.children.forEach(relocate);
      };
      if (!from) relocate(root);
      root.instance = name;
      return [root];
    }

    if (!isKnownKind(raw.kind)) {
      warn(raw.line, `élément inconnu « ${raw.kind} » : rendu comme une zone grise (bb mockups elements)`);
    }
    if (!isContainer(raw.kind) && raw.children.some((child) => child.kind !== "note")) {
      warn(raw.line, `« ${raw.kind} » ne contient pas d'éléments : ses enfants sont ignorés`);
    }
    const children = isContainer(raw.kind) ? expandChildren(raw.children, from, args, slot) : [];
    return [
      {
        kind: raw.kind,
        labels,
        props,
        flags: raw.flags,
        link: raw.link,
        repeat: raw.repeat,
        notes,
        noteNumber: null,
        children,
        line: raw.line,
        from,
        key: "",
      },
    ];
  };

  // Écrans.
  type Pending = { raw: RawLine; screen: Screen; own: WfNode[]; deviceExplicit: boolean };
  const pending = new Map<string, Pending>();
  for (const raw of screenRaws) {
    const id = raw.flags.find((flag) => !(flag in DEVICES) && flag !== "fixed");
    if (!id) {
      error(raw.line, 'screen <id> "Titre" [desktop|laptop|tablet|mobile] : id attendu');
      continue;
    }
    if (!/^[A-Za-z0-9][\w-]*$/.test(id)) {
      error(raw.line, `id d'écran invalide : ${id} (lettres, chiffres, - et _)`);
      continue;
    }
    if (pending.has(id)) {
      error(raw.line, `écran ${id} défini deux fois`);
      continue;
    }
    const deviceFlag = raw.flags.find((flag): flag is Device => flag in DEVICES) ?? null;
    const device = deviceFlag ?? "desktop";
    const size = (value: string | undefined, fallback: number) => {
      const parsed = Number(value);
      return Number.isFinite(parsed) && parsed >= 200 && parsed <= 4000 ? parsed : fallback;
    };
    const screen: Screen = {
      id,
      title: raw.labels[0] ?? id,
      device,
      width: size(raw.props.w, DEVICES[device].width),
      height: size(raw.props.h, DEVICES[device].height),
      fixed: raw.flags.includes("fixed"),
      extends: raw.props.extends ?? null,
      notes: raw.children.filter((child) => child.kind === "note").map((child) => child.labels.join(" ")),
      children: [],
      overlays: [],
      line: raw.line,
    };
    if (raw.props.note) screen.notes.unshift(raw.props.note);
    const own = raw.children.filter((child) => child.kind !== "note").flatMap((child) => expand(child, 0, null, {}, null));
    pending.set(id, { raw, screen, own, deviceExplicit: deviceFlag !== null });
  }

  const clone = (node: WfNode): WfNode => ({ ...node, props: { ...node.props }, flags: [...node.flags], labels: [...node.labels], notes: [...node.notes], children: node.children.map(clone) });

  const resolved = new Map<string, WfNode[]>();
  const resolving = new Set<string>();
  const resolve = (id: string): WfNode[] => {
    const entry = pending.get(id)!;
    const cached = resolved.get(id);
    if (cached) return cached;
    let nodes = entry.own;
    const base = entry.screen.extends;
    if (base) {
      if (!pending.has(base)) {
        error(entry.screen.line, `extends=${base} : écran inconnu`);
      } else if (resolving.has(base) || base === id) {
        error(entry.screen.line, `extends=${base} : boucle entre écrans`);
      } else {
        resolving.add(id);
        const inherited = resolve(base).map(clone);
        resolving.delete(id);
        nodes = [...inherited, ...entry.own];
        // Sans appareil précisé, l'écran reprend celui de l'écran qu'il étend.
        const baseScreen = pending.get(base)!.screen;
        if (!entry.deviceExplicit) {
          entry.screen.device = baseScreen.device;
          if (!entry.raw.props.w) entry.screen.width = baseScreen.width;
          if (!entry.raw.props.h) entry.screen.height = baseScreen.height;
        }
      }
    }
    resolved.set(id, nodes);
    return nodes;
  };

  const screens: Screen[] = [];
  for (const [id, entry] of pending) {
    const nodes = resolve(id).map(clone);
    const screen = entry.screen;
    // Sort les calques de l'arbre : ils se dessinent par-dessus l'écran.
    const pull = (list: WfNode[]): WfNode[] =>
      list.filter((node) => {
        if (OVERLAY_KINDS.has(node.kind)) {
          screen.overlays.push(node);
          node.children = pull(node.children);
          return false;
        }
        node.children = pull(node.children);
        return true;
      });
    screen.children = pull(nodes);
    let counter = 0;
    const number = (list: WfNode[], prefix: string) =>
      list.forEach((node, index) => {
        node.key = prefix ? `${prefix}.${index}` : String(index);
        if (node.notes.length > 0) node.noteNumber = ++counter;
        number(node.children, node.key);
      });
    number(screen.children, "");
    number(screen.overlays, "o");
    screens.push(screen);
  }

  // Liens.
  const ids = new Set(screens.map((screen) => screen.id));
  for (const screen of screens) {
    walk([...screen.children, ...screen.overlays], (node) => {
      if (node.link && node.link !== "back" && !ids.has(node.link)) {
        warn(node.line, `lien vers un écran inconnu : ${node.link}${node.from && !node.instance ? ` (composant ${node.from})` : ""}`);
      }
    });
  }
  if (screens.length === 0 && !diagnostics.some((diagnostic) => diagnostic.level === "error")) {
    warn(1, 'aucun écran : ajouter screen <id> "Titre"');
  }

  diagnostics.sort((a, b) => a.line - b.line);
  return { title, description: description.join("\n").trim(), screens, components: [...components.keys()], diagnostics };
}

export function walk(nodes: WfNode[], visit: (node: WfNode) => void) {
  for (const node of nodes) {
    visit(node);
    walk(node.children, visit);
  }
}

// ── Lecture ───────────────────────────────────────────────────────────────

function firstLabel(node: WfNode): string | undefined {
  const own = node.labels.find((value) => value.trim() !== "");
  if (own) return own.replace(/^\*/, "");
  for (const child of node.children) {
    const found = firstLabel(child);
    if (found) return found;
  }
  return undefined;
}

export function describeNode(node: WfNode): string {
  const label = node.instance ? firstLabel(node) : node.labels.find((value) => value.trim() !== "")?.replace(/^\*/, "");
  const name = node.instance ?? node.kind;
  return label ? `${name} « ${label.length > 40 ? `${label.slice(0, 39)}…` : label} »` : name;
}

export type FlowLink = { from: string; to: string; via: string; line: number };

export function flowLinks(doc: MockupDoc): FlowLink[] {
  const links: FlowLink[] = [];
  const seen = new Set<string>();
  for (const screen of doc.screens) {
    walk([...screen.children, ...screen.overlays], (node) => {
      if (!node.link) return;
      const key = `${screen.id}|${node.link}|${node.line}|${describeNode(node)}`;
      if (seen.has(key)) return;
      seen.add(key);
      links.push({ from: screen.id, to: node.link, via: describeNode(node), line: node.line });
    });
  }
  return links;
}

export function countNodes(nodes: WfNode[]): number {
  let count = 0;
  walk(nodes, (node) => {
    count += node.repeat;
  });
  return count;
}

/** Les écrans qu'aucun lien n'atteint (hors le premier) et ceux d'où rien ne part. */
export function flowGaps(doc: MockupDoc): { unreachable: string[]; deadEnds: string[] } {
  const links = flowLinks(doc);
  const ids = doc.screens.map((screen) => screen.id);
  const incoming = new Set(links.filter((link) => link.from !== link.to).map((link) => link.to));
  const outgoing = new Set(links.map((link) => link.from));
  const extendsOf = new Map(doc.screens.map((screen) => [screen.id, screen.extends]));
  return {
    unreachable: ids.slice(1).filter((id) => !incoming.has(id)),
    deadEnds: ids.filter((id) => !outgoing.has(id) && !(extendsOf.get(id) && outgoing.has(extendsOf.get(id)!))),
  };
}

const CIRCLED = "①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳";
export const circled = (n: number) => (n >= 1 && n <= 20 ? CIRCLED[n - 1]! : `(${n})`);

/** Résumé texte d'une maquette, pour la CLI : écrans, liens, notes, problèmes. */
export function summarize(doc: MockupDoc): string {
  const out: string[] = [];
  if (doc.title) out.push(doc.title);
  if (doc.description) out.push(...doc.description.split("\n").map((line) => `> ${line}`));
  if (out.length > 0) out.push("");
  const links = flowLinks(doc);
  out.push(`${doc.screens.length} écran(s)${doc.components.length ? `, composants : ${doc.components.join(", ")}` : ""}`);
  for (const screen of doc.screens) {
    out.push("");
    out.push(
      `■ ${screen.id} — ${screen.title}  (${screen.device} ${screen.width}×${screen.height}${screen.extends ? `, étend ${screen.extends}` : ""}) · ${countNodes([...screen.children, ...screen.overlays])} éléments`,
    );
    if (screen.overlays.length > 0) out.push(`  calques : ${screen.overlays.map(describeNode).join(", ")}`);
    for (const note of screen.notes) out.push(`  ✎ ${note}`);
    const notes: string[] = [];
    walk([...screen.children, ...screen.overlays], (node) => {
      if (node.noteNumber !== null) notes.push(`  ${circled(node.noteNumber)} ${describeNode(node)} (l.${node.line}) : ${node.notes.join(" / ")}`);
    });
    out.push(...notes);
    const outgoing = links.filter((link) => link.from === screen.id);
    for (const link of outgoing) out.push(`  → ${link.to}  via ${link.via} (l.${link.line})`);
    const incoming = [...new Set(links.filter((link) => link.to === screen.id && link.from !== screen.id).map((link) => link.from))];
    if (incoming.length > 0) out.push(`  ← depuis ${incoming.join(", ")}`);
  }
  const gaps = flowGaps(doc);
  if (gaps.unreachable.length > 0 || gaps.deadEnds.length > 0) {
    out.push("");
    if (gaps.unreachable.length > 0) out.push(`Écrans sans lien entrant : ${gaps.unreachable.join(", ")}`);
    if (gaps.deadEnds.length > 0) out.push(`Écrans sans lien sortant : ${gaps.deadEnds.join(", ")}`);
  }
  if (doc.diagnostics.length > 0) {
    out.push("");
    out.push(...formatDiagnostics(doc.diagnostics));
  }
  return out.join("\n");
}

export function formatDiagnostics(diagnostics: Diagnostic[]): string[] {
  return diagnostics.map((diagnostic) => `${diagnostic.level === "error" ? "✗" : "!"} ligne ${diagnostic.line} : ${diagnostic.message}`);
}

export function catalogText(): string {
  const out: string[] = [];
  let group = "";
  for (const entry of CATALOG) {
    if (entry.group !== group) {
      group = entry.group;
      out.push("", `## ${group}`);
    }
    out.push(`${entry.kind.padEnd(12)} ${entry.summary}`, `${"".padEnd(12)} ${entry.example}`);
  }
  out.push(
    "",
    "## Commun à tous",
    'w=240 h=120 (px, ou 50%)   grow (prend la place restante)   full (toute la largeur)',
    'hl (surligné : ce qui change)   x3 (répété 3 fois)   -> ecran (lien ; -> back)',
    'note="Question ouverte"  ou une ligne  note "…"  en enfant : pastille numérotée',
    'pad=16 gap=8   align=start|center|end|between|stretch   muted   disabled',
    "",
    "## Structure",
    'mockup "Titre"                         > description (lignes qui commencent par >)',
    'component Nom param1 param2            corps indenté ; {param1} y est remplacé ; slot = enfants du use',
    'use Nom "valeur1" param2="valeur2"     instance ; accepte -> lien, note=, w=, x3',
    'screen id "Titre" desktop|laptop|tablet|mobile [w= h=] [fixed] [extends=autre]',
    'note "…" sous screen                   note de l\'écran (sans pastille)',
  );
  return out.join("\n").trim();
}

export function slugify(text: string): string {
  return (
    text
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 64) || "maquette"
  );
}
