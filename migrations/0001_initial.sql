-- Umami — Personal AI Food Companion (v3)
-- MVP Cloudflare D1 Schema: 8 core domain tables + 4 small correctness/supporting tables.
-- Post-MVP tables (preference_history, menu_images, dish_attributes, research_records,
-- research_sources, recommendations, meal_entries, feedback_tags, saved_restaurants,
-- saved_dishes, application_settings) are intentionally deferred per v3 Section 19.

PRAGMA foreign_keys = ON;

-- 1. users (includes user-level settings_json)
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT,
  password_salt TEXT,
  auth_provider TEXT NOT NULL DEFAULT 'local' CHECK (auth_provider IN ('local', 'cf_access')),
  display_name TEXT NOT NULL,
  ui_language TEXT NOT NULL DEFAULT 'en' CHECK (ui_language IN ('en', 'vi')),
  preferred_currency TEXT NOT NULL DEFAULT 'USD',
  settings_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- 2. profiles
CREATE TABLE IF NOT EXISTS profiles (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'primary' CHECK (role IN ('primary', 'spouse', 'child', 'companion')),
  avatar_color TEXT NOT NULL DEFAULT '#284638',
  is_default INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1)),
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- 3. preferences (unified explicit + AI-inferred + rating-learned + user overrides)
-- For explicit profile record: kind='explicit', attribute_type='profile', attribute_value='explicit', value_json=<ExplicitPreferences JSON>.
-- For learned/inferred/override attributes: kind='learned', weight in [-1, 1], bounded formula clamp(sum(w*s)/(2+sum(w)), -1, 1).
CREATE TABLE IF NOT EXISTS preferences (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('explicit', 'learned')),
  attribute_type TEXT NOT NULL,
  attribute_value TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'explicit' CHECK (source IN ('explicit', 'ai_inferred', 'learned', 'user_override')),
  value_json TEXT,
  weight REAL NOT NULL DEFAULT 0 CHECK (weight BETWEEN -1.0 AND 1.0),
  total_weight REAL NOT NULL DEFAULT 0 CHECK (total_weight >= 0),
  weighted_signal_sum REAL NOT NULL DEFAULT 0,
  disagreement REAL NOT NULL DEFAULT 0 CHECK (disagreement BETWEEN 0.0 AND 1.0),
  evidence_count INTEGER NOT NULL DEFAULT 0,
  confidence REAL NOT NULL DEFAULT 0 CHECK (confidence BETWEEN 0.0 AND 1.0),
  is_overridden INTEGER NOT NULL DEFAULT 0 CHECK (is_overridden IN (0, 1)),
  algorithm_version TEXT NOT NULL DEFAULT 'v3.0',
  last_evidence_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (profile_id, kind, attribute_type, attribute_value),
  FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE
);

-- 4. restaurants (Place ID + minimal user-confirmed branch identity ONLY; no raw third-party reviews or Google coords persisted by default)
CREATE TABLE IF NOT EXISTS restaurants (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  google_place_id TEXT,
  name TEXT NOT NULL,
  native_name TEXT,
  branch_label TEXT,
  formatted_address TEXT,
  city TEXT,
  country_code TEXT,
  primary_cuisine TEXT,
  price_level TEXT,
  google_maps_uri TEXT,
  website_uri TEXT,
  verified_branch INTEGER NOT NULL DEFAULT 0 CHECK (verified_branch IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- 5. menu_scans (MVP limit: max 4 pages per scan)
CREATE TABLE IF NOT EXISTS menu_scans (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  restaurant_id TEXT,
  title TEXT NOT NULL,
  detected_language TEXT,
  target_language TEXT NOT NULL DEFAULT 'en',
  currency TEXT NOT NULL DEFAULT 'JPY',
  page_count INTEGER NOT NULL DEFAULT 1 CHECK (page_count BETWEEN 1 AND 4),
  image_set_hash TEXT,
  image_refs_json TEXT NOT NULL DEFAULT '[]',
  extraction_model TEXT,
  extraction_confidence REAL,
  is_dev_fixture INTEGER NOT NULL DEFAULT 0 CHECK (is_dev_fixture IN (0, 1)),
  raw_notes TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE SET NULL
);

-- 6. dishes (with canonical dish key, aliases, and normalized_attributes_json)
CREATE TABLE IF NOT EXISTS dishes (
  id TEXT PRIMARY KEY,
  menu_scan_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  canonical_dish_key TEXT,
  aliases_json TEXT NOT NULL DEFAULT '[]',
  source_image_ref TEXT,
  original_name TEXT NOT NULL,
  translated_name TEXT NOT NULL,
  original_description TEXT,
  translated_description TEXT,
  price REAL,
  currency TEXT NOT NULL DEFAULT 'JPY',
  menu_category TEXT,
  portion_info TEXT,
  confirmed_ingredients_json TEXT NOT NULL DEFAULT '[]',
  inferred_ingredients_json TEXT NOT NULL DEFAULT '[]',
  protein TEXT,
  cooking_method TEXT,
  flavor_attributes_json TEXT NOT NULL DEFAULT '[]',
  texture_attributes_json TEXT NOT NULL DEFAULT '[]',
  possible_allergens_json TEXT NOT NULL DEFAULT '[]',
  dietary_compatibility_json TEXT NOT NULL DEFAULT '[]',
  normalized_attributes_json TEXT NOT NULL DEFAULT '{}',
  extraction_confidence REAL NOT NULL DEFAULT 0.5,
  user_corrected INTEGER NOT NULL DEFAULT 0 CHECK (user_corrected IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (menu_scan_id) REFERENCES menu_scans(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- 7. meal_ratings (unified Food Diary + rating + immutable snapshot + server revision for sync conflict detection)
CREATE TABLE IF NOT EXISTS meal_ratings (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  profile_id TEXT NOT NULL,
  restaurant_id TEXT,
  dish_id TEXT,
  canonical_dish_key TEXT,
  dish_name TEXT NOT NULL,
  native_dish_name TEXT,
  restaurant_name TEXT,
  cuisine TEXT,
  city TEXT,
  country_code TEXT,
  price REAL,
  currency TEXT NOT NULL DEFAULT 'JPY',
  photo_r2_key TEXT,
  eaten_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  would_order_again INTEGER NOT NULL DEFAULT 0 CHECK (would_order_again IN (0, 1)),
  service_only_issue INTEGER NOT NULL DEFAULT 0 CHECK (service_only_issue IN (0, 1)),
  tags_json TEXT NOT NULL DEFAULT '[]',
  notes TEXT,
  dish_attribute_snapshot_json TEXT NOT NULL DEFAULT '{}',
  algorithm_version TEXT NOT NULL DEFAULT 'v3.0',
  server_revision INTEGER NOT NULL DEFAULT 1,
  is_deleted INTEGER NOT NULL DEFAULT 0 CHECK (is_deleted IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE,
  FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE SET NULL,
  FOREIGN KEY (dish_id) REFERENCES dishes(id) ON DELETE SET NULL
);

-- 8. api_usage (reservation & reconciliation audit trail; 12 months rolling)
CREATE TABLE IF NOT EXISTS api_usage (
  id TEXT PRIMARY KEY,
  reservation_id TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN ('gemini', 'google_places')),
  endpoint TEXT NOT NULL,
  model TEXT,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  thought_tokens INTEGER NOT NULL DEFAULT 0,
  search_queries INTEGER NOT NULL DEFAULT 0,
  reserved_cost_usd REAL NOT NULL DEFAULT 0,
  actual_cost_usd REAL,
  status TEXT NOT NULL DEFAULT 'reserved' CHECK (status IN ('reserved', 'settled', 'uncertain', 'released', 'error')),
  latency_ms INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  settled_at TEXT,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- Supporting Table A: user_sessions
CREATE TABLE IF NOT EXISTS user_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- Supporting Table B: rate_limit_buckets
CREATE TABLE IF NOT EXISTS rate_limit_buckets (
  bucket_key TEXT PRIMARY KEY,
  count INTEGER NOT NULL DEFAULT 0,
  reset_at TEXT NOT NULL
);

-- Supporting Table C: mutation_idempotency (deduplicates offline sync retries & prevents double-teaching)
CREATE TABLE IF NOT EXISTS mutation_idempotency (
  user_id TEXT NOT NULL,
  mutation_id TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  resource_id TEXT,
  server_revision INTEGER,
  response_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (user_id, mutation_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- Supporting Table D: budget_ledger (atomic pre-request user & global daily/monthly budget reservations)
CREATE TABLE IF NOT EXISTS budget_ledger (
  scope_key TEXT PRIMARY KEY,
  reserved_usd REAL NOT NULL DEFAULT 0 CHECK (reserved_usd >= 0),
  settled_usd REAL NOT NULL DEFAULT 0 CHECK (settled_usd >= 0),
  limit_usd REAL NOT NULL CHECK (limit_usd >= 0),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_profiles_user ON profiles(user_id);
CREATE INDEX IF NOT EXISTS idx_preferences_profile_kind ON preferences(profile_id, kind);
CREATE INDEX IF NOT EXISTS idx_restaurants_user ON restaurants(user_id);
CREATE INDEX IF NOT EXISTS idx_restaurants_place_id ON restaurants(user_id, google_place_id);
CREATE INDEX IF NOT EXISTS idx_menu_scans_user ON menu_scans(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_menu_scans_hash ON menu_scans(user_id, image_set_hash);
CREATE INDEX IF NOT EXISTS idx_dishes_menu ON dishes(menu_scan_id);
CREATE INDEX IF NOT EXISTS idx_dishes_user ON dishes(user_id);
CREATE INDEX IF NOT EXISTS idx_dishes_canonical ON dishes(user_id, canonical_dish_key);
CREATE INDEX IF NOT EXISTS idx_meal_ratings_user ON meal_ratings(user_id, is_deleted, eaten_at DESC);
CREATE INDEX IF NOT EXISTS idx_meal_ratings_profile ON meal_ratings(profile_id, is_deleted, eaten_at ASC);
CREATE INDEX IF NOT EXISTS idx_api_usage_user_date ON api_usage(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_user_sessions_user ON user_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_user_sessions_expires ON user_sessions(expires_at);
