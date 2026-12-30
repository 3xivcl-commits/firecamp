# Firecamp

Une carte de Paris où chacun peut poser une flamme : un petit événement (course, pique-nique, jeux…) que tout le monde voit et peut demander à rejoindre. Le feu grandit à mesure que les places se remplissent, et s'éteint quand l'événement est terminé.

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
- `shared` : types, limites et contour de Paris, communs aux deux
- `migrations` : base de données

Fond de carte : OpenFreeMap, OpenMapTiles, © contributeurs OpenStreetMap. Contour de Paris : IGN et INSEE, via france-geojson.
