-- Schema version 1. Migrations and budget saves run in SQLite transactions.
CREATE TABLE workspace (
    id INTEGER PRIMARY KEY CHECK(id=1),
    revision INTEGER NOT NULL CHECK(revision>=0),
    active INTEGER NOT NULL CHECK(active>=0)
) STRICT;
INSERT INTO workspace VALUES (1,0,0);

CREATE TABLE plans (
    position INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    inputs TEXT NOT NULL CHECK(json_valid(inputs))
) STRICT;

CREATE TABLE expenses (
    plan INTEGER NOT NULL REFERENCES plans(position) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    name TEXT NOT NULL,
    category TEXT NOT NULL CHECK(category IN ('living','utilities','debt')),
    cents INTEGER CHECK(cents>=0),
    enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),
    PRIMARY KEY(plan,position)
) STRICT;
PRAGMA user_version=1;
