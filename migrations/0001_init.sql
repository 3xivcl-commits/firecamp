CREATE TABLE users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE,
  password TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);

-- Dates en millisecondes UTC. "places" ne compte pas l'organisateur.
CREATE TABLE flames (
  id TEXT PRIMARY KEY,
  host_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  private_info TEXT NOT NULL,
  lng REAL NOT NULL,
  lat REAL NOT NULL,
  starts_at INTEGER NOT NULL,
  ends_at INTEGER NOT NULL,
  places INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX flames_ends_at ON flames(ends_at);
CREATE INDEX flames_host ON flames(host_id);

CREATE TABLE requests (
  flame_id TEXT NOT NULL REFERENCES flames(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'refused')),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (flame_id, user_id)
);
CREATE INDEX requests_user ON requests(user_id);
