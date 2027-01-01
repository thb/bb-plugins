Un front React de 300 fichiers ne se comprend pas en les ouvrant un par un.
Front le montre écran par écran, dans l'ordre où on pense une UI React :
d'abord l'URL, puis les composants, puis l'état, puis les données.

## Ce que ça donne

- Une page **Front** dans la sidebar. À gauche, les fonctionnalités (une par
  dossier `src/features/*`, plus celles qu'on enregistre) et toutes les routes.
- Cinq onglets par fonctionnalité :
  1. **Route** : l'URL, la chaîne de layouts, la garde `beforeLoad`, ce qui
     est préchargé, les search params validés par zod.
  2. **Composants** : l'arbre de rendu, avec des badges qui disent d'où chaque
     composant tient ses données (URL, query, mutation, hook maison, état
     local, effet), les props transmises telles quelles et les callbacks qui
     remontent. Les composants des autres fonctionnalités sont repliés.
  3. **État** : les trois maisons de l'état — l'URL, le cache serveur
     (chaque query avec sa clé, son endpoint, qui la lit et qui l'invalide),
     les `useState`.
  4. **Données** : la boucle complète, de l'endpoint au composant pour lire,
     du composant à l'invalidation pour écrire.
  5. **Diagnostics** : caches dupliqués sur un même endpoint, invalidations
     qui ne visent rien, mutations sans rafraîchissement, état recopié dans
     un effet, appels API dans un composant, props transmises sur plusieurs
     étages, code et types dupliqués, dossiers qui s'importent l'un l'autre.
     Chacun dit pourquoi c'est un problème et comment on le simplifie.
- Un clic sur un composant ouvre son détail : props, parents, enfants, hooks,
  état, effets, endpoints, diagnostics, et son code surligné.
- Pour les agents : `bb front show`, `bb front symbol`, `bb front smells` et
  une skill qui explique comment présenter une fonctionnalité à un dev.

## Comment ça marche

Le plugin lit `src/**/*.{ts,tsx}` sur la machine du projet avec le parseur
TypeScript, sans lancer l'app ni vérifier les types. Il résout les imports
(alias du tsconfig, chemins relatifs, index, réexports) pour relier chaque
`<Composant />`, chaque `useXxx()` et chaque `xxxQueryOptions` à sa
définition. Il comprend le routage par fichiers de TanStack Router et les
conventions de TanStack Query (`queryOptions`, `useQuery`, `useMutation`,
`invalidateQueries`, `setQueryData`).

## Limites

Lecture statique : un composant choisi dynamiquement ou une clé de query
calculée loin de sa définition peuvent manquer. L'interface est en français.
