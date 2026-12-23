-- Module shop of an app, created with version 3.0.0
CREATE TABLE config
                           (
                               c_key   text not null,
                               c_value text,
                               PRIMARY KEY (c_key)
                           );
CREATE TABLE member
                (
                    e_id TEXT PRIMARY KEY,
name TEXT NOT NULL UNIQUE
                );
INSERT INTO config VALUES ('dbversion', '1');
INSERT INTO member VALUES ('m1', 'ann');
