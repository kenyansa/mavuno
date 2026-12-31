-- Runs once, as the administrator, when the database is first made. The tests use it too.
\set ON_ERROR_STOP on
\getenv owner_password DB_OWNER_PASSWORD
\getenv app_password DB_APP_PASSWORD

-- Owns the tables and runs migrations.
CREATE ROLE mavuno_owner LOGIN PASSWORD :'owner_password';
-- Used by the API and the worker. Each migration says exactly what it may do.
CREATE ROLE mavuno_app LOGIN PASSWORD :'app_password';

CREATE DATABASE mavuno OWNER mavuno_owner;
REVOKE ALL ON DATABASE mavuno FROM PUBLIC;
GRANT CONNECT ON DATABASE mavuno TO mavuno_app;

\connect mavuno
-- Only an administrator may add an extension.
CREATE EXTENSION postgis;
