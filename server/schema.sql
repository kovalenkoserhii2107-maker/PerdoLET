-- PerdoLET cloud storage. One garage = one shared space (people + their cars).
CREATE TABLE IF NOT EXISTS garages (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY,
  garage_id TEXT NOT NULL REFERENCES garages(id),
  name TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  last_seen INTEGER NOT NULL
);
-- Single-use codes. kind: 'device' joins a phone, 'mcp' connects an AI assistant.
CREATE TABLE IF NOT EXISTS codes (
  code_hash TEXT PRIMARY KEY,
  garage_id TEXT NOT NULL REFERENCES garages(id),
  kind TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at INTEGER
);
CREATE TABLE IF NOT EXISTS failed_codes (
  ip TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS failed_codes_ip ON failed_codes (ip, at);
-- Every car, scan, trip, service record and expense is one JSON document.
CREATE TABLE IF NOT EXISTS records (
  garage_id TEXT NOT NULL,
  id TEXT NOT NULL,
  vehicle_id TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL,
  data TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  rev INTEGER NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0,
  author TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (garage_id, id)
);
CREATE INDEX IF NOT EXISTS records_rev ON records (garage_id, rev);
CREATE INDEX IF NOT EXISTS records_type ON records (garage_id, type, updated_at);
-- One secret link per garage for assistants: opened as a page it explains and shows the data, added as a connector it is an MCP server.
CREATE TABLE IF NOT EXISTS links (
  garage_id TEXT PRIMARY KEY REFERENCES garages(id),
  token TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  used_at INTEGER
);
