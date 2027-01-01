// bb-plugin-front — frontend : la page « Front ».
//
// À gauche, les fonctionnalités (enregistrées, puis une par dossier
// src/features/*) et les routes. Au centre, la fonctionnalité lue dans
// l'ordre de « Thinking in React » : la route, l'arbre de composants, où vit
// l'état, le flux des données, les diagnostics. À droite, le symbole choisi
// et son code.
import { useCallback, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import {
  definePluginApp,
  experimental_FileLink as FileLink,
  experimental_SourceCode as SourceCode,
  useBbNavigate,
  useRpc,
  type PluginNavPanelProps,
} from "@get-bb/plugin-sdk/app";
import type { AppPayload, AppRef, Feature, rpcContract } from "./server";
import type { FrontApp, SymbolInfo } from "./contract";
import {
  buildFeatureView,
  buildIndex,
  componentTree,
  findSmells,
  isUiModule,
  mergeFeatures,
  refreshesCache,
  RULES,
  type FeatureView,
  type Index,
  type Smell,
  type SmellRule,
  type TreeNode,
} from "./graph";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Icon } from "@/components/ui/icon";
import { Input } from "@/components/ui/input";
import { cn, formatHomePathForDisplay } from "@/lib/utils";

const PANEL_PATH = "front";

type Tab = "route" | "tree" | "state" | "data" | "smells";
const TABS: { id: Tab; label: string; step: string }[] = [
  { id: "route", label: "Route", step: "1" },
  { id: "tree", label: "Composants", step: "2" },
  { id: "state", label: "État", step: "3" },
  { id: "data", label: "Données", step: "4" },
  { id: "smells", label: "Diagnostics", step: "5" },
];

function errorText(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

// Une route dans l'URL du panneau : /demandes/$projectId → route~demandes~$projectId
const routeKey = (url: string) => `route${url.replace(/\//g, "~")}`;
const routeFromKey = (key: string) => (key.startsWith("route~") || key === "route" ? key.slice(5).replace(/~/g, "/") || "/" : null);

// ── Données ────────────────────────────────────────────────────────────────

function useApps() {
  const rpc = useRpc<typeof rpcContract>();
  const [apps, setApps] = useState<AppRef[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(
    (refresh: boolean) => {
      rpc.call("apps", { refresh }).then(
        (next) => {
          setApps(next);
          setError(null);
        },
        (cause: unknown) => setError(errorText(cause)),
      );
    },
    [rpc],
  );
  useEffect(() => load(false), [load]);
  return { apps, error, reload: () => load(true) };
}

function useAppPayload(appId: string | null) {
  const rpc = useRpc<typeof rpcContract>();
  const [payload, setPayload] = useState<AppPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const load = useCallback(
    (refresh: boolean) => {
      if (appId === null) return;
      setLoading(true);
      rpc
        .call("app", { appId, refresh })
        .then(
          (next) => {
            setPayload(next);
            setError(null);
          },
          (cause: unknown) => setError(errorText(cause)),
        )
        .finally(() => setLoading(false));
    },
    [rpc, appId],
  );
  useEffect(() => {
    setPayload(null);
    load(false);
  }, [load]);
  const setSaved = (saved: Feature[]) => setPayload((current) => (current ? { ...current, saved } : current));
  return { payload, error, loading, reload: () => load(true), setSaved };
}

const sourceCache = new Map<string, string>();

function useSource(appId: string, path: string | null) {
  const rpc = useRpc<typeof rpcContract>();
  const key = path ? `${appId}:${path}` : null;
  const [content, setContent] = useState<string | null>(key ? (sourceCache.get(key) ?? null) : null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!key || !path) return;
    const cached = sourceCache.get(key);
    if (cached !== undefined) {
      setContent(cached);
      return;
    }
    setContent(null);
    setError(null);
    let live = true;
    rpc.call("source", { appId, path }).then(
      (result) => {
        sourceCache.set(key, result.content);
        if (live) setContent(result.content);
      },
      (cause: unknown) => live && setError(errorText(cause)),
    );
    return () => {
      live = false;
    };
  }, [rpc, appId, path, key]);
  return { content, error };
}

// ── Petits éléments ────────────────────────────────────────────────────────

const TAG_STYLES: Record<string, string> = {
  URL: "bg-violet-500/10 text-violet-700 dark:text-violet-300",
  Q: "bg-sky-500/10 text-sky-700 dark:text-sky-300",
  M: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  H: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  S: "bg-rose-500/10 text-rose-700 dark:text-rose-300",
  E: "bg-orange-500/15 text-orange-700 dark:text-orange-300",
};

const TAG_LABELS: Record<string, string> = {
  URL: "lit ou écrit l'URL (useSearch, useParams, useNavigate)",
  Q: "lit une query (useQuery)",
  M: "écrit via une mutation (useMutation)",
  H: "appelle un hook maison",
  S: "a de l'état local (useState)",
  E: "a un effet (useEffect)",
};

function symbolBadges(symbol: SymbolInfo): { tag: string; count: number }[] {
  const count = (predicate: (category: string) => boolean) => symbol.hooks.filter((hook) => predicate(hook.category)).length;
  return [
    { tag: "URL", count: count((category) => category === "router") },
    { tag: "Q", count: count((category) => category === "query") },
    { tag: "M", count: count((category) => category === "mutation") },
    { tag: "H", count: count((category) => category === "custom") },
    { tag: "S", count: symbol.state.length },
    { tag: "E", count: symbol.effects.length },
  ].filter((badge) => badge.count > 0);
}

function Badges({ symbol }: { symbol: SymbolInfo }) {
  return (
    <span className="inline-flex shrink-0 gap-0.5">
      {symbolBadges(symbol).map(({ tag, count }) => (
        <span key={tag} title={TAG_LABELS[tag]} className={cn("rounded px-1 font-mono text-[10px] leading-4", TAG_STYLES[tag])}>
          {tag}
          {count > 1 ? <span className="opacity-60">{count}</span> : null}
        </span>
      ))}
    </span>
  );
}

const KIND_LABELS: Record<SymbolInfo["kind"], string> = {
  route: "route",
  component: "composant",
  hook: "hook",
  query: "query",
  function: "fonction",
  const: "constante",
};

function KindChip({ kind }: { kind: SymbolInfo["kind"] }) {
  return <span className="rounded border border-border px-1 text-[10px] uppercase tracking-wide text-muted-foreground">{KIND_LABELS[kind]}</span>;
}

function SymbolChip({ index, id, onSelect, className }: { index: Index; id: string; onSelect: (id: string) => void; className?: string }) {
  const symbol = index.byId.get(id);
  if (!symbol) return <span className="font-mono text-xs text-muted-foreground">{id}</span>;
  return (
    <button
      type="button"
      onClick={() => onSelect(id)}
      title={`${symbol.module}:${symbol.line}`}
      className={cn(
        "inline-flex items-center gap-1 rounded border border-border bg-background px-1.5 py-0.5 text-xs hover:border-foreground/40 hover:bg-state-hover",
        symbol.kind === "hook" && "text-emerald-700 dark:text-emerald-300",
        symbol.kind === "query" && "text-sky-700 dark:text-sky-300",
        className,
      )}
    >
      {symbol.route ? symbol.route.url : symbol.name}
    </button>
  );
}

function Chips({ index, ids, onSelect, empty = "—" }: { index: Index; ids: string[]; onSelect: (id: string) => void; empty?: string }) {
  if (ids.length === 0) return <span className="text-xs text-muted-foreground">{empty}</span>;
  return (
    <span className="inline-flex flex-wrap gap-1">
      {[...new Set(ids)].map((id) => (
        <SymbolChip key={id} index={index} id={id} onSelect={onSelect} />
      ))}
    </span>
  );
}

function Explain({ children }: { children: ReactNode }) {
  return (
    <div className="flex gap-2 rounded-md border border-sky-500/20 bg-sky-500/[0.04] px-3 py-2 text-[13px] leading-relaxed text-foreground/80">
      <Icon name="Lightbulb" className="mt-0.5 size-4 shrink-0 text-sky-600 dark:text-sky-400" />
      <div className="min-w-0 space-y-1">{children}</div>
    </div>
  );
}

function Card({ title, right, children, className }: { title: ReactNode; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-lg border border-border bg-background", className)}>
      <header className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
        <h3 className="text-sm font-semibold">{title}</h3>
        {right}
      </header>
      <div className="p-3">{children}</div>
    </section>
  );
}

function Mono({ children, className }: { children: ReactNode; className?: string }) {
  return <code className={cn("rounded bg-muted px-1 py-0.5 font-mono text-[12px]", className)}>{children}</code>;
}

function Centered({ children }: { children: ReactNode }) {
  return <div className="flex h-full min-h-0 flex-1 items-center justify-center p-6 text-sm text-muted-foreground">{children}</div>;
}

const folderOf = (moduleId: string) => (moduleId.startsWith("features/") ? (moduleId.split("/")[1] ?? null) : null);

// ── Onglet 1 : Route ──────────────────────────────────────────────────────

function RouteTab({ index, view, onSelect }: { index: Index; view: FeatureView; onSelect: (id: string) => void }) {
  if (view.routes.length === 0) {
    const parents = view.roots.flatMap((root) => [...(index.renderedBy.get(root) ?? [])]);
    return (
      <div className="space-y-3">
        <Explain>
          <p>Cette fonctionnalité n'a pas de route à elle : ses composants sont affichés à l'intérieur d'autres écrans.</p>
        </Explain>
        <Card title="Rendue par">
          <Chips index={index} ids={parents} onSelect={onSelect} empty="personne (code mort ?)" />
        </Card>
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <Explain>
        <p>
          <strong>TanStack Router, routage par fichiers.</strong> Chaque fichier de <Mono>src/routes</Mono> déclare une route avec{" "}
          <Mono>createFileRoute(…)</Mono> ; le chemin du fichier donne l'URL. Un segment qui commence par <Mono>_</Mono> (ex. <Mono>_auth</Mono>) est un
          layout sans segment d'URL : il enveloppe ses enfants (garde de connexion, barre de navigation) et les affiche dans son <Mono>{"<Outlet />"}</Mono>.
        </p>
        <p>
          <Mono>validateSearch</Mono> déclare l'état de la page qui vit dans l'URL (filtres, onglet, période) ; <Mono>beforeLoad</Mono> s'exécute avant
          l'affichage (garde, redirection) ; <Mono>loader</Mono> précharge les données.
        </p>
      </Explain>
      {view.routes.map(({ route, chain }) => {
        const info = route.route!;
        return (
          <Card
            key={route.id}
            title={<span className="font-mono">{info.url}</span>}
            right={<span className="font-mono text-xs text-muted-foreground">{route.module}</span>}
          >
            <div className="space-y-4">
              <div>
                <div className="mb-1.5 text-xs font-medium text-muted-foreground">Imbrication des layouts — l'URL traverse chaque niveau, de gauche à droite</div>
                <div className="flex flex-wrap items-stretch gap-1.5">
                  {chain.map((item, position) => (
                    <div key={item.route.id} className="flex items-center gap-1.5">
                      {position > 0 ? <Icon name="ChevronRight" className="size-4 text-muted-foreground" /> : null}
                      <button
                        type="button"
                        onClick={() => onSelect(item.route.id)}
                        className={cn(
                          "rounded-md border px-2 py-1 text-left hover:bg-state-hover",
                          item.route === route ? "border-foreground/40 bg-muted" : "border-dashed border-border",
                        )}
                      >
                        <div className="font-mono text-xs">{item.route.route!.id === "__root__" ? "__root" : item.route.route!.id}</div>
                        <div className="text-[11px] text-muted-foreground">
                          {item.component ? item.component.name : item.route.renders.length ? "composant sur place" : "—"}
                          {item.route.route!.beforeLoad ? " · beforeLoad" : ""}
                          {item.route.route!.layout ? " · Outlet" : ""}
                        </div>
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="grid gap-3 md:grid-cols-2">
                <div className="space-y-2">
                  <div className="text-xs font-medium text-muted-foreground">Avant d'afficher</div>
                  {!info.beforeLoad && !info.loader ? <div className="text-xs text-muted-foreground">Ni beforeLoad ni loader : la page charge ses données elle-même.</div> : null}
                  {info.beforeLoad ? (
                    <div className="text-sm">
                      <Mono>beforeLoad</Mono>
                      {info.redirects.length ? (
                        <>
                          {" "}
                          → peut rediriger vers <Mono>{info.redirects.join(", ")}</Mono>
                        </>
                      ) : null}
                    </div>
                  ) : null}
                  {info.loader ? (
                    <div className="text-sm">
                      <Mono>loader</Mono>
                    </div>
                  ) : null}
                  {info.preloads.length ? (
                    <div className="text-sm">
                      précharge <Chips index={index} ids={info.preloads} onSelect={onSelect} />
                    </div>
                  ) : null}
                  <div className="pt-1 text-xs font-medium text-muted-foreground">Affiche</div>
                  <div>
                    {info.component ? (
                      <SymbolChip index={index} id={info.component} onSelect={onSelect} />
                    ) : (
                      <span className="text-sm">
                        composant écrit dans la route : <Chips index={index} ids={route.renders.map((render) => render.target).filter((id): id is string => Boolean(id))} onSelect={onSelect} />
                      </span>
                    )}
                  </div>
                </div>
                <div className="space-y-2">
                  <div className="text-xs font-medium text-muted-foreground">L'état dans l'URL</div>
                  {info.params.length === 0 && info.search.length === 0 ? <div className="text-xs text-muted-foreground">Aucun paramètre.</div> : null}
                  <table className="w-full text-sm">
                    <tbody>
                      {info.params.map((param) => (
                        <tr key={param} className="border-b border-border/60 last:border-0">
                          <td className="py-1 pr-2 font-mono text-[12px] text-violet-700 dark:text-violet-300">${param}</td>
                          <td className="py-1 text-xs text-muted-foreground">paramètre de chemin · Route.useParams()</td>
                        </tr>
                      ))}
                      {info.search.map((entry) => (
                        <tr key={entry.name} className="border-b border-border/60 last:border-0">
                          <td className="py-1 pr-2 font-mono text-[12px] text-violet-700 dark:text-violet-300">?{entry.name}</td>
                          <td className="py-1 text-xs">
                            <span className="font-mono">{entry.type}</span>
                            {entry.comment ? <span className="text-muted-foreground"> — {entry.comment}</span> : null}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </Card>
        );
      })}
    </div>
  );
}

// ── Onglet 2 : Composants ─────────────────────────────────────────────────

type TreeSettings = { libraries: boolean; ui: boolean; expandOthers: boolean };

function TreeTab({
  index,
  view,
  selected,
  onSelect,
}: {
  index: Index;
  view: FeatureView;
  selected: string | null;
  onSelect: (id: string) => void;
}) {
  const [settings, setSettings] = useState<TreeSettings>({ libraries: false, ui: false, expandOthers: false });
  const [toggled, setToggled] = useState<Set<string>>(new Set());
  const own = useMemo(() => new Set(view.feature.folders.length ? view.feature.folders : view.roots.map((root) => folderOf(root)).filter((folder): folder is string => Boolean(folder))), [view]);
  const trees = useMemo(
    () => view.roots.map((root) => componentTree(index, root, { libraries: settings.libraries, ui: settings.ui })).filter((tree): tree is TreeNode => tree !== null),
    [index, view, settings.libraries, settings.ui],
  );
  useEffect(() => setToggled(new Set()), [view]);

  const isOther = (node: TreeNode) => {
    if (!node.id) return false;
    const folder = folderOf(index.byId.get(node.id)?.module ?? "");
    return folder !== null && own.size > 0 && !own.has(folder);
  };
  const isOpen = (node: TreeNode, depth: number) => {
    const fallback = depth === 0 || settings.expandOthers || !isOther(node);
    return toggled.has(node.key) ? !fallback : fallback;
  };
  const toggle = (key: string) =>
    setToggled((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const renderNode = (node: TreeNode, depth: number): ReactNode => {
    const symbol = node.id ? index.byId.get(node.id) : null;
    const open = isOpen(node, depth);
    const hasChildren = node.children.length > 0;
    const drilled = node.render?.props.filter((prop) => prop.kind === "prop" && !prop.name.startsWith("...")) ?? [];
    const callbacks = node.render?.props.filter((prop) => prop.kind === "callback") ?? [];
    const folder = symbol ? folderOf(symbol.module) : null;
    return (
      <li key={node.key}>
        <div
          className={cn(
            "group flex min-w-0 items-center gap-1.5 rounded px-1 py-0.5",
            node.id && "cursor-pointer hover:bg-state-hover",
            node.id && node.id === selected && "bg-state-active",
          )}
          onClick={() => node.id && onSelect(node.id)}
        >
          <button
            type="button"
            className={cn("flex size-4 shrink-0 items-center justify-center text-muted-foreground", !hasChildren && "invisible")}
            onClick={(event) => {
              event.stopPropagation();
              toggle(node.key);
            }}
          >
            <Icon name={open ? "ChevronDown" : "ChevronRight"} className="size-3.5" />
          </button>
          <span
            className={cn(
              "truncate text-[13px]",
              node.external ? "font-mono text-muted-foreground" : "font-medium",
              node.seen && "font-normal text-muted-foreground",
              symbol && isUiModule(symbol.module) && "font-normal",
            )}
          >
            {node.external ? `<${node.name}>` : symbol?.route ? "Route (composant écrit dans la route)" : node.name}
          </span>
          {node.count > 1 ? <span className="text-[11px] text-muted-foreground">×{node.count}</span> : null}
          {node.render?.repeated ? <span className="rounded bg-muted px-1 text-[10px] text-muted-foreground" title="rendu dans un .map()">liste</span> : null}
          {node.render?.conditional ? <span className="rounded bg-muted px-1 text-[10px] text-muted-foreground" title="rendu sous une condition (&&, ?:)">si</span> : null}
          {symbol && !node.seen ? <Badges symbol={symbol} /> : null}
          {folder && !own.has(folder) ? <span className="rounded border border-dashed border-border px-1 text-[10px] text-muted-foreground">{folder}</span> : null}
          {node.seen ? <span className="text-[11px] italic text-muted-foreground">voir plus haut</span> : null}
          {!open && hasChildren ? <span className="text-[11px] text-muted-foreground">+{countNodes(node) - 1}</span> : null}
          <span className="ml-auto flex min-w-0 shrink items-center gap-1 pl-2">
            {drilled.length ? (
              <span className="truncate text-[11px] text-amber-700 dark:text-amber-300" title="props reçues du parent et transmises telles quelles">
                ⇣ {drilled.map((prop) => (prop.from && prop.from !== prop.name ? `${prop.from}→${prop.name}` : prop.name)).join(", ")}
              </span>
            ) : null}
            {callbacks.length ? (
              <span className="truncate text-[11px] text-emerald-700 dark:text-emerald-300" title="callbacks passés à l'enfant : le flux remonte par là">
                ⇡ {callbacks.map((prop) => prop.name).join(", ")}
              </span>
            ) : null}
          </span>
        </div>
        {open && hasChildren ? <ul className="ml-[9px] border-l border-border/70 pl-2">{node.children.map((child) => renderNode(child, depth + 1))}</ul> : null}
      </li>
    );
  };

  return (
    <div className="space-y-3">
      <Explain>
        <p>
          <strong>Étape 1 de Thinking in React : découper l'UI en une hiérarchie de composants.</strong> Chaque ligne est un composant ; ses enfants
          sont ce qu'il rend. Les badges disent d'où il tient ses données :{" "}
          {Object.keys(TAG_LABELS).map((tag) => (
            <span key={tag} className="mr-1 inline-block">
              <span className={cn("rounded px-1 font-mono text-[10px]", TAG_STYLES[tag])}>{tag}</span> {TAG_LABELS[tag]}
            </span>
          ))}
        </p>
        <p>
          <span className="text-amber-700 dark:text-amber-300">⇣ props</span> : reçues du parent et passées telles quelles (la donnée descend) ·{" "}
          <span className="text-emerald-700 dark:text-emerald-300">⇡ callbacks</span> : fonctions passées à l'enfant (étape 5, le flux inverse : l'enfant
          prévient le parent). Les composants d'autres fonctionnalités sont repliés.
        </p>
      </Explain>
      <div className="flex flex-wrap items-center gap-4 text-xs">
        <label className="flex items-center gap-1.5">
          <Checkbox checked={settings.expandOthers} onCheckedChange={(value) => setSettings((current) => ({ ...current, expandOthers: value === true }))} />
          Déplier les autres fonctionnalités
        </label>
        <label className="flex items-center gap-1.5">
          <Checkbox checked={settings.ui} onCheckedChange={(value) => setSettings((current) => ({ ...current, ui: value === true }))} />
          Composants UI (components/ui)
        </label>
        <label className="flex items-center gap-1.5">
          <Checkbox checked={settings.libraries} onCheckedChange={(value) => setSettings((current) => ({ ...current, libraries: value === true }))} />
          Composants de librairies (Link, Dialog…)
        </label>
      </div>
      {trees.map((tree, position) => {
        const route = view.routes.find((entry) => entry.route.route!.component === view.roots[position] || entry.route.id === view.roots[position]);
        return (
          <Card key={tree.key} title={route ? <span className="font-mono">{route.route.route!.url}</span> : tree.name} right={<span className="text-xs text-muted-foreground">{countNodes(tree)} nœuds</span>}>
            <ul className="overflow-x-auto">{renderNode(tree, 0)}</ul>
          </Card>
        );
      })}
    </div>
  );
}

function countNodes(node: TreeNode): number {
  return 1 + node.children.reduce((sum, child) => sum + countNodes(child), 0);
}

// ── Onglet 3 : État ───────────────────────────────────────────────────────

function StateTab({ index, view, onSelect }: { index: Index; view: FeatureView; onSelect: (id: string) => void }) {
  const { state } = view;
  const localByOwner = new Map<string, typeof state.local>();
  for (const entry of state.local) localByOwner.set(entry.symbol, [...(localByOwner.get(entry.symbol) ?? []), entry]);
  return (
    <div className="space-y-3">
      <Explain>
        <p>
          <strong>Étapes 3 et 4 : l'état minimal, et où il vit.</strong> Dans une app TanStack, l'état a trois maisons. Bien les distinguer, c'est
          comprendre d'où vient chaque valeur affichée et qui peut la changer.
        </p>
      </Explain>
      <div className="grid gap-3 xl:grid-cols-3">
        <Card title={<span className="text-violet-700 dark:text-violet-300">URL · {state.url.length}</span>}>
          <p className="mb-2 text-xs text-muted-foreground">
            Ce qui doit survivre au rechargement et se partager par lien : filtres, onglet, période, élément ouvert. Validé par le schéma zod de la route,
            lu par <Mono>Route.useSearch()</Mono> / <Mono>useParams()</Mono>, écrit par <Mono>navigate({"{ search }"})</Mono>.
          </p>
          <ul className="space-y-1">
            {state.url.map((entry) => (
              <li key={`${entry.route}${entry.name}`} className="text-sm">
                <span className="font-mono text-[12px] text-violet-700 dark:text-violet-300">
                  {entry.param ? "$" : "?"}
                  {entry.name}
                </span>{" "}
                <span className="font-mono text-[11px] text-muted-foreground">{entry.type}</span>
                {entry.comment ? <span className="text-xs text-muted-foreground"> — {entry.comment}</span> : null}
              </li>
            ))}
            {state.url.length === 0 ? <li className="text-xs text-muted-foreground">Rien dans l'URL.</li> : null}
          </ul>
          {state.urlReaders.length ? (
            <div className="mt-3 space-y-1 border-t border-border pt-2">
              <div className="text-xs font-medium text-muted-foreground">Lue ou écrite par</div>
              {state.urlReaders.map((entry) => (
                <div key={entry.symbol} className="flex flex-wrap items-center gap-1 text-xs">
                  <SymbolChip index={index} id={entry.symbol} onSelect={onSelect} />
                  <span className="font-mono text-[11px] text-muted-foreground">{entry.hooks.join(", ")}</span>
                </div>
              ))}
            </div>
          ) : null}
        </Card>

        <Card title={<span className="text-sky-700 dark:text-sky-300">Serveur · {state.server.length} queries</span>}>
          <p className="mb-2 text-xs text-muted-foreground">
            Ce n'est pas de l'état React : c'est un <strong>cache</strong> de TanStack Query. La <Mono>queryKey</Mono> identifie la donnée ; deux
            composants qui lisent la même clé partagent la même copie (une seule requête). Une mutation l'invalide pour la recharger.
          </p>
          <ul className="space-y-2">
            {state.server.map((entry) => (
              <li key={entry.query} className="rounded border border-border/70 p-2">
                <div className="flex flex-wrap items-center gap-1">
                  <SymbolChip index={index} id={entry.query} onSelect={onSelect} />
                  {entry.staleTime ? <span className="text-[11px] text-muted-foreground">frais {entry.staleTime}</span> : null}
                </div>
                <div className="mt-1 break-all font-mono text-[11px]">{entry.key}</div>
                <div className="font-mono text-[11px] text-muted-foreground">{entry.endpoints.join(" · ") || "endpoint non trouvé"}</div>
                <div className="mt-1 text-[11px] text-muted-foreground">
                  lue par <Chips index={index} ids={entry.users} onSelect={onSelect} />
                </div>
                {entry.invalidatedBy.length ? (
                  <div className="mt-1 text-[11px] text-muted-foreground">
                    invalidée par <Chips index={index} ids={entry.invalidatedBy} onSelect={onSelect} />
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </Card>

        <Card title={<span className="text-rose-700 dark:text-rose-300">Local · {state.local.length} useState</span>}>
          <p className="mb-2 text-xs text-muted-foreground">
            L'état propre à l'interface : ouvert / fermé, sélection, brouillon de formulaire. Il vit dans le composant le plus haut qui en a besoin —
            ses enfants le reçoivent en props, et le modifient par callback.
          </p>
          <ul className="space-y-2">
            {[...localByOwner].map(([owner, entries]) => (
              <li key={owner}>
                <SymbolChip index={index} id={owner} onSelect={onSelect} />
                <ul className="mt-1 space-y-0.5 pl-2">
                  {entries.map((entry) => (
                    <li key={`${entry.name}${entry.line}`} className="font-mono text-[11px]">
                      <span className="text-rose-700 dark:text-rose-300">{entry.name}</span>
                      <span className="text-muted-foreground"> = {entry.init || "…"}</span>
                      {entry.reducer ? <span className="text-muted-foreground"> (reducer)</span> : null}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
            {state.local.length === 0 ? <li className="text-xs text-muted-foreground">Aucun useState.</li> : null}
          </ul>
        </Card>
      </div>
    </div>
  );
}

// ── Onglet 4 : Données ────────────────────────────────────────────────────

function DataTab({ index, view, onSelect }: { index: Index; view: FeatureView; onSelect: (id: string) => void }) {
  const scope = view.scope;
  const queriesByRoot = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const symbol of index.app.symbols) {
      const root = symbol.queryKey?.root;
      if (root) map.set(root, [...(map.get(root) ?? []), symbol.id]);
    }
    return map;
  }, [index]);

  const readRows = view.queries.map((query) => {
    const users = [...(index.queryUsers.get(query.id) ?? [])].filter((id) => scope.has(id));
    const hooks = users.filter((id) => index.byId.get(id)?.kind === "hook");
    const direct = users.filter((id) => index.byId.get(id)?.kind !== "hook");
    const throughHooks = hooks.flatMap((hook) => [...(index.hookUsers.get(hook) ?? [])].filter((id) => scope.has(id)));
    return { query, hooks, components: [...new Set([...direct, ...throughHooks])] };
  });

  const writers = [...view.mutations, ...view.components.filter((component) => component.hooks.some((hook) => hook.category === "mutation") && !view.mutations.includes(component))];
  const writeRows = [...new Set(writers)].map((symbol) => {
    const invalidatedKeys = [
      ...symbol.invalidatedKeys,
      ...symbol.setsData,
      ...symbol.hooks.flatMap((hook) => (hook.target ? [...(index.byId.get(hook.target)?.invalidatedKeys ?? [])] : [])),
    ];
    const refreshed = [...new Set(invalidatedKeys.flatMap((key) => (key.query ? [key.query] : key.root ? (queriesByRoot.get(key.root) ?? []) : [])))];
    const callers = [...(index.hookUsers.get(symbol.id) ?? [])].filter((id) => scope.has(id));
    return { symbol, invalidatedKeys, refreshed, callers, ok: refreshesCache(index, symbol) };
  });

  const arrow = <Icon name="ArrowRight" className="mx-auto size-3.5 text-muted-foreground" />;
  return (
    <div className="space-y-4">
      <Explain>
        <p>
          <strong>La couche données de TanStack Query.</strong> Une <Mono>queryOptions</Mono> (dans <Mono>hooks.ts</Mono>) réunit la clé du cache et
          la fonction qui appelle l'API. Les composants la lisent avec <Mono>useQuery(xxxQueryOptions(id))</Mono>, souvent à travers un hook maison qui
          combine plusieurs queries. Pour écrire : un hook <Mono>useMutation</Mono> appelle l'API puis invalide les clés touchées — les composants qui
          les lisent se rechargent tout seuls. C'est la boucle complète : <em>lire → afficher → agir → invalider → relire</em>.
        </p>
      </Explain>

      <Card title={`Lire · ${readRows.length} queries`}>
        <div className="grid grid-cols-[minmax(0,1fr)_16px_minmax(0,1.2fr)_16px_minmax(0,0.8fr)_16px_minmax(0,1fr)] items-start gap-x-2 gap-y-3 text-xs">
          <div className="font-medium text-muted-foreground">API</div>
          <div />
          <div className="font-medium text-muted-foreground">queryOptions · clé du cache</div>
          <div />
          <div className="font-medium text-muted-foreground">hook maison</div>
          <div />
          <div className="font-medium text-muted-foreground">composants</div>
          {readRows.map(({ query, hooks, components }) => (
            <div key={query.id} className="contents">
              <div className="space-y-0.5 font-mono text-[11px]">
                {query.endpoints.length ? (
                  query.endpoints.map((endpoint) => (
                    <div key={`${endpoint.method}${endpoint.path}`} className="break-all">
                      <span className="text-muted-foreground">{endpoint.method}</span> {endpoint.path}
                    </div>
                  ))
                ) : (
                  <span className="text-muted-foreground">?</span>
                )}
              </div>
              {arrow}
              <div className="min-w-0">
                <SymbolChip index={index} id={query.id} onSelect={onSelect} />
                <div className="mt-0.5 break-all font-mono text-[11px] text-muted-foreground">{query.queryKey?.key}</div>
              </div>
              {arrow}
              <div>{hooks.length ? <Chips index={index} ids={hooks} onSelect={onSelect} /> : <span className="text-muted-foreground">direct</span>}</div>
              {arrow}
              <div>
                <Chips index={index} ids={components} onSelect={onSelect} />
              </div>
            </div>
          ))}
        </div>
      </Card>

      <Card title={`Écrire · ${writeRows.length} mutations`}>
        {writeRows.length === 0 ? (
          <p className="text-xs text-muted-foreground">Rien n'écrit dans cette fonctionnalité.</p>
        ) : (
          <div className="grid grid-cols-[minmax(0,1fr)_16px_minmax(0,1fr)_16px_minmax(0,1fr)_16px_minmax(0,1.3fr)] items-start gap-x-2 gap-y-3 text-xs">
            <div className="font-medium text-muted-foreground">appelée par</div>
            <div />
            <div className="font-medium text-muted-foreground">mutation</div>
            <div />
            <div className="font-medium text-muted-foreground">API</div>
            <div />
            <div className="font-medium text-muted-foreground">invalide → recharge</div>
            {writeRows.map(({ symbol, invalidatedKeys, refreshed, callers, ok }) => (
              <div key={symbol.id} className="contents">
                <div>{callers.length ? <Chips index={index} ids={callers} onSelect={onSelect} /> : <span className="text-muted-foreground">{symbol.kind === "component" ? "lui-même" : "—"}</span>}</div>
                {arrow}
                <div>
                  <SymbolChip index={index} id={symbol.id} onSelect={onSelect} />
                </div>
                {arrow}
                <div className="space-y-0.5 font-mono text-[11px]">
                  {symbol.endpoints
                    .filter((endpoint) => endpoint.method !== "GET")
                    .map((endpoint) => (
                      <div key={`${endpoint.method}${endpoint.path}`} className="break-all">
                        <span className="text-muted-foreground">{endpoint.method}</span> {endpoint.path}
                      </div>
                    ))}
                </div>
                {arrow}
                <div className="space-y-1">
                  {invalidatedKeys.map((key) => (
                    <div key={`${key.key}${key.line}`} className="break-all font-mono text-[11px]">
                      {key.key}
                    </div>
                  ))}
                  {refreshed.length ? <Chips index={index} ids={refreshed} onSelect={onSelect} /> : null}
                  {!ok ? <div className="text-[11px] text-amber-700 dark:text-amber-300">aucun rafraîchissement trouvé</div> : null}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card title={`Hooks maison · ${view.hooks.length}`}>
        <p className="mb-2 text-xs text-muted-foreground">
          Un hook maison regroupe de la logique réutilisable : plusieurs queries combinées, un état dérivé, une mutation avec ses invalidations. Ses
          appelants ne voient que ce qu'il renvoie.
        </p>
        <ul className="space-y-1.5">
          {view.hooks.map((hook) => (
            <li key={hook.id} className="flex flex-wrap items-center gap-1.5 text-xs">
              <SymbolChip index={index} id={hook.id} onSelect={onSelect} />
              <Badges symbol={hook} />
              <span className="font-mono text-[11px] text-muted-foreground">
                {hook.hooks
                  .filter((call) => call.category !== "memo" && call.category !== "ref")
                  .map((call) => call.name)
                  .join(", ")}
              </span>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

// ── Onglet 5 : Diagnostics ────────────────────────────────────────────────

function SmellsTab({ index, smells, onSelect, appRoot }: { index: Index; smells: Smell[]; onSelect: (id: string) => void; appRoot: { hostId: string; root: string } }) {
  const groups = new Map<SmellRule, Smell[]>();
  for (const smell of smells) groups.set(smell.rule, [...(groups.get(smell.rule) ?? []), smell]);
  const ordered = [...groups].sort((a, b) => {
    const warn = (list: Smell[]) => list.filter((smell) => smell.severity === "warn").length;
    return warn(b[1]) - warn(a[1]) || b[1].length - a[1].length;
  });
  if (smells.length === 0) return <Centered>Aucun diagnostic. Rien ne saute aux yeux ici.</Centered>;
  return (
    <div className="space-y-3">
      <Explain>
        <p>
          Des signaux, pas des verdicts : chacun dit <em>pourquoi</em> c'est souvent un problème et <em>comment</em> on le simplifie d'habitude. ▲ =
          à regarder en premier.
        </p>
      </Explain>
      {ordered.map(([rule, list]) => (
        <details key={rule} className="group rounded-lg border border-border bg-background" open={ordered.length <= 4}>
          <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2">
            <Icon name="ChevronRight" className="size-4 text-muted-foreground transition-transform group-open:rotate-90" />
            <span className="text-sm font-semibold">{RULES[rule].label}</span>
            <span className="rounded bg-muted px-1.5 text-xs">{list.length}</span>
            {list.some((smell) => smell.severity === "warn") ? <span className="text-xs text-amber-600">▲</span> : null}
          </summary>
          <div className="space-y-2 border-t border-border px-3 py-2">
            <div className="grid gap-2 text-xs md:grid-cols-2">
              <p>
                <span className="font-medium">Pourquoi : </span>
                <span className="text-muted-foreground">{RULES[rule].why}</span>
              </p>
              <p>
                <span className="font-medium">Simplifier : </span>
                <span className="text-muted-foreground">{RULES[rule].fix}</span>
              </p>
            </div>
            <ul className="divide-y divide-border/60">
              {list.map((smell, position) => (
                <li key={`${smell.module}${smell.line}${position}`} className="space-y-1 py-1.5">
                  <div className="flex items-start gap-2 text-[13px]">
                    <span className={cn("mt-0.5 text-xs", smell.severity === "warn" ? "text-amber-600" : "text-muted-foreground")}>{smell.severity === "warn" ? "▲" : "·"}</span>
                    <span className="min-w-0 flex-1 break-words">{smell.detail}</span>
                    <FileLink
                      target={{ kind: "host", hostId: appRoot.hostId, path: `${appRoot.root}/${index.app.srcDir}/${smell.module}` }}
                      location={{ kind: "line", line: smell.line, column: null }}
                      className="shrink-0 font-mono text-[11px] text-muted-foreground underline-offset-2 hover:underline"
                    >
                      {smell.module}:{smell.line}
                    </FileLink>
                  </div>
                  <div className="pl-5">
                    <Chips index={index} ids={smell.symbols.slice(0, 10)} onSelect={onSelect} />
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </details>
      ))}
    </div>
  );
}

// ── Détail d'un symbole ───────────────────────────────────────────────────

function DetailPanel({
  index,
  symbolId,
  appRef,
  smells,
  onSelect,
  onClose,
}: {
  index: Index;
  symbolId: string;
  appRef: AppRef;
  smells: Smell[];
  onSelect: (id: string) => void;
  onClose: () => void;
}) {
  const symbol = index.byId.get(symbolId);
  const path = symbol ? `${index.app.srcDir}/${symbol.module}` : null;
  const { content, error } = useSource(appRef.id, path);
  if (!symbol) return null;
  const parents = [...(index.renderedBy.get(symbol.id) ?? [])];
  const users = [...new Set([...(index.hookUsers.get(symbol.id) ?? []), ...(index.queryUsers.get(symbol.id) ?? [])])];
  const children = [...new Set(symbol.renders.map((render) => render.target).filter((id): id is string => Boolean(id)))];
  const own = smells.filter((smell) => smell.symbols.includes(symbol.id));
  const hookGroups = new Map<string, typeof symbol.hooks>();
  for (const hook of symbol.hooks) hookGroups.set(hook.category, [...(hookGroups.get(hook.category) ?? []), hook]);
  const absolute = `${index.app.root}/${index.app.srcDir}/${symbol.module}`;

  return (
    <aside className="flex h-full w-[460px] shrink-0 flex-col border-l border-border bg-background">
      <header className="flex items-start gap-2 border-b border-border px-3 py-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="truncate text-sm font-semibold">{symbol.route ? symbol.route.url : symbol.name}</span>
            <KindChip kind={symbol.kind} />
            <Badges symbol={symbol} />
          </div>
          <FileLink
            target={{ kind: "host", hostId: appRef.hostId, path: absolute }}
            location={{ kind: "line", line: symbol.line, column: null }}
            className="block truncate font-mono text-[11px] text-muted-foreground underline-offset-2 hover:underline"
          >
            {symbol.module}:{symbol.line}–{symbol.endLine} ({symbol.endLine - symbol.line + 1} lignes)
          </FileLink>
        </div>
        <button type="button" className="text-muted-foreground hover:text-foreground" onClick={onClose} title="Fermer">
          <Icon name="X" className="size-4" />
        </button>
      </header>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3 text-sm">
        {symbol.doc ? <p className="whitespace-pre-line rounded bg-muted/60 px-2 py-1.5 text-[12px] text-foreground/80">{symbol.doc}</p> : null}
        {own.length ? (
          <div className="space-y-1">
            {own.map((smell, position) => (
              <div key={position} className={cn("rounded border px-2 py-1 text-[12px]", smell.severity === "warn" ? "border-amber-500/40 bg-amber-500/5" : "border-border")}>
                <span className="font-medium">{smell.title}</span> — {smell.detail}
              </div>
            ))}
          </div>
        ) : null}
        <DetailRow label="Props">
          {symbol.props.length ? (
            <span className="font-mono text-[12px]">{symbol.props.join(", ")}</span>
          ) : (
            <span className="text-xs text-muted-foreground">aucune</span>
          )}
        </DetailRow>
        {parents.length ? (
          <DetailRow label="Rendu par">
            <Chips index={index} ids={parents} onSelect={onSelect} />
          </DetailRow>
        ) : null}
        {users.length ? (
          <DetailRow label="Utilisé par">
            <Chips index={index} ids={users} onSelect={onSelect} />
          </DetailRow>
        ) : null}
        {children.length ? (
          <DetailRow label="Rend">
            <Chips index={index} ids={children} onSelect={onSelect} />
          </DetailRow>
        ) : null}
        {[...hookGroups].map(([category, hooks]) => (
          <DetailRow key={category} label={`Hooks ${category}`}>
            <div className="space-y-0.5">
              {hooks.map((hook, position) => (
                <div key={position} className="flex flex-wrap items-center gap-1 font-mono text-[12px]">
                  {hook.target ? <SymbolChip index={index} id={hook.target} onSelect={onSelect} /> : <span>{hook.name}</span>}
                  {hook.queries.map((query) => (
                    <SymbolChip key={query} index={index} id={query} onSelect={onSelect} />
                  ))}
                  {hook.inlineKey ? <span className="text-muted-foreground">clé {hook.inlineKey}</span> : null}
                  <span className="text-[10px] text-muted-foreground">l.{hook.line}</span>
                </div>
              ))}
            </div>
          </DetailRow>
        ))}
        {symbol.state.length ? (
          <DetailRow label="État local">
            <div className="space-y-0.5 font-mono text-[12px]">
              {symbol.state.map((state) => (
                <div key={state.line}>
                  <span className="text-rose-700 dark:text-rose-300">{state.name}</span>
                  <span className="text-muted-foreground"> = {state.init}</span>
                </div>
              ))}
            </div>
          </DetailRow>
        ) : null}
        {symbol.effects.length ? (
          <DetailRow label="Effets">
            <div className="space-y-0.5 font-mono text-[12px]">
              {symbol.effects.map((effect) => (
                <div key={effect.line}>
                  l.{effect.line} [{effect.deps?.join(", ") ?? "à chaque rendu"}]{effect.setters.length ? ` → ${effect.setters.join(", ")}` : ""}
                  {effect.fetches ? " · appelle l'API" : ""}
                </div>
              ))}
            </div>
          </DetailRow>
        ) : null}
        {symbol.queryKey ? (
          <DetailRow label="Clé">
            <span className="break-all font-mono text-[12px]">{symbol.queryKey.key}</span>
            {symbol.staleTime ? <span className="text-xs text-muted-foreground"> · frais {symbol.staleTime}</span> : null}
          </DetailRow>
        ) : null}
        {symbol.endpoints.length ? (
          <DetailRow label="API">
            <div className="space-y-0.5 font-mono text-[12px]">
              {symbol.endpoints.map((endpoint) => (
                <div key={`${endpoint.method}${endpoint.path}`} className="break-all">
                  <span className="text-muted-foreground">{endpoint.method}</span> {endpoint.path}
                  {endpoint.via ? <span className="text-[10px] text-muted-foreground"> via {index.byId.get(endpoint.via)?.name}</span> : null}
                </div>
              ))}
            </div>
          </DetailRow>
        ) : null}
        {symbol.invalidatedKeys.length || symbol.setsData.length ? (
          <DetailRow label="Invalide">
            <div className="space-y-0.5 font-mono text-[12px]">
              {[...symbol.invalidatedKeys, ...symbol.setsData].map((key) => (
                <div key={`${key.key}${key.line}`} className="break-all">
                  {key.key}
                </div>
              ))}
            </div>
          </DetailRow>
        ) : null}
        <div className="pt-1">
          <div className="mb-1 text-xs font-medium text-muted-foreground">Code</div>
          {error ? <div className="text-xs text-destructive">{error}</div> : null}
          {content !== null ? (
            <div className="h-[60vh] overflow-hidden rounded border border-border">
              <SourceCode
                key={symbol.id}
                content={content}
                path={symbol.module}
                highlightedLines={{ start: symbol.line, end: symbol.endLine }}
                className="h-full"
              />
            </div>
          ) : !error ? (
            <div className="text-xs text-muted-foreground">Chargement…</div>
          ) : null}
        </div>
      </div>
    </aside>
  );
}

function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[88px_minmax(0,1fr)] items-start gap-2">
      <div className="pt-0.5 text-xs text-muted-foreground">{label}</div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

// ── Vue d'ensemble ────────────────────────────────────────────────────────

function Overview({ index, smells, features, onOpen }: { index: Index; smells: Smell[]; features: Feature[]; onOpen: (key: string) => void }) {
  const app = index.app;
  const areas = new Map<string, { modules: number; lines: number }>();
  for (const mod of app.modules) {
    const area = mod.area.startsWith("features/") ? "features" : mod.area;
    const entry = areas.get(area) ?? { modules: 0, lines: 0 };
    entry.modules++;
    entry.lines += mod.lines;
    areas.set(area, entry);
  }
  const counts = (kind: SymbolInfo["kind"]) => app.symbols.filter((symbol) => symbol.kind === kind).length;
  const queryHome = topModules(app, (symbol) => symbol.kind === "query");
  const apiHome = [...new Map(app.symbols.flatMap((symbol) => symbol.endpoints.filter((endpoint) => endpoint.via).map((endpoint) => [endpoint.via!, 1]))).keys()]
    .map((id) => index.byId.get(id)?.module)
    .filter(Boolean)
    .slice(0, 3);
  const warn = smells.filter((smell) => smell.severity === "warn").length;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2 text-xs">
        {Object.entries(app.stack).map(([name, version]) => (
          <span key={name} className="rounded border border-border px-1.5 py-0.5 font-mono">
            {name} {version}
          </span>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-6">
        {[
          ["routes", counts("route")],
          ["composants", counts("component")],
          ["hooks", counts("hook")],
          ["queries", counts("query")],
          ["fonctions", counts("function")],
          ["diagnostics", `${smells.length} (${warn}▲)`],
        ].map(([label, value]) => (
          <div key={label} className="rounded-lg border border-border px-3 py-2">
            <div className="text-lg font-semibold tabular-nums">{value}</div>
            <div className="text-xs text-muted-foreground">{label}</div>
          </div>
        ))}
      </div>
      <Explain>
        <p>
          <strong>Comment ce front est rangé.</strong> <Mono>src/routes</Mono> déclare les URLs (une route par fichier) et ne fait qu'afficher un
          composant de <Mono>src/features/&lt;fonctionnalité&gt;</Mono>. Chaque dossier de fonctionnalité réunit ses composants, ses types, et ses
          accès aux données dans <Mono>hooks.ts</Mono>
          {queryHome.length ? (
            <>
              {" "}
              (les queries sont surtout dans <Mono>{queryHome.join(", ")}</Mono>)
            </>
          ) : null}
          . <Mono>src/components</Mono> contient ce qui est partagé, <Mono>src/lib</Mono> l'infrastructure
          {apiHome.length ? (
            <>
              {" "}
              — dont le client HTTP (<Mono>{apiHome.join(", ")}</Mono>)
            </>
          ) : null}
          .
        </p>
        <p>Choisis une fonctionnalité à gauche pour la lire étape par étape : la route, l'arbre de composants, où vit l'état, le flux des données.</p>
      </Explain>
      <div className="grid gap-3 md:grid-cols-2">
        <Card title="Dossiers">
          <table className="w-full text-sm">
            <tbody>
              {[...areas].sort((a, b) => b[1].lines - a[1].lines).map(([area, entry]) => (
                <tr key={area} className="border-b border-border/60 last:border-0">
                  <td className="py-1 font-mono text-[12px]">src/{area === "." ? "" : area}</td>
                  <td className="py-1 text-right text-xs tabular-nums text-muted-foreground">{entry.modules} fichiers</td>
                  <td className="py-1 text-right text-xs tabular-nums text-muted-foreground">{entry.lines} lignes</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
        <Card title="Fonctionnalités">
          <ul className="space-y-1">
            {features.map((feature) => (
              <li key={feature.id}>
                <button type="button" className="flex w-full items-baseline gap-2 text-left text-sm hover:underline" onClick={() => onOpen(feature.id)}>
                  <span className="font-medium">{feature.name}</span>
                  <span className="truncate font-mono text-[11px] text-muted-foreground">{feature.entries.join(" ")}</span>
                </button>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}

function topModules(app: FrontApp, predicate: (symbol: SymbolInfo) => boolean): string[] {
  const counts = new Map<string, number>();
  for (const symbol of app.symbols) if (predicate(symbol)) counts.set(symbol.module.split("/").slice(-1)[0]!, (counts.get(symbol.module.split("/").slice(-1)[0]!) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([name]) => `features/*/${name}`);
}

// ── Enregistrer une fonctionnalité ────────────────────────────────────────

function SaveForm({ feature, onSave, onCancel }: { feature: Feature; onSave: (input: { name: string; description: string }) => Promise<void>; onCancel: () => void }) {
  const [name, setName] = useState(feature.auto || feature.id === "adhoc" ? "" : feature.name);
  const [description, setDescription] = useState(feature.description);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="space-y-2 rounded-lg border border-border bg-muted/30 p-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (!name.trim()) return;
        setBusy(true);
        onSave({ name: name.trim(), description }).catch((cause: unknown) => {
          setError(errorText(cause));
          setBusy(false);
        });
      }}
    >
      <div className="text-xs text-muted-foreground">
        Entrées : <span className="font-mono">{feature.entries.join(", ") || "—"}</span>
        {feature.folders.length ? (
          <>
            {" "}
            · dossiers <span className="font-mono">{feature.folders.join(", ")}</span>
          </>
        ) : null}
      </div>
      <Input value={name} onChange={(event) => setName(event.target.value)} placeholder="Nom (ex. Liste et détail des demandes)" autoFocus />
      <textarea
        value={description}
        onChange={(event) => setDescription(event.target.value)}
        placeholder="Ce que couvre la fonctionnalité, en deux ou trois phrases."
        className="min-h-[64px] w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm"
      />
      {error ? <div className="text-xs text-destructive">{error}</div> : null}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={busy || !name.trim()}>
          Enregistrer
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
          Annuler
        </Button>
      </div>
    </form>
  );
}

// ── Page ─────────────────────────────────────────────────────────────────

function FrontPage({ subPath }: PluginNavPanelProps) {
  const navigate = useBbNavigate();
  const rpc = useRpc<typeof rpcContract>();
  const segments = subPath.split("/").filter(Boolean).map(decodeURIComponent);
  const { apps, error: appsError, reload: reloadApps } = useApps();
  const appId = segments[0] ?? apps?.[0]?.id ?? null;
  const featureKey = segments[1] ?? null;
  const tab = (TABS.some((entry) => entry.id === segments[2]) ? segments[2] : "tree") as Tab;
  const { payload, error, loading, reload, setSaved } = useAppPayload(appId);
  const [selected, setSelected] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [saving, setSaving] = useState(false);

  const go = (key: string | null, nextTab: Tab = tab) => {
    if (!appId) return;
    setSaving(false);
    navigate.toPluginPanel(PANEL_PATH, { subPath: key ? `${appId}/${key}/${nextTab}` : appId });
  };

  const index = useMemo(() => (payload ? buildIndex(payload.app) : null), [payload]);
  const smells = useMemo(() => (index ? findSmells(index) : []), [index]);
  const features = useMemo(() => (index && payload ? mergeFeatures(index, payload.saved) : []), [index, payload]);
  const feature = useMemo<Feature | null>(() => {
    if (!featureKey) return null;
    const url = routeFromKey(featureKey);
    if (url) return { id: "adhoc", name: url, description: "", entries: [url], folders: [], auto: false, updatedAt: null };
    return features.find((candidate) => candidate.id === featureKey) ?? null;
  }, [featureKey, features]);
  const view = useMemo(() => (index && feature ? buildFeatureView(index, feature, smells) : null), [index, feature, smells]);
  useEffect(() => setSelected(null), [featureKey, appId]);

  if (appsError) return <Centered>{appsError}</Centered>;
  if (apps === null) return <Centered>Recherche des fronts React…</Centered>;
  if (apps.length === 0) {
    return (
      <Centered>
        <div className="max-w-md space-y-2 text-center">
          <p className="font-medium text-foreground">Aucun front React trouvé dans les projets bb.</p>
          <p>
            Ajouter un dossier : <Mono>bb plugin config front set apps '{"{"}"mon-front": "~/code/mon-front"{"}"}'</Mono>
          </p>
        </div>
      </Centered>
    );
  }

  const appRef = payload?.ref ?? apps.find((app) => app.id === appId) ?? null;
  const routes = index?.routes.filter((route) => !route.route!.layout && route.route!.id !== "__root__") ?? [];
  const needle = filter.trim().toLowerCase();
  const visibleFeatures = features.filter((entry) => !needle || entry.name.toLowerCase().includes(needle) || entry.entries.some((url) => url.toLowerCase().includes(needle)));
  const visibleRoutes = routes.filter((route) => !needle || route.route!.url.toLowerCase().includes(needle));

  return (
    <div className="flex h-full min-h-0 w-full bg-background text-foreground">
      {/* Fonctionnalités */}
      <nav className="flex w-64 shrink-0 flex-col border-r border-border">
        <div className="space-y-2 border-b border-border p-2">
          <div className="flex items-center gap-1">
            <select
              className="h-8 min-w-0 flex-1 rounded-md border border-input bg-transparent px-2 text-sm"
              value={appId ?? ""}
              onChange={(event) => navigate.toPluginPanel(PANEL_PATH, { subPath: event.target.value })}
            >
              {apps.map((app) => (
                <option key={app.id} value={app.id}>
                  {app.name}
                </option>
              ))}
            </select>
            <Button
              size="icon"
              variant="ghost"
              className="size-8"
              aria-label="Relire le code"
              onClick={() => {
                sourceCache.clear();
                reloadApps();
                reload();
              }}
            >
              <Icon name="RefreshCw" className={cn("size-4", loading && "animate-spin")} />
            </Button>
          </div>
          {appRef ? <div className="truncate px-1 font-mono text-[10px] text-muted-foreground">{formatHomePathForDisplay(appRef.root)}</div> : null}
          <div className="relative">
            <Icon name="Search" className="absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="Filtrer" className="h-8 pl-7 text-sm" />
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
          <button
            type="button"
            onClick={() => go(null)}
            className={cn("mb-1 w-full rounded px-2 py-1.5 text-left text-sm hover:bg-state-hover", !featureKey && "bg-state-active font-medium")}
          >
            Vue d'ensemble
          </button>
          <div className="px-2 pb-1 pt-2 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Fonctionnalités</div>
          {visibleFeatures.map((entry) => (
            <button
              key={entry.id}
              type="button"
              onClick={() => go(entry.id)}
              className={cn("w-full rounded px-2 py-1 text-left hover:bg-state-hover", featureKey === entry.id && "bg-state-active")}
            >
              <div className="flex items-center gap-1 text-sm">
                {!entry.auto ? <Icon name="Star" className="size-3 text-amber-500" /> : null}
                <span className={cn("truncate", featureKey === entry.id && "font-medium")}>{entry.name}</span>
              </div>
              {entry.entries.length ? <div className="truncate font-mono text-[10px] text-muted-foreground">{entry.entries.join(" ")}</div> : null}
            </button>
          ))}
          <div className="px-2 pb-1 pt-3 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Routes</div>
          {visibleRoutes.map((route) => (
            <button
              key={route.id}
              type="button"
              onClick={() => go(routeKey(route.route!.url))}
              className={cn(
                "block w-full truncate rounded px-2 py-0.5 text-left font-mono text-[12px] hover:bg-state-hover",
                featureKey === routeKey(route.route!.url) && "bg-state-active",
              )}
            >
              {route.route!.url}
            </button>
          ))}
        </div>
      </nav>

      {/* Contenu */}
      <main className="flex min-w-0 flex-1 flex-col">
        {error ? (
          <Centered>{error}</Centered>
        ) : !payload || !index || !appRef ? (
          <Centered>Analyse du front…</Centered>
        ) : !feature || !view ? (
          featureKey ? (
            <Centered>Fonctionnalité introuvable : {featureKey}</Centered>
          ) : (
            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              <h1 className="mb-3 text-lg font-semibold">{index.app.name}</h1>
              <Overview index={index} smells={smells} features={features} onOpen={(key) => go(key)} />
              <h2 className="mb-2 mt-6 text-base font-semibold">Tous les diagnostics</h2>
              <SmellsTab index={index} smells={smells} onSelect={setSelected} appRoot={{ hostId: appRef.hostId, root: index.app.root }} />
            </div>
          )
        ) : (
          <>
            <header className="space-y-2 border-b border-border px-4 pb-0 pt-3">
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <h1 className="flex items-center gap-2 text-lg font-semibold">
                    {feature.name}
                    {feature.auto ? <span className="rounded border border-border px-1 font-mono text-[10px] font-normal text-muted-foreground">src/features/{feature.folders[0]}</span> : null}
                  </h1>
                  {feature.description ? <p className="mt-0.5 max-w-3xl text-sm text-muted-foreground">{feature.description}</p> : null}
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    <span>{view.components.length} composants</span>
                    <span>{view.hooks.length} hooks</span>
                    <span>{view.queries.length} queries</span>
                    <span>{view.mutations.length} mutations</span>
                    {view.dependencies.length ? (
                      <span className="flex flex-wrap items-center gap-1">
                        utilise aussi
                        {view.dependencies.slice(0, 8).map((dep) => (
                          <button key={dep.folder} type="button" className="rounded border border-dashed border-border px-1 font-mono hover:bg-state-hover" onClick={() => go(dep.folder)}>
                            {dep.folder} {dep.count}
                          </button>
                        ))}
                      </span>
                    ) : null}
                    {view.unresolved.length ? <span className="text-destructive">introuvable : {view.unresolved.join(", ")}</span> : null}
                  </div>
                </div>
                <div className="flex shrink-0 gap-1">
                  <Button size="sm" variant="outline" onClick={() => setSaving((current) => !current)}>
                    <Icon name="Star" className="size-3.5" />
                    {feature.auto || feature.id === "adhoc" ? "Enregistrer" : "Modifier"}
                  </Button>
                  {!feature.auto && feature.id !== "adhoc" ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label="Supprimer la fonctionnalité enregistrée"
                      onClick={() => {
                        if (!appId) return;
                        void rpc.call("deleteFeature", { appId, featureId: feature.id }).then((saved) => {
                          setSaved(saved);
                          go(null);
                        });
                      }}
                    >
                      <Icon name="Trash2" className="size-3.5" />
                    </Button>
                  ) : null}
                </div>
              </div>
              {saving ? (
                <SaveForm
                  feature={feature}
                  onCancel={() => setSaving(false)}
                  onSave={async ({ name, description }) => {
                    if (!appId) return;
                    const result = await rpc.call("saveFeature", {
                      appId,
                      feature: {
                        id: feature.auto || feature.id !== "adhoc" ? feature.id : undefined,
                        name,
                        description,
                        entries: feature.entries,
                        folders: feature.folders,
                      },
                    });
                    setSaved(result.saved);
                    go(result.feature.id);
                  }}
                />
              ) : null}
              <div className="flex gap-1">
                {TABS.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => go(featureKey, entry.id)}
                    className={cn(
                      "-mb-px flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm",
                      tab === entry.id ? "border-foreground font-medium" : "border-transparent text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <span className="flex size-4 items-center justify-center rounded-full bg-muted text-[10px] tabular-nums">{entry.step}</span>
                    {entry.label}
                    {entry.id === "smells" && view.smells.length ? <span className="rounded bg-muted px-1 text-[11px]">{view.smells.length}</span> : null}
                  </button>
                ))}
              </div>
            </header>
            <div className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden p-4">
              {tab === "route" ? <RouteTab index={index} view={view} onSelect={setSelected} /> : null}
              {tab === "tree" ? <TreeTab index={index} view={view} selected={selected} onSelect={setSelected} /> : null}
              {tab === "state" ? <StateTab index={index} view={view} onSelect={setSelected} /> : null}
              {tab === "data" ? <DataTab index={index} view={view} onSelect={setSelected} /> : null}
              {tab === "smells" ? <SmellsTab index={index} smells={view.smells} onSelect={setSelected} appRoot={{ hostId: appRef.hostId, root: index.app.root }} /> : null}
            </div>
          </>
        )}
      </main>

      {selected && index && appRef ? <DetailPanel index={index} symbolId={selected} appRef={appRef} smells={smells} onSelect={setSelected} onClose={() => setSelected(null)} /> : null}
    </div>
  );
}

export default definePluginApp((app) => {
  app.slots.navPanel({
    id: "front",
    title: "Front",
    icon: "front/front",
    path: PANEL_PATH,
    component: FrontPage,
  });
});
