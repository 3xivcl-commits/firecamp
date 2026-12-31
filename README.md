# Firecamp

Une carte du monde où chacun peut poser une flamme : un petit événement (course, pique-nique, jeux…) que tout le monde voit et peut demander à rejoindre. Le feu grandit à mesure que les places se remplissent, et s'éteint quand l'événement est terminé.

## Lancer en local

```bash
npm install
npm run dev
```

Le site est sur http://localhost:8787. Pour remplir la carte avec des exemples (base locale uniquement) : `npm run db:demo`.

## Vérifier

```bash
npm run check && npm test
```

## Mettre en ligne

Sur Cloudflare (Workers et base D1), une fois connecté avec `npx wrangler login` : `npm run deploy`. Site : https://firecamp.firecamp-paris.workers.dev

Depuis une session cloud où un proxy fournit le jeton Cloudflare, l'envoi des fichiers échoue (401) : utiliser `npm run deploy:embed`.

## Modération

Une flamme signalée par 3 personnes est masquée jusqu'à ce qu'un modérateur tranche, dans « Mes flammes » puis « Voir les signalements ». Pour nommer un modérateur :

```bash
npx wrangler d1 execute firecamp --remote --command "UPDATE users SET is_admin = 1 WHERE name = 'PSEUDO'"
```

## Organisation

- `src/web` : interface (Preact, MapLibre)
- `src/worker` : API (Hono)
- `shared` : types et limites, communs aux deux ; `shared/laws.ts` contient les règles de rassemblement par ville et pays, avec leurs sources
- `scripts/cities.mjs` : fabrique la liste des villes de la recherche
- `migrations` : base de données

Fond de carte : OpenFreeMap, OpenMapTiles, © contributeurs OpenStreetMap. Villes : GeoNames (CC BY 4.0) et Natural Earth.

## Langues

Les textes sont en français dans le code, entourés de `t("…")`. `src/web/langs/xx.json` donne la traduction de chacun.
Après un ajout, `node scripts/textes.mjs` liste les textes et `npm test` signale ceux qui manquent. Pour une nouvelle langue :
un fichier dans `langs/` et une ligne dans `LANGS` (`src/web/i18n.ts`). La modération reste en français, et le détail des lois existe
en français et en anglais seulement (`shared/laws.ts`).

## Traduction des flammes et limites

Titres et descriptions sont traduits par Workers AI (`src/worker/translate.ts`), en anglais dès la publication puis dans une autre langue à la
première demande, et gardés dans `translations`. Si le quota gratuit est épuisé, le texte d'origine reste affiché avec un lien Google Traduction.
Les infos réservées et les messages ne sont jamais envoyés à la traduction.

Contre l'inondation (`MAX_ACTIVE`, `PER_DAY` dans `src/worker/index.ts`) : 3 flammes allumées par personne (1 pendant les premières 24 h du compte),
jamais deux au même moment, 5 créations par jour, 15 par réseau, et 20 nouveaux comptes par jour et par réseau.
