import { describe, expect, it } from 'vitest';
import {
  MAX_IMAGE_BYTES,
  decodeBase64ToBytes,
  validateImageMagicBytes,
} from '../../worker/services/media';
import { parseRestaurantMapUrl } from '../../worker/services/places';
import { buildNativeSearchQueries } from '../../worker/services/research';
import { buildDirectionLinks } from '../../shared/data/mapLinks';
import { computeBackoffDelayMs } from '../../src/lib/offlineDb';
import { en } from '../../src/i18n/en';
import { vi } from '../../src/i18n/vi';
import {
  buildWaiterPhrases,
  resolveWaiterLanguage,
  translateRestrictionForWaiter,
} from '../../shared/data/orderingPhrases';
import type { Restaurant } from '../../shared/types/domain';

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

function collectLeafKeys(obj: Record<string, unknown>, prefix = ''): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      keys.push(...collectLeafKeys(v as Record<string, unknown>, path));
    } else if (Array.isArray(v)) {
      keys.push(`${path}[len=${v.length}]`);
    } else {
      keys.push(path);
    }
  }
  return keys.sort();
}

describe('Phase 8 hardening: media, backoff, i18n parity, and waiter cards', () => {
  it('validates JPEG/PNG/WebP magic bytes and safely rejects malformed, spoofed, or oversized base64', () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
    const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x12, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50]);

    expect(validateImageMagicBytes(decodeBase64ToBytes(`data:image/jpeg;base64,${toBase64(jpeg)}`), 'image/jpeg')).toBe(true);
    expect(validateImageMagicBytes(decodeBase64ToBytes(toBase64(png)), 'image/png')).toBe(true);
    expect(validateImageMagicBytes(decodeBase64ToBytes(toBase64(webp)), 'image/webp')).toBe(true);

    // Spoofed MIME header rejected
    expect(validateImageMagicBytes(jpeg, 'image/png')).toBe(false);
    expect(validateImageMagicBytes(png, 'image/jpeg')).toBe(false);

    // Malformed base64 returns empty Uint8Array without throwing
    expect(decodeBase64ToBytes('%%%not-base64%%%')).toHaveLength(0);
    expect(validateImageMagicBytes(decodeBase64ToBytes('%%%not-base64%%%'), 'image/jpeg')).toBe(false);

    // Oversized base64 rejected pre-decode without allocating huge buffers
    const hugeBase64 = 'A'.repeat(Math.ceil((MAX_IMAGE_BYTES * 4) / 3) + 64);
    expect(decodeBase64ToBytes(hugeBase64)).toHaveLength(0);
  });

  it('computes bounded exponential retry backoff capped at 5 minutes', () => {
    expect(computeBackoffDelayMs(0)).toBe(2000);
    expect(computeBackoffDelayMs(1)).toBe(4000);
    expect(computeBackoffDelayMs(2)).toBe(8000);
    expect(computeBackoffDelayMs(5)).toBe(64000);
    expect(computeBackoffDelayMs(8)).toBe(300_000);
    expect(computeBackoffDelayMs(50)).toBe(300_000);
    expect(computeBackoffDelayMs(-3)).toBe(2000);
  });

  it('maintains full deep key and array-length parity between English and Vietnamese i18n', () => {
    expect(collectLeafKeys(vi as unknown as Record<string, unknown>)).toEqual(
      collectLeafKeys(en as unknown as Record<string, unknown>),
    );
  });

  it('builds localized waiter phrases for ja, ko, vi, and fallback en with allergen translations', () => {
    const ja = buildWaiterPhrases('ja');
    expect(ja.languageName).toBe('Japanese');
    expect(ja.quantityLabel(2)).toContain('二つ');
    expect(ja.noAllergenLine([translateRestrictionForWaiter('shellfish', 'ja')])).toContain('甲殻類');

    const ko = buildWaiterPhrases('ko');
    expect(ko.languageName).toBe('Korean');
    expect(ko.quantityLabel(2)).toContain('2개');
    expect(ko.noAllergenLine([translateRestrictionForWaiter('shellfish', 'ko')])).toContain('갑각류·조개류');

    const viPhrases = buildWaiterPhrases('vi');
    expect(viPhrases.languageName).toBe('Vietnamese');
    expect(viPhrases.quantityLabel(3)).toContain('3');
    expect(viPhrases.noAllergenLine([translateRestrictionForWaiter('peanut', 'vi')]).length).toBeGreaterThan(5);

    const enFallback = buildWaiterPhrases('en');
    expect(enFallback.languageName).toBe('English');
    expect(enFallback.thankYou).toBeTruthy();

    expect(resolveWaiterLanguage({ countryCode: 'KR' })).toBe('ko');
    expect(resolveWaiterLanguage({ dishOriginalName: '김치찌개' })).toBe('ko');
    expect(resolveWaiterLanguage({ dishOriginalName: '銀鱈の西京焼き' })).toBe('ja');
  });

  it('parses Naver Map, KakaoMap, and Google Maps URLs safely with zero SSRF', () => {
    const naverFull = parseRestaurantMapUrl('https://map.naver.com/p/search/명동교자/place/11679371');
    expect(naverFull.valid).toBe(true);
    expect(naverFull.provider).toBe('naver_map');
    expect(naverFull.countryHint).toBe('KR');
    expect(naverFull.externalPlaceId).toBe('naver:11679371');
    expect(naverFull.query).toBe('명동교자');

    const naverShort = parseRestaurantMapUrl('https://naver.me/xAbCdEfG');
    expect(naverShort.valid).toBe(true);
    expect(naverShort.provider).toBe('naver_map');
    expect(naverShort.isShortLink).toBe(true);
    expect(naverShort.countryHint).toBe('KR');

    const kakaoFull = parseRestaurantMapUrl('https://place.map.kakao.com/21252935');
    expect(kakaoFull.valid).toBe(true);
    expect(kakaoFull.provider).toBe('kakao_map');
    expect(kakaoFull.externalPlaceId).toBe('kakao:21252935');
    expect(kakaoFull.countryHint).toBe('KR');

    const kakaoLink = parseRestaurantMapUrl('https://map.kakao.com/link/to/명동교자,37.5625,126.9856');
    expect(kakaoLink.valid).toBe(true);
    expect(kakaoLink.provider).toBe('kakao_map');
    expect(kakaoLink.query).toBe('명동교자');
    expect(kakaoLink.lat).toBeCloseTo(37.5625, 4);

    const kakaoShort = parseRestaurantMapUrl('https://kko.to/abc123');
    expect(kakaoShort.valid).toBe(true);
    expect(kakaoShort.provider).toBe('kakao_map');
    expect(kakaoShort.isShortLink).toBe(true);

    const googleKr = parseRestaurantMapUrl('https://maps.google.co.kr/maps/place/Myeongdong+Kyoja/@37.5625,126.9856,17z');
    expect(googleKr.valid).toBe(true);
    expect(googleKr.provider).toBe('google_maps');
    expect(googleKr.countryHint).toBe('KR');

    const evil = parseRestaurantMapUrl('https://evil.example/maps/place/foo');
    expect(evil.valid).toBe(false);
    expect(evil.provider).toBe('unknown');
  });

  it('returns ONLY Naver Map and KakaoMap links for KR and Google Maps for JP', () => {
    const krLinks = buildDirectionLinks({
      name: 'Myeongdong Kyoja',
      nativeName: '명동교자',
      city: 'Seoul',
      countryCode: 'KR',
      googleMapsUri: 'https://maps.google.com/?cid=123',
      externalMapProvider: 'naver_map',
      externalPlaceId: 'naver:11679371',
      externalMapUri: 'https://map.naver.com/p/entry/place/11679371',
    });
    expect(krLinks).toHaveLength(2);
    expect(krLinks.map((l) => l.label)).toEqual(['Open in Naver Map', 'Open in KakaoMap']);
    expect(krLinks[0]?.url).toBe('https://map.naver.com/p/entry/place/11679371');
    expect(krLinks[1]?.url).toContain('map.kakao.com/link/search/');
    expect(krLinks.some((l) => l.provider === 'google_maps')).toBe(false);

    const jpLinks = buildDirectionLinks({
      name: 'Ginza Izakaya',
      countryCode: 'JP',
      googleMapsUri: 'https://maps.google.com/?cid=999',
    });
    expect(jpLinks).toHaveLength(1);
    expect(jpLinks[0]?.provider).toBe('google_maps');
  });

  it('generates localized search-grounding templates for KR and JP', () => {
    const baseRestaurant: Restaurant = {
      id: 'r1',
      googlePlaceId: null,
      name: 'Myeongdong Kyoja',
      nativeName: '명동교자',
      branchLabel: '본점',
      formattedAddress: 'Seoul',
      city: 'Seoul',
      countryCode: 'KR',
      primaryCuisine: 'korean',
      priceLevel: null,
      googleMapsUri: null,
      websiteUri: null,
      verifiedBranch: true,
      createdAt: '',
      updatedAt: '',
    };

    const kr = buildNativeSearchQueries(baseRestaurant);
    expect(kr.language).toBe('ko');
    expect(kr.queries).toEqual([
      '명동교자 본점 추천 메뉴',
      '명동교자 본점 대표 메뉴',
      '명동교자 본점 후기',
      '명동교자 본점 메뉴 가격',
    ]);

    const jp = buildNativeSearchQueries({
      ...baseRestaurant,
      name: 'Kagura',
      nativeName: '神楽',
      branchLabel: '銀座',
      countryCode: 'JP',
    });
    expect(jp.language).toBe('ja');
    expect(jp.queries).toContain('神楽 銀座 おすすめメニュー');
    expect(jp.queries).toContain('神楽 銀座 人気メニュー');
    expect(jp.queries).toContain('神楽 銀座 口コミ');
    expect(jp.queries).toContain('神楽 銀座 名物');
    expect(jp.queries).toContain('神楽 銀座 食べログ');
  });
});
