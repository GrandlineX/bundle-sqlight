-- Module task of an app, created with version 3.0.0
CREATE TABLE config
                           (
                               c_key   text not null,
                               c_value text,
                               PRIMARY KEY (c_key)
                           );
CREATE TABLE board
                (
                    e_id TEXT PRIMARY KEY,
name TEXT NOT NULL UNIQUE,
created TIMESTAMP NOT NULL,
active INTEGER NOT NULL
                );
CREATE TABLE card
                (
                    e_id TEXT PRIMARY KEY,
board TEXT REFERENCES board(e_id) NOT NULL,
num BIGINT NOT NULL,
note TEXT
                );
CREATE TABLE log (id INTEGER PRIMARY KEY AUTOINCREMENT, x TEXT);
INSERT INTO config VALUES ('dbversion', '1');
INSERT INTO config VALUES ('own', 'yes');
INSERT INTO board VALUES ('b1', 'first', '2026-07-01T10:00:00.000Z', 1);
INSERT INTO card VALUES ('c1', 'b1', 5, 'null');
INSERT INTO log VALUES (1, 'a');
INSERT INTO log VALUES (2, 'b');
CREATE INDEX by_num ON card (num);
CREATE VIEW names AS SELECT name FROM main.board WHERE name <> 'names';
CREATE VIEW upper_names AS SELECT upper(name) AS name FROM names;
CREATE TRIGGER touch AFTER INSERT ON board BEGIN INSERT INTO log (x) VALUES (new.name || '!'); END;
