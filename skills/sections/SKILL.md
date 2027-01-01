---
name: sections
description: "Régler le projet, le modèle et le projet Tadah par défaut de chaque section de la sidebar bb avec `bb sections defaults`, et savoir à quel projet Tadah se rattache le thread courant. À utiliser quand l'utilisateur veut qu'une section ouvre Nouveau thread sur un projet ou un modèle, quand il crée une section, ou quand un agent doit savoir dans quel board Tadah chercher les tickets du thread."
---

# Sections : les défauts de chaque section

Le plugin Sections remplace la liste de threads de bb par une copie de la liste
intégrée. Une seule différence : le « + » d'une section ouvre Nouveau thread sur
le projet par défaut de la section, puis choisit son fournisseur, son modèle et
son niveau de raisonnement. Un champ absent garde le choix habituel de bb : le
dernier projet, le modèle par défaut.

```sh
bb sections defaults list [--json]            # toutes les sections et leurs défauts
bb sections defaults set <section> [--project <id|nom|personal>] \
  [--provider <id>] [--model <id>] [--reasoning <niveau>] [--tadah <CLÉ>]
bb sections defaults unset <section> [--project] [--model] [--tadah] [--all]
bb sections defaults show [--thread <id>] [--json]   # la section du thread courant
```

`<section>` est l'id (`sec_…`) ou le nom, sans tenir compte de la casse ni des
accents. `set` garde les champs non passés. `--model` et `--reasoning`
demandent un `--provider` (`claude-code`, `codex`…). Les modèles disponibles
sont ceux du sélecteur de modèle de bb.

`--tadah` rattache la section à un projet Tadah par sa clé (`FBX`, `SGR`…). Un
agent qui travaille dans un thread lit `bb sections defaults show --json` pour
savoir dans quel board Tadah chercher ou créer ses tickets.

Les préférences d'affichage de la liste (organisation, tri, sections repliées…)
se règlent avec `bb sections prefs list|get|set|reset`, comme
`bb thread-list prefs` pour la liste intégrée. Au premier démarrage, le plugin
recopie celles de la liste intégrée.

Pour revenir à la liste intégrée :
`bb settings ui set sidebar.threadListProvider thread-list/thread-list`, et
`sections/thread-list` pour revenir à celle-ci.

Après une mise à jour de bb, le plugin garde l'ancienne copie de la liste.
Pour la resynchroniser : dans le dépôt du plugin, `npm run vendor`, puis
`bb plugin build` et `bb plugin reload sections`. Si `npm run vendor` s'arrête
sur un motif introuvable, c'est que bb a modifié ce code : il faut adapter le
motif dans `scripts/vendor.mjs`.
