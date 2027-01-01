---
name: front
description: Comprendre le front React (TanStack Router + Query) d'une app fonctionnalité par fonctionnalité, façon « Thinking in React » — routes, arbre de composants, où vit l'état (URL / cache serveur / useState), flux des données (queryOptions, hooks, mutations, invalidations) et diagnostics (doublons, prop drilling, état dérivé, caches dupliqués…) — avec la commande `bb front` et la page « Front » de la sidebar bb. À utiliser quand l'utilisateur veut expliquer ou explorer un front React, voir les composants d'un écran (le planning, la liste des demandes…), comprendre d'où vient une donnée, trouver du code dupliqué ou trop complexe, ou définir des « fonctionnalités » front.
---

# Front

Le plugin Front lit le `src/` d'un front React sans le lancer (parseur
TypeScript, rien n'est exécuté ni modifié) et en tire, pour chaque
fonctionnalité, cinq vues qui suivent « Thinking in React » :

1. **Route** — l'URL, le fichier `src/routes/…`, la chaîne de layouts
   (`__root › _auth › …`), `beforeLoad` / redirections, `loader`, ce qui est
   préchargé, les params et les search params validés (l'état dans l'URL).
2. **Composants** — l'arbre de rendu depuis le composant de la route.
   Badges : `URL` lit/écrit l'URL, `Q` useQuery, `M` useMutation, `H` hook
   maison, `S` useState, `E` useEffect. `⇣ props` transmises telles quelles,
   `⇡ callbacks` (flux inverse). `si` = rendu conditionnel, `liste` = dans un
   `.map`.
3. **État** — URL (search params), serveur (queries : clé, endpoint,
   staleTime, qui lit, qui invalide), local (useState par composant).
4. **Données** — lire : endpoint → queryOptions/clé → hook maison →
   composants ; écrire : composant → mutation → endpoint → clés invalidées →
   queries rechargées.
5. **Diagnostics** — voir plus bas.

Une **fonctionnalité** est, par défaut, un dossier `src/features/<x>` (ses
points d'entrée sont les routes qui affichent un de ses composants). On peut
en enregistrer d'autres à partir de routes ou de composants : elles vivent
dans le stockage du plugin, jamais dans le dépôt.

## Commandes

| Commande | Effet |
| --- | --- |
| `bb front apps` | Les fronts React trouvés (id, chemin). |
| `bb front features <app>` | Fonctionnalités : ★ enregistrées, puis une par dossier `src/features/*`, avec leurs routes. |
| `bb front routes <app>` | Toutes les routes : URL, composant, layout / beforeLoad / loader, search params, fichier. |
| `bb front show <app> <fonctionnalité\|/url\|Composant> [routes\|tree\|state\|data\|smells]` | La fonctionnalité en texte, en entier ou une partie. Une URL (`/planning`) ou un nom de composant marche aussi. |
| `bb front symbol <app> <Nom>` | Un composant / hook / query : props, parents, hooks, état, effets, enfants, clé, endpoints, invalidations. |
| `bb front smells <app> [règle]` | Tous les diagnostics, ou ceux d'une règle. |
| `bb front save <app> '<json>'` | Enregistre une fonctionnalité. |
| `bb front delete <app> <id>` | Supprime une fonctionnalité enregistrée. |

`--json` donne une sortie JSON. Le JSON de `save` :

```json
{
  "id": "demandes",
  "name": "Liste et détail des demandes",
  "description": "Ce que couvre l'écran, en deux ou trois phrases, et où est la difficulté.",
  "entries": ["/demandes", "/demandes/$projectId"],
  "folders": ["projectSteps"]
}
```

`entries` : des URLs de route (`/planning`), des ids de route
(`/_auth/planning`) ou des noms de composants (`StepsProjectDetail`).
`folders` : les dossiers `src/features/*` qui « appartiennent » à la
fonctionnalité (les autres apparaissent repliés et étiquetés dans l'arbre).
Le même `id` remplace ; un id de dossier (`planning`) remplace la
fonctionnalité automatique du dossier.

## Expliquer une fonctionnalité à un dev

1. `bb front show <app> <fonctionnalité> routes` puis `tree` : partir de
   l'URL, descendre l'arbre, nommer les 3–5 blocs visuels.
2. `state` : pour chaque donnée affichée, dire où elle vit (URL, cache, local)
   et qui la change.
3. `data` : raconter la boucle lire → afficher → agir → invalider → relire
   sur un exemple concret (une mutation et les queries qu'elle recharge).
4. Renvoyer vers la page **Front** de la sidebar bb (onglets 1 à 5, clic sur
   un composant pour son code).

## Diagnostics (règles)

`big-component`, `many-states`, `derived-state` (useEffect qui recopie dans un
useState), `effect-fetch`, `many-effects`, `fetch-in-component` (appel API
hors hooks), `inline-query-key`, `untyped-query` (objet `{queryKey, queryFn}`
sans `queryOptions()`), `duplicate-endpoint` (même GET sous plusieurs clés :
caches qui divergent), `dead-invalidation` (racine de clé qu'aucune query
n'a), `mutation-no-invalidation`, `prop-drilling` (prop passée telle quelle
sur ≥ 2 étages), `many-props`, `duplicate-code` (corps identique),
`duplicate-name`, `duplicate-type`, `feature-cycle` (deux dossiers de
fonctionnalité qui s'importent), `unused-export`.

Ce sont des signaux : vérifier dans le code (`bb front symbol`) avant de
proposer une simplification, et dire pourquoi elle aide.

## Ajouter un front

Le plugin cherche, dans les dossiers des projets bb (le dossier, ses enfants
et petits-enfants), un `package.json` qui dépend de `react` avec un `src/`.
Pour un front ailleurs :

```
bb plugin config front set apps '{"mon-front": "~/code/mon-front"}'
```

Les alias d'import viennent de `compilerOptions.paths` (tsconfig, références
comprises) ; à défaut `@/` → `src/`.

## Limites

Lecture statique : un composant passé en variable (`const C = cond ? A : B`),
un rendu dynamique ou une clé de query calculée loin de sa définition peuvent
manquer. Les routes sont celles du routage par fichiers de TanStack Router
(`createFileRoute`). L'interface est en français.
