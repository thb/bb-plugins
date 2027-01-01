# bb-sections

La liste de threads de [bb](https://getbb.app), dans laquelle chaque section ouvre
Nouveau thread sur son propre projet et son propre modèle.

Dans bb, le « + » d'une section ouvre Nouveau thread sur le dernier projet
utilisé. Avec ce plugin, chaque section a des défauts :

- un **projet** (ou le dossier Personal) ;
- un **fournisseur, un modèle et un niveau de raisonnement**, appliqués au
  sélecteur de modèle du nouveau thread ;
- un **projet Tadah** (sa clé, ex. `FBX`), que les agents lisent pour savoir
  dans quel board chercher les tickets du thread.

Un champ absent garde le choix habituel de bb. Tout le reste est identique à la
liste de bb : mêmes sections, même organisation, mêmes badges de plugins.

## Installer

```sh
bb marketplace add git:github.com/thb/bb-plugins@main
bb plugin install sections@thb-plugins
```

Tant que la liste de threads est réglée sur Automatique, bb prend celle-ci dès
l'installation. Au premier démarrage, le plugin recopie les réglages de la liste
intégrée (ordre des sections, sections repliées…).

## Régler les sections

```sh
bb sections defaults list
bb sections defaults set ROADMAPPER --project roadmapper \
  --provider claude-code --model claude-opus-5-5 --reasoning high --tadah RM
bb sections defaults unset ROADMAPPER --model
bb sections defaults show            # la section du thread courant
```

Une section ou un projet se désigne par son id ou par son nom, sans tenir compte
de la casse ni des accents. `personal` désigne le dossier Personal.

Les préférences d'affichage se règlent avec `bb sections prefs list|get|set|reset`.

Pour revenir à la liste de bb :
`bb settings ui set sidebar.threadListProvider thread-list/thread-list`.

## Comment ça marche

bb n'offre aucun point d'extension sur le « + » d'une section : le seul moyen
est de remplacer toute la liste (`experimental_threadList`). Le plugin reprend
donc la liste intégrée de bb, son bundle `builtin:thread-list`.
`scripts/vendor.mjs` la recopie dans `vendor/thread-list.js` et la modifie à
quatre endroits :

1. l'id du plugin sur l'élément racine, qui sert à cloisonner le CSS ;
2. les clés des actions « Déplacer » et « Personnaliser les actions » ;
3. le « + » de section, qui passe par `src/section-defaults.tsx` ;
4. le composant de la liste, enveloppé pour appliquer le modèle avec
   `composer.setSelection` une fois l'écran Nouveau thread ouvert.

Le serveur (`server.ts`) garde les préférences de la liste avec le même contrat
RPC que celui de bb, et ajoute la table des défauts par section.

## Après une mise à jour de bb

La copie correspond à la version de bb indiquée dans `vendor/SOURCE.json`. Pour
la resynchroniser :

```sh
npm run vendor      # recopie la liste depuis /Applications/bb.app
bb plugin build
bb plugin reload sections
```

Chaque modification doit trouver son motif une seule fois. Si bb a changé ce
code, `npm run vendor` s'arrête au lieu de produire une liste qui aurait perdu
la fonctionnalité sans rien dire : il faut alors adapter le motif dans
`scripts/vendor.mjs`.

## Licence

MIT. `vendor/thread-list.js` est une copie modifiée du code de bb, sous la
licence MIT de bb : voir [LICENSE](LICENSE).
