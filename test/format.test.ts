import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatDate, formatHours, plainTaskLinks, readRefParam, rowTickets } from "../format.ts";

describe("readRefParam", () => {
  it("ne garde qu'une ref valide", () => {
    assert.equal(readRefParam({ ref: "SGR-129" }), "SGR-129");
    assert.equal(readRefParam({ ref: "sgr-129" }), null);
    assert.equal(readRefParam({ ref: 12 }), null);
    assert.equal(readRefParam(null), null);
    assert.equal(readRefParam("SGR-129"), null);
  });
});

describe("rowTickets", () => {
  const found = (ref: string) => ({
    outcome: "found" as const,
    ticket: { ref, status: "TODO", title: ref, project: "P", archived: false },
  });
  const rows = { "A-1": { outcome: "absent" as const }, "B-2": found("B-2"), "C-3": found("C-3") };
  it("montre tous les tickets d'un rattachement, le premier connu sinon", () => {
    assert.deepEqual(rowTickets(["A-1", "B-2", "C-3"], true, rows).map((t) => t.ref), ["B-2", "C-3"]);
    assert.deepEqual(rowTickets(["A-1", "B-2", "C-3"], false, rows).map((t) => t.ref), ["B-2"]);
    assert.deepEqual(rowTickets(["B-2"], false, undefined), []);
  });
});

describe("plainTaskLinks", () => {
  it("remplace les liens de tâche Tadah par leur libellé", () => {
    assert.equal(
      plainTaskLinks("Voir [SGR-12 Import](task:3f2b6c1e-0000-4000-8000-000000000000) et [doc](https://x.dev)."),
      "Voir **SGR-12 Import** et [doc](https://x.dev).",
    );
  });
});

describe("formatHours", () => {
  it("écrit des heures décimales comme Tadah", () => {
    assert.equal(formatHours(0.75), "45 min");
    assert.equal(formatHours(2), "2h");
    assert.equal(formatHours(1.5), "1h30");
    assert.equal(formatHours(0.41666), "25 min");
    assert.equal(formatHours(null), null);
    assert.equal(formatHours(0), null);
  });
});

describe("formatDate", () => {
  it("lit un jour seul sans décalage de fuseau, et un horodatage", () => {
    assert.match(formatDate("2026-11-20")!, /^20 nov\.? 2026$/);
    assert.match(formatDate("2026-11-13T09:00:00.000Z")!, /^13 nov\.? 2026$/);
    assert.equal(formatDate(null), null);
    assert.equal(formatDate("n'importe quoi"), null);
  });
});
