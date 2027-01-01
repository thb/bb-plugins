import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Ticket } from "../contract.ts";
import {
  ABSENT_FRESH_MS,
  fetchTicketDetail,
  fetchTickets,
  FRESH_MS,
  TadahError,
  TicketStore,
  taskUrl,
  type FetchLike,
  type TadahConfig,
} from "../tadah.ts";

const config: TadahConfig = { baseUrl: "https://api.tadah.test/", token: "tdh_test" };

interface Call {
  url: string;
  authorization: string | undefined;
  tool: string;
  args: Record<string, unknown>;
}

/** Un faux serveur MCP Tadah : chaque tool rend son résultat (ou un message d'erreur). */
function fakeTadah(tools: Record<string, (args: Record<string, unknown>) => unknown>) {
  const calls: Call[] = [];
  const fetchImpl: FetchLike = async (url, init) => {
    const body = JSON.parse(init.body) as { params: { name: string; arguments: Record<string, unknown> } };
    const { name, arguments: args } = body.params;
    calls.push({ url, authorization: init.headers.authorization, tool: name, args });
    const data = tools[name]!(args);
    const result =
      typeof data === "string"
        ? { content: [{ type: "text", text: data }], isError: true }
        : { content: [{ type: "text", text: JSON.stringify(data) }], structuredContent: data, isError: false };
    return { ok: true, status: 200, text: async () => JSON.stringify({ jsonrpc: "2.0", id: 1, result }) };
  };
  return { calls, fetchImpl };
}

const projects = {
  count: 2,
  projects: [
    { id: "p-fbx", name: "FABRIX", key: "FBX" },
    { id: "p-rm", name: "ROADMAPPER", key: "RM" },
  ],
};
const item = (ref: string, status: string, extra: Record<string, unknown> = {}) => ({
  ref,
  status,
  description: `Tâche ${ref}`,
  archived: false,
  ...extra,
});

describe("fetchTickets", () => {
  it("lit la liste d'un board pour plusieurs refs, et une à une les refs isolées", async () => {
    const { calls, fetchImpl } = fakeTadah({
      list_projects: () => projects,
      list_items: () => ({
        count: 2,
        total: 2,
        items: [item("FBX-119", "IN_QA"), item("FBX-120", "IN_PROD", { archived: true })],
      }),
      get_item: ({ id }) =>
        id === "RM-50" ? item("RM-50", "IN_DEV", { project: "ROADMAPPER" }) : "Not found: item (check the id)",
    });

    const tickets = await fetchTickets(config, fetchImpl, [
      "FBX-119",
      "FBX-120",
      "FBX-999",
      "RM-50",
      "RM-999",
      "UTF-8",
      "pas une ref",
    ]);

    assert.deepEqual(tickets.get("FBX-119"), {
      ref: "FBX-119",
      status: "IN_QA",
      title: "Tâche FBX-119",
      project: "FABRIX",
      archived: false,
    } satisfies Ticket);
    assert.equal(tickets.get("FBX-120")?.archived, true);
    assert.equal(tickets.get("FBX-999"), null);
    assert.deepEqual(tickets.get("RM-50"), {
      ref: "RM-50",
      status: "IN_DEV",
      title: "Tâche RM-50",
      project: "ROADMAPPER",
      archived: false,
    } satisfies Ticket);
    assert.equal(tickets.get("RM-999"), null);
    assert.equal(tickets.get("UTF-8"), null);
    assert.equal(tickets.get("pas une ref"), null);

    assert.deepEqual(calls.map((call) => call.tool).sort(), [
      "get_item",
      "get_item",
      "get_item",
      "list_items",
      "list_projects",
    ]);
    assert.ok(calls.every((call) => call.url === "https://api.tadah.test/mcp" && call.authorization === "Bearer tdh_test"));
    assert.deepEqual(calls.find((call) => call.args.project_id === "p-fbx")?.args, {
      project_id: "p-fbx",
      include_archived: true,
      limit: 1000,
    });
  });

  it("n'appelle pas Tadah quand aucune clé ne ressemble à une ref", async () => {
    const { calls, fetchImpl } = fakeTadah({});
    const tickets = await fetchTickets(config, fetchImpl, ["pas une ref"]);
    assert.equal(tickets.get("pas une ref"), null);
    assert.equal(calls.length, 0);
  });

  it("lit une à une les refs absentes d'un board plus grand que la page", async () => {
    const { calls, fetchImpl } = fakeTadah({
      list_projects: () => projects,
      list_items: () => ({ count: 1, total: 1200, items: [item("FBX-1", "TODO")] }),
      get_item: ({ id }) => (id === "FBX-1100" ? item("FBX-1100", "REDO") : "Not found: item (check the id)"),
    });

    const tickets = await fetchTickets(config, fetchImpl, ["FBX-1", "FBX-1100", "FBX-9999"]);

    assert.equal(tickets.get("FBX-1")?.status, "TODO");
    assert.equal(tickets.get("FBX-1100")?.status, "REDO");
    assert.equal(tickets.get("FBX-9999"), null);
    assert.deepEqual(
      calls.filter((call) => call.tool === "get_item").map((call) => call.args.id),
      ["FBX-1100", "FBX-9999"],
    );
  });

  it("lit une réponse en flux SSE", async () => {
    const fetchImpl: FetchLike = async (_url, init) => {
      const { name } = (JSON.parse(init.body) as { params: { name: string } }).params;
      assert.equal(name, "get_item");
      const data = item("RM-50", "IN_DEV");
      const envelope = { jsonrpc: "2.0", id: 1, result: { content: [], structuredContent: data } };
      return { ok: true, status: 200, text: async () => `event: message\ndata: ${JSON.stringify(envelope)}\n\n` };
    };
    assert.equal((await fetchTickets(config, fetchImpl, ["RM-50"])).get("RM-50")?.status, "IN_DEV");
  });

  it("explique un jeton refusé, une panne et une réponse illisible", async () => {
    const status = (code: number): FetchLike => async () => ({ ok: code < 400, status: code, text: async () => "<html>" });
    await assert.rejects(fetchTickets(config, status(401), ["FBX-1"]), new TadahError("Tadah refuse le jeton d'API (401)"));
    await assert.rejects(fetchTickets(config, status(502), ["FBX-1"]), new TadahError("Tadah a répondu 502"));
    await assert.rejects(fetchTickets(config, status(200), ["FBX-1"]), new TadahError("Réponse de Tadah illisible"));
    const down: FetchLike = async () => {
      throw new Error("ECONNREFUSED");
    };
    await assert.rejects(fetchTickets(config, down, ["FBX-1"]), new TadahError("Tadah injoignable (ECONNREFUSED)"));
  });
});

describe("fetchTicketDetail", () => {
  it("rend tout le contenu du ticket et le lien vers Tadah", async () => {
    const { calls, fetchImpl } = fakeTadah({
      get_item: ({ id }) =>
        id === "SGR-129"
          ? {
              id: "item-uuid",
              ref: "SGR-129",
              project_id: "project-uuid",
              project: "SIGNATURE",
              section: "Import BDC",
              description: "Le BDC ne passe pas l'OCR",
              status: "IN_QA",
              notes: "## Contexte\nTimeout Mistral",
              estimation: 2,
              time_spent: 1.5,
              planned_start: "2026-11-09",
              planned_end: null,
              completed_at: "2026-11-09T16:00:00.000Z",
              created_at: "2026-11-08T08:00:00.000Z",
              updated_at: "2026-11-09T16:00:00.000Z",
              archived: false,
            }
          : "Not found: item (check the id)",
    });

    const ticket = await fetchTicketDetail(config, fetchImpl, "SGR-129", "https://tadah.dev/");
    assert.deepEqual(ticket, {
      ref: "SGR-129",
      status: "IN_QA",
      title: "Le BDC ne passe pas l'OCR",
      project: "SIGNATURE",
      archived: false,
      section: "Import BDC",
      notes: "## Contexte\nTimeout Mistral",
      estimation: 2,
      timeSpent: 1.5,
      plannedStart: "2026-11-09",
      plannedEnd: null,
      completedAt: "2026-11-09T16:00:00.000Z",
      createdAt: "2026-11-08T08:00:00.000Z",
      updatedAt: "2026-11-09T16:00:00.000Z",
      url: "https://tadah.dev/board?project=project-uuid&detail=item-uuid",
    });
    assert.equal(await fetchTicketDetail(config, fetchImpl, "SGR-9999", "https://tadah.dev"), null);
    assert.equal(await fetchTicketDetail(config, fetchImpl, "pas une ref", "https://tadah.dev"), null);
    assert.deepEqual(calls.map((call) => call.args.id), ["SGR-129", "SGR-9999"]);
  });

  it("ne fabrique pas de lien sans URL d'app valable", () => {
    assert.equal(taskUrl("tadah.dev", "p", "i"), null);
    assert.equal(taskUrl("http://localhost:5173", "p", "i"), "http://localhost:5173/board?project=p&detail=i");
  });
});

describe("TicketStore", () => {
  const ticket = (ref: string, status: string): Ticket => ({ ref, status, title: ref, project: "FABRIX", archived: false });

  function setup() {
    const state = {
      now: 1_000_000,
      statuses: new Map<string, string>([["FBX-1", "TODO"]]),
      failure: null as Error | null,
      /** Une lecture attend cette promesse avant de répondre. */
      gate: null as Promise<void> | null,
      loads: [] as string[][],
      changes: [] as string[][],
    };
    const store = new TicketStore({
      now: () => state.now,
      watchDelayMs: 0,
      async load(refs) {
        state.loads.push([...refs].sort());
        await state.gate;
        if (state.failure) throw state.failure;
        return new Map(refs.map((ref) => [ref, state.statuses.has(ref) ? ticket(ref, state.statuses.get(ref)!) : null]));
      },
      onChange: (refs) => state.changes.push([...refs].sort()),
    });
    return { state, store };
  }
  /** Laisse passer les minuteries à 0 ms et les lectures qu'elles lancent. */
  const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 5));

  it("lit Tadah à la première demande puis répond de mémoire", async () => {
    const { state, store } = setup();
    assert.deepEqual(await store.read(["FBX-1", "FBX-2"]), {
      "FBX-1": { outcome: "found", ticket: ticket("FBX-1", "TODO") },
      "FBX-2": { outcome: "absent" },
    });
    await store.read(["FBX-1"]);
    assert.deepEqual(state.loads, [["FBX-1", "FBX-2"]]);
    assert.deepEqual(state.changes, []);
  });

  it("répond de mémoire puis signale le changement trouvé en arrière-plan", async () => {
    const { state, store } = setup();
    await store.read(["FBX-1"]);
    state.statuses.set("FBX-1", "IN_QA");
    state.now += FRESH_MS + 1;

    const stale = await store.read(["FBX-1"]);
    assert.equal(stale["FBX-1"]?.outcome === "found" && stale["FBX-1"].ticket.status, "TODO");
    await settle();
    assert.deepEqual(state.changes, [["FBX-1"]]);

    const fresh = await store.read(["FBX-1"]);
    assert.equal(fresh["FBX-1"]?.outcome === "found" && fresh["FBX-1"].ticket.status, "IN_QA");
    assert.equal(state.loads.length, 2);
  });

  it("ne relit que les refs affichées, et ne signale que celles qui changent", async () => {
    const { state, store } = setup();
    state.statuses.set("FBX-2", "IN_DEV");
    await store.read(["FBX-1", "FBX-2"]);
    const watching = new AbortController();
    store.watch("FBX-1", watching.signal);
    store.watch("FBX-2", watching.signal);

    await store.refreshWatched();
    assert.deepEqual(state.changes, []);

    state.statuses.set("FBX-2", "IN_PROD");
    await store.refreshWatched();
    assert.deepEqual(state.changes, [["FBX-2"]]);

    watching.abort();
    await store.refreshWatched();
    assert.equal(state.loads.length, 3);
  });

  it("garde une ref affichée tant qu'il reste un client", async () => {
    const { state, store } = setup();
    await store.read(["FBX-1"]);
    const first = new AbortController();
    const second = new AbortController();
    store.watch("FBX-1", first.signal);
    store.watch("FBX-1", second.signal);
    first.abort();
    await store.refreshWatched();
    assert.equal(state.loads.length, 2);
    second.abort();
    await store.refreshWatched();
    assert.equal(state.loads.length, 2);
  });

  it("relit d'un coup les refs vieillies qu'un client recommence à afficher", async () => {
    const { state, store } = setup();
    state.statuses.set("FBX-2", "IN_DEV");
    await store.read(["FBX-1", "FBX-2"]);
    const watching = new AbortController();
    store.watch("FBX-1", watching.signal);
    store.watch("FBX-2", watching.signal);
    await settle();
    assert.equal(state.loads.length, 1, "des refs fraîches ne sont pas relues");
    watching.abort();

    state.statuses.set("FBX-2", "IN_QA");
    state.now += FRESH_MS + 1;
    const back = new AbortController();
    store.watch("FBX-1", back.signal);
    store.watch("FBX-2", back.signal);
    await settle();
    assert.deepEqual(state.loads[1], ["FBX-1", "FBX-2"]);
    assert.deepEqual(state.changes, [["FBX-2"]]);
    back.abort();
  });

  it("relit seulement les tickets d'un thread, s'ils sont affichés", async () => {
    const { state, store } = setup();
    state.statuses.set("FBX-2", "IN_DEV");
    await store.read(["FBX-1", "FBX-2"]);
    const watching = new AbortController();
    store.watch("FBX-1", watching.signal);
    state.statuses.set("FBX-1", "IN_QA");

    await store.refreshWatched(["FBX-1", "FBX-2", "FBX-3"]);
    assert.deepEqual(state.loads[1], ["FBX-1"]);
    assert.deepEqual(state.changes, [["FBX-1"]]);
    watching.abort();
  });

  it("ne redemande pas à chaque relecture une ref que Tadah ne connaît pas", async () => {
    const { state, store } = setup();
    await store.read(["FBX-1", "UTF-8"]);
    const watching = new AbortController();
    store.watch("FBX-1", watching.signal);
    store.watch("UTF-8", watching.signal);

    await store.refreshWatched();
    assert.deepEqual(state.loads[1], ["FBX-1"]);
    state.now += ABSENT_FRESH_MS + 1;
    await store.refreshWatched();
    assert.deepEqual(state.loads[2], ["FBX-1", "UTF-8"]);
    watching.abort();
  });

  it("garde le dernier état connu quand Tadah tombe", async () => {
    const { state, store } = setup();
    await store.read(["FBX-1"]);
    state.failure = new TadahError("Tadah a répondu 502");
    state.now += FRESH_MS + 1;
    await store.read(["FBX-1"]);
    await settle();
    assert.deepEqual((await store.read(["FBX-1"]))["FBX-1"], { outcome: "found", ticket: ticket("FBX-1", "TODO") });
    assert.deepEqual(state.changes, []);
  });

  it("dit pourquoi une ref jamais lue est indisponible, sans marteler Tadah, puis se rattrape", async () => {
    const { state, store } = setup();
    state.failure = new TadahError("Tadah refuse le jeton d'API (401)");
    const unavailable = { outcome: "unavailable", message: "Tadah refuse le jeton d'API (401)" };
    assert.deepEqual((await store.read(["FBX-1"]))["FBX-1"], unavailable);
    assert.deepEqual((await store.read(["FBX-1"]))["FBX-1"], unavailable);
    assert.equal(state.loads.length, 1);

    state.failure = null;
    store.watch("FBX-1", new AbortController().signal);
    await store.refreshWatched();
    assert.deepEqual(state.changes, [["FBX-1"]]);
    assert.equal((await store.read(["FBX-1"]))["FBX-1"]?.outcome, "found");
  });

  it("regroupe les demandes arrivées pendant une lecture", async () => {
    const { state, store } = setup();
    await Promise.all([store.read(["FBX-1"]), store.read(["FBX-2"]), store.read(["FBX-3"])]);
    assert.deepEqual(state.loads, [["FBX-1"], ["FBX-2", "FBX-3"]]);
  });

  it("oublie tout au reset, y compris une lecture partie avant", async () => {
    const { state, store } = setup();
    await store.read(["FBX-1"]);
    state.statuses.set("FBX-1", "IN_QA");
    state.now += FRESH_MS + 1;
    let open = () => {};
    state.gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    await store.read(["FBX-1"]); // relance en arrière-plan, retenue par la porte
    store.reset();
    const pending = store.read(["FBX-1"]);
    state.statuses.set("FBX-1", "IN_PROD");
    open();
    const row = (await pending)["FBX-1"];
    assert.equal(row?.outcome === "found" && row.ticket.status, "IN_PROD");
    assert.deepEqual(state.changes, []);
    assert.equal(state.loads.length, 3);
  });
});
