-- Langue d'origine du texte, devinée à la première traduction. Vide : pas encore connue.
ALTER TABLE flames ADD COLUMN lang TEXT NOT NULL DEFAULT '';

CREATE TABLE translations (
  flame_id TEXT NOT NULL REFERENCES flames(id) ON DELETE CASCADE,
  lang TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  PRIMARY KEY (flame_id, lang)
);

-- Créations des dernières 24 h, par compte et par réseau (adresse IP hachée), pour limiter les abus. Effacées ensuite.
CREATE TABLE traces (key TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX traces_key ON traces(key, at);
