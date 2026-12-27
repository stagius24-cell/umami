export interface DirectionLink {
  provider: 'naver_map' | 'kakao_map' | 'google_maps';
  label: string;
  url: string;
}

const US_STATE_ZIP_RE =
  /,\s*(?:AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC)\s+\d{5}(?:-\d{4})?\b/;
const CA_PROV_POSTAL_RE =
  /,\s*(?:AB|BC|MB|NB|NL|NS|NT|NU|ON|PE|QC|SK|YT)\s+[A-Z]\d[A-Z]\s?\d[A-Z]\d\b/i;

export function inferCountryCodeFromAddress(address: string | null | undefined): string | null {
  if (!address) return null;
  const s = address.trim();
  if (!s) return null;
  if (/south korea|republic of korea|대한민국|한국|서울|부산|인천|제주|대구|광주|대전/i.test(s)) {
    return 'KR';
  }
  if (/\bjapan\b|日本|東京都|大阪府|京都府/i.test(s)) {
    return 'JP';
  }
  if (/vietnam|việt nam|viet nam/i.test(s)) {
    return 'VN';
  }
  if (/\b(usa|u\.s\.a\.?|united states(?: of america)?)\b/i.test(s) || US_STATE_ZIP_RE.test(s)) {
    return 'US';
  }
  if (/\bcanada\b/i.test(s) || CA_PROV_POSTAL_RE.test(s)) {
    return 'CA';
  }
  if (/\b(united kingdom|england|scotland|wales|northern ireland)\b/i.test(s)) {
    return 'GB';
  }
  if (/\baustralia\b/i.test(s)) return 'AU';
  if (/\bfrance\b/i.test(s)) return 'FR';
  if (/\b(italy|italia)\b/i.test(s)) return 'IT';
  if (/\b(spain|españa)\b/i.test(s)) return 'ES';
  if (/\b(germany|deutschland)\b/i.test(s)) return 'DE';
  if (/\bthailand\b|ประเทศไทย/i.test(s)) return 'TH';
  if (/\btaiwan\b|台灣|臺灣/i.test(s)) return 'TW';
  if (/\bsingapore\b/i.test(s)) return 'SG';
  if (/\bhong kong\b|香港/i.test(s)) return 'HK';
  if (/\b(mexico|méxico)\b/i.test(s)) return 'MX';
  return null;
}

const COUNTRY_SEGMENT_RE =
  /^(?:usa|u\.s\.a\.?|united states(?: of america)?|canada|united kingdom|uk|england|scotland|wales|northern ireland|australia|france|italy|italia|spain|españa|germany|deutschland|thailand|taiwan|singapore|hong kong|mexico|méxico|japan|south korea|republic of korea|vietnam|viet nam|việt nam)$/i;

const STATE_POSTAL_SEGMENT_RE =
  /^(?:AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC)\s+\d{5}(?:-\d{4})?$/i;

const CA_POSTAL_SEGMENT_RE =
  /^(?:AB|BC|MB|NB|NL|NS|NT|NU|ON|PE|QC|SK|YT)\s+[A-Z]\d[A-Z]\s?\d[A-Z]\d$/i;

export function inferCityFromAddress(address: string | null | undefined): string | null {
  if (!address) return null;
  const parts = address
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length < 2) return null;

  const stateIdx = parts.findIndex(
    (p) => STATE_POSTAL_SEGMENT_RE.test(p) || CA_POSTAL_SEGMENT_RE.test(p),
  );
  if (stateIdx >= 1) {
    const candidate = parts[stateIdx - 1].replace(/^\d+\s+|\s+\d+$/g, '').trim();
    return candidate.length >= 2 ? candidate : null;
  }

  if (parts.length >= 3 && COUNTRY_SEGMENT_RE.test(parts[parts.length - 1])) {
    const rawCity = parts[parts.length - 2]
      .replace(/\b\d{4,6}(?:-\d{3,4})?\b/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    return rawCity.length >= 2 ? rawCity : null;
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
