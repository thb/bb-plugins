import { test } from "node:test";
import assert from "node:assert/strict";
import { analyzeFront, routeUrl } from "../analyze.ts";
import { buildFeatureView, buildIndex, componentTree, findSmells } from "../graph.ts";

const files = [
  {
    path: "lib/api.ts",
    text: `export const api = { get: <T,>(p: string) => fetch(p) as unknown as Promise<T>, post: <T,>(p: string, b?: unknown) => fetch(p) as unknown as Promise<T> };`,
  },
  {
    path: "routes/_auth/items/index.tsx",
    text: `import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { ItemsPage } from "@/features/items/ItemsPage";
const searchSchema = z.object({
  q: z.string().optional(), // recherche
  page: z.coerce.number().optional(),
});
export const Route = createFileRoute("/_auth/items/")({
  validateSearch: (input) => searchSchema.parse(input),
  component: ItemsPage,
});`,
  },
  {
    path: "routes/_auth/items/$itemId.tsx",
    text: `import { createFileRoute } from "@tanstack/react-router";
import { ItemDetail } from "@/features/items/ItemDetail";
export const Route = createFileRoute("/_auth/items/$itemId")({
  component: () => <ItemDetail itemId={Route.useParams().itemId} />,
});`,
  },
  {
    path: "features/items/hooks.ts",
    text: `import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
const getItem = (id: string) => api.get(\`/v1/items/\${id}\`);
export const itemsQueryOptions = (q?: string) => queryOptions({ queryKey: ["items", q], queryFn: () => api.get("/v1/items") });
export const itemQueryOptions = (id: string) => ({ queryKey: ["items", id], queryFn: () => getItem(id) });
export const otherItemsQueryOptions = queryOptions({ queryKey: ["other-items"], queryFn: () => api.get("/v1/items") });
export function useRenameItem(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => api.post(\`/v1/items/\${id}/rename\`, { name }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["items"] }); qc.invalidateQueries({ queryKey: ["itemz"] }); },
  });
}`,
  },
  {
    path: "features/items/ItemsPage.tsx",
    text: `import { useQuery } from "@tanstack/react-query";
import { useState, useEffect } from "react";
import { Route } from "@/routes/_auth/items/index";
import { itemsQueryOptions } from "./hooks";
import { ItemRow } from "./ItemRow";
export function ItemsPage() {
  const { q } = Route.useSearch();
  const { data } = useQuery(itemsQueryOptions(q));
  const [selected, setSelected] = useState<string | null>(null);
  const [count, setCount] = useState(0);
  useEffect(() => { setCount(data?.length ?? 0); }, [data]);
  return <ul>{data?.map((item) => <ItemRow key={item.id} item={item} selected={selected === item.id} onSelect={setSelected} />)}</ul>;
}`,
  },
  {
    path: "features/items/ItemRow.tsx",
    text: `import { ItemName } from "./ItemName";
export function ItemRow({ item, selected, onSelect }: { item: { id: string; name: string }; selected: boolean; onSelect: (id: string) => void }) {
  return <li onClick={() => onSelect(item.id)}>{selected ? <ItemName item={item} /> : null}</li>;
}`,
  },
  {
    path: "features/items/ItemName.tsx",
    text: `import { Label } from "./Label";
export function ItemName({ item }: { item: { name: string } }) { return <Label item={item} />; }`,
  },
  { path: "features/items/Label.tsx", text: `export function Label({ item }: { item: { name: string } }) { return <span>{item.name}</span>; }` },
  {
    path: "features/items/ItemDetail.tsx",
    text: `import { useQuery } from "@tanstack/react-query";
import { itemQueryOptions, useRenameItem } from "./hooks";
export function ItemDetail({ itemId }: { itemId: string }) {
  const { data } = useQuery(itemQueryOptions(itemId));
  const rename = useRenameItem(itemId);
  return <h1 onClick={() => rename.mutate("x")}>{String(data)}</h1>;
}`,
  },
];

const app = analyzeFront({ root: "/tmp/app", srcDir: "src", name: "demo", stack: {}, files, aliases: [{ prefix: "@/", target: "" }], readAt: 0 });
const index = buildIndex(app);
const byName = (name: string) => app.symbols.find((symbol) => symbol.name === name)!;

test("routeUrl retire les segments sans chemin", () => {
  assert.equal(routeUrl("/_auth/items/$itemId"), "/items/$itemId");
  assert.equal(routeUrl("/_auth/items/"), "/items");
  assert.equal(routeUrl("__root__"), "/");
});

test("une route : URL, search params, composant", () => {
  const route = app.symbols.find((symbol) => symbol.route?.url === "/items")!;
  assert.equal(route.route!.component, "features/items/ItemsPage.tsx#ItemsPage");
  assert.deepEqual(
    route.route!.search.map((entry) => entry.name),
    ["q", "page"],
  );
  assert.equal(route.route!.search[0]!.comment, "recherche");
});

test("composant écrit dans la route : ses rendus", () => {
  const route = app.symbols.find((symbol) => symbol.route?.url === "/items/$itemId")!;
  assert.equal(route.route!.component, null);
  assert.equal(route.renders[0]!.target, "features/items/ItemDetail.tsx#ItemDetail");
  assert.deepEqual(route.route!.params, ["itemId"]);
});

test("queries : clé, endpoint direct ou à travers une fonction, objet nu", () => {
  const list = byName("itemsQueryOptions");
  assert.equal(list.kind, "query");
  assert.equal(list.queryKey!.root, "items");
  assert.equal(list.typedQuery, true);
  const one = byName("itemQueryOptions");
  assert.equal(one.kind, "query");
  assert.equal(one.typedQuery, false);
  assert.deepEqual(
    one.endpoints.map((endpoint) => `${endpoint.method} ${endpoint.path}`),
    ["GET /v1/items/:id"],
  );
});

test("hooks, état, effets, props classées", () => {
  const page = byName("ItemsPage");
  assert.equal(page.kind, "component");
  assert.deepEqual(page.hooks.find((hook) => hook.category === "query")!.queries, ["features/items/hooks.ts#itemsQueryOptions"]);
  assert.deepEqual(
    page.state.map((state) => state.name),
    ["selected", "count"],
  );
  assert.deepEqual(page.effects[0]!.setters, ["setCount"]);
  const row = page.renders.find((render) => render.name === "ItemRow")!;
  assert.equal(row.repeated, true);
  assert.equal(row.props.find((prop) => prop.name === "onSelect")!.kind, "callback");
});

test("mutation : endpoint et invalidations", () => {
  const mutation = byName("useRenameItem");
  assert.deepEqual(
    mutation.endpoints.map((endpoint) => `${endpoint.method} ${endpoint.path}`),
    ["POST /v1/items/:id/rename"],
  );
  assert.deepEqual(
    mutation.invalidatedKeys.map((key) => key.root),
    ["items", "itemz"],
  );
});

test("fonctionnalité par dossier, arbre et diagnostics", () => {
  const view = buildFeatureView(index, { id: "items", name: "items", description: "", entries: ["/items", "/items/$itemId"], folders: ["items"], auto: true, updatedAt: null });
  assert.equal(view.routes.length, 2);
  assert.ok(view.queries.some((query) => query.name === "itemQueryOptions"));
  const tree = componentTree(index, "features/items/ItemsPage.tsx#ItemsPage")!;
  assert.equal(tree.children[0]!.name, "ItemRow");
  assert.equal(tree.children[0]!.children[0]!.name, "ItemName");

  const rules = new Set(findSmells(index).map((smell) => smell.rule));
  for (const rule of ["derived-state", "dead-invalidation", "duplicate-endpoint", "untyped-query", "prop-drilling"]) {
    assert.ok(rules.has(rule as never), `règle attendue : ${rule}`);
  }
});
