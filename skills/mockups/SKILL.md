---
name: mockups
description: Dessiner des maquettes fil de fer (wireframes) d'écrans, de parcours et de composants avec la commande `bb mockups` et la page « Mockups » de la sidebar bb, pour vérifier la faisabilité ergonomique d'une fonctionnalité avant de la coder. À utiliser quand l'utilisateur demande une maquette, un wireframe, un mockup, un zoning, un prototype d'écran, « à quoi ça ressemblerait », comment enchaîner des écrans, où placer une action, ou veut éprouver l'ergonomie d'une fonctionnalité complexe ; et quand il parle de ses retours sur une maquette.
---

# Mockups

Une **maquette** est un texte indenté qui décrit des **écrans** faits
d'éléments (barres, listes, tableaux, champs, boutons…). La page **Mockups**
de la sidebar le dessine en fil de fer gris, à la taille réelle de l'appareil,
et le rend cliquable : les éléments qui portent `-> ecran` mènent à cet écran.
Les **notes** (pastilles numérotées) portent les questions d'ergonomie ; les
**retours** sont ce que l'utilisateur écrit dans la page.

Les maquettes vivent dans le stockage du plugin, pas dans le dépôt. Chaque
enregistrement garde la version précédente.

## Commandes

| Commande | Effet |
| --- | --- |
| `bb mockups elements` | Le langage : tous les éléments, leurs options, la syntaxe. **À lire avant d'écrire.** |
| `bb mockups check --file m.txt` | Vérifie un source sans l'enregistrer : écrans, liens, notes, problèmes. |
| `bb mockups save <id> --file m.txt` | Crée ou remplace la maquette `<id>` (projet bb du thread par défaut, `--project` sinon). |
| `bb mockups list` | Les maquettes enregistrées. |
| `bb mockups show <id>` | Résumé : écrans, liens entrants/sortants, notes, retours, problèmes. `--source` pour le texte. |
| `bb mockups feedback <id>` | Les retours de l'utilisateur à traiter (`--all` : aussi les traités). |
| `bb mockups resolve <id> <retour>` | Marque un retour traité. |
| `bb mockups history <id>` / `restore <id> <n>` | Versions précédentes. |
| `bb mockups delete <id>` | Supprime (demander d'abord). |

`--file` est lu sur la machine du serveur bb. Si ça échoue (thread sur une
autre machine) : `--source "$(cat m.txt)"`. Écrire le source dans un fichier
de `$BB_THREAD_STORAGE` (pas dans le dépôt), puis `check`, puis `save`.

## Le langage, en bref

```
mockup "Planifier une intervention"
> Ce que la maquette doit vérifier, en une ou deux phrases.

component CarteDemande ref statut
  card
    row align=between
      text "{ref}" bold
      badge "{statut}" warn
    text "3 ouvrages · 2 prestations" muted small

screen liste "Demandes à planifier" desktop
  note "Le conducteur arrive ici le matin, avec 10 à 30 demandes."
  header
    title "Planning"
    spacer
    search "Rechercher" w=240
    button "Planifier" primary -> planifier note="Actif seulement si une demande est cochée ?"
  row grow align=stretch
    sidebar w=300
      tabs "*À planifier" "En retard"
      use CarteDemande "BDC-0142" "À planifier" -> planifier hl
      use CarteDemande "BDC-0143" "Urgent" x3
    main
      row align=between
        steps "Commande" "*Planification" "Intervention"
        nav "Jour" "*Semaine" "Mois"
      gantt "Équipe A" "Équipe B" "*Équipe C" days=5 grow
        note "Glisser une carte sur une ligne : faisable sur tablette ?"

screen planifier "Planifier" extends=liste
  drawer "Planifier BDC-0142"
    select "Équipe" value="Équipe C"
    date "Le" value="12/11/2026"
    table "Ouvrage" "Prestation" "Durée"
      tr "Rue des Lilas" "Marquage" "2 h"
      tr "Av. Foch" "Signalisation" "1 h 30" note="Une ligne par ouvrage × prestation : trop long à 40 lignes ?"
    row align=end
      button "Annuler" ghost -> back
      button "Planifier" primary -> liste
```

- Une ligne = un élément ; l'indentation (2 espaces) dit qui contient quoi.
- `"texte"` = libellés ; `cle=valeur` = options ; mots seuls = drapeaux
  (`primary`, `muted`, `grow`, `hl`…) ; `-> ecran` = lien (`-> back` revient) ;
  `x3` répète ; `//` commente.
- `*` devant un libellé de `tabs`, `nav`, `menu`, `steps`, `list` = l'actif.
- `note="…"` ou une ligne `note "…"` en enfant met une pastille numérotée ;
  `note "…"` directement sous `screen` est une note d'écran.
- `hl` surligne ce qui est nouveau ou en débat.
- `component Nom p1 p2` + `use Nom "v1" p2="v2"` : un bloc réutilisé ;
  `{p1}` y est remplacé ; `slot` reçoit les enfants du `use`.
- `screen b "…" extends=a` reprend tout l'écran `a` et y ajoute des éléments :
  la bonne façon de montrer une modale, un tiroir, un état sélectionné.
- Appareils : `desktop` (1280), `laptop` (1440), `tablet` (820), `mobile` (390).

Liste complète des éléments : `bb mockups elements`.

## Démarche : vérifier la faisabilité ergonomique

Le but n'est pas un joli écran mais de **voir si l'usage tient** : où
l'utilisateur clique, combien d'étapes, ce qu'il voit en même temps, ce qui
déborde.

1. **Comprendre le métier avant de dessiner.** Lire le code, le MCD
   (`bb mcd`), les docs du dépôt. Écrire en une phrase la tâche principale,
   qui la fait, sur quel appareil, à quelle fréquence, et avec quel volume
   (5 lignes ou 500 ?).
2. **Dessiner le parcours, pas un écran.** Un écran par étape, reliés par
   des `->`. Montrer modales et tiroirs avec `extends=`. Les écrans sans lien
   entrant ou sortant sont signalés par `check` : c'est souvent un trou dans
   le parcours.
3. **Utiliser de vrais libellés et des volumes réalistes** (`x8`, `rows=12`,
   des références plausibles). Un écran vide ment sur la densité.
4. **Montrer les états qui comptent** : vide (`empty`), erreur
   (`input … error="…"`), chargement (`skeleton`), conflit, succès (`toast`).
   Les faire en écrans `extends=` quand ils changent l'écran.
5. **Poser les questions en notes**, là où elles se posent : un choix
   d'interaction, un risque (trop de colonnes, action cachée, double saisie),
   une hypothèse à valider. Une note dit le doute, pas la description de
   l'élément. 3 à 8 notes par écran au plus.
6. **Proposer des variantes** quand le choix n'est pas évident : deux
   écrans `liste-a` / `liste-b`, ou deux maquettes, et dire ce que chacune
   optimise.
7. `check`, corriger, `save`. Dire à l'utilisateur d'ouvrir la page
   **Mockups** (prototype, puis « Inspecter » pour laisser des retours sur un
   élément), et résumer en quelques lignes : le parcours, les choix faits,
   les questions ouvertes.

## Traiter les retours

Quand l'utilisateur dit avoir commenté une maquette (ou au début d'une
reprise) : `bb mockups feedback <id>`. Chaque retour donne l'écran,
l'élément et sa ligne dans le source. Lire le source (`bb mockups show <id>
--source`), modifier, `save`, puis `bb mockups resolve <id> <retour>` pour
chaque retour traité. Si un retour appelle une décision, la poser à
l'utilisateur plutôt que de trancher.

Ne pas écraser une modification faite dans la page : relire le source avant
de le réécrire (la page et l'agent écrivent le même texte).

## Montrer une maquette dans le chat

Un bloc de code ` ```mockup ` dans une réponse s'affiche en fil de fer
cliquable dans le chat, avec un bouton « Enregistrer ». Bien pour une
esquisse rapide ou pour comparer deux variantes côte à côte ; pour un parcours
complet qu'on va itérer, préférer `bb mockups save`.

## Limites

Un fil de fer ne dit rien des couleurs, de la typo ou des animations. La mise
en page est un flux (lignes, colonnes, grilles), pas un placement libre au
pixel. Le glisser-déposer, le survol ou les raccourcis se décrivent en notes.
