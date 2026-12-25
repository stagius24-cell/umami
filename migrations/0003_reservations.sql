-- Restaurant reservations saved by the user in D1, optionally linked to a restaurant row for live AI research.
CREATE TABLE IF NOT EXISTS reservations (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  restaurant_id TEXT REFERENCES restaurants(id) ON DELETE SET NULL,
  restaurant_name TEXT NOT NULL,
  native_name TEXT,
  address TEXT,
  city TEXT,
  country_code TEXT NOT NULL DEFAULT 'JP',
  reservation_at TEXT NOT NULL,
  party_size INTEGER NOT NULL DEFAULT 2 CHECK (party_size >= 1 AND party_size <= 50),
  confirmation_code TEXT,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'upcoming' CHECK (status IN ('upcoming', 'completed', 'cancelled')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_reservations_user_date
  ON reservations(user_id, reservation_at ASC);
