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

Le catalogue ne contient que des métadonnées : chaque entrée pointe vers les
tags `vX.Y.Z` du dépôt du plugin. Une nouvelle version publiée dans la plage
`^0.1.0` arrive sans toucher à ce fichier (`bb plugin update`).
