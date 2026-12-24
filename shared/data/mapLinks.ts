export interface DirectionLink {
  provider: 'naver_map' | 'kakao_map' | 'google_maps';
  label: string;
  url: string;
}

export function inferCountryCodeFromAddress(address: string | null | undefined): string | null {
  if (!address) return null;
  const s = address.trim();
  if (!s) return null;
  if (/south korea|republic of korea|대한민국|한국|서울|부산|인천|제주|대구|광주|대전/i.test(s)) {
    return 'KR';
  }
  if (/japan|日本|東京都|大阪府|京都府/i.test(s)) {
    return 'JP';
  }
  if (/vietnam|việt nam|viet nam/i.test(s)) {
    return 'VN';
  }
  return null;
}

export function detectLanguageFromScript(text: string | null | undefined): 'ko' | 'ja' | null {
  if (!text) return null;
  if (/[\uAC00-\uD7AF\u1100-\u11FF\u3130-\u318F]/.test(text)) {
    return 'ko';
  }
  if (/[\u3040-\u30FF]/.test(text)) {
    return 'ja';
  }
  return null;
}

function isHttpUrl(url: string | null | undefined): url is string {
  return Boolean(url && /^https?:\/\//i.test(url.trim()));
}

export function buildDirectionLinks(target: {
  name: string;
  nativeName?: string | null;
  branchLabel?: string | null;
  formattedAddress?: string | null;
  city?: string | null;
  countryCode?: string | null;
  googleMapsUri?: string | null;
  externalMapProvider?: string | null;
  externalPlaceId?: string | null;
  externalMapUri?: string | null;
  latitude?: number | null;
  longitude?: number | null;
}): DirectionLink[] {
  const effectiveCountry = (target.countryCode ?? inferCountryCodeFromAddress(target.formattedAddress) ?? '').toUpperCase();
  const q =
    [target.nativeName || target.name, target.branchLabel || target.city || '']
      .filter(Boolean)
      .join(' ')
      .trim() || target.name;

  if (effectiveCountry === 'KR') {
    const naverUrl =
      target.externalMapProvider === 'naver_map' && isHttpUrl(target.externalMapUri)
        ? target.externalMapUri.trim()
        : target.externalPlaceId?.startsWith('naver:')
          ? `https://map.naver.com/p/entry/place/${encodeURIComponent(target.externalPlaceId.slice(6))}`
          : `https://map.naver.com/p/search/${encodeURIComponent(q)}`;

    const kakaoUrl =
      target.externalMapProvider === 'kakao_map' && isHttpUrl(target.externalMapUri)
        ? target.externalMapUri.trim()
        : target.externalPlaceId?.startsWith('kakao:')
          ? `https://place.map.kakao.com/${encodeURIComponent(target.externalPlaceId.slice(6))}`
          : typeof target.latitude === 'number' && typeof target.longitude === 'number'
            ? `https://map.kakao.com/link/to/${encodeURIComponent(target.nativeName || target.name)},${target.latitude},${target.longitude}`
            : `https://map.kakao.com/link/search/${encodeURIComponent(q)}`;

    return [
      { provider: 'naver_map', label: 'Open in Naver Map', url: naverUrl },
      { provider: 'kakao_map', label: 'Open in KakaoMap', url: kakaoUrl },
    ];
  }

  if (isHttpUrl(target.googleMapsUri)) {
    return [{ provider: 'google_maps', label: 'Google Maps', url: target.googleMapsUri.trim() }];
  }
  if (q) {
    return [
      {
        provider: 'google_maps',
        label: 'Google Maps',
        url: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`,
      },
    ];
  }
  return [];
}
