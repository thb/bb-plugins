# bb-plugin-tadah

Plugin [bb](https://getbb.app) : le ticket [Tadah](https://tadah.dev) de chaque
thread en badge dans la sidebar, à la couleur de son statut.

Voir [PLUGIN_OVERVIEW.md](PLUGIN_OVERVIEW.md) pour ce que fait le plugin.

## Installation

```sh
npm install
bb plugin install .
bb plugin config tadah set apiToken tdh_…     # ou Settings → Installed plugins → Tadah
bb settings experiment threadRowMetadata true
bb thread-list prefs set showRowMetadata true
```

Réglages : `apiToken` (secret, obligatoire), `apiUrl` (par défaut
`https://api.tadah.dev`), `appUrl` (pour le lien « Ouvrir dans Tadah », par
défaut `https://tadah.dev`) et `pollMinutes` (délai entre deux relectures de
tous les tickets affichés, 5 par défaut).

## Rattacher un thread à ses tickets

```sh
bb tadah link SGR-129                      # le thread courant
bb tadah link RST-56 RST-51 --thread thr_… # un autre thread, plusieurs tickets
bb tadah show --thread thr_…
bb tadah unlink --thread thr_…
```

Le rattachement vit dans les métadonnées du thread (`{ "refs": [...] }`, espace
`tadah`) et l'emporte sur la ref du titre ou de la branche.

## Développement

```sh
bb plugin dev        # rebuild + reload à chaque sauvegarde
npm run typecheck
npm test
```

| Fichier | Rôle |
| --- | --- |
| `refs.ts` | Lit les refs (`FBX-12`) dans un rattachement, un titre ou un nom de branche. |
| `contract.ts` | Contrat RPC : `tickets` (une ref → sa ligne), `ticket` (le contenu d'un ticket) et `links` (un thread → ses refs). |
| `tadah.ts` | Appels au serveur MCP de Tadah et mémoire des tickets. |
| `server.ts` | Réglages, RPC, commande `bb tadah`, relecture périodique tant que la sidebar affiche des badges, et relecture des tickets d'un thread quand son agent rend la main. |
| `app.tsx` | Les badges (`experimental_threadRowMetadata`), l'action de thread « Ouvrir le ticket » et l'onglet. |
| `ticket-panel.tsx` | L'onglet « ticket » du panneau de droite (`experimental_tab`). |
| `format.ts`, `status.ts` | Mise en forme (durées, dates, liens de tâche) et couleurs des statuts. |

La sidebar n'a pas de panneau à elle : un clic sur un badge lance l'action de
thread « Ouvrir le ticket », dont le `run` reçoit le panneau du thread affiché.
Pour le badge d'un autre thread, l'action affiche d'abord ce thread, puis
n'ouvre l'onglet qu'une fois le panneau passé à ce thread (sa liste d'onglets
change, 1 s au plus).

Tadah n'ouvre pas son API REST aux jetons : le plugin appelle les tools
`list_projects`, `list_items` et `get_item` de son serveur MCP (`POST /mcp`).
La liste d'un board pèse jusqu'à 200 Ko : elle ne sert qu'à lire d'un coup
plusieurs tickets du même board ; un ou deux tickets se lisent par `get_item`.
