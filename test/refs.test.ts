import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { extractRefs, linkedRefsOf, parseLinkedRefs, refProjectKey, threadRefs } from "../refs.ts";

describe("extractRefs", () => {
  it("lit la ref en tête, en fin ou au milieu d'un titre", () => {
    assert.deepEqual(extractRefs("FBX-119 — Audit d'activité des SMEs testeuses (v4)"), ["FBX-119"]);
    assert.deepEqual(extractRefs("RM-50 · Pigeon TP 8/8 · Bascule"), ["RM-50"]);
    assert.deepEqual(extractRefs("TELL vs LISA — rapport partenaires (FBX-120)"), ["FBX-120"]);
    assert.deepEqual(extractRefs("SBTPC-4 : export"), ["SBTPC-4"]);
  });

  it("garde l'ordre, sans doublon, trois refs au plus", () => {
    assert.deepEqual(extractRefs("SGR-12 puis SGR-13, encore SGR-12, TDH-1 et TDH-2"), ["SGR-12", "SGR-13", "TDH-1"]);
  });

  it("ignore ce qui n'est pas une ref", () => {
    assert.deepEqual(extractRefs("[tadah] PM"), []);
    assert.deepEqual(extractRefs("fbx-12 en minuscules"), []);
    assert.deepEqual(extractRefs("A-1, TROPLONGUE-3, FBX-0, FBX-012, XFBX-12a"), []);
    assert.deepEqual(extractRefs("Import BDC — le BDC 2026-12358"), []);
  });
});

describe("refProjectKey", () => {
  it("rend la clé du board, ou null", () => {
    assert.equal(refProjectKey("FBX-12"), "FBX");
    assert.equal(refProjectKey("V2-3"), "V2");
    assert.equal(refProjectKey("FBX-12 "), null);
    assert.equal(refProjectKey("fbx-12"), null);
  });
});

describe("threadRefs", () => {
  it("préfère le titre à la branche", () => {
    assert.deepEqual(
      threadRefs({ displayTitle: "SGR-129 · Import BDC", environment: { branchName: "bb/tdh-73-crm" } }),
      ["SGR-129"],
    );
  });

  it("retombe sur la branche quand le titre n'a pas de ref", () => {
    assert.deepEqual(
      threadRefs({ displayTitle: "CRM : sélecteur de company", environment: { branchName: "bb/tdh-73-crm-selecteur-thr_7gh628x6cj" } }),
      ["TDH-73"],
    );
    assert.deepEqual(threadRefs({ displayTitle: "Sans ticket", environment: { branchName: "feat/photos-horodatage" } }), []);
    assert.deepEqual(threadRefs({ displayTitle: "Sans environnement", environment: null }), []);
  });
});

describe("rattachement explicite", () => {
  it("l'emporte sur le titre et la branche, avec toutes ses refs", () => {
    const thread = { displayTitle: "Manuel utilisateur : suivre FBX-106", environment: { branchName: "bb/tdh-73-crm" } };
    assert.deepEqual(threadRefs(thread, ["FBX-114"]), ["FBX-114"]);
    assert.deepEqual(threadRefs(thread, ["SGR-110", "SGR-109", "SGR-111", "SGR-112", "SGR-113"]).length, 4);
    assert.deepEqual(threadRefs(thread, []), ["FBX-106"]);
  });

  it("valide les refs d'un rattachement", () => {
    assert.deepEqual(parseLinkedRefs(["sgr-129", " RST-51 ", "SGR-129"]), { refs: ["SGR-129", "RST-51"] });
    assert.deepEqual(parseLinkedRefs(["SGR-129", "pas une ref"]), { invalid: "pas une ref" });
    assert.ok("invalid" in parseLinkedRefs(["A-1", "B2-2", "C3-3", "D4-4", "E5-5"].map((ref) => `X${ref}`)));
  });

  it("lit les métadonnées d'un thread sans se fier à leur forme", () => {
    assert.deepEqual(linkedRefsOf({ refs: ["SGR-129", "RST-51"] }), ["SGR-129", "RST-51"]);
    assert.deepEqual(linkedRefsOf({ refs: ["SGR-129", 12] }), []);
    assert.deepEqual(linkedRefsOf({ refs: "SGR-129" }), []);
    assert.deepEqual(linkedRefsOf({}), []);
    assert.deepEqual(linkedRefsOf(null), []);
  });
});
