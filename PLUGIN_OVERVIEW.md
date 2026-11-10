Avant de coder une fonctionnalité complexe, on la dessine en fil de fer pour
voir si l'usage tient : combien d'écrans, combien de clics, ce qui déborde.
Mockups fait dessiner ces maquettes par un agent, et te les fait parcourir
comme un prototype.

## Ce que ça donne

- Une page **Mockups** dans la sidebar. À gauche, les maquettes, par projet
  bb. En haut, les écrans. Au centre, l'écran en fil de fer gris, à la taille
  de l'appareil (ordinateur, tablette, mobile).
- Mode **Prototype** : un clic sur un bouton ou une ligne mène à l'écran
  suivant ; un clic dans le vide montre ce qui est cliquable.
- Mode **Inspecter** : un clic sélectionne un élément. Tu y laisses un
  **retour** que l'agent relit pour corriger la maquette.
- Les **notes** de l'agent (pastilles numérotées) marquent les questions
  d'ergonomie à trancher. La **vue d'ensemble** montre tous les écrans, leurs
  liens, et les écrans qu'aucun lien n'atteint.
- Le **source** s'édite dans la page, l'aperçu suit la frappe. Chaque
  enregistrement garde la version précédente.
- Dans le chat, un bloc ` ```mockup ` d'un agent s'affiche en fil de fer
  cliquable.

## Comment ça marche

Une maquette est un texte indenté : une ligne par élément (`header`,
`sidebar`, `table`, `button "Planifier" primary -> planifier`…), une soixantaine
d'éléments en tout. Les composants se réutilisent, un écran peut en étendre
un autre pour montrer une modale ou un tiroir. Pour les agents : `bb mockups
elements`, `check`, `save`, `feedback`. La skill fournie explique la démarche.

Les maquettes vivent dans le stockage du plugin : rien n'est écrit dans tes
dépôts, rien ne sort de la machine.

## Limites

Un fil de fer, pas une maquette graphique : pas de couleurs ni de placement
libre au pixel. L'interface est en français.
