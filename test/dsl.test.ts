import { test } from "node:test";
import assert from "node:assert/strict";
import { flowGaps, flowLinks, parseMockup, summarize, tokenize, walk } from "../dsl.ts";

const SAMPLE = `
mockup "Planification"
> Vérifier qu'on planifie sans quitter la liste.

component Carte ref statut
  card
    text "{ref}" bold
    badge "{statut}" warn
    slot

screen liste "Demandes" desktop
  note "Le conducteur arrive ici le matin."
  header
    title "Planning"
    spacer
    button "Planifier" primary -> planifier note="Grisé sans sélection ?"
  row grow
    sidebar w=280
      search "Filtrer"
      use Carte "BDC-1" "À planifier" -> detail
        text "3 ouvrages" muted
      use Carte ref="BDC-2" x3
    main
      tabs "Jour" "*Semaine"
      calendar week grow
        note "Glisser une carte sur un jour ?"

screen detail "Détail" mobile
  button "Retour" -> back
  modal "Confirmer"
    button "OK" -> liste

screen planifier "Planifier" extends=liste
  drawer "Planifier BDC-1"
    select "Équipe"
    button "Valider" primary -> nulle_part
`;

test("tokenize : chaînes, clés, liens, commentaires", () => {
  const { tokens, error } = tokenize(`button "Dire \\"oui\\"" primary w=120 note='a b' -> detail // fin`);
  assert.equal(error, null);
  assert.deepEqual(tokens, [
    { type: "word", value: "button" },
    { type: "str", value: 'Dire "oui"' },
    { type: "word", value: "primary" },
    { type: "kv", key: "w", value: "120" },
    { type: "kv", key: "note", value: "a b" },
    { type: "link", target: "detail" },
  ]);
  assert.equal(tokenize(`text "ouvert`).error, "guillemet non fermé");
});

test("parse : écrans, composants, calques, notes, liens", () => {
  const doc = parseMockup(SAMPLE);
  assert.equal(doc.title, "Planification");
  assert.equal(doc.description, "Vérifier qu'on planifie sans quitter la liste.");
  assert.deepEqual(
    doc.screens.map((screen) => [screen.id, screen.device, screen.width]),
    [
      ["liste", "desktop", 1280],
      ["detail", "mobile", 390],
      ["planifier", "desktop", 1280],
    ],
  );
  const [liste, detail, planifier] = doc.screens;
  assert.deepEqual(liste!.notes, ["Le conducteur arrive ici le matin."]);

  // Composant : paramètres substitués, slot rempli, lien posé sur la racine.
  const cards: string[][] = [];
  walk(liste!.children, (node) => {
    if (node.kind === "card") cards.push([node.from ?? "", node.link ?? "", String(node.repeat), node.children.map((child) => child.labels[0] ?? "").join("|")]);
  });
  assert.deepEqual(cards, [
    ["Carte", "detail", "1", "BDC-1|À planifier|3 ouvrages"],
    ["Carte", "", "3", "BDC-2|{statut}"],
  ]);

  // Notes numérotées dans l'ordre de lecture.
  const numbered: Array<[string, number]> = [];
  walk(liste!.children, (node) => {
    if (node.noteNumber !== null) numbered.push([node.kind, node.noteNumber]);
  });
  assert.deepEqual(numbered, [
    ["button", 1],
    ["calendar", 2],
  ]);

  // Calques sortis de l'arbre ; extends hérite du contenu.
  assert.equal(detail!.overlays[0]?.kind, "modal");
  assert.equal(detail!.children.length, 1);
  assert.equal(planifier!.overlays[0]?.kind, "drawer");
  assert.equal(planifier!.children.length, liste!.children.length);

  // Lien cassé signalé.
  assert.ok(doc.diagnostics.some((diagnostic) => diagnostic.message.includes("nulle_part")));
  assert.ok(!doc.diagnostics.some((diagnostic) => diagnostic.level === "error"));

  const links = flowLinks(doc);
  assert.ok(links.some((link) => link.from === "liste" && link.to === "planifier"));
  assert.deepEqual(flowGaps(doc).unreachable, []);
  const text = summarize(doc);
  assert.match(text, /■ liste — Demandes/);
  assert.match(text, /① button « Planifier »/);
});

test("parse : erreurs", () => {
  const doc = parseMockup(`button "hors écran"\nscreen "sans id"\nscreen a "A"\nscreen a "A bis"\nscreen b "B" extends=c`);
  const messages = doc.diagnostics.filter((d) => d.level === "error").map((d) => d.message);
  assert.equal(messages.length, 4);
  assert.match(messages[0]!, /hors d'un écran/);
  assert.match(messages[1]!, /id attendu/);
  assert.match(messages[2]!, /deux fois/);
  assert.match(messages[3]!, /écran inconnu/);
});

test("parse : élément inconnu et feuille avec enfants", () => {
  const doc = parseMockup(`screen a "A"\n  bouton "x"\n  button "y"\n    text "z"`);
  const warnings = doc.diagnostics.map((d) => d.message);
  assert.ok(warnings.some((message) => message.includes("élément inconnu « bouton »")));
  assert.ok(warnings.some((message) => message.includes("ses enfants sont ignorés")));
});

test("extends en boucle", () => {
  const doc = parseMockup(`screen a "A" extends=b\nscreen b "B" extends=a`);
  assert.ok(doc.diagnostics.some((d) => d.message.includes("boucle")));
});
