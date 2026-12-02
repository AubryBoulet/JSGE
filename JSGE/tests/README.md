# Tests JSGE

Tests de rendu exécutés dans Chrome headless (Playwright), sans dépendance dans le moteur lui-même.

## Installation (une fois)

```bash
cd JSGE/tests
npm install
```

Playwright utilise le Chrome déjà installé (`/usr/bin/google-chrome`, modifiable avec `CHROME_PATH`) : aucun navigateur n'est téléchargé. Python 3 sert les fichiers en HTTP (les modules ES ne se chargent pas en `file://`).

## Lancer

```bash
npm test                                         # suite complète, code de sortie 1 si un test échoue
node run.mjs exemples/cam/index.html 2000        # ouvre une page du projet, attend 2 s, affiche les erreurs console
```

Une capture de la page est enregistrée dans `tests/shot.png`.

## Fichiers

- `test.html` / `test.js` : page de test. Chaque test crée son canvas, dessine quelques frames et vérifie la couleur des pixels.
- `run.mjs` : lance le serveur, le navigateur, et affiche `PASS` / `FAIL`.

Pour ajouter un test : `await test('nom', async () => { ...; check('description', condition, détail); })` dans `test.js`. La page peut aussi être ouverte à la main dans un navigateur (servie depuis le dossier parent de `JSGE`) pour voir les rendus.
