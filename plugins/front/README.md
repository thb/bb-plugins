# bb-front

Plugin [bb](https://getbb.app) : le front React (TanStack Router + Query)
d'une app, fonctionnalité par fonctionnalité, lu comme dans « Thinking in
React » — route, arbre de composants, où vit l'état, flux des données, et ce
qui mérite d'être simplifié. Voir [PLUGIN_OVERVIEW.md](PLUGIN_OVERVIEW.md).

## Installer

```sh
bb marketplace add git:github.com/thb/bb-plugins@main
bb plugin install front@thb-plugins
```

Le plugin trouve les fronts React dans les dossiers des projets bb. Pour un
front ailleurs :

```sh
bb plugin config front set apps '{"mon-front": "~/code/mon-front"}'
```

## Utiliser

- Sidebar bb → **Front** : choisir une fonctionnalité (un dossier
  `src/features/*`, une route, ou une fonctionnalité enregistrée), parcourir
  les onglets 1 à 5, cliquer un composant pour son détail et son code.
- `bb front features <app>` · `bb front show <app> <fonctionnalité|/url> [routes|tree|state|data|smells]`
  · `bb front smells <app>` · `bb front save <app> '<json>'` — détail dans
  [skills/front/SKILL.md](skills/front/SKILL.md).

Lecture statique de `src/**/*.{ts,tsx}` avec le parseur TypeScript : rien
n'est exécuté, le code de l'app n'est jamais modifié. Les fonctionnalités
enregistrées vivent dans le stockage du plugin.

## Développer

```sh
npm install
npm test            # node:test sur analyze.ts et graph.ts
npm run typecheck
node --experimental-strip-types scripts/inspect.ts ~/code/mon-front               # résumé, sans bb
node --experimental-strip-types scripts/inspect.ts ~/code/mon-front planning tree # une fonctionnalité
node --experimental-strip-types scripts/inspect.ts ~/code/mon-front --smells
bb plugin build && bb plugin install . --yes      # puis : bb plugin reload front
```

| Fichier | Rôle |
| --- | --- |
| `analyze.ts` | Analyse des sources (pur) : symboles, rendus, hooks, queries, routes, résolution des imports |
| `reader.ts` | Lecture du disque : fichiers de `src`, alias tsconfig, package.json |
| `graph.ts` | Fonctionnalités, arbre, carte de l'état, flux des données, diagnostics (pur, partagé avec la page) |
| `contract.ts` | Types et contrat host ↔ serveur |
| `host.ts` | Découverte des fronts et lecture sur la machine (entrée host bb) |
| `server.ts` | RPC de la page, fonctionnalités enregistrées, CLI `bb front`, réglages |
| `app.tsx` | La page Front |
| `skills/front` | La skill pour les agents |

## Licence

MIT
