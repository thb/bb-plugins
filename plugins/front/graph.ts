// Ce qu'on déduit d'un FrontApp (pur, partagé par le serveur et la page) :
// les fonctionnalités, l'arbre de composants d'une fonctionnalité, où vit
// son état (URL / serveur / local), le flux des données (endpoint → query →
// hook → composant → mutation → invalidation), et les diagnostics.
import type { FrontApp, Render, RouteInfo, SymbolInfo } from "./contract.ts";

// ── Fonctionnalités ──────────────────────────────────────────────────────

export type Feature = {
  id: string;
  name: string;
  description: string;
  /** Points d'entrée : URL ou id de route (/planning), ou nom / id de composant. */
  entries: string[];
  /** Dossiers de fonctionnalité (src/features/<x>) rattachés. */
  folders: string[];
  /** Trouvée dans src/features, pas enregistrée. */
  auto: boolean;
  updatedAt: number | null;
};

export type Index = {
  app: FrontApp;
  byId: Map<string, SymbolInfo>;
  byName: Map<string, SymbolInfo[]>;
  routes: SymbolInfo[];
  /** Qui rend ce composant. */
  renderedBy: Map<string, Set<string>>;
  /** Qui utilise cette query (hook, composant, route). */
  queryUsers: Map<string, Set<string>>;
  /** Qui appelle ce hook. */
  hookUsers: Map<string, Set<string>>;
  /** Tout ce qui référence un symbole (rendu, appel, lecture). */
  referenced: Set<string>;
};

function push<K, V>(map: Map<K, Set<V>>, key: K, value: V) {
  const set = map.get(key) ?? new Set<V>();
  set.add(value);
  map.set(key, set);
}

export function buildIndex(app: FrontApp): Index {
  const byId = new Map(app.symbols.map((symbol) => [symbol.id, symbol]));
  const byName = new Map<string, SymbolInfo[]>();
  const renderedBy = new Map<string, Set<string>>();
  const queryUsers = new Map<string, Set<string>>();
  const hookUsers = new Map<string, Set<string>>();
  const referenced = new Set<string>();
  for (const symbol of app.symbols) {
    byName.set(symbol.name, [...(byName.get(symbol.name) ?? []), symbol]);
    for (const render of symbol.renders) {
      if (render.target) {
        push(renderedBy, render.target, symbol.id);
        referenced.add(render.target);
      }
    }
    for (const hook of symbol.hooks) {
      if (hook.target) {
        push(hookUsers, hook.target, symbol.id);
        referenced.add(hook.target);
      }
      for (const query of hook.queries) push(queryUsers, query, symbol.id);
    }
    for (const id of [...symbol.calls, ...symbol.uses, ...(symbol.route?.preloads ?? [])]) {
      referenced.add(id);
      if (byId.get(id)?.kind === "query") push(queryUsers, id, symbol.id);
    }
    if (symbol.route?.component) {
      push(renderedBy, symbol.route.component, symbol.id);
      referenced.add(symbol.route.component);
    }
    for (const key of [...symbol.invalidatedKeys, ...symbol.setsData]) if (key.query) referenced.add(key.query);
  }
  const routes = app.symbols.filter((symbol) => symbol.route).sort((a, b) => a.route!.url.localeCompare(b.route!.url) || a.route!.id.localeCompare(b.route!.id));
  return { app, byId, byName, routes, renderedBy, queryUsers, hookUsers, referenced };
}

const folderOf = (moduleId: string) => (moduleId.startsWith("features/") ? (moduleId.split("/")[1] ?? null) : null);

/** Une fonctionnalité par dossier src/features/<x> qui contient au moins un composant. */
export function autoFeatures(index: Index): Feature[] {
  const folders = new Map<string, number>();
  for (const symbol of index.app.symbols) {
    const folder = folderOf(symbol.module);
    if (folder && symbol.module.split("/").length > 2 && symbol.kind === "component") folders.set(folder, (folders.get(folder) ?? 0) + 1);
  }
  return [...folders.keys()].sort().map((folder) => ({
    id: folder,
    name: folder,
    description: "",
    entries: entryRoutesOfFolder(index, folder).map((route) => route.route!.url),
    folders: [folder],
    auto: true,
    updatedAt: null,
  }));
}

/** Les routes qui affichent un composant du dossier. */
function entryRoutesOfFolder(index: Index, folder: string): SymbolInfo[] {
  return index.routes.filter((route) => {
    const targets = [route.route!.component, ...route.renders.map((render) => render.target), ...route.uses].filter(Boolean) as string[];
    return targets.some((id) => folderOf(id) === folder && index.byId.get(id)?.kind === "component");
  });
}

export function mergeFeatures(index: Index, saved: Feature[]): Feature[] {
  const savedIds = new Set(saved.map((feature) => feature.id));
  return [...saved, ...autoFeatures(index).filter((feature) => !savedIds.has(feature.id))];
}

// ── Vue d'une fonctionnalité ─────────────────────────────────────────────

export type RouteChainItem = { route: SymbolInfo; component: SymbolInfo | null };

export type FeatureView = {
  feature: Feature;
  /** Les routes d'entrée, chacune avec ses layouts parents. */
  routes: { route: SymbolInfo; chain: RouteChainItem[] }[];
  /** Les racines de l'arbre (composant de route, ou composants du dossier sans parent). */
  roots: string[];
  /** Tout ce qui est atteint : composants, hooks, queries, fonctions. */
  scope: Set<string>;
  components: SymbolInfo[];
  hooks: SymbolInfo[];
  queries: SymbolInfo[];
  mutations: SymbolInfo[];
  state: StateMap;
  smells: Smell[];
  /** Les autres dossiers de fonctionnalité utilisés, avec le nombre de symboles. */
  dependencies: { folder: string; count: number }[];
  unresolved: string[];
};

export function resolveEntries(index: Index, feature: Feature): { routes: SymbolInfo[]; symbols: SymbolInfo[]; unresolved: string[] } {
  const routes: SymbolInfo[] = [];
  const symbols: SymbolInfo[] = [];
  const unresolved: string[] = [];
  for (const entry of feature.entries) {
    const clean = entry.trim();
    const route = index.routes.find((candidate) => candidate.route!.url === clean || candidate.route!.id === clean || candidate.route!.url === clean.replace(/\/$/, ""));
    if (route) {
      if (!routes.includes(route)) routes.push(route);
      continue;
    }
    const symbol = index.byId.get(clean) ?? index.byName.get(clean)?.find((candidate) => candidate.kind === "component") ?? index.byName.get(clean)?.[0];
    if (symbol) symbols.push(symbol);
    else unresolved.push(clean);
  }
  return { routes, symbols, unresolved };
}

/** La route parente : l'id de route le plus long qui en est un préfixe. */
export function parentRoute(index: Index, route: SymbolInfo): SymbolInfo | null {
  const id = route.route!.id;
  if (id === "__root__") return null;
  let best: SymbolInfo | null = null;
  for (const candidate of index.routes) {
    const other = candidate.route!.id;
    // Une route d'index (/demandes/) n'est le parent de personne.
    if (candidate === route || other === "__root__" || other.endsWith("/")) continue;
    const prefix = other;
    if (prefix && id !== other && id.startsWith(`${prefix}/`)) {
      if (!best || other.length > best.route!.id.length) best = candidate;
    }
  }
  return best ?? index.routes.find((candidate) => candidate.route!.id === "__root__") ?? null;
}

export function routeChain(index: Index, route: SymbolInfo): RouteChainItem[] {
  const chain: RouteChainItem[] = [];
  for (let current: SymbolInfo | null = route; current && chain.length < 12; current = parentRoute(index, current)) {
    const component = current.route!.component ? (index.byId.get(current.route!.component) ?? null) : null;
    chain.unshift({ route: current, component });
  }
  return chain;
}

/** La racine d'arbre d'une route : son composant, ou la route elle-même si le composant est écrit sur place. */
export function routeRoot(route: SymbolInfo): string {
  return route.route?.component ?? route.id;
}

export function isUiModule(moduleId: string): boolean {
  return moduleId.startsWith("components/ui/") || moduleId.startsWith("ui/");
}

export function buildFeatureView(index: Index, feature: Feature, allSmells?: Smell[]): FeatureView {
  const { routes, symbols, unresolved } = resolveEntries(index, feature);
  const roots: string[] = [];
  for (const route of routes) roots.push(routeRoot(route));
  for (const symbol of symbols) roots.push(symbol.id);
  if (roots.length === 0) {
    // Aucun point d'entrée : les composants du dossier que personne du dossier ne rend.
    for (const folder of feature.folders) {
      const inFolder = index.app.symbols.filter((symbol) => folderOf(symbol.module) === folder && symbol.kind === "component");
      const ids = new Set(inFolder.map((symbol) => symbol.id));
      for (const symbol of inFolder) {
        const parents = [...(index.renderedBy.get(symbol.id) ?? [])];
        if (!parents.some((parent) => ids.has(parent))) roots.push(symbol.id);
      }
    }
  }

  // Tout ce qui est atteint depuis les racines.
  const scope = new Set<string>();
  const visit = (id: string) => {
    if (scope.has(id)) return;
    const symbol = index.byId.get(id);
    if (!symbol) return;
    scope.add(id);
    if (isUiModule(symbol.module)) return; // les composants UI partagés sont des feuilles
    for (const render of symbol.renders) if (render.target) visit(render.target);
    for (const hook of symbol.hooks) {
      if (hook.target) visit(hook.target);
      for (const query of hook.queries) visit(query);
    }
    for (const id of [...symbol.calls, ...symbol.uses]) {
      const target = index.byId.get(id);
      if (target && (target.kind === "query" || target.kind === "hook" || target.kind === "component")) visit(id);
    }
  };
  // La route elle-même : son composant (ou ce qu'elle rend sur place) et ce qu'elle précharge.
  for (const route of routes) visit(route.id);
  for (const root of roots) visit(root);

  const inScope = [...scope].map((id) => index.byId.get(id)!).filter(Boolean);
  const components = inScope.filter((symbol) => symbol.kind === "component");
  const hooks = inScope.filter((symbol) => symbol.kind === "hook");
  const queries = inScope.filter((symbol) => symbol.kind === "query");
  const mutations = inScope.filter((symbol) => isMutation(symbol));

  const dependencies = new Map<string, number>();
  const own = new Set(feature.folders);
  for (const symbol of inScope) {
    const folder = folderOf(symbol.module);
    if (folder && !own.has(folder)) dependencies.set(folder, (dependencies.get(folder) ?? 0) + 1);
  }

  const smells = (allSmells ?? findSmells(index)).filter((smell) => smell.symbols.some((id) => scope.has(id) && !isUiModule(index.byId.get(id)?.module ?? "")));

  return {
    feature,
    routes: routes.map((route) => ({ route, chain: routeChain(index, route) })),
    roots: [...new Set(roots)],
    scope,
    components,
    hooks,
    queries,
    mutations,
    state: stateMap(index, routes, inScope),
    smells,
    dependencies: [...dependencies].map(([folder, count]) => ({ folder, count })).sort((a, b) => b.count - a.count),
    unresolved,
  };
}

/** Le symbole (ou un hook maison qu'il appelle, ou un de ses appelants) invalide ou écrit le cache. */
export function refreshesCache(index: Index, symbol: SymbolInfo): boolean {
  const own = (candidate: SymbolInfo | undefined, depth: number): boolean => {
    if (!candidate || depth > 2) return false;
    if (candidate.invalidatedKeys.length > 0 || candidate.setsData.length > 0) return true;
    return candidate.hooks.some((hook) => hook.target && own(index.byId.get(hook.target), depth + 1));
  };
  if (own(symbol, 0)) return true;
  return [...(index.hookUsers.get(symbol.id) ?? [])].some((caller) => own(index.byId.get(caller), 1));
}

export function isMutation(symbol: SymbolInfo): boolean {
  return symbol.hooks.some((hook) => hook.category === "mutation" && hook.name.endsWith("useMutation"));
}

// ── Arbre de composants ──────────────────────────────────────────────────

export type TreeNode = {
  key: string;
  id: string | null;
  name: string;
  /** Le rendu qui a mené ici (props passées, condition…), null pour la racine. */
  render: Render | null;
  count: number;
  children: TreeNode[];
  /** Déjà détaillé plus haut dans l'arbre. */
  seen: boolean;
  /** Composant d'une librairie (Link, Dialog…). */
  external: boolean;
};

export type TreeOptions = { libraries?: boolean; ui?: boolean; maxDepth?: number };

export function componentTree(index: Index, rootId: string, options: TreeOptions = {}): TreeNode | null {
  const root = index.byId.get(rootId);
  if (!root) return null;
  const seen = new Set<string>();
  const maxDepth = options.maxDepth ?? 30;
  let counter = 0;
  const build = (symbol: SymbolInfo, render: Render | null, count: number, depth: number, path: Set<string>): TreeNode => {
    const node: TreeNode = { key: `n${counter++}`, id: symbol.id, name: symbol.name, render, count, children: [], seen: false, external: false };
    if (seen.has(symbol.id) || path.has(symbol.id)) {
      node.seen = true;
      return node;
    }
    seen.add(symbol.id);
    if (depth >= maxDepth) return node;
    const nextPath = new Set(path).add(symbol.id);
    // Un rendu par cible, dans l'ordre d'apparition.
    const grouped = new Map<string, { render: Render; count: number }>();
    for (const child of symbol.renders) {
      const key = child.target ?? `ext:${child.name}`;
      const existing = grouped.get(key);
      if (existing) existing.count++;
      else grouped.set(key, { render: child, count: 1 });
    }
    for (const { render: child, count: childCount } of grouped.values()) {
      if (child.target) {
        const target = index.byId.get(child.target);
        if (!target || target.kind !== "component") continue;
        if (!options.ui && isUiModule(target.module)) continue;
        node.children.push(build(target, child, childCount, depth + 1, nextPath));
      } else if (options.libraries && child.name !== "Outlet") {
        node.children.push({ key: `n${counter++}`, id: null, name: child.name, render: child, count: childCount, children: [], seen: false, external: true });
      }
    }
    return node;
  };
  return build(root, null, 1, 0, new Set());
}

export function treeToText(index: Index, node: TreeNode, indent = ""): string {
  const symbol = node.id ? index.byId.get(node.id) : null;
  const tags = symbol ? symbolTags(symbol) : [];
  const flags = [
    node.count > 1 ? `×${node.count}` : null,
    node.render?.repeated ? "liste" : null,
    node.render?.conditional ? "si" : null,
    node.seen ? "(voir plus haut)" : null,
    node.external ? `(${node.render?.external ?? "lib"})` : null,
  ].filter(Boolean);
  const drilled = node.render?.props.filter((prop) => prop.kind === "prop").map((prop) => prop.name) ?? [];
  const line = `${indent}${node.name}${flags.length ? ` ${flags.join(" ")}` : ""}${tags.length ? `  [${tags.join(" ")}]` : ""}${drilled.length ? `  ⇣ ${drilled.join(", ")}` : ""}${symbol && !node.seen ? `  — ${symbol.module}:${symbol.line}` : ""}`;
  return [line, ...node.children.map((child) => treeToText(index, child, `${indent}  `))].join("\n");
}

/** Les badges d'un composant : où il prend ses données. */
export function symbolTags(symbol: SymbolInfo): string[] {
  const tags: string[] = [];
  const state = symbol.state.length;
  const queries = symbol.hooks.filter((hook) => hook.category === "query").length;
  const mutations = symbol.hooks.filter((hook) => hook.category === "mutation").length;
  const router = symbol.hooks.filter((hook) => hook.category === "router").length;
  const custom = symbol.hooks.filter((hook) => hook.category === "custom").length;
  const effects = symbol.effects.length;
  if (router) tags.push(`URL${router > 1 ? `×${router}` : ""}`);
  if (queries) tags.push(`Q${queries > 1 ? `×${queries}` : ""}`);
  if (mutations) tags.push(`M${mutations > 1 ? `×${mutations}` : ""}`);
  if (custom) tags.push(`H${custom > 1 ? `×${custom}` : ""}`);
  if (state) tags.push(`S${state > 1 ? `×${state}` : ""}`);
  if (effects) tags.push(`E${effects > 1 ? `×${effects}` : ""}`);
  return tags;
}

// ── Où vit l'état ────────────────────────────────────────────────────────

export type StateMap = {
  /** L'état dans l'URL : params et search params des routes d'entrée, et qui les lit / écrit. */
  url: { route: string; name: string; type: string; comment: string | null; param: boolean }[];
  urlReaders: { symbol: string; hooks: string[] }[];
  /** L'état serveur : les queries de la fonctionnalité. */
  server: { query: string; key: string; root: string | null; endpoints: string[]; staleTime: string | null; users: string[]; invalidatedBy: string[] }[];
  /** L'état local : les useState / useReducer. */
  local: { symbol: string; name: string; setter: string | null; init: string; line: number; reducer: boolean; passedTo: string[] }[];
};

function stateMap(index: Index, routes: SymbolInfo[], inScope: SymbolInfo[]): StateMap {
  const url: StateMap["url"] = [];
  for (const route of routes) {
    const info = route.route as RouteInfo;
    for (const param of info.params) url.push({ route: info.url, name: param, type: "string", comment: "paramètre de chemin", param: true });
    for (const search of info.search) url.push({ route: info.url, name: search.name, type: search.type, comment: search.comment, param: false });
  }
  const urlReaders = inScope
    .map((symbol) => ({ symbol: symbol.id, hooks: [...new Set(symbol.hooks.filter((hook) => hook.category === "router").map((hook) => hook.name))] }))
    .filter((entry) => entry.hooks.length > 0);

  const invalidators = allInvalidations(index);
  const server: StateMap["server"] = inScope
    .filter((symbol) => symbol.kind === "query")
    .map((query) => {
      const root = query.queryKey?.root ?? null;
      return {
        query: query.id,
        key: query.queryKey?.key ?? "?",
        root,
        endpoints: query.endpoints.map((endpoint) => `${endpoint.method} ${endpoint.path}`),
        staleTime: query.staleTime,
        users: [...(index.queryUsers.get(query.id) ?? [])].filter((id) => inScope.some((symbol) => symbol.id === id)),
        invalidatedBy: root ? [...new Set((invalidators.get(root) ?? []).map((entry) => entry.symbol))] : [],
      };
    });

  const local: StateMap["local"] = [];
  for (const symbol of inScope) {
    for (const state of symbol.state) {
      const passedTo = symbol.renders
        .filter((render) => render.target && render.props.some((prop) => prop.kind === "state" || prop.kind === "callback"))
        .filter((render) => render.props.some((prop) => prop.name === state.name || (state.setter !== null && prop.kind === "callback")))
        .map((render) => render.name);
      local.push({ symbol: symbol.id, ...state, passedTo: [...new Set(passedTo)] });
    }
  }
  return { url, urlReaders, server, local };
}

export function allInvalidations(index: Index): Map<string, { symbol: string; key: string; line: number }[]> {
  const map = new Map<string, { symbol: string; key: string; line: number }[]>();
  for (const symbol of index.app.symbols) {
    for (const key of [...symbol.invalidatedKeys, ...symbol.setsData]) {
      if (!key.root) continue;
      map.set(key.root, [...(map.get(key.root) ?? []), { symbol: symbol.id, key: key.key, line: key.line }]);
    }
  }
  return map;
}

// ── Diagnostics ──────────────────────────────────────────────────────────

export type SmellRule =
  | "big-component"
  | "many-states"
  | "derived-state"
  | "effect-fetch"
  | "many-effects"
  | "fetch-in-component"
  | "inline-query-key"
  | "duplicate-endpoint"
  | "dead-invalidation"
  | "mutation-no-invalidation"
  | "prop-drilling"
  | "many-props"
  | "duplicate-code"
  | "duplicate-name"
  | "duplicate-type"
  | "feature-cycle"
  | "unused-export"
  | "untyped-query";

export type Smell = {
  rule: SmellRule;
  severity: "info" | "warn";
  title: string;
  detail: string;
  symbols: string[];
  module: string;
  line: number;
};

export const RULES: Record<SmellRule, { label: string; why: string; fix: string }> = {
  "big-component": {
    label: "Composant trop gros",
    why: "Un composant long mélange plusieurs responsabilités : il est dur à lire, à tester, et chaque changement d'état le re-rend en entier.",
    fix: "Découper selon l'UI (étape 1 de Thinking in React) : chaque bloc visuel qui a sa propre logique devient un composant. Sortir les calculs purs dans des fonctions.",
  },
  "many-states": {
    label: "Beaucoup d'état local",
    why: "Chaque useState est une source de vérité à garder cohérente avec les autres. Beaucoup d'états = beaucoup de combinaisons possibles.",
    fix: "Chercher l'état minimal (étape 3) : ce qui se calcule à partir d'autre chose n'est pas un état. Regrouper ce qui change ensemble (useReducer), mettre dans l'URL ce qui doit survivre au rechargement.",
  },
  "derived-state": {
    label: "État recopié dans un effet",
    why: "Un useEffect qui ne fait qu'appeler un setter recopie une valeur qu'on pourrait calculer : deux rendus au lieu d'un, et un état qui peut se désynchroniser.",
    fix: "Calculer pendant le rendu (une constante, ou useMemo si c'est coûteux). Pour réinitialiser un état quand une prop change, utiliser une key.",
  },
  "effect-fetch": {
    label: "Chargement dans un useEffect",
    why: "Charger des données dans un effet réinvente le cache, les états de chargement et les courses entre requêtes que TanStack Query gère déjà.",
    fix: "Passer par une queryOptions + useQuery : cache partagé, invalidation après mutation, chargement et erreur gérés.",
  },
  "many-effects": {
    label: "Beaucoup d'effets",
    why: "Les effets synchronisent avec l'extérieur (DOM, abonnements). Plusieurs effets dans un composant signalent souvent de la logique qui devrait vivre ailleurs.",
    fix: "Vérifier chaque effet : est-ce vraiment une synchronisation externe ? Sinon, calcul au rendu ou gestionnaire d'événement.",
  },
  "fetch-in-component": {
    label: "Appel API dans un composant",
    why: "Le composant parle directement à l'API : la donnée n'est pas en cache, et la même requête risque d'être écrite ailleurs.",
    fix: "Déplacer l'appel dans hooks.ts : une queryOptions pour lire, un hook useMutation pour écrire.",
  },
  "inline-query-key": {
    label: "Clé de query écrite sur place",
    why: "Une queryKey écrite dans le composant ne peut pas être réutilisée pour invalider, précharger (loader) ou lire le cache : une faute de frappe et le cache se dédouble.",
    fix: "Une fabrique xxxQueryOptions dans hooks.ts, utilisée par useQuery, par le loader de la route et par les invalidations (xxxQueryOptions.queryKey).",
  },
  "duplicate-endpoint": {
    label: "Même endpoint, plusieurs caches",
    why: "Deux queries lisent le même endpoint sous des clés différentes : deux copies en cache, et une mutation qui invalide l'une laisse l'autre périmée.",
    fix: "Une seule queryOptions par ressource, partagée ; les variantes passent par des paramètres de la clé.",
  },
  "dead-invalidation": {
    label: "Invalidation qui ne vise rien",
    why: "Aucune query n'a cette racine de clé : l'invalidation ne rafraîchit rien (faute de frappe, ou query renommée).",
    fix: "Invalider avec la clé de la queryOptions (xxxQueryOptions(...).queryKey) plutôt qu'avec un tableau écrit à la main.",
  },
  "mutation-no-invalidation": {
    label: "Mutation sans rafraîchissement",
    why: "La mutation écrit côté serveur mais n'invalide ni ne met à jour aucun cache : l'écran affiche l'ancienne donnée jusqu'au prochain chargement.",
    fix: "Dans onSuccess : invalidateQueries sur les clés touchées, ou setQueryData avec la réponse.",
  },
  "prop-drilling": {
    label: "Prop transmise de main en main",
    why: "Une prop traverse des composants qui ne s'en servent que pour la passer plus bas : chaque intermédiaire dépend d'une donnée qui ne le concerne pas.",
    fix: "Faire lire la donnée là où elle sert : un hook (la query est en cache, l'appeler deux fois ne coûte rien), l'URL (Route.useParams / useSearch), ou la composition (passer des children).",
  },
  "many-props": {
    label: "Beaucoup de props",
    why: "Beaucoup de props = un composant qui sait trop de choses, ou qui en fait plusieurs.",
    fix: "Regrouper les props qui vont ensemble en un objet, ou découper le composant ; passer des children plutôt que des drapeaux.",
  },
  "duplicate-code": {
    label: "Code dupliqué",
    why: "Le même corps de fonction existe à plusieurs endroits : une correction faite d'un côté sera oubliée de l'autre.",
    fix: "Garder une seule version, dans le dossier le plus partagé (components/, lib/, ou la fonctionnalité propriétaire).",
  },
  "duplicate-name": {
    label: "Même nom, plusieurs définitions",
    why: "Deux composants ou hooks portent le même nom : on ne sait plus lequel est importé où, et ils divergent.",
    fix: "Fusionner s'ils font la même chose, sinon renommer pour dire la différence.",
  },
  "duplicate-type": {
    label: "Type dupliqué",
    why: "Le même objet de l'API est décrit plusieurs fois : quand le back change, une des définitions ment.",
    fix: "Un type par ressource, dans le types.ts de sa fonctionnalité ; les autres l'importent (ou le réduisent avec Pick<>).",
  },
  "feature-cycle": {
    label: "Fonctionnalités imbriquées",
    why: "Deux dossiers de fonctionnalité s'importent l'un l'autre : on ne peut plus comprendre ni modifier l'un sans l'autre.",
    fix: "Sortir la partie commune dans un dossier partagé, ou faire dépendre dans un seul sens.",
  },
  "untyped-query": {
    label: "Query sans queryOptions()",
    why: "Un objet { queryKey, queryFn } nu marche, mais TanStack ne relie pas la clé au type de la donnée : getQueryData / setQueryData renvoient unknown, et une faute dans la clé passe inaperçue.",
    fix: "Envelopper dans queryOptions({...}) : la clé est typée, et la même fabrique sert à useQuery, au loader et aux invalidations.",
  },
  "unused-export": {
    label: "Export jamais utilisé",
    why: "Du code exporté que personne n'importe : il se lit, se maintient et se met à jour pour rien.",
    fix: "Le supprimer (knip le confirme), ou ne plus l'exporter s'il ne sert que dans son fichier.",
  },
};

const LIMITS = { bigComponent: 150, hugeComponent: 250, states: 5, effects: 3, props: 9, drillHops: 2 };

export function findSmells(index: Index): Smell[] {
  const smells: Smell[] = [];
  const app = index.app;
  const add = (rule: SmellRule, severity: Smell["severity"], symbol: SymbolInfo, detail: string, extra: string[] = [], line = symbol.line) =>
    smells.push({ rule, severity, title: RULES[rule].label, detail, symbols: [symbol.id, ...extra], module: symbol.module, line });

  for (const symbol of app.symbols) {
    if (isUiModule(symbol.module)) continue;
    const length = symbol.endLine - symbol.line + 1;
    if (symbol.kind === "component") {
      if (length > LIMITS.bigComponent) {
        add("big-component", length > LIMITS.hugeComponent ? "warn" : "info", symbol, `${symbol.name} fait ${length} lignes, ${symbol.metrics.jsxElements} éléments JSX, ${symbol.metrics.branches} branches.`);
      }
      if (symbol.state.length >= LIMITS.states) {
        add("many-states", "warn", symbol, `${symbol.state.length} useState : ${symbol.state.map((state) => state.name).join(", ")}.`);
      }
      if (symbol.props.length >= LIMITS.props) add("many-props", "info", symbol, `${symbol.props.length} props : ${symbol.props.join(", ")}.`);
      const direct = symbol.endpoints;
      if (direct.length > 0) {
        add("fetch-in-component", "warn", symbol, direct.map((endpoint) => `${endpoint.method} ${endpoint.path}`).join(", "), [], direct[0]!.line);
      }
    }
    if (symbol.kind === "component" || symbol.kind === "hook") {
      for (const effect of symbol.effects) {
        if (effect.fetches) add("effect-fetch", "warn", symbol, `useEffect ligne ${effect.line} appelle l'API.`, [], effect.line);
        else if (effect.setters.length > 0 && effect.size <= 6 && effect.deps !== null && effect.deps.length > 0) {
          add("derived-state", "warn", symbol, `useEffect ligne ${effect.line} appelle ${effect.setters.join(", ")}${effect.deps ? ` quand [${effect.deps.join(", ")}] change` : ""}.`, [], effect.line);
        }
      }
      if (symbol.effects.length >= LIMITS.effects) add("many-effects", "info", symbol, `${symbol.effects.length} useEffect.`);
      for (const hook of symbol.hooks) {
        if (hook.inlineKey) add("inline-query-key", "info", symbol, `${hook.name}({ queryKey: ${hook.inlineKey} }) ligne ${hook.line}.`, [], hook.line);
      }
    }
    if (symbol.kind === "query" && symbol.typedQuery === false) {
      add("untyped-query", "info", symbol, `${symbol.name} : { queryKey: ${symbol.queryKey?.key ?? "?"}, queryFn } sans queryOptions().`);
    }
    if (isMutation(symbol) && symbol.endpoints.some((endpoint) => endpoint.method !== "GET") && !refreshesCache(index, symbol)) {
      add("mutation-no-invalidation", "warn", symbol, `${symbol.name} : ${symbol.endpoints.map((endpoint) => `${endpoint.method} ${endpoint.path}`).join(", ")}, sans invalidateQueries ni setQueryData.`);
    }
  }

  // Même endpoint en GET derrière plusieurs queries.
  const byEndpoint = new Map<string, SymbolInfo[]>();
  for (const query of app.symbols.filter((symbol) => symbol.kind === "query")) {
    for (const endpoint of query.endpoints.filter((endpoint) => endpoint.method === "GET")) {
      byEndpoint.set(endpoint.path, [...new Set([...(byEndpoint.get(endpoint.path) ?? []), query])]);
    }
  }
  for (const [path, queries] of byEndpoint) {
    if (queries.length < 2) continue;
    const roots = new Set(queries.map((query) => query.queryKey?.root ?? query.queryKey?.key ?? query.id));
    smells.push({
      rule: "duplicate-endpoint",
      severity: roots.size > 1 ? "warn" : "info",
      title: RULES["duplicate-endpoint"].label,
      detail: `GET ${path} : ${queries.map((query) => `${query.name} ${query.queryKey?.key ?? ""}`).join(" · ")}`,
      symbols: queries.map((query) => query.id),
      module: queries[0]!.module,
      line: queries[0]!.line,
    });
  }

  // Invalidations sans query.
  const roots = new Set(app.symbols.map((symbol) => symbol.queryKey?.root).filter((root): root is string => Boolean(root)));
  const inlineRoots = new Set(app.symbols.flatMap((symbol) => symbol.hooks.map((hook) => hook.inlineRoot).filter((root): root is string => Boolean(root))));
  for (const symbol of app.symbols) {
    for (const key of symbol.invalidatedKeys) {
      if (key.root && !roots.has(key.root) && !inlineRoots.has(key.root)) {
        add("dead-invalidation", "warn", symbol, `invalidateQueries ${key.key} ligne ${key.line} : aucune query n'a la racine "${key.root}".`, [], key.line);
      }
    }
  }

  // Props transmises sans être utilisées (chaînes de ≥ 2 passages).
  smells.push(...findPropDrilling(index));

  // Code dupliqué (empreinte identique).
  const byPrint = new Map<string, SymbolInfo[]>();
  for (const symbol of app.symbols) {
    if (symbol.fingerprint) byPrint.set(symbol.fingerprint, [...(byPrint.get(symbol.fingerprint) ?? []), symbol]);
  }
  for (const group of byPrint.values()) {
    if (group.length < 2) continue;
    smells.push({
      rule: "duplicate-code",
      severity: "warn",
      title: RULES["duplicate-code"].label,
      detail: group.map((symbol) => `${symbol.name} (${symbol.module}:${symbol.line})`).join(" = "),
      symbols: group.map((symbol) => symbol.id),
      module: group[0]!.module,
      line: group[0]!.line,
    });
  }

  // Même nom de composant / hook dans plusieurs modules.
  for (const [name, group] of index.byName) {
    const defs = group.filter((symbol) => (symbol.kind === "component" || symbol.kind === "hook") && symbol.exported);
    if (defs.length < 2 || name === "default") continue;
    if (defs.every((symbol) => symbol.fingerprint && symbol.fingerprint === defs[0]!.fingerprint)) continue; // déjà « code dupliqué »
    smells.push({
      rule: "duplicate-name",
      severity: "info",
      title: RULES["duplicate-name"].label,
      detail: `${name} : ${defs.map((symbol) => `${symbol.module}:${symbol.line}`).join(", ")}`,
      symbols: defs.map((symbol) => symbol.id),
      module: defs[0]!.module,
      line: defs[0]!.line,
    });
  }

  // Types dupliqués : même nom, ou mêmes champs sous deux noms.
  const typesByName = new Map<string, typeof app.types>();
  for (const type of app.types) typesByName.set(type.name, [...(typesByName.get(type.name) ?? []), type]);
  for (const [name, group] of typesByName) {
    const modules = new Set(group.map((type) => type.module));
    if (modules.size < 2 || group.every((type) => type.members.length < 2) || /^(Props|State|Options)$/.test(name)) continue;
    const anchor = symbolAt(index, group[0]!.module, group[0]!.line);
    smells.push({
      rule: "duplicate-type",
      severity: "info",
      title: RULES["duplicate-type"].label,
      detail: `${name} : ${group.map((type) => `${type.module}:${type.line} {${type.members.slice(0, 6).join(", ")}${type.members.length > 6 ? ", …" : ""}}`).join(" · ")}`,
      symbols: [...new Set(group.map((type) => symbolAt(index, type.module, type.line)?.id).filter((id): id is string => Boolean(id)))],
      module: group[0]!.module,
      line: anchor?.line ?? group[0]!.line,
    });
  }
  const byShape = new Map<string, typeof app.types>();
  for (const type of app.types) {
    if (type.members.length < 4) continue;
    const shape = [...type.members].sort().join(",");
    byShape.set(shape, [...(byShape.get(shape) ?? []), type]);
  }
  for (const group of byShape.values()) {
    const names = new Set(group.map((type) => type.name));
    if (group.length < 2 || names.size < 2) continue;
    smells.push({
      rule: "duplicate-type",
      severity: "info",
      title: RULES["duplicate-type"].label,
      detail: `Mêmes champs sous ${[...names].join(", ")} : ${group.map((type) => `${type.module}:${type.line}`).join(", ")}`,
      symbols: [...new Set(group.map((type) => symbolAt(index, type.module, type.line)?.id).filter((id): id is string => Boolean(id)))],
      module: group[0]!.module,
      line: group[0]!.line,
    });
  }

  // Dossiers de fonctionnalité qui s'importent l'un l'autre.
  const edges = new Map<string, Set<string>>();
  for (const mod of app.modules) {
    if (!mod.feature) continue;
    for (const imported of mod.imports) {
      const target = imported.internal ? folderOf(imported.from) : null;
      if (target && target !== mod.feature && !imported.typeOnly) push(edges, mod.feature, target);
    }
  }
  const reported = new Set<string>();
  for (const [from, targets] of edges) {
    for (const to of targets) {
      const pair = [from, to].sort().join("↔");
      if (reported.has(pair) || !edges.get(to)?.has(from)) continue;
      reported.add(pair);
      const examples = app.modules
        .filter((mod) => (mod.feature === from || mod.feature === to) && mod.imports.some((imported) => imported.internal && !imported.typeOnly && folderOf(imported.from) === (mod.feature === from ? to : from)))
        .slice(0, 4);
      const anchor = app.symbols.find((symbol) => symbol.module === examples[0]?.id);
      smells.push({
        rule: "feature-cycle",
        severity: "info",
        title: RULES["feature-cycle"].label,
        detail: `features/${from} ↔ features/${to} : ${examples.map((mod) => mod.id).join(", ")}`,
        symbols: examples.flatMap((mod) => app.symbols.filter((symbol) => symbol.module === mod.id).map((symbol) => symbol.id)).slice(0, 12),
        module: examples[0]?.id ?? `features/${from}`,
        line: anchor?.line ?? 1,
      });
    }
  }

  // Exports jamais utilisés.
  for (const symbol of app.symbols) {
    if (!symbol.exported || symbol.kind === "route" || symbol.kind === "const" || index.referenced.has(symbol.id)) continue;
    if (symbol.module === "main.tsx" || /(^|\/)(main|index)\.tsx?$/.test(symbol.module)) continue;
    add("unused-export", "info", symbol, `${symbol.name} (${symbol.kind}) n'est importé nulle part.`);
  }

  const order = { warn: 0, info: 1 };
  return smells.sort((a, b) => order[a.severity] - order[b.severity] || a.rule.localeCompare(b.rule) || a.module.localeCompare(b.module));
}

function symbolAt(index: Index, module: string, line: number): SymbolInfo | undefined {
  return index.app.symbols.find((symbol) => symbol.module === module && symbol.line <= line && symbol.endLine >= line) ?? index.app.symbols.find((symbol) => symbol.module === module);
}

/** Une prop reçue puis passée telle quelle, sur au moins deux étages. */
function findPropDrilling(index: Index): Smell[] {
  // passes[composant][prop] = [(enfant, nom de prop chez l'enfant)]
  const passes = new Map<string, Map<string, { child: string; as: string }[]>>();
  for (const symbol of index.app.symbols) {
    if (symbol.kind !== "component") continue;
    for (const render of symbol.renders) {
      if (!render.target || index.byId.get(render.target)?.kind !== "component") continue;
      for (const prop of render.props) {
        if (prop.kind !== "prop" || !prop.from || prop.name.startsWith("...")) continue;
        const byProp = passes.get(symbol.id) ?? new Map();
        byProp.set(prop.from, [...(byProp.get(prop.from) ?? []), { child: render.target, as: prop.name }]);
        passes.set(symbol.id, byProp);
      }
    }
  }
  const smells: Smell[] = [];
  const walk = (component: string, prop: string, path: string[]): string[][] => {
    const next = passes.get(component)?.get(prop) ?? [];
    if (next.length === 0 || path.length > 8) return [path];
    return next.flatMap((step) => (path.includes(step.child) ? [path] : walk(step.child, step.as, [...path, step.child])));
  };
  for (const [component, byProp] of passes) {
    for (const prop of byProp.keys()) {
      // Départ : le composant qui possède la donnée, pas un relais qui la reçoit d'un parent.
      const parents = [...(index.renderedBy.get(component) ?? [])];
      const isRelay = parents.some((parent) => [...(passes.get(parent)?.values() ?? [])].flat().some((step) => step.child === component && step.as === prop));
      if (isRelay) continue;
      const chains = walk(component, prop, [component]).filter((chain) => chain.length >= 3);
      if (chains.length === 0) continue;
      const longest = chains.reduce((best, chain) => (chain.length > best.length ? chain : best));
      const name = (id: string) => index.byId.get(id)?.name ?? id;
      const leaves = [...new Set(chains.map((chain) => name(chain[chain.length - 1]!)))];
      const start = index.byId.get(component)!;
      smells.push({
        rule: "prop-drilling",
        severity: longest.length >= 4 ? "warn" : "info",
        title: RULES["prop-drilling"].label,
        detail: `${prop} : ${longest.map(name).join(" → ")}${chains.length > 1 ? ` (${chains.length} chemins, jusqu'à ${leaves.join(", ")})` : ""}`,
        symbols: [...new Set(chains.flat())],
        module: start.module,
        line: start.line,
      });
    }
  }
  return smells;
}

export function smellsToText(index: Index, smells: Smell[]): string {
  if (smells.length === 0) return "Aucun diagnostic.";
  return smells
    .map((smell) => `${smell.severity === "warn" ? "▲" : "·"} ${smell.title} — ${smell.detail}\n    ${smell.module}:${smell.line}`)
    .join("\n");
}

// ── Texte (CLI) ──────────────────────────────────────────────────────────

export function symbolLabel(index: Index, id: string): string {
  const symbol = index.byId.get(id);
  if (symbol?.route) return `route ${symbol.route.url}`;
  return symbol ? symbol.name : id;
}

export function featureToText(index: Index, view: FeatureView, part: "all" | "routes" | "tree" | "state" | "data" | "smells" = "all"): string {
  const out: string[] = [];
  const { feature } = view;
  if (part === "all") {
    out.push(`# ${feature.name}${feature.auto ? " (dossier)" : ""}`);
    if (feature.description) out.push(feature.description);
    out.push(
      `${view.components.length} composants · ${view.hooks.length} hooks · ${view.queries.length} queries · ${view.mutations.length} mutations · ${view.smells.length} diagnostics`,
    );
    if (view.dependencies.length) out.push(`Utilise aussi : ${view.dependencies.map((dep) => `features/${dep.folder} (${dep.count})`).join(", ")}`);
    if (view.unresolved.length) out.push(`! Entrées introuvables : ${view.unresolved.join(", ")}`);
    out.push("");
  }
  if (part === "all" || part === "routes") {
    out.push("## Routes");
    if (view.routes.length === 0) out.push("(aucune route : la fonctionnalité est rendue dans d'autres écrans)");
    for (const { route, chain } of view.routes) {
      const info = route.route!;
      out.push(`${info.url}  (${route.module})`);
      out.push(`  layouts : ${chain.map((item) => `${item.route.route!.id}${item.component ? `→${item.component.name}` : ""}`).join(" › ")}`);
      if (info.beforeLoad) out.push(`  beforeLoad${info.redirects.length ? ` → redirect ${info.redirects.join(", ")}` : ""}`);
      if (info.loader) out.push("  loader");
      if (info.preloads.length) out.push(`  précharge : ${info.preloads.map((id) => symbolLabel(index, id)).join(", ")}`);
      if (info.params.length) out.push(`  params : ${info.params.join(", ")}`);
      if (info.search.length) out.push(`  search : ${info.search.map((search) => `${search.name}: ${search.type}`).join(", ")}`);
    }
    out.push("");
  }
  if (part === "all" || part === "tree") {
    out.push("## Arbre de composants");
    out.push("[URL] lit l'URL · [Q] query · [M] mutation · [H] hook maison · [S] état local · [E] effet · ⇣ props transmises telles quelles");
    for (const root of view.roots) {
      const tree = componentTree(index, root);
      if (tree) out.push(treeToText(index, tree));
    }
    out.push("");
  }
  if (part === "all" || part === "state") {
    out.push("## Où vit l'état");
    out.push("URL :");
    if (view.state.url.length === 0) out.push("  (rien)");
    for (const entry of view.state.url) out.push(`  ${entry.param ? "$" : "?"}${entry.name}: ${entry.type}${entry.comment ? `  — ${entry.comment}` : ""}`);
    if (view.state.urlReaders.length) out.push(`  lue par : ${view.state.urlReaders.map((entry) => `${symbolLabel(index, entry.symbol)} (${entry.hooks.join(", ")})`).join(", ")}`);
    out.push("Serveur (cache TanStack Query) :");
    for (const entry of view.state.server) {
      out.push(`  ${entry.key}  ← ${entry.endpoints.join(", ") || "?"}${entry.staleTime ? `  staleTime ${entry.staleTime}` : ""}  (${symbolLabel(index, entry.query)})`);
      if (entry.users.length) out.push(`      lue par ${entry.users.map((id) => symbolLabel(index, id)).join(", ")}`);
      if (entry.invalidatedBy.length) out.push(`      invalidée par ${entry.invalidatedBy.map((id) => symbolLabel(index, id)).join(", ")}`);
    }
    out.push("Local (useState) :");
    for (const entry of view.state.local) out.push(`  ${symbolLabel(index, entry.symbol)}.${entry.name} = ${entry.init || "…"}${entry.reducer ? " (reducer)" : ""}`);
    out.push("");
  }
  if (part === "all" || part === "data") {
    out.push("## Données");
    for (const hook of view.hooks) {
      const calls = hook.hooks.filter((call) => call.category !== "memo" && call.category !== "ref").map((call) => call.name);
      out.push(`${hook.name}(${hook.props.join(", ")})  ${calls.join(", ")}  — ${hook.module}:${hook.line}`);
      for (const endpoint of hook.endpoints) out.push(`    ${endpoint.method} ${endpoint.path}`);
      for (const key of hook.invalidatedKeys) out.push(`    invalide ${key.key}`);
    }
    out.push("");
  }
  if (part === "all" || part === "smells") {
    out.push("## Diagnostics");
    out.push(smellsToText(index, view.smells));
  }
  return out.join("\n");
}
