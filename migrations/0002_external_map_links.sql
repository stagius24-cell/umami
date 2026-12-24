-- Additive external map identifier columns for non-Google map providers (e.g. Naver Map, KakaoMap in South Korea).
-- Preserves the lean 8-table MVP domain schema.
ALTER TABLE restaurants ADD COLUMN external_map_provider TEXT;
ALTER TABLE restaurants ADD COLUMN external_place_id TEXT;
ALTER TABLE restaurants ADD COLUMN external_map_uri TEXT;

CREATE INDEX IF NOT EXISTS idx_restaurants_external_place
  ON restaurants(user_id, external_place_id);
