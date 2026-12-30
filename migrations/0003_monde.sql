-- Les flammes existantes sont toutes à Paris.
ALTER TABLE flames ADD COLUMN country TEXT NOT NULL DEFAULT 'FR';
ALTER TABLE flames ADD COLUMN tz TEXT NOT NULL DEFAULT 'Europe/Paris';

CREATE TABLE user_cities (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  country TEXT NOT NULL,
  lng REAL NOT NULL,
  lat REAL NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, lng, lat)
);
