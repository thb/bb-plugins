# bb-plugins

Le catalogue de mes plugins [bb](https://getbb.app).

```sh
bb marketplace add git:github.com/thb/bb-plugins@main
```

Les plugins apparaissent ensuite dans la boutique de bb.

| Plugin | Ce qu'il fait | Code |
| --- | --- | --- |
| MCD | Le modèle de données d'une app Rails par fonctionnalité, en diagramme de classes | [thb/bb-mcd](https://github.com/thb/bb-mcd) |
| Cartographie | Working dirs, worktrees, branches et ports de chaque projet bb | [thb/bb-cartographie](https://github.com/thb/bb-cartographie) |
| Front | Le front React (TanStack Router + Query) d'une app, fonctionnalité par fonctionnalité : routes, composants, état, données | [plugins/front](plugins/front) |
| Mockups | Maquettes fil de fer : écrans, composants, parcours cliquables, notes d'ergonomie et retours | [plugins/mockups](plugins/mockups) |
| Tadah | Le ticket Tadah de chaque thread en badge dans la sidebar, à la couleur de son statut | [plugins/tadah](plugins/tadah) |
| Sections | La liste de threads où chaque section ouvre Nouveau thread sur son projet, son modèle et son projet Tadah | [plugins/sections](plugins/sections) |

MCD et Cartographie ont leur propre dépôt, avec des tags `vX.Y.Z`. Les autres
plugins vivent dans ce dépôt, sous `plugins/<nom>`, avec des tags
`<nom>/vX.Y.Z` (par exemple `sections/v0.1.0`). Une nouvelle version publiée
dans la plage `^0.1.0` arrive sans toucher au catalogue (`bb plugin update`).

Publier une version d'un plugin de ce dépôt :

```sh
# version bumpée dans plugins/<nom>/package.json, puis :
git tag <nom>/v0.1.1 && git push origin main <nom>/v0.1.1
```
