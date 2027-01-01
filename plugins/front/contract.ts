// Contrat entre le serveur du plugin et son entrée host (host.ts), et types
// du front lu. Le host lit et analyse les fichiers sur la machine ; le serveur
// et la page consomment le résultat (FrontApp), qui ne contient que des
// données sérialisables.
import { defineRpcContract } from "@get-bb/plugin-sdk";
import { z } from "zod";

/** Ce que fait un symbole, du point de vue « Thinking in React ». */
export type SymbolKind =
  | "route" // export const Route = createFileRoute(...)
  | "component" // PascalCase qui rend du JSX
  | "hook" // useXxx
  | "query" // xxxQueryOptions = queryOptions({...}) ou une fabrique qui la rend
  | "function" // fonction pure (calcul, format, construction d'entrée…)
  | "const"; // constante (tableaux, objets de config…)

/** D'où vient un hook appelé. */
export type HookCategory =
  | "state" // useState, useReducer
  | "effect" // useEffect, useLayoutEffect
  | "memo" // useMemo, useCallback
  | "ref" // useRef
  | "context" // useContext
  | "query" // useQuery, useSuspenseQuery, useQueries, useInfiniteQuery
  | "mutation" // useMutation
  | "client" // useQueryClient
  | "router" // useNavigate, useSearch, useParams, Route.useSearch…
  | "custom" // un hook du projet
  | "other"; // un hook d'une librairie

export type HookCall = {
  name: string;
  category: HookCategory;
  /** Le symbole du projet appelé (hook custom), ou null. */
  target: string | null;
  /** Les queryOptions passées (useQuery(xQueryOptions(...))), en id de symbole. */
  queries: string[];
  /** useQuery({ queryKey: [...] }) écrit sur place, sans fabrique. */
  inlineKey: string | null;
  /** La racine de cette clé écrite sur place ("step-comments"), si elle se lit. */
  inlineRoot: string | null;
  line: number;
};

export type PropValueKind = "prop" | "state" | "callback" | "literal" | "expression";

export type RenderedProp = {
  name: string;
  kind: PropValueKind;
  /** Pour kind = "prop" : la prop du parent transmise telle quelle. */
  from: string | null;
};

export type Render = {
  /** Le nom tel qu'écrit dans le JSX (Button, Dialog.Root…). */
  name: string;
  /** Le symbole du projet rendu, ou null (librairie, HTML). */
  target: string | null;
  /** Le module d'où vient le composant quand il n'est pas du projet (lucide-react…). */
  external: string | null;
  props: RenderedProp[];
  line: number;
  /** Rendu sous une condition (&&, ternaire) ou dans un .map. */
  conditional: boolean;
  repeated: boolean;
};

export type StateVar = { name: string; setter: string | null; init: string; line: number; reducer: boolean };

export type Effect = {
  line: number;
  /** null : pas de tableau de dépendances. */
  deps: string[] | null;
  /** Les setters d'un useState appelés dans l'effet. */
  setters: string[];
  /** L'effet appelle l'API ou fetch. */
  fetches: boolean;
  /** Lignes de l'effet. */
  size: number;
};

export type Endpoint = {
  method: string;
  path: string;
  line: number;
  /** Appelé à travers une autre fonction du projet (getMe, list…) : son id. */
  via: string | null;
};

export type KeyRef = {
  /** Le texte de la clé, normalisé ( ["project_steps", id] ). */
  key: string;
  /** Le premier élément quand c'est une chaîne ("project_steps"), sinon null. */
  root: string | null;
  /** La clé vient d'une queryOptions (x.queryKey) : son id de symbole. */
  query: string | null;
  line: number;
};

export type RouteInfo = {
  /** L'id de route TanStack (/_auth/demandes/$projectId). */
  id: string;
  /** L'URL vue par l'utilisateur, sans les segments sans chemin (/demandes/$projectId). */
  url: string;
  params: string[];
  /** Les clés validées par validateSearch : l'état de la page qui vit dans l'URL. */
  search: { name: string; type: string; comment: string | null }[];
  beforeLoad: boolean;
  loader: boolean;
  /** Les queryOptions préchargées par le loader / beforeLoad (ensureQueryData…). */
  preloads: string[];
  redirects: string[];
  /** Composant rendu (id de symbole) ; null si inline ou absent. */
  component: string | null;
  pendingComponent: string | null;
  errorComponent: string | null;
  /** La route n'a qu'un <Outlet /> (layout). */
  layout: boolean;
};

export type SymbolInfo = {
  /** module#Nom */
  id: string;
  name: string;
  module: string;
  kind: SymbolKind;
  exported: boolean;
  line: number;
  endLine: number;
  /** Le commentaire juste au-dessus. */
  doc: string | null;

  props: string[];
  propsType: string | null;
  renders: Render[];
  hooks: HookCall[];
  state: StateVar[];
  effects: Effect[];
  /** Fonctions du projet appelées (hors hooks) : id de symbole. */
  calls: string[];
  /** Symboles du projet lus (constantes, types de config…) : id. */
  uses: string[];
  endpoints: Endpoint[];
  /** Pour une query : la clé et ses réglages. */
  queryKey: KeyRef | null;
  staleTime: string | null;
  /** Pour une query : écrite avec queryOptions() (typée) ou en objet nu. null hors query. */
  typedQuery: boolean | null;
  invalidatedKeys: KeyRef[];
  setsData: KeyRef[];
  /** Pour un composant : rend <Outlet />. */
  outlet: boolean;
  route: RouteInfo | null;
  /** Mesures de complexité. */
  metrics: { branches: number; jsxDepth: number; jsxElements: number };
  /** Empreinte du corps normalisé : deux empreintes égales = code dupliqué. */
  fingerprint: string | null;
};

export type TypeDecl = { name: string; module: string; line: number; members: string[]; exported: boolean };

export type ModuleImport = {
  /** Module du projet (chemin relatif à src) ou paquet externe. */
  from: string;
  internal: boolean;
  names: string[];
  typeOnly: boolean;
  line: number;
};

export type ModuleInfo = {
  /** Chemin relatif à src (features/planning/PlanningPage.tsx). */
  id: string;
  lines: number;
  /** routes | features/<x> | components | lib | … : la première partie utile du chemin. */
  area: string;
  /** Le dossier de fonctionnalité (features/<x>) ou null. */
  feature: string | null;
  imports: ModuleImport[];
  exports: string[];
  symbols: string[];
};

export type FrontApp = {
  root: string;
  /** Le dossier des sources, relatif à root (src). */
  srcDir: string;
  name: string;
  /** Versions lues dans package.json (react, @tanstack/react-router…). */
  stack: Record<string, string>;
  readAt: number;
  modules: ModuleInfo[];
  symbols: SymbolInfo[];
  types: TypeDecl[];
  warnings: string[];
};

export const hostContract = defineRpcContract({
  /** Les fronts React sous ces dossiers (le dossier, un sous-dossier ou un sous-sous-dossier). */
  discover: {
    input: z.object({ seeds: z.array(z.string()).max(500) }).strict(),
    output: z.array(z.object({ root: z.string(), name: z.string() })),
    experimental_retryable: true,
  },
  /** Lit et analyse les sources d'un front. */
  read: {
    input: z.object({ root: z.string().min(1) }).strict(),
    output: z.custom<FrontApp>((value) => typeof value === "object" && value !== null),
    experimental_retryable: true,
  },
  /** Le texte d'un fichier du front (pour la vue du code). */
  source: {
    input: z.object({ root: z.string().min(1), path: z.string().min(1).max(500) }).strict(),
    output: z.object({ path: z.string(), content: z.string() }),
    experimental_retryable: true,
  },
});
