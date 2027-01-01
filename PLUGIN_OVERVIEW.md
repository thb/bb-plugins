Le ticket Tadah de chaque thread, en badge dans la sidebar, à la couleur de
son statut.

## Ce que tu as

- Sous le titre de chaque thread rattaché à un ticket, un badge avec sa ref
  (`FBX-119`) coloré comme dans Tadah : jaune TODO, violet IN DESIGN, bleu
  IN DEV, turquoise IN Q/A, vert IN PROD, gris WAITING, rouge REDO.
- Au survol, le statut et le titre du ticket. Un clic sur le badge ouvre le
  ticket dans le panneau de droite, comme dans Tadah : statut, board et
  section, estimé, temps passé, dates, et les notes en markdown, avec un lien
  « Ouvrir dans Tadah ». Pour le badge d'un autre thread, bb affiche d'abord ce
  thread. Le même onglet s'ouvre depuis le menu d'un thread (« Ouvrir
  SGR-129 ») ou le bouton + du panneau (« Ticket Tadah »).
- Un badge qui suit le ticket : il change de couleur dès que l'agent du
  thread rend la main, et sinon dans les cinq minutes qui suivent un
  changement de statut dans Tadah (délai réglable).

- Une commande `bb tadah link` pour rattacher un thread à ses tickets (quatre
  au plus, un badge chacun) : le titre du thread n'a plus à porter la ref.

## Comment ça marche

Les tickets d'un thread sont ceux de son rattachement (`bb tadah link
SGR-129`), gardé avec le thread. Sans rattachement, le plugin lit la ref dans
le titre (`SGR-129 · Import BDC`, `… (FBX-120)`), sinon dans le nom de la
branche (`bb/tdh-73-…`). Il demande ensuite le statut à Tadah et garde le
dernier état connu : la sidebar s'affiche sans
attendre Tadah. Un thread sans ref, ou dont la ref n'existe pas dans Tadah,
n'a pas de badge. Le plugin ne modifie rien dans Tadah.

## Pré-requis

- Un jeton d'API Tadah (`tdh_…`, Tadah → Settings → Integrations), à coller
  dans les réglages du plugin. Il reste sur le serveur bb.
- La ligne de métadonnées de la sidebar : l'expérience `threadRowMetadata`
  et l'option Organize → Rows → Metadata.
