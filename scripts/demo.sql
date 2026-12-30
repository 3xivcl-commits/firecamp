-- Données d'exemple, pour la base locale uniquement. Ces comptes n'ont pas de mot de passe valable.
INSERT OR IGNORE INTO users (id, name, password, created_at) VALUES
 ('demo-1','Exemple_Lina','x',0),('demo-2','Exemple_Sacha','x',0),('demo-3','Exemple_Noor','x',0),('demo-4','Exemple_Max','x',0);
DELETE FROM flames WHERE id LIKE 'demo-%';
INSERT INTO flames (id, host_id, title, category, description, private_info, lng, lat, starts_at, ends_at, places, created_at)
SELECT 'demo-'||column1, 'demo-'||column2, column3, column4, column5, 'Exemple : je porte un bonnet rouge.', column6, column7,
 (unixepoch()+column8*3600)*1000, (unixepoch()+(column8+column9)*3600)*1000, column10, 0
FROM (VALUES
 (1,1,'Footing aux Buttes','sport','8 km tranquilles, allure 6 min/km. On fait deux tours et on finit par un café.',2.3828,48.8800,5,2,8),
 (2,2,'Pétanque au canal','jeux','Triplettes sur les quais. J''ai deux jeux de boules, débutants bienvenus.',2.3665,48.8745,8,3,5),
 (3,3,'Pique-nique au Champ de Mars','manger','Chacun apporte un truc à partager. Prévois un plaid.',2.2980,48.8556,26,3,12),
 (4,4,'Jam acoustique','musique','Guitares, percus, voix. Niveau peu importe.',2.3570,48.8510,30,3,6),
 (5,1,'Expo puis débrief au bistrot','culture','On visite une heure et demie, puis on en parle autour d''un verre.',2.3522,48.8606,50,4,4),
 (6,2,'Balade photo à Montmartre','balade','Ruelles et escaliers, téléphone ou reflex, peu importe.',2.3405,48.8866,28,2,7),
 (7,3,'Soirée jeux de société','jeux','Jeux courts, parfait pour rencontrer du monde.',2.3560,48.8300,54,4,6),
 (8,4,'Sortie vélo au bois','sport','25 km de plat dans le bois de Vincennes.',2.4330,48.8330,75,3,10));
INSERT INTO requests VALUES
 ('demo-1','demo-2','','accepted',0),('demo-1','demo-3','','accepted',0),('demo-1','demo-4','','accepted',0),
 ('demo-3','demo-1','','accepted',0),('demo-5','demo-2','','accepted',0),('demo-5','demo-3','','accepted',0),('demo-5','demo-4','','accepted',0),
 ('demo-8','demo-1','','accepted',0);
INSERT INTO flames (id, host_id, title, category, description, private_info, lng, lat, starts_at, ends_at, places, created_at, country, tz) VALUES
 ('demo-20','demo-2','Frisbee à Central Park','sport','Exemple : on lance, on discute.','',-73.968,40.782,(unixepoch()+9*3600)*1000,(unixepoch()+11*3600)*1000,10,0,'US','America/New_York'),
 ('demo-21','demo-3','Balade à Yoyogi','balade','Exemple : tour du parc puis thé.','',139.695,35.671,(unixepoch()+20*3600)*1000,(unixepoch()+22*3600)*1000,6,0,'JP','Asia/Tokyo');
