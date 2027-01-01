-- The kind of user that a host gives us: it owns the database and may add users, and nothing more.
CREATE ROLE host_owner LOGIN CREATEROLE PASSWORD 'only-for-this-check';
CREATE DATABASE mavuno OWNER host_owner;
\connect mavuno
-- Render lets its users add this one themselves. A plain PostgreSQL does not.
CREATE EXTENSION postgis;
