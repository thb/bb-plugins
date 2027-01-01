# bb-mockups

Plugin [bb](https://getbb.app) : des maquettes fil de fer (wireframes) d'écrans,
de parcours et de composants, dessinées par un agent dans un petit langage
texte, et parcourues dans bb comme un prototype cliquable.

Voir [PLUGIN_OVERVIEW.md](PLUGIN_OVERVIEW.md) pour ce que ça fait, et
[skills/mockups/SKILL.md](skills/mockups/SKILL.md) pour le langage et la
démarche.

## Fichiers

| Fichier | Rôle |
| --- | --- |
| `dsl.ts` | Le langage : lecture du source, composants, `extends`, calques, notes, diagnostics, résumé texte. Pur, partagé. |
| `render.tsx` | Le rendu fil de fer de chaque élément, les modes prototype / inspecter, la mise à l'échelle. |
| `app.tsx` | La page « Mockups » et le rendu des blocs ` ```mockup ` du chat. |
| `server.ts` | Stockage (maquettes, versions, retours), RPC de la page, commande `bb mockups`. |
| `test/dsl.test.ts` | Tests du langage. |

## Développer

```sh
npm install
npm test
npm run typecheck
bb plugin build && bb plugin install .
bb plugin dev        # reconstruit et recharge à chaque modification
```
