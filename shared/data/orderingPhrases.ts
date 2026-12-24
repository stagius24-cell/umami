import { findMatchingAllergenDefinition } from './allergens';
import { detectLanguageFromScript } from './mapLinks';

export interface WaiterPhraseSet {
  languageName: string;
  greeting: string;
  orderLead: string;
  quantityLabel: (qty: number) => string;
  noAllergenLine: (items: string[]) => string;
  confirmBrothLine: string;
  thankYou: string;
}

export function resolveWaiterLanguage(opts: {
  menuLanguage?: string | null;
  dishOriginalName?: string | null;
  countryCode?: string | null;
}): string {
  const rawMenuLang = (opts.menuLanguage ?? '').toLowerCase().slice(0, 2);
  if (rawMenuLang === 'ja' || rawMenuLang === 'ko' || rawMenuLang === 'vi' || rawMenuLang === 'fr' || rawMenuLang === 'es' || rawMenuLang === 'th') {
    return rawMenuLang;
  }

  const fromScript = detectLanguageFromScript(opts.dishOriginalName);
  if (fromScript) return fromScript;

  const country = (opts.countryCode ?? '').toUpperCase();
  const countryMap: Record<string, string> = {
    KR: 'ko',
    JP: 'ja',
    VN: 'vi',
    TH: 'th',
    FR: 'fr',
    ES: 'es',
    US: 'en',
    GB: 'en',
    AU: 'en',
    CA: 'en',
  };
  if (country in countryMap) return countryMap[country]!;

  return 'ja';
}

export function buildWaiterPhrases(languageCode: string | null | undefined): WaiterPhraseSet {
  const lang = (languageCode ?? 'ja').toLowerCase().slice(0, 2);

  if (lang === 'vi') {
    return {
      languageName: 'Vietnamese',
      greeting: 'Xin chào! Cho tôi gọi món này nhé:',
      orderLead: 'Món tôi muốn gọi:',
      quantityLabel: (qty) => `${qty} phần`,
      noAllergenLine: (items) => `Tôi không ăn được / bị dị ứng: ${items.join(', ')}. Xin vui lòng kiểm tra giúp.`,
      confirmBrothLine: 'Xin hỏi nước dùng hoặc nước sốt có chứa thành phần này không?',
      thankYou: 'Cảm ơn nhiều!',
    };
  }

  if (lang === 'fr') {
    return {
      languageName: 'French',
      greeting: 'Bonjour ! Je voudrais commander ceci :',
      orderLead: 'Plat souhaité :',
      quantityLabel: (qty) => `${qty} portion${qty > 1 ? 's' : ''}`,
      noAllergenLine: (items) => `Allergie / strictement évité : ${items.join(', ')}. Pouvez-vous vérifier ?`,
      confirmBrothLine: 'Ce plat ou la sauce contient-il cet ingrédient ?',
      thankYou: 'Merci beaucoup !',
    };
  }

  if (lang === 'ko') {
    return {
      languageName: 'Korean',
      greeting: '안녕하세요! 이 메뉴로 주문하고 싶습니다.',
      orderLead: '주문할 메뉴:',
      quantityLabel: (qty) => `${qty}개 주세요`,
      noAllergenLine: (items) =>
        `알레르기/제한으로 다음 재료를 먹을 수 없습니다: ${items.join(', ')}. 조리 전에 확인 부탁드립니다.`,
      confirmBrothLine: '육수나 양념·소스에 이 재료가 들어가나요?',
      thankYou: '감사합니다!',
    };
  }

  if (lang === 'es') {
    return {
      languageName: 'Spanish',
      greeting: '¡Hola! Me gustaría pedir esto:',
      orderLead: 'Plato:',
      quantityLabel: (qty) => `${qty} porción${qty > 1 ? 'es' : ''}`,
      noAllergenLine: (items) => `Por alergia o restricción no puedo comer: ${items.join(', ')}. ¿Puede confirmar?`,
      confirmBrothLine: '¿El caldo o la salsa contienen este ingrediente?',
      thankYou: '¡Muchas gracias!',
    };
  }

  if (lang === 'th') {
    return {
      languageName: 'Thai',
      greeting: 'สวัสดีครับ/ค่ะ ขอสั่งเมนูนี้ครับ/ค่ะ:',
      orderLead: 'เมนู:',
      quantityLabel: (qty) => `${qty} ที่`,
      noAllergenLine: (items) => `แพ้อาหาร / ไม่สามารถทานได้: ${items.join(', ')} ช่วยตรวจสอบให้หน่อยครับ/ค่ะ`,
      confirmBrothLine: 'น้ำซุปหรือซอสมีส่วนผสมนี้ไหมครับ/ค่ะ?',
      thankYou: 'ขอบคุณมากครับ/ค่ะ!',
    };
  }

  if (lang === 'en') {
    return {
      languageName: 'English',
      greeting: 'Hello! I would like to order this dish:',
      orderLead: 'Dish:',
      quantityLabel: (qty) => `${qty} order${qty > 1 ? 's' : ''}`,
      noAllergenLine: (items) => `Allergy / strictly avoided: ${items.join(', ')}. Could you please double-check with the kitchen?`,
      confirmBrothLine: 'Does the broth, seasoning, or sauce contain this ingredient?',
      thankYou: 'Thank you very much!',
    };
  }

  // Default: Japanese (primary market)
  const counters = ['つ', '一つ', '二つ', '三つ', '四つ', '五つ'];
  return {
    languageName: 'Japanese',
    greeting: 'すみません、こちらをお願いします。',
    orderLead: '注文したい料理：',
    quantityLabel: (qty) => (qty >= 1 && qty <= 5 ? `${counters[qty]}お願いします` : `${qty}つお願いします`),
    noAllergenLine: (items) =>
      `アレルギー・食べられないものがあります：${items.join('、')}。調理前にご確認いただけますか？`,
    confirmBrothLine: '出汁（だし）やタレ・ソースにも含まれていませんか？',
    thankYou: 'ありがとうございます！',
  };
}

export function translateRestrictionForWaiter(
  restriction: string,
  languageCode: string | null | undefined,
): string {
  const def = findMatchingAllergenDefinition(restriction);
  const lang = (languageCode ?? 'ja').toLowerCase().slice(0, 2);
  if (!def) return restriction;
  if (lang === 'ja') return `${def.labelJa} (${def.labelEn})`;
  if (lang === 'ko') return `${def.labelKo} (${def.labelEn})`;
  if (lang === 'vi') return `${def.labelVi} (${def.labelEn})`;
  return def.labelEn;
}
