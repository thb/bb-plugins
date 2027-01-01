---
name: tadah-badges
description: Rattacher un thread bb à son ticket Tadah avec `bb tadah link`, pour que la sidebar affiche le badge du ticket (sa ref, colorée par son statut). À utiliser dès qu'on crée, lance ou renomme un thread qui travaille sur un ticket Tadah (FBX-12, SGR-129…), quand l'utilisateur demande pourquoi un thread n'a pas de badge ou une mauvaise couleur, ou pour configurer le jeton d'API Tadah du plugin.
---

# Badges de ticket Tadah

Le plugin Tadah affiche, sous le titre de chaque thread de la sidebar, la ref
de son ticket Tadah (`FBX-119`) à la couleur de son statut. Il lit Tadah, il
n'y écrit rien : pour changer un statut, utiliser les tools MCP de Tadah.

## Rattacher un thread à un ticket

Le badge porte la ref : le titre du thread ne la répète pas. Pour un thread
qui travaille sur un ticket, le rattacher et lui donner un titre sans ref :

```sh
bb tadah link SGR-129 --thread <thread-id>     # sans --thread : le thread courant
bb thread update <thread-id> --title "Import BDC : OCR du 2026-12358"
```

- La ref est la clé du board et le numéro : `FBX-12`, `RM-50`, `SBTPC-4`.
- Plusieurs tickets (quatre au plus) : `bb tadah link RST-56 RST-51`, un badge
  chacun. `link` remplace le rattachement précédent.
- `bb tadah show` affiche le rattachement et le statut des tickets ;
  `bb tadah unlink` le retire.
- Sans rattachement, le plugin retombe sur la première ref connue du titre
  (`SGR-129 · Import BDC`), sinon sur celle de la branche (`bb/tdh-73-…` →
  `TDH-73`). Un thread lancé avec la ref dans son titre a donc son badge tout
  de suite ; le rattacher avant de retirer la ref du titre.

## Lire un ticket

Un clic sur un badge ouvre le contenu du ticket dans le panneau de droite
(statut, dates, notes, lien vers Tadah), en lecture seule. Pour modifier le
ticket, passer par les tools MCP de Tadah ou par Tadah.

## Pas de badge ?

1. `bb plugin list` : le plugin `tadah` en `needs-configuration` n'a pas de
   jeton. L'utilisateur le colle dans Settings → Installed plugins → Tadah, ou
   lance `bb plugin config tadah set apiToken <jeton>` (jeton `tdh_…` créé dans
   Tadah → Settings → Integrations). Ne pas lui demander le jeton dans le chat.
2. La ligne de métadonnées doit être active :
   `bb settings experiment threadRowMetadata true` et
   `bb thread-list prefs set showRowMetadata true`.
3. `bb tadah show --thread <thread-id>` : le thread est-il rattaché, et que
   répond Tadah pour ses tickets ?
4. Demander au plugin ce qu'il voit pour une ref :

   ```sh
   echo '{"keys":["FBX-119"]}' > "$TMPDIR/keys.json"
   bb plugin rpc call tadah tickets --input-file "$TMPDIR/keys.json"
   ```

   `found` : le badge s'affiche ; `absent` : Tadah ne connaît pas cette ref ;
   `unavailable` : le message dit pourquoi (jeton refusé, Tadah injoignable).

Un changement de statut arrive sur le badge dès que l'agent du thread rend la
main, sinon dans les cinq minutes (réglage `pollMinutes`).
