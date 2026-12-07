import { GoogleGenAI, ThinkingLevel } from '@google/genai';

export type SupportedLanguageCode =
  | 'en'
  | 'es'
  | 'fr'
  | 'de'
  | 'pt'
  | 'ru'
  | 'it'
  | 'nl'
  | 'pl'
  | 'uk'
  | 'zh-CN'
  | 'hi'
  | 'bn'
  | 'ur'
  | 'ja'
  | 'id'
  | 'vi'
  | 'ko'
  | 'th'
  | 'tr'
  | 'ar'
  | 'fa'
  | 'he'
  | 'sw'
  | 'am'
  | 'ta'
  | 'ms';

export interface LanguageCatalogEntry {
  code: SupportedLanguageCode;
  nativeName: string;
  englishName: string;
  rtl: boolean;
  localeTag: string;
  enabled: boolean;
}

export const SUPPORTED_LANGUAGE_CATALOG: LanguageCatalogEntry[] = [
  { code: 'en', nativeName: 'English', englishName: 'English', rtl: false, localeTag: 'en-US', enabled: true },
  { code: 'es', nativeName: 'Español', englishName: 'Spanish', rtl: false, localeTag: 'es-ES', enabled: true },
  { code: 'fr', nativeName: 'Français', englishName: 'French', rtl: false, localeTag: 'fr-FR', enabled: true },
  { code: 'de', nativeName: 'Deutsch', englishName: 'German', rtl: false, localeTag: 'de-DE', enabled: true },
  { code: 'pt', nativeName: 'Português', englishName: 'Portuguese', rtl: false, localeTag: 'pt-BR', enabled: true },
  { code: 'ru', nativeName: 'Русский', englishName: 'Russian', rtl: false, localeTag: 'ru-RU', enabled: true },
  { code: 'it', nativeName: 'Italiano', englishName: 'Italian', rtl: false, localeTag: 'it-IT', enabled: true },
  { code: 'nl', nativeName: 'Nederlands', englishName: 'Dutch', rtl: false, localeTag: 'nl-NL', enabled: true },
  { code: 'pl', nativeName: 'Polski', englishName: 'Polish', rtl: false, localeTag: 'pl-PL', enabled: true },
  { code: 'uk', nativeName: 'Українська', englishName: 'Ukrainian', rtl: false, localeTag: 'uk-UA', enabled: true },
  { code: 'zh-CN', nativeName: '中文（简体）', englishName: 'Mandarin Chinese', rtl: false, localeTag: 'zh-CN', enabled: true },
  { code: 'hi', nativeName: 'हिन्दी', englishName: 'Hindi', rtl: false, localeTag: 'hi-IN', enabled: true },
  { code: 'bn', nativeName: 'বাংলা', englishName: 'Bengali', rtl: false, localeTag: 'bn-BD', enabled: true },
  { code: 'ur', nativeName: 'اردو', englishName: 'Urdu', rtl: true, localeTag: 'ur-PK', enabled: true },
  { code: 'ja', nativeName: '日本語', englishName: 'Japanese', rtl: false, localeTag: 'ja-JP', enabled: true },
  { code: 'id', nativeName: 'Bahasa Indonesia', englishName: 'Indonesian', rtl: false, localeTag: 'id-ID', enabled: true },
  { code: 'vi', nativeName: 'Tiếng Việt', englishName: 'Vietnamese', rtl: false, localeTag: 'vi-VN', enabled: true },
  { code: 'ko', nativeName: '한국어', englishName: 'Korean', rtl: false, localeTag: 'ko-KR', enabled: true },
  { code: 'th', nativeName: 'ไทย', englishName: 'Thai', rtl: false, localeTag: 'th-TH', enabled: true },
  { code: 'tr', nativeName: 'Türkçe', englishName: 'Turkish', rtl: false, localeTag: 'tr-TR', enabled: true },
  { code: 'ar', nativeName: 'العربية', englishName: 'Arabic', rtl: true, localeTag: 'ar-SA', enabled: true },
  { code: 'fa', nativeName: 'فارسی', englishName: 'Persian (Farsi)', rtl: true, localeTag: 'fa-IR', enabled: true },
  { code: 'he', nativeName: 'עברית', englishName: 'Hebrew', rtl: true, localeTag: 'he-IL', enabled: true },
  { code: 'sw', nativeName: 'Kiswahili', englishName: 'Swahili', rtl: false, localeTag: 'sw-KE', enabled: true },
  { code: 'am', nativeName: 'አማርኛ', englishName: 'Amharic', rtl: false, localeTag: 'am-ET', enabled: true },
  { code: 'ta', nativeName: 'தமிழ்', englishName: 'Tamil', rtl: false, localeTag: 'ta-IN', enabled: true },
  { code: 'ms', nativeName: 'Bahasa Melayu', englishName: 'Malay', rtl: false, localeTag: 'ms-MY', enabled: true },
];

export const VALID_LANGUAGE_CODES = new Set<SupportedLanguageCode>(
  SUPPORTED_LANGUAGE_CATALOG.map((entry) => entry.code)
);

export function normalizeLanguageCode(raw?: string | null): SupportedLanguageCode {
  if (!raw || typeof raw !== 'string') return 'en';
  const trimmed = raw.trim();
  if (VALID_LANGUAGE_CODES.has(trimmed as SupportedLanguageCode)) {
    return trimmed as SupportedLanguageCode;
  }
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('zh')) return 'zh-CN';
  if (lower === 'iw' || lower.startsWith('iw-')) return 'he';
  if (lower === 'in' || lower.startsWith('in-')) return 'id';
  const base = lower.split(/[-_]/)[0];
  if (VALID_LANGUAGE_CODES.has(base as SupportedLanguageCode)) {
    return base as SupportedLanguageCode;
  }
  return 'en';
}

export function getLanguageMeta(code: SupportedLanguageCode): LanguageCatalogEntry {
  return (
    SUPPORTED_LANGUAGE_CATALOG.find((item) => item.code === code) ||
    SUPPORTED_LANGUAGE_CATALOG[0]
  );
}

export function isRtlLanguage(code: SupportedLanguageCode): boolean {
  return getLanguageMeta(code).rtl;
}

// ==================== FINANCIAL ENTITY PROTECTION ENGINE ====================

const FINANCIAL_PATTERNS: RegExp[] = [
  // URLs and Email addresses
  /https?:\/\/[^\s<>()]+/g,
  /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
  // Crypto hashes & wallet addresses
  /\b0x[a-fA-F0-9]{16,}\b/g,
  /\bbc1[a-z0-9]{20,62}\b/g,
  /\bT[1-9A-HJ-NP-Za-km-z]{33}\b/g,
  // ORBITINVEST transaction / deposit / withdrawal / ticket / investment references
  /\b(?:DEP|WDR|INV|TKT|TX|ORD|REF|LOG|NTF|TRN|DEP_REV|WDR_REV)-[A-Z0-9_-]{3,}\b/gi,
  // ISO timestamps & formatted dates/times
  /\b\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?Z?)?\b/g,
  /\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2},?\s+\d{4}\b/g,
  /\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/g,
  /\b\d{1,2}:\d{2}(?::\d{2})?\s?(?:UTC|GMT|AM|PM)\b/gi,
  // Currency amounts with symbol prefix ($12,450.75, €500, £1,200.00, ₦50,000, ₹10,000, ¥1,000)
  /[$€£¥₦₹]\s?\d[\d,]*(?:\.\d+)?\b/g,
  // Numeric amounts followed by financial/crypto/XP unit (0.25 BTC, 5,000 USDT, 100.00 USD, 250 XP)
  /\b\d[\d,]*(?:\.\d+)?\s?(?:USD|EUR|GBP|BTC|USDT|ETH|NGN|INR|CNY|SAR|AED|TSLA|SPCX|XP|bps)\b/g,
  // Percentages & allocation ratios (1.5%, 50/50, 70/30)
  /\b\d+(?:\.\d+)?%/g,
  /\b\d{1,2}\/\d{1,2}\b/g,
  // 6-digit OTP verification / recovery codes
  /\b\d{6}\b/g,
  // Protected brand names, exchange tickers & network identifiers
  /\b(?:ORBITINVEST|NASDAQ:\s*TSLA|NASDAQ:\s*SPCX|ORBIT TRUST PREMIUM|ORBIT XP|SEC EDGAR|SpaceX|TRC20|ERC20|BEP20|BTC_MAINNET|TSLA|SPCX|USDT|BTC|TMS|OMP|CMBX)\b/g,
];

export interface ProtectedTextResult {
  protectedText: string;
  tokens: Map<string, string>;
  entities: string[];
}

export function protectFinancialEntities(text: string): ProtectedTextResult {
  const tokens = new Map<string, string>();
  const entities: string[] = [];
  let working = text;
  let idx = 0;

  for (const pattern of FINANCIAL_PATTERNS) {
    working = working.replace(pattern, (match) => {
      // Avoid double-wrapping existing placeholders
      if (match.startsWith('[[FIN_') && match.endsWith(']]')) return match;
      const placeholder = `[[FIN_${idx}]]`;
      idx += 1;
      tokens.set(placeholder, match);
      entities.push(match);
      return placeholder;
    });
  }

  return { protectedText: working, tokens, entities };
}

export function restoreFinancialEntities(
  translated: string,
  tokens: Map<string, string>
): { text: string; intact: boolean; missingTokens: string[] } {
  let restored = translated;
  const missingTokens: string[] = [];

  for (const [placeholder, originalValue] of tokens.entries()) {
    if (restored.includes(placeholder)) {
      restored = restored.split(placeholder).join(originalValue);
    } else if (!restored.includes(originalValue)) {
      missingTokens.push(originalValue);
    }
  }

  return {
    text: restored,
    intact: missingTokens.length === 0,
    missingTokens,
  };
}

export function extractCriticalFinancialEntities(text: string): string[] {
  const found = new Set<string>();
  const criticalPatterns: RegExp[] = [
    /[$€£¥₦₹]\s?\d[\d,]*(?:\.\d+)?/g,
    /\b\d[\d,]*(?:\.\d+)?\s?(?:USD|EUR|GBP|BTC|USDT|ETH|NGN|INR|CNY|XP)\b/g,
    /\b\d+(?:\.\d+)?%/g,
    /\b(?:DEP|WDR|INV|TKT|TX|ORD|REF)-[A-Z0-9_-]{3,}\b/gi,
    /\b\d{4}-\d{2}-\d{2}\b/g,
    /\b\d{6}\b/g,
  ];
  for (const regex of criticalPatterns) {
    const matches = text.match(regex);
    if (matches) {
      for (const m of matches) {
        found.add(m.trim());
      }
    }
  }
  return Array.from(found);
}

export function verifyFinancialIntegrity(
  original: string,
  translated: string
): { valid: boolean; missingEntities: string[] } {
  const critical = extractCriticalFinancialEntities(original);
  const missingEntities = critical.filter((entity) => !translated.includes(entity));
  return {
    valid: missingEntities.length === 0,
    missingEntities,
  };
}

// ==================== DETERMINISTIC PHRASE & TEMPLATE CATALOG ====================

const CORE_FINANCIAL_PHRASES: Record<string, Partial<Record<SupportedLanguageCode, string>>> = {
  'Deposit Verified & Credited': {
    es: 'Depósito verificado y acreditado',
    fr: 'Dépôt vérifié et crédité',
    de: 'Einzahlung verifiziert und gutgeschrieben',
    pt: 'Depósito verificado e creditado',
    ru: 'Депозит проверен и зачислен',
    it: 'Deposito verificato e accreditato',
    nl: 'Storting geverifieerd en bijgeschreven',
    pl: 'Wpłata zweryfikowana i zaksięgowana',
    uk: 'Депозит перевірено та зараховано',
    'zh-CN': '存款已核验并入账',
    hi: 'जमा सत्यापित और क्रेडिट किया गया',
    bn: 'জমা যাচাই ও ক্রেডিট করা হয়েছে',
    ur: 'ڈپازٹ کی تصدیق ہو گئی اور بیلنس میں شامل کر دیا گیا',
    ja: '入金が確認・反映されました',
    id: 'Setoran Diverifikasi & Dikreditkan',
    vi: 'Khoản nạp đã được xác minh và ghi có',
    ko: '입금이 확인되어 반영되었습니다',
    th: 'ยืนยันการฝากเงินและเครดิตยอดแล้ว',
    tr: 'Para Yatırma Doğrulandı ve Hesaba Geçti',
    ar: 'تم التحقق من الإيداع وإضافته إلى الرصيد',
    fa: 'واریز تأیید و به حساب منظور شد',
    he: 'ההפקדה אומתה וזוכתה בחשבון',
    sw: 'Amana Imethibitishwa na Kuwekwa',
    am: 'ተቀማጭ ተረጋግጦ ገቢ ሆኗል',
    ta: 'வைப்புத்தொகை சரிபார்க்கப்பட்டு வரவு வைக்கப்பட்டது',
    ms: 'Deposit Disahkan & Dikreditkan',
  },
  'Deposit Submission Rejected': {
    es: 'Solicitud de depósito rechazada',
    fr: 'Demande de dépôt rejetée',
    de: 'Einzahlungsantrag abgelehnt',
    pt: 'Solicitação de depósito rejeitada',
    ru: 'Заявка на депозит отклонена',
    it: 'Richiesta di deposito rifiutata',
    nl: 'Stortingsverzoek afgewezen',
    pl: 'Wniosek o wpłatę odrzucony',
    uk: 'Заявку на депозит відхилено',
    'zh-CN': '存款申请已被拒绝',
    hi: 'जमा अनुरोध अस्वीकृत',
    bn: 'জমার আবেদন প্রত্যাখ্যাত হয়েছে',
    ur: 'ڈپازٹ کی درخواست مسترد کر دی گئی',
    ja: '入金申請が却下されました',
    id: 'Pengajuan Setoran Ditolak',
    vi: 'Yêu cầu nạp tiền bị từ chối',
    ko: '입금 신청이 거절되었습니다',
    th: 'คำขอฝากเงินถูกปฏิเสธ',
    tr: 'Para Yatırma Başvurusu Reddedildi',
    ar: 'تم رفض طلب الإيداع',
    fa: 'درخواست واریز رد شد',
    he: 'בקשת ההפקדה נדחתה',
    sw: 'Ombi la Amana Limekataliwa',
    am: 'የተቀማጭ ማመልከቻ ውድቅ ተደርጓል',
    ta: 'வைப்புத்தொகை சமர்ப்பிப்பு நிராகரிக்கப்பட்டது',
    ms: 'Penyerahan Deposit Ditolak',
  },
  'Deposit Reversed': {
    es: 'Depósito revertido',
    fr: 'Dépôt annulé',
    de: 'Einzahlung storniert',
    pt: 'Depósito estornado',
    ru: 'Депозит отменён',
    it: 'Deposito stornato',
    nl: 'Storting teruggedraaid',
    pl: 'Wpłata cofnięta',
    uk: 'Депозит скасовано',
    'zh-CN': '存款已冲正',
    hi: 'जमा वापस कर दिया गया',
    bn: 'জমা বাতিল করা হয়েছে',
    ur: 'ڈپازٹ منسوخ کر دیا گیا',
    ja: '入金が取り消されました',
    id: 'Setoran Dibatalkan',
    vi: 'Khoản nạp đã bị hoàn lại',
    ko: '입금이 취소되었습니다',
    th: 'ยกเลิกรายการฝากเงินแล้ว',
    tr: 'Para Yatırma İşlemi İptal Edildi',
    ar: 'تم عكس الإيداع',
    fa: 'واریز برگشت داده شد',
    he: 'ההפקדה בוטלה',
    sw: 'Amana Imerudishwa',
    am: 'ተቀማጭ ተመልሷል',
    ta: 'வைப்புத்தொகை திரும்பப் பெறப்பட்டது',
    ms: 'Deposit Dibatalkan',
  },
  'Withdrawal Status Updated': {
    es: 'Estado del retiro actualizado',
    fr: 'Statut du retrait mis à jour',
    de: 'Auszahlungsstatus aktualisiert',
    pt: 'Status do saque atualizado',
    ru: 'Статус вывода средств обновлён',
    it: 'Stato del prelievo aggiornato',
    nl: 'Opnamestatus bijgewerkt',
    pl: 'Status wypłaty zaktualizowany',
    uk: 'Статус виведення коштів оновлено',
    'zh-CN': '提款状态已更新',
    hi: 'निकासी की स्थिति अपडेट हुई',
    bn: 'উত্তোলনের স্থিতি আপডেট হয়েছে',
    ur: 'رقم نکلوانے کی حیثیت اپ ڈیٹ ہو گئی',
    ja: '出金ステータスが更新されました',
    id: 'Status Penarikan Diperbarui',
    vi: 'Trạng thái rút tiền đã được cập nhật',
    ko: '출금 상태가 업데이트되었습니다',
    th: 'อัปเดตสถานะการถอนเงินแล้ว',
    tr: 'Para Çekme Durumu Güncellendi',
    ar: 'تم تحديث حالة السحب',
    fa: 'وضعیت برداشت به‌روزرسانی شد',
    he: 'סטטוס המשיכה עודכן',
    sw: 'Hali ya Utoaji Imesasishwa',
    am: 'የገንዘብ ማውጣት ሁኔታ ተዘምኗል',
    ta: 'பணம் எடுக்கும் நிலை புதுப்பிக்கப்பட்டது',
    ms: 'Status Pengeluaran Dikemas Kini',
  },
  'Withdrawal Completed': {
    es: 'Retiro completado',
    fr: 'Retrait effectué',
    de: 'Auszahlung abgeschlossen',
    pt: 'Saque concluído',
    ru: 'Вывод средств завершён',
    it: 'Prelievo completato',
    nl: 'Opname voltooid',
    pl: 'Wypłata zakończona',
    uk: 'Виведення коштів завершено',
    'zh-CN': '提款已完成',
    hi: 'निकासी पूर्ण हुई',
    bn: 'উত্তোলন সম্পন্ন হয়েছে',
    ur: 'رقم کی واپسی مکمل ہو گئی',
    ja: '出金が完了しました',
    id: 'Penarikan Selesai',
    vi: 'Rút tiền đã hoàn tất',
    ko: '출금이 완료되었습니다',
    th: 'การถอนเงินเสร็จสมบูรณ์',
    tr: 'Para Çekme Tamamlandı',
    ar: 'اكتملت عملية السحب',
    fa: 'برداشت با موفقیت انجام شد',
    he: 'המשיכה הושלמה',
    sw: 'Utoaji Umekamilika',
    am: 'ገንዘብ ማውጣት ተጠናቅቋል',
    ta: 'பணம் எடுத்தல் நிறைவடைந்தது',
    ms: 'Pengeluaran Selesai',
  },
  'Investment Position Activated': {
    es: 'Posición de inversión activada',
    fr: 'Position d’investissement activée',
    de: 'Investmentposition aktiviert',
    pt: 'Posição de investimento ativada',
    ru: 'Инвестиционная позиция активирована',
    it: 'Posizione di investimento attivata',
    nl: 'Investeringspositie geactiveerd',
    pl: 'Pozycja inwestycyjna aktywowana',
    uk: 'Інвестиційну позицію активовано',
    'zh-CN': '投资头寸已激活',
    hi: 'निवेश स्थिति सक्रिय हुई',
    bn: 'বিনিয়োগ অবস্থান সক্রিয় হয়েছে',
    ur: 'سرمایہ کاری کی پوزیشن فعال ہو گئی',
    ja: '投資ポジションが有効化されました',
    id: 'Posisi Investasi Diaktifkan',
    vi: 'Vị thế đầu tư đã được kích hoạt',
    ko: '투자 포지션이 활성화되었습니다',
    th: 'เปิดใช้งานสถานะการลงทุนแล้ว',
    tr: 'Yatırım Pozisyonu Etkinleştirildi',
    ar: 'تم تفعيل مركز الاستثمار',
    fa: 'موقعیت سرمایه‌گذاری فعال شد',
    he: 'פוזיציית ההשקעה הופעלה',
    sw: 'Nafasi ya Uwekezaji Imewashwa',
    am: 'የኢንቨስትመንት ቦታ ነቅቷል',
    ta: 'முதலீட்டு நிலை செயல்படுத்தப்பட்டது',
    ms: 'Kedudukan Pelaburan Diaktifkan',
  },
  'Investment Completed': {
    es: 'Inversión completada',
    fr: 'Investissement arrivé à maturité',
    de: 'Investment abgeschlossen',
    pt: 'Investimento concluído',
    ru: 'Инвестиция завершена',
    it: 'Investimento completato',
    nl: 'Investering voltooid',
    pl: 'Inwestycja zakończona',
    uk: 'Інвестицію завершено',
    'zh-CN': '投资已到期完成',
    hi: 'निवेश पूर्ण हुआ',
    bn: 'বিনিয়োগ সম্পন্ন হয়েছে',
    ur: 'سرمایہ کاری مکمل ہو گئی',
    ja: '投資が満期完了しました',
    id: 'Investasi Selesai',
    vi: 'Khoản đầu tư đã hoàn tất',
    ko: '투자가 만기 완료되었습니다',
    th: 'การลงทุนครบกำหนดแล้ว',
    tr: 'Yatırım Tamamlandı',
    ar: 'اكتمل الاستثمار',
    fa: 'سرمایه‌گذاری به پایان رسید',
    he: 'ההשקעה הושלמה',
    sw: 'Uwekezaji Umekamilika',
    am: 'ኢንቨስትመንቱ ተጠናቅቋል',
    ta: 'முதலீடு நிறைவடைந்தது',
    ms: 'Pelaburan Selesai',
  },
  'Support Desk Reply': {
    es: 'Respuesta del equipo de soporte',
    fr: 'Réponse du service client',
    de: 'Antwort des Support-Teams',
    pt: 'Resposta da equipe de suporte',
    ru: 'Ответ службы поддержки',
    it: 'Risposta del team di supporto',
    nl: 'Antwoord van de klantenservice',
    pl: 'Odpowiedź działu wsparcia',
    uk: 'Відповідь служби підтримки',
    'zh-CN': '客服团队回复',
    hi: 'ग्राहक सहायता टीम का उत्तर',
    bn: 'গ্রাহক সহায়তা দলের উত্তর',
    ur: 'کسٹمر سپورٹ ڈیسک کا جواب',
    ja: 'カスタマーサポートからの返信',
    id: 'Balasan Tim Dukungan',
    vi: 'Phản hồi từ bộ phận hỗ trợ',
    ko: '고객 지원팀 답변',
    th: 'การตอบกลับจากฝ่ายสนับสนุน',
    tr: 'Müşteri Destek Yanıtı',
    ar: 'رد فريق دعم العملاء',
    fa: 'پاسخ تیم پشتیبانی مشتریان',
    he: 'תגובה מצוות תמיכת הלקוחות',
    sw: 'Jibu la Dawati la Msaada',
    am: 'ከደንበኛ ድጋፍ የተሰጠ ምላሽ',
    ta: 'வாடிக்கையாளர் ஆதரவு பதில்',
    ms: 'Balasan Meja Sokongan',
  },
};

// ==================== LRU TRANSLATION CACHE & GEMINI ENGINE ====================

const MAX_CACHE_ENTRIES = 2500;
const translationCache = new Map<string, { text: string; provider: string }>();

function getCachedTranslation(
  targetLanguage: SupportedLanguageCode,
  sourceText: string
): { text: string; provider: string } | null {
  const key = `${targetLanguage}::${sourceText}`;
  const hit = translationCache.get(key);
  if (!hit) return null;
  // Refresh LRU recency
  translationCache.delete(key);
  translationCache.set(key, hit);
  return hit;
}

function setCachedTranslation(
  targetLanguage: SupportedLanguageCode,
  sourceText: string,
  text: string,
  provider: string
): void {
  const key = `${targetLanguage}::${sourceText}`;
  if (translationCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = translationCache.keys().next().value;
    if (oldestKey) translationCache.delete(oldestKey);
  }
  translationCache.set(key, { text, provider });
}

export function clearServerTranslationCache(): void {
  translationCache.clear();
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export type TranslationStatus =
  | 'translated'
  | 'skipped_same_language'
  | 'cached'
  | 'dictionary'
  | 'fallback_original';

export interface TranslationResult {
  originalText: string;
  translatedText: string;
  sourceLanguage: SupportedLanguageCode | 'auto';
  targetLanguage: SupportedLanguageCode;
  provider: 'gemini-4-hydrogen' | 'dictionary' | 'cache' | 'identity' | 'fallback';
  status: TranslationStatus;
  financialIntegrityVerified: boolean;
  fallbackReason?: string;
}

export async function translateTextBatch(params: {
  texts: string[];
  targetLanguage: string;
  sourceLanguage?: SupportedLanguageCode | 'auto';
  context?: 'ui' | 'support' | 'notification' | 'email' | 'financial';
}): Promise<TranslationResult[]> {
  const targetLang = normalizeLanguageCode(params.targetLanguage);
  const sourceLang = params.sourceLanguage || 'auto';
  const context = params.context || 'ui';

  if (!Array.isArray(params.texts) || params.texts.length === 0) {
    return [];
  }

  const results: Array<TranslationResult | null> = new Array(params.texts.length).fill(null);
  const pendingIndices: number[] = [];
  const pendingProtected: ProtectedTextResult[] = [];

  for (let i = 0; i < params.texts.length; i += 1) {
    const raw = typeof params.texts[i] === 'string' ? params.texts[i] : '';
    const trimmed = raw.trim();

    if (!trimmed) {
      results[i] = {
        originalText: raw,
        translatedText: raw,
        sourceLanguage: sourceLang,
        targetLanguage: targetLang,
        provider: 'identity',
        status: 'skipped_same_language',
        financialIntegrityVerified: true,
      };
      continue;
    }

    // If explicitly translating English -> English (or source === target), keep verbatim
    if (sourceLang !== 'auto' && sourceLang === targetLang) {
      results[i] = {
        originalText: raw,
        translatedText: raw,
        sourceLanguage: sourceLang,
        targetLanguage: targetLang,
        provider: 'identity',
        status: 'skipped_same_language',
        financialIntegrityVerified: true,
      };
      continue;
    }

    // Check deterministic financial dictionary first
    const dictHit = CORE_FINANCIAL_PHRASES[trimmed]?.[targetLang];
    if (dictHit) {
      results[i] = {
        originalText: raw,
        translatedText: dictHit,
        sourceLanguage: sourceLang,
        targetLanguage: targetLang,
        provider: 'dictionary',
        status: 'dictionary',
        financialIntegrityVerified: true,
      };
      continue;
    }

    // Check LRU memory cache
    const cached = getCachedTranslation(targetLang, raw);
    if (cached) {
      results[i] = {
        originalText: raw,
        translatedText: cached.text,
        sourceLanguage: sourceLang,
        targetLanguage: targetLang,
        provider: 'cache',
        status: 'cached',
        financialIntegrityVerified: true,
      };
      continue;
    }

    // Protect all financial figures, dates, OTPs, references, and tickers
    const protectedItem = protectFinancialEntities(raw);
    pendingIndices.push(i);
    pendingProtected.push(protectedItem);
  }

  if (pendingIndices.length === 0) {
    return results as TranslationResult[];
  }

  const ai = getGeminiClient();
  if (!ai) {
    // Graceful fallback to original text when server GEMINI_API_KEY is absent
    for (const idx of pendingIndices) {
      const original = params.texts[idx] || '';
      results[idx] = {
        originalText: original,
        translatedText: original,
        sourceLanguage: sourceLang,
        targetLanguage: targetLang,
        provider: 'fallback',
        status: 'fallback_original',
        financialIntegrityVerified: true,
        fallbackReason: 'translation_service_unavailable',
      };
    }
    return results as TranslationResult[];
  }

  const targetMeta = getLanguageMeta(targetLang);

  // Batch up to 25 items per Gemini request for fast, accurate structured translation
  const BATCH_SIZE = 25;
  for (let start = 0; start < pendingIndices.length; start += BATCH_SIZE) {
    const chunkIndices = pendingIndices.slice(start, start + BATCH_SIZE);
    const chunkProtected = pendingProtected.slice(start, start + BATCH_SIZE);
    const payloadArray = chunkProtected.map((item) => item.protectedText);

    try {
      const prompt = [
        `You are the official institutional financial translator for ORBITINVEST.`,
        `Translate each string in the JSON array into ${targetMeta.englishName} (${targetMeta.nativeName}, locale: ${targetMeta.code}).`,
        `Context: ${context}.`,
        `STRICT RULES:`,
        `1. Preserve EVERY placeholder token like [[FIN_0]], [[FIN_1]], etc. EXACTLY character-for-character without translating, renumbering, or altering spacing around numbers.`,
        `2. Never change any financial figure, currency amount, percentage, date, timestamp, transaction reference, OTP code, or brand/ticker name.`,
        `3. Use clear, accurate, formal financial terminology appropriate for institutional and retail investors.`,
        `4. If an entry is already in ${targetMeta.englishName}, return it cleanly with proper punctuation.`,
        `5. Return ONLY a JSON object with shape {"translations": ["...", "..."]} having the EXACT same length (${payloadArray.length}) and order as the input array.`,
        `INPUT JSON ARRAY:`,
        JSON.stringify(payloadArray),
      ].join('\n');

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
        },
      });

      const rawText = (response.text || '').trim();
      const parsed = JSON.parse(rawText) as { translations?: unknown };
      const translatedList = Array.isArray(parsed?.translations) ? parsed.translations : [];

      for (let j = 0; j < chunkIndices.length; j += 1) {
        const origIdx = chunkIndices[j];
        const originalText = params.texts[origIdx] || '';
        const protectedItem = chunkProtected[j];
        const candidate = typeof translatedList[j] === 'string' ? translatedList[j].trim() : '';

        if (!candidate) {
          results[origIdx] = {
            originalText,
            translatedText: originalText,
            sourceLanguage: sourceLang,
            targetLanguage: targetLang,
            provider: 'fallback',
            status: 'fallback_original',
            financialIntegrityVerified: true,
            fallbackReason: 'empty_translation_response',
          };
          continue;
        }

        const restored = restoreFinancialEntities(candidate, protectedItem.tokens);
        const integrity = verifyFinancialIntegrity(originalText, restored.text);

        if (!restored.intact || !integrity.valid) {
          results[origIdx] = {
            originalText,
            translatedText: originalText,
            sourceLanguage: sourceLang,
            targetLanguage: targetLang,
            provider: 'fallback',
            status: 'fallback_original',
            financialIntegrityVerified: true,
            fallbackReason: `financial_integrity_guard:${[...restored.missingTokens, ...integrity.missingEntities].join(',')}`,
          };
          continue;
        }

        setCachedTranslation(targetLang, originalText, restored.text, 'gemini-4-hydrogen');
        results[origIdx] = {
          originalText,
          translatedText: restored.text,
          sourceLanguage: sourceLang,
          targetLanguage: targetLang,
          provider: 'gemini-4-hydrogen',
          status: 'translated',
          financialIntegrityVerified: true,
        };
      }
    } catch (error) {
      const reason = error instanceof Error ? error.message.slice(0, 120) : 'translation_error';
      for (const origIdx of chunkIndices) {
        const originalText = params.texts[origIdx] || '';
        results[origIdx] = {
          originalText,
          translatedText: originalText,
          sourceLanguage: sourceLang,
          targetLanguage: targetLang,
          provider: 'fallback',
          status: 'fallback_original',
          financialIntegrityVerified: true,
          fallbackReason: reason,
        };
      }
    }
  }

  return results as TranslationResult[];
}

export async function translateSingleText(params: {
  text: string;
  targetLanguage: string;
  sourceLanguage?: SupportedLanguageCode | 'auto';
  context?: 'ui' | 'support' | 'notification' | 'email' | 'financial';
}): Promise<TranslationResult> {
  const [result] = await translateTextBatch({
    texts: [params.text],
    targetLanguage: params.targetLanguage,
    sourceLanguage: params.sourceLanguage,
    context: params.context,
  });
  return result;
}

// ==================== LOCALIZED TRANSACTIONAL EMAIL TEMPLATES ====================

export type CustomerEmailType =
  | 'verification'
  | 'password_reset'
  | 'deposit_submitted'
  | 'deposit_approved'
  | 'deposit_rejected'
  | 'deposit_reversed'
  | 'withdrawal_update'
  | 'investment_notification'
  | 'support_reply';

interface EmailLocaleStrings {
  greeting: string;
  amountLabel: string;
  referenceLabel: string;
  statusLabel: string;
  dateLabel: string;
  notesLabel: string;
  securityNote: string;
  footerDisclaimer: string;
  verificationSubject: string;
  verificationHeading: string;
  verificationIntro: string;
  verificationExpire: string;
  passwordResetSubject: string;
  passwordResetHeading: string;
  passwordResetIntro: string;
  depositSubmittedSubject: string;
  depositSubmittedHeading: string;
  depositSubmittedIntro: string;
  depositApprovedSubject: string;
  depositApprovedHeading: string;
  depositApprovedIntro: string;
  depositRejectedSubject: string;
  depositRejectedHeading: string;
  depositRejectedIntro: string;
  depositReversedSubject: string;
  depositReversedHeading: string;
  depositReversedIntro: string;
  withdrawalUpdateSubject: string;
  withdrawalUpdateHeading: string;
  withdrawalUpdateIntro: string;
  investmentNotificationSubject: string;
  investmentNotificationHeading: string;
  investmentNotificationIntro: string;
  supportReplySubject: string;
  supportReplyHeading: string;
  supportReplyIntro: string;
}

const EMAIL_TEMPLATES: Record<SupportedLanguageCode, EmailLocaleStrings> = {
  en: {
    greeting: 'Hello',
    amountLabel: 'Amount',
    referenceLabel: 'Reference',
    statusLabel: 'Status',
    dateLabel: 'Date',
    notesLabel: 'Details / Message',
    securityNote: 'If you did not initiate this request, contact ORBITINVEST Investor Relations immediately.',
    footerDisclaimer: 'ORBITINVEST is an independent investment administration platform. Never share your verification codes or password.',
    verificationSubject: 'ORBITINVEST Email Verification Code',
    verificationHeading: 'Verify Your ORBITINVEST Account',
    verificationIntro: 'Use the 6-digit security verification code below to confirm your investor email address:',
    verificationExpire: 'This code expires in 15 minutes.',
    passwordResetSubject: 'ORBITINVEST Password Recovery Code',
    passwordResetHeading: 'ORBITINVEST Password Recovery',
    passwordResetIntro: 'Use the 6-digit recovery code below to reset your account password:',
    depositSubmittedSubject: 'ORBITINVEST Deposit Submission Received',
    depositSubmittedHeading: 'Deposit Submission Received (Pending Review)',
    depositSubmittedIntro: 'Your deposit submission has been logged and is awaiting administrator verification.',
    depositApprovedSubject: 'ORBITINVEST Deposit Verified & Credited',
    depositApprovedHeading: 'Deposit Verified & Credited',
    depositApprovedIntro: 'Your deposit has been verified and credited to your ORBITINVEST cash ledger.',
    depositRejectedSubject: 'ORBITINVEST Deposit Submission Update',
    depositRejectedHeading: 'Deposit Submission Rejected',
    depositRejectedIntro: 'Your recent deposit submission could not be approved. Please review the details below.',
    depositReversedSubject: 'ORBITINVEST Deposit Reversal Notice',
    depositReversedHeading: 'Deposit Reversed',
    depositReversedIntro: 'A previously credited deposit has been reversed following administrative audit.',
    withdrawalUpdateSubject: 'ORBITINVEST Withdrawal Update',
    withdrawalUpdateHeading: 'Withdrawal Status Update',
    withdrawalUpdateIntro: 'There has been an update to your ORBITINVEST withdrawal request.',
    investmentNotificationSubject: 'ORBITINVEST Investment Portfolio Notification',
    investmentNotificationHeading: 'Investment Portfolio Update',
    investmentNotificationIntro: 'An administrator-verified update has been recorded on your investment portfolio.',
    supportReplySubject: 'ORBITINVEST Customer Support Reply',
    supportReplyHeading: 'Response from ORBITINVEST Investor Support',
    supportReplyIntro: 'Our investor support desk has replied to your inquiry:',
  },
  fr: {
    greeting: 'Bonjour',
    amountLabel: 'Montant',
    referenceLabel: 'Référence',
    statusLabel: 'Statut',
    dateLabel: 'Date',
    notesLabel: 'Détails / Message',
    securityNote: 'Si vous n’êtes pas à l’origine de cette demande, contactez immédiatement le service client ORBITINVEST.',
    footerDisclaimer: 'ORBITINVEST est une plateforme indépendante d’administration de portefeuilles. Ne partagez jamais vos codes de vérification.',
    verificationSubject: 'Code de vérification e-mail ORBITINVEST',
    verificationHeading: 'Vérifiez votre compte ORBITINVEST',
    verificationIntro: 'Utilisez le code de vérification à 6 chiffres ci-dessous pour confirmer votre adresse e-mail :',
    verificationExpire: 'Ce code expire dans 15 minutes.',
    passwordResetSubject: 'Code de récupération de mot de passe ORBITINVEST',
    passwordResetHeading: 'Récupération du mot de passe ORBITINVEST',
    passwordResetIntro: 'Utilisez le code de récupération à 6 chiffres ci-dessous pour réinitialiser votre mot de passe :',
    depositSubmittedSubject: 'Demande de dépôt ORBITINVEST reçue',
    depositSubmittedHeading: 'Demande de dépôt reçue (En attente)',
    depositSubmittedIntro: 'Votre demande de dépôt a été enregistrée et attend la vérification par un administrateur.',
    depositApprovedSubject: 'Dépôt ORBITINVEST vérifié et crédité',
    depositApprovedHeading: 'Dépôt vérifié et crédité',
    depositApprovedIntro: 'Votre dépôt a été vérifié et crédité sur votre compte espèces ORBITINVEST.',
    depositRejectedSubject: 'Mise à jour de votre dépôt ORBITINVEST',
    depositRejectedHeading: 'Demande de dépôt rejetée',
    depositRejectedIntro: 'Votre récente demande de dépôt n’a pas pu être approuvée. Veuillez consulter les détails ci-dessous.',
    depositReversedSubject: 'Avis d’annulation de dépôt ORBITINVEST',
    depositReversedHeading: 'Dépôt annulé',
    depositReversedIntro: 'Un dépôt précédemment crédité a été annulé à la suite d’un audit administratif.',
    withdrawalUpdateSubject: 'Mise à jour de votre retrait ORBITINVEST',
    withdrawalUpdateHeading: 'Mise à jour du statut de retrait',
    withdrawalUpdateIntro: 'Le statut de votre demande de retrait ORBITINVEST a été mis à jour.',
    investmentNotificationSubject: 'Notification de portefeuille ORBITINVEST',
    investmentNotificationHeading: 'Mise à jour du portefeuille d’investissement',
    investmentNotificationIntro: 'Une mise à jour vérifiée par l’administrateur a été enregistrée sur votre portefeuille.',
    supportReplySubject: 'Réponse du support client ORBITINVEST',
    supportReplyHeading: 'Réponse du service investisseurs ORBITINVEST',
    supportReplyIntro: 'Notre équipe de support a répondu à votre demande :',
  },
  es: {
    greeting: 'Hola',
    amountLabel: 'Monto',
    referenceLabel: 'Referencia',
    statusLabel: 'Estado',
    dateLabel: 'Fecha',
    notesLabel: 'Detalles / Mensaje',
    securityNote: 'Si no iniciaste esta solicitud, comunícate de inmediato con Atención al Inversor de ORBITINVEST.',
    footerDisclaimer: 'ORBITINVEST es una plataforma independiente de administración de inversiones. Nunca compartas tus códigos de verificación.',
    verificationSubject: 'Código de verificación de correo de ORBITINVEST',
    verificationHeading: 'Verifica tu cuenta de ORBITINVEST',
    verificationIntro: 'Utiliza el siguiente código de seguridad de 6 dígitos para confirmar tu dirección de correo:',
    verificationExpire: 'Este código vence en 15 minutos.',
    passwordResetSubject: 'Código de recuperación de contraseña de ORBITINVEST',
    passwordResetHeading: 'Recuperación de contraseña de ORBITINVEST',
    passwordResetIntro: 'Utiliza el siguiente código de recuperación de 6 dígitos para restablecer tu contraseña:',
    depositSubmittedSubject: 'Solicitud de depósito recibida — ORBITINVEST',
    depositSubmittedHeading: 'Solicitud de depósito recibida (Pendiente)',
    depositSubmittedIntro: 'Tu solicitud de depósito ha sido registrada y espera la verificación del administrador.',
    depositApprovedSubject: 'Depósito verificado y acreditado — ORBITINVEST',
    depositApprovedHeading: 'Depósito verificado y acreditado',
    depositApprovedIntro: 'Tu depósito ha sido verificado y acreditado en tu saldo de ORBITINVEST.',
    depositRejectedSubject: 'Actualización de depósito — ORBITINVEST',
    depositRejectedHeading: 'Solicitud de depósito rechazada',
    depositRejectedIntro: 'Tu solicitud de depósito reciente no pudo ser aprobada. Revisa los detalles a continuación.',
    depositReversedSubject: 'Aviso de reversión de depósito — ORBITINVEST',
    depositReversedHeading: 'Depósito revertido',
    depositReversedIntro: 'Un depósito acreditado anteriormente ha sido revertido tras una auditoría administrativa.',
    withdrawalUpdateSubject: 'Actualización de retiro — ORBITINVEST',
    withdrawalUpdateHeading: 'Actualización del estado de retiro',
    withdrawalUpdateIntro: 'Se ha registrado una actualización en tu solicitud de retiro de ORBITINVEST.',
    investmentNotificationSubject: 'Notificación de inversión — ORBITINVEST',
    investmentNotificationHeading: 'Actualización de cartera de inversión',
    investmentNotificationIntro: 'Se ha registrado una actualización verificada por el administrador en tu cartera.',
    supportReplySubject: 'Respuesta de soporte al cliente — ORBITINVEST',
    supportReplyHeading: 'Respuesta del equipo de soporte de ORBITINVEST',
    supportReplyIntro: 'Nuestro equipo de soporte ha respondido a tu consulta:',
  },
  pt: {
    greeting: 'Olá',
    amountLabel: 'Valor',
    referenceLabel: 'Referência',
    statusLabel: 'Status',
    dateLabel: 'Data',
    notesLabel: 'Detalhes / Mensagem',
    securityNote: 'Se você não iniciou esta solicitação, entre em contato imediatamente com o Suporte ORBITINVEST.',
    footerDisclaimer: 'A ORBITINVEST é uma plataforma independente de administração de investimentos. Nunca compartilhe seus códigos de verificação.',
    verificationSubject: 'Código de verificação de e-mail ORBITINVEST',
    verificationHeading: 'Verifique sua conta ORBITINVEST',
    verificationIntro: 'Use o código de segurança de 6 dígitos abaixo para confirmar seu e-mail de investidor:',
    verificationExpire: 'Este código expira em 15 minutos.',
    passwordResetSubject: 'Código de recuperação de senha ORBITINVEST',
    passwordResetHeading: 'Recuperação de senha ORBITINVEST',
    passwordResetIntro: 'Use o código de recuperação de 6 dígitos abaixo para redefinir sua senha:',
    depositSubmittedSubject: 'Solicitação de depósito recebida — ORBITINVEST',
    depositSubmittedHeading: 'Depósito recebido (Aguardando análise)',
    depositSubmittedIntro: 'Sua solicitação de depósito foi registrada e aguarda verificação do administrador.',
    depositApprovedSubject: 'Depósito verificado e creditado — ORBITINVEST',
    depositApprovedHeading: 'Depósito verificado e creditado',
    depositApprovedIntro: 'Seu depósito foi verificado e creditado em seu saldo ORBITINVEST.',
    depositRejectedSubject: 'Atualização de depósito — ORBITINVEST',
    depositRejectedHeading: 'Solicitação de depósito rejeitada',
    depositRejectedIntro: 'Sua solicitação de depósito recente não pôde ser aprovada. Veja os detalhes abaixo.',
    depositReversedSubject: 'Aviso de estorno de depósito — ORBITINVEST',
    depositReversedHeading: 'Depósito estornado',
    depositReversedIntro: 'Um depósito creditado anteriormente foi estornado após auditoria administrativa.',
    withdrawalUpdateSubject: 'Atualização de saque — ORBITINVEST',
    withdrawalUpdateHeading: 'Atualização do status do saque',
    withdrawalUpdateIntro: 'Houve uma atualização em sua solicitação de saque na ORBITINVEST.',
    investmentNotificationSubject: 'Notificação de investimento — ORBITINVEST',
    investmentNotificationHeading: 'Atualização do portfólio de investimentos',
    investmentNotificationIntro: 'Uma atualização verificada pelo administrador foi registrada em seu portfólio.',
    supportReplySubject: 'Resposta do suporte ao cliente — ORBITINVEST',
    supportReplyHeading: 'Resposta da equipe de suporte ORBITINVEST',
    supportReplyIntro: 'Nossa equipe de suporte respondeu à sua solicitação:',
  },
  de: {
    greeting: 'Hallo',
    amountLabel: 'Betrag',
    referenceLabel: 'Referenz',
    statusLabel: 'Status',
    dateLabel: 'Datum',
    notesLabel: 'Details / Nachricht',
    securityNote: 'Falls Sie diese Anfrage nicht ausgelöst haben, kontaktieren Sie bitte umgehend den ORBITINVEST Support.',
    footerDisclaimer: 'ORBITINVEST ist eine unabhängige Plattform für Portfolioverwaltung. Teilen Sie niemals Ihre Verifizierungscodes.',
    verificationSubject: 'ORBITINVEST E-Mail-Bestätigungscode',
    verificationHeading: 'Bestätigen Sie Ihr ORBITINVEST Konto',
    verificationIntro: 'Verwenden Sie den folgenden 6-stelligen Sicherheitscode zur Bestätigung Ihrer E-Mail-Adresse:',
    verificationExpire: 'Dieser Code läuft in 15 Minuten ab.',
    passwordResetSubject: 'ORBITINVEST Passwort-Wiederherstellungscode',
    passwordResetHeading: 'ORBITINVEST Passwort zurücksetzen',
    passwordResetIntro: 'Verwenden Sie den folgenden 6-stelligen Wiederherstellungscode, um Ihr Passwort zurückzusetzen:',
    depositSubmittedSubject: 'ORBITINVEST Einzahlungsantrag eingegangen',
    depositSubmittedHeading: 'Einzahlungsantrag eingegangen (In Prüfung)',
    depositSubmittedIntro: 'Ihr Einzahlungsantrag wurde protokolliert und wartet auf die Prüfung durch einen Administrator.',
    depositApprovedSubject: 'ORBITINVEST Einzahlung verifiziert & gutgeschrieben',
    depositApprovedHeading: 'Einzahlung verifiziert & gutgeschrieben',
    depositApprovedIntro: 'Ihre Einzahlung wurde verifiziert und Ihrem ORBITINVEST Konto gutgeschrieben.',
    depositRejectedSubject: 'ORBITINVEST Aktualisierung Ihrer Einzahlung',
    depositRejectedHeading: 'Einzahlungsantrag abgelehnt',
    depositRejectedIntro: 'Ihr letzter Einzahlungsantrag konnte nicht genehmigt werden. Bitte prüfen Sie die Details unten.',
    depositReversedSubject: 'ORBITINVEST Hinweis zur Einzahlungsstornierung',
    depositReversedHeading: 'Einzahlung storniert',
    depositReversedIntro: 'Eine zuvor gutgeschriebene Einzahlung wurde nach administrativer Prüfung storniert.',
    withdrawalUpdateSubject: 'ORBITINVEST Auszahlungsstatus aktualisiert',
    withdrawalUpdateHeading: 'Aktualisierung Ihrer Auszahlung',
    withdrawalUpdateIntro: 'Es gibt eine Aktualisierung zu Ihrem ORBITINVEST Auszahlungsantrag.',
    investmentNotificationSubject: 'ORBITINVEST Portfolio-Benachrichtigung',
    investmentNotificationHeading: 'Aktualisierung Ihres Investmentportfolios',
    investmentNotificationIntro: 'Eine vom Administrator verifizierte Aktualisierung wurde in Ihrem Portfolio verbucht.',
    supportReplySubject: 'ORBITINVEST Kundensupport-Antwort',
    supportReplyHeading: 'Antwort vom ORBITINVEST Support-Team',
    supportReplyIntro: 'Unser Support-Team hat auf Ihre Anfrage geantwortet:',
  },
  ar: {
    greeting: 'مرحباً',
    amountLabel: 'المبلغ',
    referenceLabel: 'المرجع',
    statusLabel: 'الحالة',
    dateLabel: 'التاريخ',
    notesLabel: 'التفاصيل / الرسالة',
    securityNote: 'إذا لم تقم بإجراء هذا الطلب، يرجى التواصل فوراً مع فريق دعم المستثمرين في ORBITINVEST.',
    footerDisclaimer: 'ORBITINVEST منصة مستقلة لإدارة المحافظ الاستثمارية. لا تشارك رموز التحقق أو كلمة المرور مع أي شخص.',
    verificationSubject: 'رمز التحقق من البريد الإلكتروني — ORBITINVEST',
    verificationHeading: 'تأكيد حسابك في ORBITINVEST',
    verificationIntro: 'استخدم رمز الأمان المكون من 6 أرقام أدناه لتأكيد عنوان بريدك الإلكتروني:',
    verificationExpire: 'تنتهي صلاحية هذا الرمز خلال 15 دقيقة.',
    passwordResetSubject: 'رمز استعادة كلمة المرور — ORBITINVEST',
    passwordResetHeading: 'استعادة كلمة المرور في ORBITINVEST',
    passwordResetIntro: 'استخدم رمز الاستعادة المكون من 6 أرقام أدناه لإعادة تعيين كلمة المرور:',
    depositSubmittedSubject: 'تم استلام طلب الإيداع — ORBITINVEST',
    depositSubmittedHeading: 'تم استلام طلب الإيداع (قيد المراجعة)',
    depositSubmittedIntro: 'تم تسجيل طلب الإيداع الخاص بك وهو بانتظار المراجعة والتحقق من الإدارة.',
    depositApprovedSubject: 'تم التحقق من الإيداع وإضافته — ORBITINVEST',
    depositApprovedHeading: 'تم التحقق من الإيداع وإضافته إلى الرصيد',
    depositApprovedIntro: 'تم التحقق من إيداعك وإضافته بنجاح إلى رصيدك النقدي في ORBITINVEST.',
    depositRejectedSubject: 'تحديث حول طلب الإيداع — ORBITINVEST',
    depositRejectedHeading: 'تم رفض طلب الإيداع',
    depositRejectedIntro: 'تعذر اعتماد طلب الإيداع الأخير الخاص بك. يرجى مراجعة التفاصيل أدناه.',
    depositReversedSubject: 'إشعار عكس الإيداع — ORBITINVEST',
    depositReversedHeading: 'تم عكس الإيداع',
    depositReversedIntro: 'تم عكس إيداع سابق بعد المراجعة الإدارية.',
    withdrawalUpdateSubject: 'تحديث حالة السحب — ORBITINVEST',
    withdrawalUpdateHeading: 'تحديث طلب السحب',
    withdrawalUpdateIntro: 'يوجد تحديث جديد على طلب السحب الخاص بك في ORBITINVEST.',
    investmentNotificationSubject: 'إشعار المحفظة الاستثمارية — ORBITINVEST',
    investmentNotificationHeading: 'تحديث المحفظة الاستثمارية',
    investmentNotificationIntro: 'تم تسجيل تحديث معتمد من الإدارة في محفظتك الاستثمارية.',
    supportReplySubject: 'رد دعم العملاء — ORBITINVEST',
    supportReplyHeading: 'رد من فريق دعم المستثمرين في ORBITINVEST',
    supportReplyIntro: 'قام فريق دعم العملاء بالرد على استفسارك:',
  },
  'zh-CN': {
    greeting: '您好',
    amountLabel: '金额',
    referenceLabel: '参考编号',
    statusLabel: '状态',
    dateLabel: '日期',
    notesLabel: '详情 / 留言',
    securityNote: '如果这不是您本人的操作，请立即联系 ORBITINVEST 投资者关系团队。',
    footerDisclaimer: 'ORBITINVEST 是独立的投资管理平台。请勿向任何人透露您的验证码或密码。',
    verificationSubject: 'ORBITINVEST 邮箱验证码',
    verificationHeading: '验证您的 ORBITINVEST 账户',
    verificationIntro: '请使用下方 6 位安全验证码确认您的投资者邮箱地址：',
    verificationExpire: '该验证码将在 15 分钟后失效。',
    passwordResetSubject: 'ORBITINVEST 密码重置验证码',
    passwordResetHeading: 'ORBITINVEST 密码找回',
    passwordResetIntro: '请使用下方 6 位恢复验证码重置您的账户密码：',
    depositSubmittedSubject: 'ORBITINVEST 存款申请已收到',
    depositSubmittedHeading: '存款申请已提交（待审核）',
    depositSubmittedIntro: '您的存款申请已记录，正在等待管理员核验。',
    depositApprovedSubject: 'ORBITINVEST 存款已核验并入账',
    depositApprovedHeading: '存款已核验并入账',
    depositApprovedIntro: '您的存款已通过核验并计入您的 ORBITINVEST 现金账本。',
    depositRejectedSubject: 'ORBITINVEST 存款申请更新',
    depositRejectedHeading: '存款申请已被拒绝',
    depositRejectedIntro: '您最近的存款申请未能获批，请查看下方详情。',
    depositReversedSubject: 'ORBITINVEST 存款冲正通知',
    depositReversedHeading: '存款已冲正',
    depositReversedIntro: '经管理员审计，一笔先前入账的存款已冲正处理。',
    withdrawalUpdateSubject: 'ORBITINVEST 提款状态更新',
    withdrawalUpdateHeading: '提款进度更新',
    withdrawalUpdateIntro: '您的 ORBITINVEST 提款申请有新的状态更新。',
    investmentNotificationSubject: 'ORBITINVEST 投资组合通知',
    investmentNotificationHeading: '投资组合更新',
    investmentNotificationIntro: '您的投资组合已记录一项经管理员核验的更新。',
    supportReplySubject: 'ORBITINVEST 客户支持回复',
    supportReplyHeading: 'ORBITINVEST 投资者支持团队回复',
    supportReplyIntro: '我们的支持团队已回复您的咨询：',
  },
  hi: {
    greeting: 'नमस्ते',
    amountLabel: 'राशि',
    referenceLabel: 'संदर्भ संख्या',
    statusLabel: 'स्थिति',
    dateLabel: 'तिथि',
    notesLabel: 'विवरण / संदेश',
    securityNote: 'यदि आपने यह अनुरोध नहीं किया है, तो कृपया तुरंत ORBITINVEST निवेशक सहायता से संपर्क करें।',
    footerDisclaimer: 'ORBITINVEST एक स्वतंत्र निवेश प्रबंधन मंच है। अपना सत्यापन कोड या पासवर्ड कभी किसी के साथ साझा न करें।',
    verificationSubject: 'ORBITINVEST ईमेल सत्यापन कोड',
    verificationHeading: 'अपना ORBITINVEST खाता सत्यापित करें',
    verificationIntro: 'अपना निवेशक ईमेल पता सत्यापित करने के लिए नीचे दिए गए 6-अंकीय सुरक्षा कोड का उपयोग करें:',
    verificationExpire: 'यह कोड 15 मिनट में समाप्त हो जाएगा।',
    passwordResetSubject: 'ORBITINVEST पासवर्ड रिकवरी कोड',
    passwordResetHeading: 'ORBITINVEST पासवर्ड रिकवरी',
    passwordResetIntro: 'अपना पासवर्ड रीसेट करने के लिए नीचे दिए गए 6-अंकीय रिकवरी कोड का उपयोग करें:',
    depositSubmittedSubject: 'ORBITINVEST जमा अनुरोध प्राप्त हुआ',
    depositSubmittedHeading: 'जमा अनुरोध प्राप्त (समीक्षाधीन)',
    depositSubmittedIntro: 'आपका जमा अनुरोध दर्ज कर लिया गया है और व्यवस्थापक सत्यापन की प्रतीक्षा में है।',
    depositApprovedSubject: 'ORBITINVEST जमा सत्यापित और क्रेडिट किया गया',
    depositApprovedHeading: 'जमा सत्यापित और क्रेडिट किया गया',
    depositApprovedIntro: 'आपका जमा सत्यापित हो गया है और आपके ORBITINVEST नकद खाते में क्रेडिट कर दिया गया है।',
    depositRejectedSubject: 'ORBITINVEST जमा अनुरोध अपडेट',
    depositRejectedHeading: 'जमा अनुरोध अस्वीकृत',
    depositRejectedIntro: 'आपका हालिया जमा अनुरोध स्वीकृत नहीं हो सका। कृपया नीचे विवरण देखें।',
    depositReversedSubject: 'ORBITINVEST जमा रिवर्सल सूचना',
    depositReversedHeading: 'जमा वापस कर दिया गया',
    depositReversedIntro: 'प्रशासनिक ऑडिट के बाद पूर्व में क्रेडिट किया गया जमा वापस कर दिया गया है।',
    withdrawalUpdateSubject: 'ORBITINVEST निकासी स्थिति अपडेट',
    withdrawalUpdateHeading: 'निकासी स्थिति अपडेट',
    withdrawalUpdateIntro: 'आपके ORBITINVEST निकासी अनुरोध पर एक नया अपडेट आया है।',
    investmentNotificationSubject: 'ORBITINVEST निवेश पोर्टफोलियो सूचना',
    investmentNotificationHeading: 'निवेश पोर्टफोलियो अपडेट',
    investmentNotificationIntro: 'आपके निवेश पोर्टफोलियो पर व्यवस्थापक-सत्यापित अपडेट दर्ज किया गया है।',
    supportReplySubject: 'ORBITINVEST ग्राहक सहायता उत्तर',
    supportReplyHeading: 'ORBITINVEST सहायता टीम का उत्तर',
    supportReplyIntro: 'हमारी ग्राहक सहायता टीम ने आपकी पूछताछ का उत्तर दिया है:',
  },
  ru: {
    greeting: 'Здравствуйте',
    amountLabel: 'Сумма',
    referenceLabel: 'Номер операции',
    statusLabel: 'Статус',
    dateLabel: 'Дата',
    notesLabel: 'Детали / Сообщение',
    securityNote: 'Если вы не инициировали этот запрос, немедленно свяжитесь со службой поддержки инвесторов ORBITINVEST.',
    footerDisclaimer: 'ORBITINVEST — независимая платформа управления инвестициями. Никогда не передавайте коды подтверждения или пароль.',
    verificationSubject: 'Код подтверждения электронной почты ORBITINVEST',
    verificationHeading: 'Подтвердите свой аккаунт ORBITINVEST',
    verificationIntro: 'Используйте 6-значный код безопасности ниже для подтверждения вашего адреса электронной почты:',
    verificationExpire: 'Срок действия кода истекает через 15 минут.',
    passwordResetSubject: 'Код восстановления пароля ORBITINVEST',
    passwordResetHeading: 'Восстановление пароля ORBITINVEST',
    passwordResetIntro: 'Используйте 6-значный код восстановления ниже для сброса пароля:',
    depositSubmittedSubject: 'Заявка на депозит получена — ORBITINVEST',
    depositSubmittedHeading: 'Заявка на депозит получена (На проверке)',
    depositSubmittedIntro: 'Ваша заявка на депозит зарегистрирована и ожидает проверки администратором.',
    depositApprovedSubject: 'Депозит проверен и зачислен — ORBITINVEST',
    depositApprovedHeading: 'Депозит проверен и зачислен',
    depositApprovedIntro: 'Ваш депозит проверен и зачислен на ваш денежный счёт ORBITINVEST.',
    depositRejectedSubject: 'Обновление по заявке на депозит — ORBITINVEST',
    depositRejectedHeading: 'Заявка на депозит отклонена',
    depositRejectedIntro: 'Ваша недавняя заявка на депозит не была одобрена. Ознакомьтесь с деталями ниже.',
    depositReversedSubject: 'Уведомление об отмене депозита — ORBITINVEST',
    depositReversedHeading: 'Депозит отменён',
    depositReversedIntro: 'Ранее зачисленный депозит был отменён по итогам административной проверки.',
    withdrawalUpdateSubject: 'Обновление статуса вывода — ORBITINVEST',
    withdrawalUpdateHeading: 'Обновление заявки на вывод средств',
    withdrawalUpdateIntro: 'Статус вашей заявки на вывод средств в ORBITINVEST обновлён.',
    investmentNotificationSubject: 'Уведомление об инвестиционном портфеле — ORBITINVEST',
    investmentNotificationHeading: 'Обновление инвестиционного портфеля',
    investmentNotificationIntro: 'В ваш инвестиционный портфель внесена запись, проверенная администратором.',
    supportReplySubject: 'Ответ службы поддержки ORBITINVEST',
    supportReplyHeading: 'Ответ команды поддержки инвесторов ORBITINVEST',
    supportReplyIntro: 'Наша служба поддержки ответила на ваше обращение:',
  },
  it: {
    greeting: 'Gentile',
    amountLabel: 'Importo',
    referenceLabel: 'Riferimento',
    statusLabel: 'Stato',
    dateLabel: 'Data',
    notesLabel: 'Dettagli / Messaggio',
    securityNote: 'Se non hai avviato questa richiesta, contatta immediatamente l’assistenza investitori ORBITINVEST.',
    footerDisclaimer: 'ORBITINVEST è una piattaforma indipendente di amministrazione degli investimenti. Non condividere mai i codici di verifica o la password.',
    verificationSubject: 'Codice di verifica e-mail ORBITINVEST',
    verificationHeading: 'Verifica il tuo account ORBITINVEST',
    verificationIntro: 'Usa il codice di sicurezza a 6 cifre qui sotto per confermare il tuo indirizzo e-mail:',
    verificationExpire: 'Questo codice scade tra 15 minuti.',
    passwordResetSubject: 'Codice di recupero password ORBITINVEST',
    passwordResetHeading: 'Recupero password ORBITINVEST',
    passwordResetIntro: 'Usa il codice di recupero a 6 cifre qui sotto per reimpostare la password:',
    depositSubmittedSubject: 'Richiesta di deposito ricevuta — ORBITINVEST',
    depositSubmittedHeading: 'Deposito ricevuto (In attesa di verifica)',
    depositSubmittedIntro: 'La tua richiesta di deposito è stata registrata ed è in attesa di verifica da parte dell’amministratore.',
    depositApprovedSubject: 'Deposito verificato e accreditato — ORBITINVEST',
    depositApprovedHeading: 'Deposito verificato e accreditato',
    depositApprovedIntro: 'Il tuo deposito è stato verificato e accreditato sul tuo saldo ORBITINVEST.',
    depositRejectedSubject: 'Aggiornamento richiesta di deposito — ORBITINVEST',
    depositRejectedHeading: 'Richiesta di deposito rifiutata',
    depositRejectedIntro: 'La tua recente richiesta di deposito non è stata approvata. Consulta i dettagli qui sotto.',
    depositReversedSubject: 'Avviso di storno deposito — ORBITINVEST',
    depositReversedHeading: 'Deposito stornato',
    depositReversedIntro: 'Un deposito precedentemente accreditato è stato stornato a seguito di revisione amministrativa.',
    withdrawalUpdateSubject: 'Aggiornamento prelievo — ORBITINVEST',
    withdrawalUpdateHeading: 'Aggiornamento stato prelievo',
    withdrawalUpdateIntro: 'È disponibile un aggiornamento sulla tua richiesta di prelievo ORBITINVEST.',
    investmentNotificationSubject: 'Notifica portafoglio investimenti — ORBITINVEST',
    investmentNotificationHeading: 'Aggiornamento portafoglio investimenti',
    investmentNotificationIntro: 'Un aggiornamento verificato dall’amministratore è stato registrato nel tuo portafoglio.',
    supportReplySubject: 'Risposta assistenza clienti ORBITINVEST',
    supportReplyHeading: 'Risposta dal team supporto investitori ORBITINVEST',
    supportReplyIntro: 'Il nostro team di supporto ha risposto alla tua richiesta:',
  },
  nl: {
    greeting: 'Hallo',
    amountLabel: 'Bedrag',
    referenceLabel: 'Referentie',
    statusLabel: 'Status',
    dateLabel: 'Datum',
    notesLabel: 'Details / Bericht',
    securityNote: 'Als u dit verzoek niet heeft ingediend, neem dan onmiddellijk contact op met ORBITINVEST Investor Relations.',
    footerDisclaimer: 'ORBITINVEST is een onafhankelijk platform voor portefeuillebeheer. Deel nooit uw verificatiecodes of wachtwoord.',
    verificationSubject: 'ORBITINVEST e-mailverificatiecode',
    verificationHeading: 'Verifieer uw ORBITINVEST-account',
    verificationIntro: 'Gebruik de onderstaande 6-cijferige beveiligingscode om uw e-mailadres te bevestigen:',
    verificationExpire: 'Deze code verloopt over 15 minuten.',
    passwordResetSubject: 'ORBITINVEST wachtwoordherstelcode',
    passwordResetHeading: 'ORBITINVEST wachtwoordherstel',
    passwordResetIntro: 'Gebruik de onderstaande 6-cijferige herstelcode om uw wachtwoord opnieuw in te stellen:',
    depositSubmittedSubject: 'ORBITINVEST stortingsverzoek ontvangen',
    depositSubmittedHeading: 'Stortingsverzoek ontvangen (In behandeling)',
    depositSubmittedIntro: 'Uw stortingsverzoek is geregistreerd en wacht op controle door een beheerder.',
    depositApprovedSubject: 'ORBITINVEST storting geverifieerd en bijgeschreven',
    depositApprovedHeading: 'Storting geverifieerd en bijgeschreven',
    depositApprovedIntro: 'Uw storting is geverifieerd en bijgeschreven op uw ORBITINVEST-saldo.',
    depositRejectedSubject: 'ORBITINVEST update stortingsverzoek',
    depositRejectedHeading: 'Stortingsverzoek afgewezen',
    depositRejectedIntro: 'Uw recente stortingsverzoek kon niet worden goedgekeurd. Bekijk de details hieronder.',
    depositReversedSubject: 'ORBITINVEST melding storting teruggedraaid',
    depositReversedHeading: 'Storting teruggedraaid',
    depositReversedIntro: 'Een eerder bijgeschreven storting is na administratieve controle teruggedraaid.',
    withdrawalUpdateSubject: 'ORBITINVEST opname-update',
    withdrawalUpdateHeading: 'Update opnamestatus',
    withdrawalUpdateIntro: 'Er is een update voor uw ORBITINVEST-opnameverzoek.',
    investmentNotificationSubject: 'ORBITINVEST portefeuillemelding',
    investmentNotificationHeading: 'Update investeringsportefeuille',
    investmentNotificationIntro: 'Een door de beheerder geverifieerde update is vastgelegd in uw portefeuille.',
    supportReplySubject: 'ORBITINVEST antwoord klantenservice',
    supportReplyHeading: 'Antwoord van ORBITINVEST Investor Support',
    supportReplyIntro: 'Ons supportteam heeft op uw bericht gereageerd:',
  },
  pl: {
    greeting: 'Witaj',
    amountLabel: 'Kwota',
    referenceLabel: 'Numer referencyjny',
    statusLabel: 'Status',
    dateLabel: 'Data',
    notesLabel: 'Szczegóły / Wiadomość',
    securityNote: 'Jeśli to nie Ty złożyłeś to żądanie, natychmiast skontaktuj się z działem obsługi inwestorów ORBITINVEST.',
    footerDisclaimer: 'ORBITINVEST to niezależna platforma administracji inwestycjami. Nigdy nie udostępniaj kodów weryfikacyjnych ani hasła.',
    verificationSubject: 'Kod weryfikacyjny e-mail ORBITINVEST',
    verificationHeading: 'Zweryfikuj swoje konto ORBITINVEST',
    verificationIntro: 'Użyj poniższego 6-cyfrowego kodu bezpieczeństwa, aby potwierdzić swój adres e-mail:',
    verificationExpire: 'Ten kod wygasa za 15 minut.',
    passwordResetSubject: 'Kod odzyskiwania hasła ORBITINVEST',
    passwordResetHeading: 'Odzyskiwanie hasła ORBITINVEST',
    passwordResetIntro: 'Użyj poniższego 6-cyfrowego kodu odzyskiwania, aby zresetować hasło:',
    depositSubmittedSubject: 'Otrzymano zgłoszenie wpłaty — ORBITINVEST',
    depositSubmittedHeading: 'Zgłoszenie wpłaty otrzymane (Oczekuje na weryfikację)',
    depositSubmittedIntro: 'Twoje zgłoszenie wpłaty zostało zapisane i oczekuje na weryfikację administratora.',
    depositApprovedSubject: 'Wpłata zweryfikowana i zaksięgowana — ORBITINVEST',
    depositApprovedHeading: 'Wpłata zweryfikowana i zaksięgowana',
    depositApprovedIntro: 'Twoja wpłata została zweryfikowana i zaksięgowana na Twoim saldzie ORBITINVEST.',
    depositRejectedSubject: 'Aktualizacja zgłoszenia wpłaty — ORBITINVEST',
    depositRejectedHeading: 'Zgłoszenie wpłaty odrzucone',
    depositRejectedIntro: 'Twoje ostatnie zgłoszenie wpłaty nie mogło zostać zatwierdzone. Sprawdź szczegóły poniżej.',
    depositReversedSubject: 'Powiadomienie o cofnięciu wpłaty — ORBITINVEST',
    depositReversedHeading: 'Wpłata cofnięta',
    depositReversedIntro: 'Wcześniej zaksięgowana wpłata została cofnięta po audycie administracyjnym.',
    withdrawalUpdateSubject: 'Aktualizacja wypłaty — ORBITINVEST',
    withdrawalUpdateHeading: 'Aktualizacja statusu wypłaty',
    withdrawalUpdateIntro: 'Pojawiła się aktualizacja dotycząca Twojego zlecenia wypłaty w ORBITINVEST.',
    investmentNotificationSubject: 'Powiadomienie portfela inwestycyjnego — ORBITINVEST',
    investmentNotificationHeading: 'Aktualizacja portfela inwestycyjnego',
    investmentNotificationIntro: 'W Twoim portfelu zapisano aktualizację zweryfikowaną przez administratora.',
    supportReplySubject: 'Odpowiedź działu wsparcia ORBITINVEST',
    supportReplyHeading: 'Odpowiedź zespołu wsparcia ORBITINVEST',
    supportReplyIntro: 'Nasz zespół wsparcia odpowiedział na Twoje zapytanie:',
  },
  uk: {
    greeting: 'Вітаємо',
    amountLabel: 'Сума',
    referenceLabel: 'Номер операції',
    statusLabel: 'Статус',
    dateLabel: 'Дата',
    notesLabel: 'Деталі / Повідомлення',
    securityNote: 'Якщо ви не ініціювали цей запит, негайно зверніться до служби підтримки інвесторів ORBITINVEST.',
    footerDisclaimer: 'ORBITINVEST — незалежна платформа адміністрування інвестицій. Ніколи не передавайте коди підтвердження чи пароль.',
    verificationSubject: 'Код підтвердження електронної пошти ORBITINVEST',
    verificationHeading: 'Підтвердьте свій обліковий запис ORBITINVEST',
    verificationIntro: 'Використайте 6-значний код безпеки нижче, щоб підтвердити свою електронну пошту:',
    verificationExpire: 'Цей код дійсний протягом 15 хвилин.',
    passwordResetSubject: 'Код відновлення пароля ORBITINVEST',
    passwordResetHeading: 'Відновлення пароля ORBITINVEST',
    passwordResetIntro: 'Використайте 6-значний код відновлення нижче, щоб скинути пароль:',
    depositSubmittedSubject: 'Заявку на депозит отримано — ORBITINVEST',
    depositSubmittedHeading: 'Заявку на депозит отримано (Очікує перевірки)',
    depositSubmittedIntro: 'Вашу заявку на депозит зареєстровано; вона очікує на перевірку адміністратором.',
    depositApprovedSubject: 'Депозит перевірено та зараховано — ORBITINVEST',
    depositApprovedHeading: 'Депозит перевірено та зараховано',
    depositApprovedIntro: 'Ваш депозит перевірено та зараховано на ваш баланс ORBITINVEST.',
    depositRejectedSubject: 'Оновлення заявки на депозит — ORBITINVEST',
    depositRejectedHeading: 'Заявку на депозит відхилено',
    depositRejectedIntro: 'Вашу останню заявку на депозит не вдалося схвалити. Перегляньте деталі нижче.',
    depositReversedSubject: 'Повідомлення про скасування депозиту — ORBITINVEST',
    depositReversedHeading: 'Депозит скасовано',
    depositReversedIntro: 'Раніше зарахований депозит було скасовано за результатами адміністративного аудиту.',
    withdrawalUpdateSubject: 'Оновлення виведення коштів — ORBITINVEST',
    withdrawalUpdateHeading: 'Оновлення статусу виведення коштів',
    withdrawalUpdateIntro: 'Статус вашого запиту на виведення коштів у ORBITINVEST оновлено.',
    investmentNotificationSubject: 'Сповіщення інвестиційного портфеля — ORBITINVEST',
    investmentNotificationHeading: 'Оновлення інвестиційного портфеля',
    investmentNotificationIntro: 'У вашому інвестиційному портфелі зафіксовано перевірене адміністратором оновлення.',
    supportReplySubject: 'Відповідь служби підтримки ORBITINVEST',
    supportReplyHeading: 'Відповідь команди підтримки інвесторів ORBITINVEST',
    supportReplyIntro: 'Наша служба підтримки відповіла на ваш запит:',
  },
  bn: {
    greeting: 'হ্যালো',
    amountLabel: 'পরিমাণ',
    referenceLabel: 'রেফারেন্স',
    statusLabel: 'স্থিতি',
    dateLabel: 'তারিখ',
    notesLabel: 'বিস্তারিত / বার্তা',
    securityNote: 'আপনি যদি এই অনুরোধ না করে থাকেন, তবে অবিলম্বে ORBITINVEST বিনিয়োগকারী সহায়তায় যোগাযোগ করুন।',
    footerDisclaimer: 'ORBITINVEST একটি স্বাধীন বিনিয়োগ ব্যবস্থাপনা প্ল্যাটফর্ম। কখনোই আপনার যাচাইকরণ কোড বা পাসওয়ার্ড কারো সাথে শেয়ার করবেন না।',
    verificationSubject: 'ORBITINVEST ইমেইল যাচাইকরণ কোড',
    verificationHeading: 'আপনার ORBITINVEST অ্যাকাউন্ট যাচাই করুন',
    verificationIntro: 'আপনার বিনিয়োগকারী ইমেইল ঠিকানা নিশ্চিত করতে নিচের ৬-অঙ্কের নিরাপত্তা কোডটি ব্যবহার করুন:',
    verificationExpire: 'এই কোডটি ১৫ মিনিটের মধ্যে মেয়াদোত্তীর্ণ হবে।',
    passwordResetSubject: 'ORBITINVEST পাসওয়ার্ড পুনরুদ্ধার কোড',
    passwordResetHeading: 'ORBITINVEST পাসওয়ার্ড পুনরুদ্ধার',
    passwordResetIntro: 'আপনার অ্যাকাউন্টের পাসওয়ার্ড রিসেট করতে নিচের ৬-অঙ্কের পুনরুদ্ধার কোডটি ব্যবহার করুন:',
    depositSubmittedSubject: 'ORBITINVEST জমার আবেদন গৃহীত হয়েছে',
    depositSubmittedHeading: 'জমার আবেদন গৃহীত হয়েছে (পর্যালোচনাধীন)',
    depositSubmittedIntro: 'আপনার জমার আবেদন নথিভুক্ত করা হয়েছে এবং প্রশাসকের যাচাইকরণের অপেক্ষায় রয়েছে।',
    depositApprovedSubject: 'ORBITINVEST জমা যাচাই ও ক্রেডিট করা হয়েছে',
    depositApprovedHeading: 'জমা যাচাই ও ক্রেডিট করা হয়েছে',
    depositApprovedIntro: 'আপনার জমা যাচাই করা হয়েছে এবং আপনার ORBITINVEST নগদ ব্যালেন্সে ক্রেডিট করা হয়েছে।',
    depositRejectedSubject: 'ORBITINVEST জমার আবেদন আপডেট',
    depositRejectedHeading: 'জমার আবেদন প্রত্যাখ্যাত হয়েছে',
    depositRejectedIntro: 'আপনার সাম্প্রতিক জমার আবেদন অনুমোদন করা যায়নি। অনুগ্রহ করে নিচের বিস্তারিত দেখুন।',
    depositReversedSubject: 'ORBITINVEST জমা বাতিলের বিজ্ঞপ্তি',
    depositReversedHeading: 'জমা বাতিল করা হয়েছে',
    depositReversedIntro: 'প্রশাসনিক অডিটের পর পূর্বে ক্রেডিট করা একটি জমা বাতিল করা হয়েছে।',
    withdrawalUpdateSubject: 'ORBITINVEST উত্তোলন আপডেট',
    withdrawalUpdateHeading: 'উত্তোলনের স্থিতি আপডেট',
    withdrawalUpdateIntro: 'আপনার ORBITINVEST উত্তোলন অনুরোধে একটি নতুন আপডেট এসেছে।',
    investmentNotificationSubject: 'ORBITINVEST বিনিয়োগ পোর্টফোলিও বিজ্ঞপ্তি',
    investmentNotificationHeading: 'বিনিয়োগ পোর্টফোলিও আপডেট',
    investmentNotificationIntro: 'আপনার বিনিয়োগ পোর্টফোলিওতে প্রশাসক-যাচাইকৃত একটি আপডেট রেকর্ড করা হয়েছে।',
    supportReplySubject: 'ORBITINVEST গ্রাহক সহায়তা উত্তর',
    supportReplyHeading: 'ORBITINVEST সহায়তা দলের উত্তর',
    supportReplyIntro: 'আমাদের সহায়তা দল আপনার প্রশ্নের উত্তর দিয়েছে:',
  },
  ur: {
    greeting: 'السلام علیکم',
    amountLabel: 'رقم',
    referenceLabel: 'حوالہ نمبر',
    statusLabel: 'حیثیت',
    dateLabel: 'تاریخ',
    notesLabel: 'تفصیلات / پیغام',
    securityNote: 'اگر آپ نے یہ درخواست نہیں کی تو فوری طور پر ORBITINVEST انویسٹر ریلیشنز سے رابطہ کریں۔',
    footerDisclaimer: 'ORBITINVEST ایک آزاد سرمایہ کاری انتظامی پلیٹ فارم ہے۔ اپنا تصدیقی کوڈ یا پاس ورڈ کبھی کسی کے ساتھ شیئر نہ کریں۔',
    verificationSubject: 'ORBITINVEST ای میل تصدیقی کوڈ',
    verificationHeading: 'اپنے ORBITINVEST اکاؤنٹ کی تصدیق کریں',
    verificationIntro: 'اپنے سرمایہ کار ای میل ایڈریس کی تصدیق کے لیے نیچے دیا گیا 6 ہندسوں کا سیکیورٹی کوڈ استعمال کریں:',
    verificationExpire: 'یہ کوڈ 15 منٹ میں ختم ہو جائے گا۔',
    passwordResetSubject: 'ORBITINVEST پاس ورڈ بحالی کوڈ',
    passwordResetHeading: 'ORBITINVEST پاس ورڈ بحالی',
    passwordResetIntro: 'اپنا پاس ورڈ ری سیٹ کرنے کے لیے نیچے دیا گیا 6 ہندسوں کا بحالی کوڈ استعمال کریں:',
    depositSubmittedSubject: 'ORBITINVEST ڈپازٹ درخواست موصول ہو گئی',
    depositSubmittedHeading: 'ڈپازٹ درخواست موصول (جائزے کے تحت)',
    depositSubmittedIntro: 'آپ کی ڈپازٹ درخواست درج کر لی گئی ہے اور ایڈمنسٹریٹر کی تصدیق کی منتظر ہے۔',
    depositApprovedSubject: 'ORBITINVEST ڈپازٹ کی تصدیق اور کریڈٹ مکمل',
    depositApprovedHeading: 'ڈپازٹ کی تصدیق ہو گئی اور بیلنس میں شامل کر دیا گیا',
    depositApprovedIntro: 'آپ کے ڈپازٹ کی تصدیق ہو گئی ہے اور رقم آپ کے ORBITINVEST کیش لیجر میں شامل کر دی گئی ہے۔',
    depositRejectedSubject: 'ORBITINVEST ڈپازٹ درخواست کی تازہ کاری',
    depositRejectedHeading: 'ڈپازٹ کی درخواست مسترد کر دی گئی',
    depositRejectedIntro: 'آپ کی حالیہ ڈپازٹ درخواست منظور نہیں ہو سکی۔ براہ کرم نیچے تفصیلات دیکھیں۔',
    depositReversedSubject: 'ORBITINVEST ڈپازٹ منسوخی کی اطلاع',
    depositReversedHeading: 'ڈپازٹ منسوخ کر دیا گیا',
    depositReversedIntro: 'انتظامی آڈٹ کے بعد پہلے سے کریڈٹ شدہ ڈپازٹ منسوخ کر دیا گیا ہے۔',
    withdrawalUpdateSubject: 'ORBITINVEST رقم نکلوانے کی تازہ کاری',
    withdrawalUpdateHeading: 'رقم نکلوانے کی حیثیت کی تازہ کاری',
    withdrawalUpdateIntro: 'آپ کی ORBITINVEST رقم نکلوانے کی درخواست پر نئی تازہ کاری ہوئی ہے۔',
    investmentNotificationSubject: 'ORBITINVEST سرمایہ کاری پورٹ فولیو اطلاع',
    investmentNotificationHeading: 'سرمایہ کاری پورٹ فولیو کی تازہ کاری',
    investmentNotificationIntro: 'آپ کے سرمایہ کاری پورٹ فولیو میں ایڈمنسٹریٹر کی تصدیق شدہ تازہ کاری درج کی گئی ہے۔',
    supportReplySubject: 'ORBITINVEST کسٹمر سپورٹ کا جواب',
    supportReplyHeading: 'ORBITINVEST سپورٹ ٹیم کا جواب',
    supportReplyIntro: 'ہماری سپورٹ ٹیم نے آپ کے استفسار کا جواب دیا ہے:',
  },
  ja: {
    greeting: 'こんにちは',
    amountLabel: '金額',
    referenceLabel: '参照番号',
    statusLabel: 'ステータス',
    dateLabel: '日付',
    notesLabel: '詳細 / メッセージ',
    securityNote: 'この操作に心当たりがない場合は、直ちにORBITINVEST投資家サポートへご連絡ください。',
    footerDisclaimer: 'ORBITINVESTは独立した投資管理プラットフォームです。認証コードやパスワードは絶対に共有しないでください。',
    verificationSubject: 'ORBITINVEST メール認証コード',
    verificationHeading: 'ORBITINVESTアカウントの確認',
    verificationIntro: '以下の6桁のセキュリティ認証コードを使用してメールアドレスを確認してください：',
    verificationExpire: 'このコードは15分で有効期限が切れます。',
    passwordResetSubject: 'ORBITINVEST パスワード再設定コード',
    passwordResetHeading: 'ORBITINVEST パスワード再設定',
    passwordResetIntro: '以下の6桁の復元コードを使用してパスワードを再設定してください：',
    depositSubmittedSubject: 'ORBITINVEST 入金申請を受領しました',
    depositSubmittedHeading: '入金申請を受領（確認待ち）',
    depositSubmittedIntro: 'お客様の入金申請を受け付けました。管理者による確認をお待ちください。',
    depositApprovedSubject: 'ORBITINVEST 入金が確認・反映されました',
    depositApprovedHeading: '入金が確認・反映されました',
    depositApprovedIntro: 'お客様のご入金が確認され、ORBITINVEST現金台帳に反映されました。',
    depositRejectedSubject: 'ORBITINVEST 入金申請に関するお知らせ',
    depositRejectedHeading: '入金申請が却下されました',
    depositRejectedIntro: '最近の入金申請は承認されませんでした。以下の詳細をご確認ください。',
    depositReversedSubject: 'ORBITINVEST 入金取消のお知らせ',
    depositReversedHeading: '入金が取り消されました',
    depositReversedIntro: '管理者監査の結果、以前に反映された入金が取り消されました。',
    withdrawalUpdateSubject: 'ORBITINVEST 出金状況の更新',
    withdrawalUpdateHeading: '出金ステータスの更新',
    withdrawalUpdateIntro: 'お客様のORBITINVEST出金申請に更新がありました。',
    investmentNotificationSubject: 'ORBITINVEST 投資ポートフォリオ通知',
    investmentNotificationHeading: '投資ポートフォリオの更新',
    investmentNotificationIntro: '管理者により確認された更新がお客様のポートフォリオに記録されました。',
    supportReplySubject: 'ORBITINVEST カスタマーサポートからの返信',
    supportReplyHeading: 'ORBITINVEST 投資家サポートからの回答',
    supportReplyIntro: 'サポートデスクよりお問い合わせへの回答をお送りします：',
  },
  id: {
    greeting: 'Halo',
    amountLabel: 'Jumlah',
    referenceLabel: 'Referensi',
    statusLabel: 'Status',
    dateLabel: 'Tanggal',
    notesLabel: 'Detail / Pesan',
    securityNote: 'Jika Anda tidak mengajukan permintaan ini, segera hubungi Hubungan Investor ORBITINVEST.',
    footerDisclaimer: 'ORBITINVEST adalah platform administrasi investasi independen. Jangan pernah membagikan kode verifikasi atau kata sandi Anda.',
    verificationSubject: 'Kode Verifikasi Email ORBITINVEST',
    verificationHeading: 'Verifikasi Akun ORBITINVEST Anda',
    verificationIntro: 'Gunakan kode verifikasi keamanan 6 digit di bawah ini untuk mengonfirmasi alamat email investor Anda:',
    verificationExpire: 'Kode ini berlaku selama 15 menit.',
    passwordResetSubject: 'Kode Pemulihan Kata Sandi ORBITINVEST',
    passwordResetHeading: 'Pemulihan Kata Sandi ORBITINVEST',
    passwordResetIntro: 'Gunakan kode pemulihan 6 digit di bawah ini untuk mengatur ulang kata sandi akun Anda:',
    depositSubmittedSubject: 'Pengajuan Setoran ORBITINVEST Diterima',
    depositSubmittedHeading: 'Pengajuan Setoran Diterima (Menunggu Tinjauan)',
    depositSubmittedIntro: 'Pengajuan setoran Anda telah dicatat dan sedang menunggu verifikasi administrator.',
    depositApprovedSubject: 'Setoran ORBITINVEST Diverifikasi & Dikreditkan',
    depositApprovedHeading: 'Setoran Diverifikasi & Dikreditkan',
    depositApprovedIntro: 'Setoran Anda telah diverifikasi dan dikreditkan ke saldo kas ORBITINVEST Anda.',
    depositRejectedSubject: 'Pembaruan Pengajuan Setoran ORBITINVEST',
    depositRejectedHeading: 'Pengajuan Setoran Ditolak',
    depositRejectedIntro: 'Pengajuan setoran terbaru Anda tidak dapat disetujui. Silakan tinjau detail di bawah ini.',
    depositReversedSubject: 'Pemberitahuan Pembatalan Setoran ORBITINVEST',
    depositReversedHeading: 'Setoran Dibatalkan',
    depositReversedIntro: 'Setoran yang sebelumnya dikreditkan telah dibatalkan setelah audit administratif.',
    withdrawalUpdateSubject: 'Pembaruan Penarikan ORBITINVEST',
    withdrawalUpdateHeading: 'Pembaruan Status Penarikan',
    withdrawalUpdateIntro: 'Terdapat pembaruan pada permintaan penarikan ORBITINVEST Anda.',
    investmentNotificationSubject: 'Notifikasi Portofolio Investasi ORBITINVEST',
    investmentNotificationHeading: 'Pembaruan Portofolio Investasi',
    investmentNotificationIntro: 'Pembaruan yang diverifikasi administrator telah dicatat pada portofolio investasi Anda.',
    supportReplySubject: 'Balasan Dukungan Pelanggan ORBITINVEST',
    supportReplyHeading: 'Tanggapan dari Dukungan Investor ORBITINVEST',
    supportReplyIntro: 'Tim dukungan kami telah membalas pertanyaan Anda:',
  },
  vi: {
    greeting: 'Xin chào',
    amountLabel: 'Số tiền',
    referenceLabel: 'Mã tham chiếu',
    statusLabel: 'Trạng thái',
    dateLabel: 'Ngày',
    notesLabel: 'Chi tiết / Tin nhắn',
    securityNote: 'Nếu bạn không thực hiện yêu cầu này, hãy liên hệ ngay với Bộ phận Quan hệ Nhà đầu tư ORBITINVEST.',
    footerDisclaimer: 'ORBITINVEST là nền tảng quản trị đầu tư độc lập. Không bao giờ chia sẻ mã xác minh hoặc mật khẩu của bạn.',
    verificationSubject: 'Mã xác minh email ORBITINVEST',
    verificationHeading: 'Xác minh tài khoản ORBITINVEST của bạn',
    verificationIntro: 'Sử dụng mã xác minh bảo mật 6 chữ số dưới đây để xác nhận địa chỉ email nhà đầu tư của bạn:',
    verificationExpire: 'Mã này sẽ hết hạn sau 15 phút.',
    passwordResetSubject: 'Mã khôi phục mật khẩu ORBITINVEST',
    passwordResetHeading: 'Khôi phục mật khẩu ORBITINVEST',
    passwordResetIntro: 'Sử dụng mã khôi phục 6 chữ số dưới đây để đặt lại mật khẩu tài khoản của bạn:',
    depositSubmittedSubject: 'Đã nhận yêu cầu nạp tiền ORBITINVEST',
    depositSubmittedHeading: 'Đã nhận yêu cầu nạp tiền (Đang chờ duyệt)',
    depositSubmittedIntro: 'Yêu cầu nạp tiền của bạn đã được ghi nhận và đang chờ quản trị viên xác minh.',
    depositApprovedSubject: 'Khoản nạp ORBITINVEST đã được xác minh và ghi có',
    depositApprovedHeading: 'Khoản nạp đã được xác minh và ghi có',
    depositApprovedIntro: 'Khoản nạp của bạn đã được xác minh và ghi có vào sổ cái tiền mặt ORBITINVEST.',
    depositRejectedSubject: 'Cập nhật yêu cầu nạp tiền ORBITINVEST',
    depositRejectedHeading: 'Yêu cầu nạp tiền bị từ chối',
    depositRejectedIntro: 'Yêu cầu nạp tiền gần đây của bạn không thể được phê duyệt. Vui lòng xem chi tiết bên dưới.',
    depositReversedSubject: 'Thông báo hoàn lại khoản nạp ORBITINVEST',
    depositReversedHeading: 'Khoản nạp đã bị hoàn lại',
    depositReversedIntro: 'Một khoản nạp được ghi có trước đó đã bị hoàn lại sau quá trình kiểm toán quản trị.',
    withdrawalUpdateSubject: 'Cập nhật rút tiền ORBITINVEST',
    withdrawalUpdateHeading: 'Cập nhật trạng thái rút tiền',
    withdrawalUpdateIntro: 'Yêu cầu rút tiền ORBITINVEST của bạn vừa có cập nhật mới.',
    investmentNotificationSubject: 'Thông báo danh mục đầu tư ORBITINVEST',
    investmentNotificationHeading: 'Cập nhật danh mục đầu tư',
    investmentNotificationIntro: 'Một bản cập nhật đã được quản trị viên xác minh vừa được ghi nhận trong danh mục của bạn.',
    supportReplySubject: 'Phản hồi hỗ trợ khách hàng ORBITINVEST',
    supportReplyHeading: 'Phản hồi từ Bộ phận Hỗ trợ Nhà đầu tư ORBITINVEST',
    supportReplyIntro: 'Đội ngũ hỗ trợ của chúng tôi đã trả lời yêu cầu của bạn:',
  },
  ko: {
    greeting: '안녕하세요',
    amountLabel: '금액',
    referenceLabel: '참조 번호',
    statusLabel: '상태',
    dateLabel: '날짜',
    notesLabel: '세부 내용 / 메시지',
    securityNote: '본인이 요청한 작업이 아닌 경우 즉시 ORBITINVEST 투자자 지원팀에 문의하세요.',
    footerDisclaimer: 'ORBITINVEST는 독립적인 투자 관리 플랫폼입니다. 인증 코드나 비밀번호를 절대 타인과 공유하지 마세요.',
    verificationSubject: 'ORBITINVEST 이메일 인증 코드',
    verificationHeading: 'ORBITINVEST 계정 인증',
    verificationIntro: '투자자 이메일 주소를 확인하려면 아래 6자리 보안 인증 코드를 입력하세요:',
    verificationExpire: '이 코드는 15분 후에 만료됩니다.',
    passwordResetSubject: 'ORBITINVEST 비밀번호 복구 코드',
    passwordResetHeading: 'ORBITINVEST 비밀번호 복구',
    passwordResetIntro: '계정 비밀번호를 재설정하려면 아래 6자리 복구 코드를 입력하세요:',
    depositSubmittedSubject: 'ORBITINVEST 입금 신청이 접수되었습니다',
    depositSubmittedHeading: '입금 신청 접수 완료 (검토 대기)',
    depositSubmittedIntro: '입금 신청이 기록되었으며 관리자의 확인을 기다리고 있습니다.',
    depositApprovedSubject: 'ORBITINVEST 입금 확인 및 반영 완료',
    depositApprovedHeading: '입금이 확인되어 반영되었습니다',
    depositApprovedIntro: '입금이 확인되어 ORBITINVEST 현금 원장에 반영되었습니다.',
    depositRejectedSubject: 'ORBITINVEST 입금 신청 안내',
    depositRejectedHeading: '입금 신청이 거절되었습니다',
    depositRejectedIntro: '최근 입금 신청이 승인되지 않았습니다. 아래 세부 내용을 확인해 주세요.',
    depositReversedSubject: 'ORBITINVEST 입금 취소 안내',
    depositReversedHeading: '입금이 취소되었습니다',
    depositReversedIntro: '관리자 감사 결과 기존에 반영된 입금이 취소 처리되었습니다.',
    withdrawalUpdateSubject: 'ORBITINVEST 출금 상태 업데이트',
    withdrawalUpdateHeading: '출금 상태 업데이트',
    withdrawalUpdateIntro: 'ORBITINVEST 출금 요청에 새로운 업데이트가 있습니다.',
    investmentNotificationSubject: 'ORBITINVEST 투자 포트폴리오 알림',
    investmentNotificationHeading: '투자 포트폴리오 업데이트',
    investmentNotificationIntro: '관리자가 확인한 업데이트가 투자 포트폴리오에 기록되었습니다.',
    supportReplySubject: 'ORBITINVEST 고객 지원 답변',
    supportReplyHeading: 'ORBITINVEST 투자자 지원팀의 답변',
    supportReplyIntro: '고객 지원팀이 문의에 답변드렸습니다:',
  },
  th: {
    greeting: 'สวัสดี',
    amountLabel: 'จำนวนเงิน',
    referenceLabel: 'หมายเลขอ้างอิง',
    statusLabel: 'สถานะ',
    dateLabel: 'วันที่',
    notesLabel: 'รายละเอียด / ข้อความ',
    securityNote: 'หากคุณไม่ได้เป็นผู้ดำเนินการคำขอนี้ โปรดติดต่อฝ่ายนักลงทุนสัมพันธ์ ORBITINVEST ทันที',
    footerDisclaimer: 'ORBITINVEST เป็นแพลตฟอร์มบริหารจัดการการลงทุนอิสระ อย่าเปิดเผยรหัสยืนยันหรือรหัสผ่านของคุณให้ผู้อื่นทราบ',
    verificationSubject: 'รหัสยืนยันอีเมล ORBITINVEST',
    verificationHeading: 'ยืนยันบัญชี ORBITINVEST ของคุณ',
    verificationIntro: 'ใช้รหัสยืนยันความปลอดภัย 6 หลักด้านล่างเพื่อยืนยันที่อยู่อีเมลนักลงทุนของคุณ:',
    verificationExpire: 'รหัสนี้จะหมดอายุภายใน 15 นาที',
    passwordResetSubject: 'รหัสกู้คืนรหัสผ่าน ORBITINVEST',
    passwordResetHeading: 'การกู้คืนรหัสผ่าน ORBITINVEST',
    passwordResetIntro: 'ใช้รหัสกู้คืน 6 หลักด้านล่างเพื่อตั้งค่ารหัสผ่านบัญชีของคุณใหม่:',
    depositSubmittedSubject: 'ได้รับคำขอฝากเงิน ORBITINVEST แล้ว',
    depositSubmittedHeading: 'ได้รับคำขอฝากเงิน (รอการตรวจสอบ)',
    depositSubmittedIntro: 'บันทึกคำขอฝากเงินของคุณเรียบร้อยแล้ว และอยู่ระหว่างรอการตรวจสอบจากผู้ดูแลระบบ',
    depositApprovedSubject: 'ยืนยันการฝากเงินและเครดิตยอดแล้ว — ORBITINVEST',
    depositApprovedHeading: 'ยืนยันการฝากเงินและเครดิตยอดแล้ว',
    depositApprovedIntro: 'การฝากเงินของคุณได้รับการยืนยันและเครดิตเข้าสู่บัญชีเงินสด ORBITINVEST แล้ว',
    depositRejectedSubject: 'อัปเดตคำขอฝากเงิน ORBITINVEST',
    depositRejectedHeading: 'คำขอฝากเงินถูกปฏิเสธ',
    depositRejectedIntro: 'คำขอฝากเงินล่าสุดของคุณไม่ได้รับการอนุมัติ โปรดตรวจสอบรายละเอียดด้านล่าง',
    depositReversedSubject: 'แจ้งเตือนการยกเลิกรายการฝากเงิน ORBITINVEST',
    depositReversedHeading: 'ยกเลิกรายการฝากเงินแล้ว',
    depositReversedIntro: 'รายการฝากเงินที่เคยเครดิตไว้ก่อนหน้าถูกยกเลิกภายหลังการตรวจสอบของผู้ดูแลระบบ',
    withdrawalUpdateSubject: 'อัปเดตการถอนเงิน ORBITINVEST',
    withdrawalUpdateHeading: 'อัปเดตสถานะการถอนเงิน',
    withdrawalUpdateIntro: 'มีการอัปเดตสถานะสำหรับคำขอถอนเงิน ORBITINVEST ของคุณ',
    investmentNotificationSubject: 'แจ้งเตือนพอร์ตการลงทุน ORBITINVEST',
    investmentNotificationHeading: 'อัปเดตพอร์ตการลงทุน',
    investmentNotificationIntro: 'มีการบันทึกการอัปเดตที่ผ่านการตรวจสอบจากผู้ดูแลระบบในพอร์ตการลงทุนของคุณ',
    supportReplySubject: 'การตอบกลับจากฝ่ายสนับสนุนลูกค้า ORBITINVEST',
    supportReplyHeading: 'คำตอบจากฝ่ายสนับสนุนนักลงทุน ORBITINVEST',
    supportReplyIntro: 'ทีมสนับสนุนของเราได้ตอบกลับคำถามของคุณแล้ว:',
  },
  tr: {
    greeting: 'Merhaba',
    amountLabel: 'Tutar',
    referenceLabel: 'Referans',
    statusLabel: 'Durum',
    dateLabel: 'Tarih',
    notesLabel: 'Detaylar / Mesaj',
    securityNote: 'Bu talebi siz başlatmadıysanız, derhal ORBITINVEST Yatırımcı İlişkileri ile iletişime geçin.',
    footerDisclaimer: 'ORBITINVEST bağımsız bir yatırım yönetim platformudur. Doğrulama kodlarınızı veya şifrenizi asla kimseyle paylaşmayın.',
    verificationSubject: 'ORBITINVEST E-posta Doğrulama Kodu',
    verificationHeading: 'ORBITINVEST Hesabınızı Doğrulayın',
    verificationIntro: 'Yatırımcı e-posta adresinizi onaylamak için aşağıdaki 6 haneli güvenlik doğrulama kodunu kullanın:',
    verificationExpire: 'Bu kodun süresi 15 dakika içinde dolacaktır.',
    passwordResetSubject: 'ORBITINVEST Şifre Kurtarma Kodu',
    passwordResetHeading: 'ORBITINVEST Şifre Kurtarma',
    passwordResetIntro: 'Hesap şifrenizi sıfırlamak için aşağıdaki 6 haneli kurtarma kodunu kullanın:',
    depositSubmittedSubject: 'ORBITINVEST Para Yatırma Talebi Alındı',
    depositSubmittedHeading: 'Para Yatırma Talebi Alındı (İnceleniyor)',
    depositSubmittedIntro: 'Para yatırma talebiniz kaydedildi ve yönetici doğrulaması bekliyor.',
    depositApprovedSubject: 'ORBITINVEST Para Yatırma Doğrulandı ve Hesaba Geçti',
    depositApprovedHeading: 'Para Yatırma Doğrulandı ve Hesaba Geçti',
    depositApprovedIntro: 'Para yatırma işleminiz doğrulandı ve ORBITINVEST nakit defterinize aktarıldı.',
    depositRejectedSubject: 'ORBITINVEST Para Yatırma Güncellemesi',
    depositRejectedHeading: 'Para Yatırma Başvurusu Reddedildi',
    depositRejectedIntro: 'Son para yatırma başvurunuz onaylanamadı. Lütfen aşağıdaki ayrıntıları inceleyin.',
    depositReversedSubject: 'ORBITINVEST Para Yatırma İptal Bildirimi',
    depositReversedHeading: 'Para Yatırma İşlemi İptal Edildi',
    depositReversedIntro: 'Daha önce hesaba geçirilen bir para yatırma işlemi yönetici denetimi sonucunda iptal edildi.',
    withdrawalUpdateSubject: 'ORBITINVEST Para Çekme Güncellemesi',
    withdrawalUpdateHeading: 'Para Çekme Durumu Güncellendi',
    withdrawalUpdateIntro: 'ORBITINVEST para çekme talebinizde bir güncelleme yapıldı.',
    investmentNotificationSubject: 'ORBITINVEST Yatırım Portföyü Bildirimi',
    investmentNotificationHeading: 'Yatırım Portföyü Güncellemesi',
    investmentNotificationIntro: 'Yatırım portföyünüzde yönetici tarafından doğrulanmış bir güncelleme kaydedildi.',
    supportReplySubject: 'ORBITINVEST Müşteri Desteği Yanıtı',
    supportReplyHeading: 'ORBITINVEST Yatırımcı Desteğinden Yanıt',
    supportReplyIntro: 'Destek ekibimiz talebinize yanıt verdi:',
  },
  fa: {
    greeting: 'سلام',
    amountLabel: 'مبلغ',
    referenceLabel: 'شماره مرجع',
    statusLabel: 'وضعیت',
    dateLabel: 'تاریخ',
    notesLabel: 'جزئیات / پیام',
    securityNote: 'اگر این درخواست از سوی شما ثبت نشده است، فوراً با واحد ارتباط با سرمایه‌گذاران ORBITINVEST تماس بگیرید.',
    footerDisclaimer: 'ORBITINVEST یک پلتفرم مستقل مدیریت سرمایه‌گذاری است. هرگز کدهای تأیید یا رمز عبور خود را با دیگران به اشتراک نگذارید.',
    verificationSubject: 'کد تأیید ایمیل ORBITINVEST',
    verificationHeading: 'حساب ORBITINVEST خود را تأیید کنید',
    verificationIntro: 'برای تأیید نشانی ایمیل سرمایه‌گذاری خود از کد امنیتی ۶ رقمی زیر استفاده کنید:',
    verificationExpire: 'این کد تا ۱۵ دقیقه آینده معتبر است.',
    passwordResetSubject: 'کد بازیابی رمز عبور ORBITINVEST',
    passwordResetHeading: 'بازیابی رمز عبور ORBITINVEST',
    passwordResetIntro: 'برای بازنشانی رمز عبور حساب خود از کد بازیابی ۶ رقمی زیر استفاده کنید:',
    depositSubmittedSubject: 'درخواست واریز ORBITINVEST دریافت شد',
    depositSubmittedHeading: 'درخواست واریز دریافت شد (در انتظار بررسی)',
    depositSubmittedIntro: 'درخواست واریز شما ثبت شده و در انتظار تأیید مدیر سیستم است.',
    depositApprovedSubject: 'واریز ORBITINVEST تأیید و به حساب منظور شد',
    depositApprovedHeading: 'واریز تأیید و به حساب منظور شد',
    depositApprovedIntro: 'واریز شما تأیید شد و به موجودی نقدی حساب ORBITINVEST شما اضافه گردید.',
    depositRejectedSubject: 'به‌روزرسانی درخواست واریز ORBITINVEST',
    depositRejectedHeading: 'درخواست واریز رد شد',
    depositRejectedIntro: 'درخواست واریز اخیر شما تأیید نشد. لطفاً جزئیات زیر را بررسی کنید.',
    depositReversedSubject: 'اطلاعیه برگشت واریز ORBITINVEST',
    depositReversedHeading: 'واریز برگشت داده شد',
    depositReversedIntro: 'یک واریز تأییدشده قبلی پس از بررسی اداری برگشت داده شد.',
    withdrawalUpdateSubject: 'به‌روزرسانی وضعیت برداشت ORBITINVEST',
    withdrawalUpdateHeading: 'به‌روزرسانی درخواست برداشت',
    withdrawalUpdateIntro: 'وضعیت درخواست برداشت شما در ORBITINVEST به‌روزرسانی شد.',
    investmentNotificationSubject: 'اعلان سبد سرمایه‌گذاری ORBITINVEST',
    investmentNotificationHeading: 'به‌روزرسانی سبد سرمایه‌گذاری',
    investmentNotificationIntro: 'یک به‌روزرسانی تأییدشده توسط مدیر در سبد سرمایه‌گذاری شما ثبت شد.',
    supportReplySubject: 'پاسخ پشتیبانی مشتریان ORBITINVEST',
    supportReplyHeading: 'پاسخ تیم پشتیبانی سرمایه‌گذاران ORBITINVEST',
    supportReplyIntro: 'تیم پشتیبانی ما به پیام شما پاسخ داده است:',
  },
  he: {
    greeting: 'שלום',
    amountLabel: 'סכום',
    referenceLabel: 'אסמכתא',
    statusLabel: 'סטטוס',
    dateLabel: 'תאריך',
    notesLabel: 'פרטים / הודעה',
    securityNote: 'אם לא יזמת בקשה זו, פנה מיד לקשרי המשקיעים של ORBITINVEST.',
    footerDisclaimer: 'ORBITINVEST היא פלטפורמה עצמאית לניהול השקעות. לעולם אל תשתף את קודי האימות או הסיסמה שלך.',
    verificationSubject: 'קוד אימות דוא"ל של ORBITINVEST',
    verificationHeading: 'אמת את חשבון ORBITINVEST שלך',
    verificationIntro: 'השתמש בקוד האבטחה בן 6 הספרות שלהלן כדי לאמת את כתובת הדוא"ל שלך:',
    verificationExpire: 'תוקף הקוד יפוג בעוד 15 דקות.',
    passwordResetSubject: 'קוד שחזור סיסמה של ORBITINVEST',
    passwordResetHeading: 'שחזור סיסמה ב-ORBITINVEST',
    passwordResetIntro: 'השתמש בקוד השחזור בן 6 הספרות שלהלן כדי לאפס את סיסמת החשבון שלך:',
    depositSubmittedSubject: 'בקשת הפקדה התקבלה — ORBITINVEST',
    depositSubmittedHeading: 'בקשת הפקדה התקבלה (ממתינה לבדיקה)',
    depositSubmittedIntro: 'בקשת ההפקדה שלך נרשמה וממתינה לאימות מנהל המערכת.',
    depositApprovedSubject: 'ההפקדה אומתה וזוכתה — ORBITINVEST',
    depositApprovedHeading: 'ההפקדה אומתה וזוכתה בחשבון',
    depositApprovedIntro: 'ההפקדה שלך אומתה וזוכתה ביתרת המזומנים שלך ב-ORBITINVEST.',
    depositRejectedSubject: 'עדכון בקשת הפקדה — ORBITINVEST',
    depositRejectedHeading: 'בקשת ההפקדה נדחתה',
    depositRejectedIntro: 'לא ניתן היה לאשר את בקשת ההפקדה האחרונה שלך. אנא עיין בפרטים להלן.',
    depositReversedSubject: 'הודעה על ביטול הפקדה — ORBITINVEST',
    depositReversedHeading: 'ההפקדה בוטלה',
    depositReversedIntro: 'הפקדה שזוכתה בעבר בוטלה בעקבות ביקורת מנהלית.',
    withdrawalUpdateSubject: 'עדכון משיכה — ORBITINVEST',
    withdrawalUpdateHeading: 'עדכון סטטוס משיכה',
    withdrawalUpdateIntro: 'חל עדכון בבקשת המשיכה שלך ב-ORBITINVEST.',
    investmentNotificationSubject: 'הודעת תיק השקעות — ORBITINVEST',
    investmentNotificationHeading: 'עדכון תיק השקעות',
    investmentNotificationIntro: 'עדכון שאומת על ידי המנהל נרשם בתיק ההשקעות שלך.',
    supportReplySubject: 'תגובת תמיכת לקוחות ORBITINVEST',
    supportReplyHeading: 'תגובה מצוות התמיכה למשקיעים של ORBITINVEST',
    supportReplyIntro: 'צוות התמיכה שלנו השיב לפנייתך:',
  },
  sw: {
    greeting: 'Habari',
    amountLabel: 'Kiasi',
    referenceLabel: 'Namba ya Kumbukumbu',
    statusLabel: 'Hali',
    dateLabel: 'Tarehe',
    notesLabel: 'Maelezo / Ujumbe',
    securityNote: 'Ikiwa hukuanzisha ombi hili, wasiliana na Dawati la Wawekezaji la ORBITINVEST mara moja.',
    footerDisclaimer: 'ORBITINVEST ni jukwaa huru la usimamizi wa uwekezaji. Usishiriki kamwe misimbo yako ya uthibitishaji au nenosiri.',
    verificationSubject: 'Msimbo wa Uthibitishaji wa Barua Pepe ORBITINVEST',
    verificationHeading: 'Thibitisha Akaunti Yako ya ORBITINVEST',
    verificationIntro: 'Tumia msimbo wa usalama wa tarakimu 6 hapa chini kuthibitisha barua pepe yako ya mwekezaji:',
    verificationExpire: 'Msimbo huu unaisha muda wake ndani ya dakika 15.',
    passwordResetSubject: 'Msimbo wa Kurejesha Nenosiri ORBITINVEST',
    passwordResetHeading: 'Kurejesha Nenosiri la ORBITINVEST',
    passwordResetIntro: 'Tumia msimbo wa urejeshaji wa tarakimu 6 hapa chini kubadilisha nenosiri la akaunti yako:',
    depositSubmittedSubject: 'Ombi la Amana Limepokelewa — ORBITINVEST',
    depositSubmittedHeading: 'Ombi la Amana Limepokelewa (Inasubiri Ukaguzi)',
    depositSubmittedIntro: 'Ombi lako la amana limesajiliwa na linasubiri uthibitisho wa msimamizi.',
    depositApprovedSubject: 'Amana Imethibitishwa na Kuwekwa — ORBITINVEST',
    depositApprovedHeading: 'Amana Imethibitishwa na Kuwekwa',
    depositApprovedIntro: 'Amana yako imethibitishwa na kuwekwa kwenye salio lako la fedha la ORBITINVEST.',
    depositRejectedSubject: 'Taarifa ya Ombi la Amana — ORBITINVEST',
    depositRejectedHeading: 'Ombi la Amana Limekataliwa',
    depositRejectedIntro: 'Ombi lako la hivi karibuni la amana halikuweza kuidhinishwa. Tafadhali kagua maelezo hapa chini.',
    depositReversedSubject: 'Taarifa ya Kurudishwa kwa Amana — ORBITINVEST',
    depositReversedHeading: 'Amana Imerudishwa',
    depositReversedIntro: 'Amana iliyokuwa imewekwa awali imerudishwa kufuatia ukaguzi wa kiutawala.',
    withdrawalUpdateSubject: 'Taarifa ya Utoaji Fedha — ORBITINVEST',
    withdrawalUpdateHeading: 'Sasisho la Hali ya Utoaji',
    withdrawalUpdateIntro: 'Kuna sasisho jipya kwenye ombi lako la kutoa fedha katika ORBITINVEST.',
    investmentNotificationSubject: 'Taarifa ya Mkoba wa Uwekezaji — ORBITINVEST',
    investmentNotificationHeading: 'Sasisho la Mkoba wa Uwekezaji',
    investmentNotificationIntro: 'Sasisho lililothibitishwa na msimamizi limewekwa kwenye mkoba wako wa uwekezaji.',
    supportReplySubject: 'Jibu la Huduma kwa Wateja ORBITINVEST',
    supportReplyHeading: 'Jibu kutoka Timu ya Msaada ya ORBITINVEST',
    supportReplyIntro: 'Dawati letu la msaada limejibu swali lako:',
  },
  am: {
    greeting: 'ሰላም',
    amountLabel: 'መጠን',
    referenceLabel: 'ማጣቀሻ ቁጥር',
    statusLabel: 'ሁኔታ',
    dateLabel: 'ቀን',
    notesLabel: 'ዝርዝሮች / መልዕክት',
    securityNote: 'ይህን ጥያቄ እርስዎ ካላቀረቡ፣ ወዲያውኑ የORBITINVEST ባለሀብት ድጋፍን ያግኙ።',
    footerDisclaimer: 'ORBITINVEST ገለልተኛ የኢንቨስትመንት አስተዳደር መድረክ ነው። የማረጋገጫ ኮዶችን ወይም የይለፍ ቃልዎን ለማንም አያጋሩ።',
    verificationSubject: 'የORBITINVEST ኢሜይል ማረጋገጫ ኮድ',
    verificationHeading: 'የORBITINVEST መለያዎን ያረጋግጡ',
    verificationIntro: 'የባለሀብት ኢሜይል አድራሻዎን ለማረጋገጥ ከታች ያለውን ባለ 6 አሃዝ የደህንነት ኮድ ይጠቀሙ፦',
    verificationExpire: 'ይህ ኮድ በ15 ደቂቃ ውስጥ ጊዜው ያልፍበታል።',
    passwordResetSubject: 'የORBITINVEST የይለፍ ቃል መልሶ ማግኛ ኮድ',
    passwordResetHeading: 'የORBITINVEST የይለፍ ቃል መልሶ ማግኛ',
    passwordResetIntro: 'የመለያዎን የይለፍ ቃል ዳግም ለማስጀመር ከታች ያለውን ባለ 6 አሃዝ ኮድ ይጠቀሙ፦',
    depositSubmittedSubject: 'የORBITINVEST የተቀማጭ ጥያቄ ደርሷል',
    depositSubmittedHeading: 'የተቀማጭ ጥያቄ ደርሷል (በግምገማ ላይ)',
    depositSubmittedIntro: 'የተቀማጭ ጥያቄዎ ተመዝግቧል እና የአስተዳዳሪ ማረጋገጫን በመጠባበቅ ላይ ነው።',
    depositApprovedSubject: 'የORBITINVEST ተቀማጭ ተረጋግጦ ገቢ ሆኗል',
    depositApprovedHeading: 'ተቀማጭ ተረጋግጦ ገቢ ሆኗል',
    depositApprovedIntro: 'ተቀማጭዎ ተረጋግጧል እና ወደ ORBITINVEST የገንዘብ ሂሳብዎ ገቢ ተደርጓል።',
    depositRejectedSubject: 'የORBITINVEST የተቀማጭ ጥያቄ ማሻሻያ',
    depositRejectedHeading: 'የተቀማጭ ማመልከቻ ውድቅ ተደርጓል',
    depositRejectedIntro: 'የቅርብ ጊዜ የተቀማጭ ማመልከቻዎ ሊጸድቅ አልቻለም። እባክዎ ከታች ያለውን ዝርዝር ይመልከቱ።',
    depositReversedSubject: 'የORBITINVEST የተቀማጭ መመለስ ማስታወቂያ',
    depositReversedHeading: 'ተቀማጭ ተመልሷል',
    depositReversedIntro: 'ከአስተዳደራዊ ኦዲት በኋላ ቀደም ሲል ገቢ የተደረገ ተቀማጭ ተመልሷል።',
    withdrawalUpdateSubject: 'የORBITINVEST ገንዘብ ማውጣት ማሻሻያ',
    withdrawalUpdateHeading: 'የገንዘብ ማውጣት ሁኔታ ማሻሻያ',
    withdrawalUpdateIntro: 'በORBITINVEST የገንዘብ ማውጣት ጥያቄዎ ላይ አዲስ ማሻሻያ ተደርጓል።',
    investmentNotificationSubject: 'የORBITINVEST የኢንቨስትመንት ፖርትፎሊዮ ማስታወቂያ',
    investmentNotificationHeading: 'የኢንቨስትመንት ፖርትፎሊዮ ማሻሻያ',
    investmentNotificationIntro: 'በአስተዳዳሪ የተረጋገጠ ማሻሻያ በኢንቨስትመንት ፖርትፎሊዮዎ ላይ ተመዝግቧል።',
    supportReplySubject: 'የORBITINVEST የደንበኛ ድጋፍ ምላሽ',
    supportReplyHeading: 'ከORBITINVEST የባለሀብት ድጋፍ የተሰጠ ምላሽ',
    supportReplyIntro: 'የድጋፍ ቡድናችን ለጥያቄዎ ምላሽ ሰጥቷል፦',
  },
  ta: {
    greeting: 'வணக்கம்',
    amountLabel: 'தொகை',
    referenceLabel: 'குறிப்பு எண்',
    statusLabel: 'நிலை',
    dateLabel: 'தேதி',
    notesLabel: 'விவரங்கள் / செய்தி',
    securityNote: 'இந்தக் கோரிக்கையை நீங்கள் தொடங்கவில்லை என்றால், உடனடியாக ORBITINVEST முதலீட்டாளர் ஆதரவைத் தொடர்பு கொள்ளவும்.',
    footerDisclaimer: 'ORBITINVEST ஒரு சுயாதீன முதலீட்டு நிர்வாகத் தளமாகும். உங்கள் சரிபார்ப்புக் குறியீடுகள் அல்லது கடவுச்சொல்லை ஒருபோதும் பகிர வேண்டாம்.',
    verificationSubject: 'ORBITINVEST மின்னஞ்சல் சரிபார்ப்புக் குறியீடு',
    verificationHeading: 'உங்கள் ORBITINVEST கணக்கைச் சரிபார்க்கவும்',
    verificationIntro: 'உங்கள் முதலீட்டாளர் மின்னஞ்சல் முகவரியை உறுதிப்படுத்த கீழே உள்ள 6 இலக்க பாதுகாப்பு குறியீட்டைப் பயன்படுத்தவும்:',
    verificationExpire: 'இந்தக் குறியீடு 15 நிமிடங்களில் காலாவதியாகும்.',
    passwordResetSubject: 'ORBITINVEST கடவுச்சொல் மீட்புக் குறியீடு',
    passwordResetHeading: 'ORBITINVEST கடவுச்சொல் மீட்பு',
    passwordResetIntro: 'உங்கள் கணக்கு கடவுச்சொல்லை மீட்டமைக்க கீழே உள்ள 6 இலக்க மீட்புக் குறியீட்டைப் பயன்படுத்தவும்:',
    depositSubmittedSubject: 'ORBITINVEST வைப்புத்தொகை கோரிக்கை பெறப்பட்டது',
    depositSubmittedHeading: 'வைப்புத்தொகை கோரிக்கை பெறப்பட்டது (மதிப்பாய்வில்)',
    depositSubmittedIntro: 'உங்கள் வைப்புத்தொகை கோரிக்கை பதிவு செய்யப்பட்டு நிர்வாகி சரிபார்ப்புக்காகக் காத்திருக்கிறது.',
    depositApprovedSubject: 'ORBITINVEST வைப்புத்தொகை சரிபார்க்கப்பட்டு வரவு வைக்கப்பட்டது',
    depositApprovedHeading: 'வைப்புத்தொகை சரிபார்க்கப்பட்டு வரவு வைக்கப்பட்டது',
    depositApprovedIntro: 'உங்கள் வைப்புத்தொகை சரிபார்க்கப்பட்டு உங்கள் ORBITINVEST பணக் கணக்கில் வரவு வைக்கப்பட்டுள்ளது.',
    depositRejectedSubject: 'ORBITINVEST வைப்புத்தொகை கோரிக்கை புதுப்பிப்பு',
    depositRejectedHeading: 'வைப்புத்தொகை சமர்ப்பிப்பு நிராகரிக்கப்பட்டது',
    depositRejectedIntro: 'உங்கள் சமீபத்திய வைப்புத்தொகை சமர்ப்பிப்பை அங்கீகரிக்க முடியவில்லை. கீழே உள்ள விவரங்களைப் பார்க்கவும்.',
    depositReversedSubject: 'ORBITINVEST வைப்புத்தொகை திரும்பப்பெறல் அறிவிப்பு',
    depositReversedHeading: 'வைப்புத்தொகை திரும்பப் பெறப்பட்டது',
    depositReversedIntro: 'நிர்வாகத் தணிக்கைக்குப் பிறகு முன்னர் வரவு வைக்கப்பட்ட வைப்புத்தொகை திரும்பப் பெறப்பட்டது.',
    withdrawalUpdateSubject: 'ORBITINVEST பணம் எடுத்தல் புதுப்பிப்பு',
    withdrawalUpdateHeading: 'பணம் எடுக்கும் நிலை புதுப்பிப்பு',
    withdrawalUpdateIntro: 'உங்கள் ORBITINVEST பணம் எடுக்கும் கோரிக்கையில் புதிய புதுப்பிப்பு உள்ளது.',
    investmentNotificationSubject: 'ORBITINVEST முதலீட்டு போர்ட்ஃபோலியோ அறிவிப்பு',
    investmentNotificationHeading: 'முதலீட்டு போர்ட்ஃபோலியோ புதுப்பிப்பு',
    investmentNotificationIntro: 'நிர்வாகி சரிபார்த்த புதுப்பிப்பு உங்கள் முதலீட்டு போர்ட்ஃபோலியோவில் பதிவு செய்யப்பட்டுள்ளது.',
    supportReplySubject: 'ORBITINVEST வாடிக்கையாளர் ஆதரவு பதில்',
    supportReplyHeading: 'ORBITINVEST முதலீட்டாளர் ஆதரவு குழுவின் பதில்',
    supportReplyIntro: 'எங்கள் ஆதரவு குழு உங்கள் கேள்விக்கு பதிலளித்துள்ளது:',
  },
  ms: {
    greeting: 'Helo',
    amountLabel: 'Jumlah',
    referenceLabel: 'Rujukan',
    statusLabel: 'Status',
    dateLabel: 'Tarikh',
    notesLabel: 'Butiran / Mesej',
    securityNote: 'Jika anda tidak memulakan permintaan ini, sila hubungi Perhubungan Pelabur ORBITINVEST dengan segera.',
    footerDisclaimer: 'ORBITINVEST ialah platform pentadbiran pelaburan bebas. Jangan sekali-kali berkongsi kod pengesahan atau kata laluan anda.',
    verificationSubject: 'Kod Pengesahan E-mel ORBITINVEST',
    verificationHeading: 'Sahkan Akaun ORBITINVEST Anda',
    verificationIntro: 'Gunakan kod pengesahan keselamatan 6 digit di bawah untuk mengesahkan alamat e-mel pelabur anda:',
    verificationExpire: 'Kod ini akan tamat tempoh dalam 15 minit.',
    passwordResetSubject: 'Kod Pemulihan Kata Laluan ORBITINVEST',
    passwordResetHeading: 'Pemulihan Kata Laluan ORBITINVEST',
    passwordResetIntro: 'Gunakan kod pemulihan 6 digit di bawah untuk menetapkan semula kata laluan akaun anda:',
    depositSubmittedSubject: 'Penyerahan Deposit ORBITINVEST Diterima',
    depositSubmittedHeading: 'Penyerahan Deposit Diterima (Menunggu Semakan)',
    depositSubmittedIntro: 'Penyerahan deposit anda telah direkodkan dan sedang menunggu pengesahan pentadbir.',
    depositApprovedSubject: 'Deposit ORBITINVEST Disahkan & Dikreditkan',
    depositApprovedHeading: 'Deposit Disahkan & Dikreditkan',
    depositApprovedIntro: 'Deposit anda telah disahkan dan dikreditkan ke lejar tunai ORBITINVEST anda.',
    depositRejectedSubject: 'Kemas Kini Penyerahan Deposit ORBITINVEST',
    depositRejectedHeading: 'Penyerahan Deposit Ditolak',
    depositRejectedIntro: 'Penyerahan deposit terkini anda tidak dapat diluluskan. Sila semak butiran di bawah.',
    depositReversedSubject: 'Notis Pembatalan Deposit ORBITINVEST',
    depositReversedHeading: 'Deposit Dibatalkan',
    depositReversedIntro: 'Deposit yang dikreditkan sebelum ini telah dibatalkan berikutan audit pentadbiran.',
    withdrawalUpdateSubject: 'Kemas Kini Pengeluaran ORBITINVEST',
    withdrawalUpdateHeading: 'Kemas Kini Status Pengeluaran',
    withdrawalUpdateIntro: 'Terdapat kemas kini pada permintaan pengeluaran ORBITINVEST anda.',
    investmentNotificationSubject: 'Notifikasi Portfolio Pelaburan ORBITINVEST',
    investmentNotificationHeading: 'Kemas Kini Portfolio Pelaburan',
    investmentNotificationIntro: 'Kemas kini yang disahkan oleh pentadbir telah direkodkan pada portfolio pelaburan anda.',
    supportReplySubject: 'Balasan Sokongan Pelanggan ORBITINVEST',
    supportReplyHeading: 'Maklum Balas daripada Sokongan Pelabur ORBITINVEST',
    supportReplyIntro: 'Meja sokongan kami telah membalas pertanyaan anda:',
  },
};

export function getEmailTemplateStrings(lang: SupportedLanguageCode): EmailLocaleStrings {
  return EMAIL_TEMPLATES[lang] || EMAIL_TEMPLATES.en;
}

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface LocalizedEmailBuildInput {
  type: CustomerEmailType;
  language: string;
  recipientName?: string;
  code?: string;
  amountFormatted?: string;
  reference?: string;
  statusLabel?: string;
  dateFormatted?: string;
  customMessage?: string;
  customSubject?: string;
}

export interface LocalizedEmailBuildResult {
  language: SupportedLanguageCode;
  rtl: boolean;
  originalSubject: string;
  translatedSubject: string;
  originalBody: string;
  translatedBody: string;
  html: string;
  translationStatus: TranslationStatus;
  provider: string;
  financialIntegrityVerified: boolean;
}

export async function buildLocalizedCustomerEmail(
  input: LocalizedEmailBuildInput
): Promise<LocalizedEmailBuildResult> {
  const targetLang = normalizeLanguageCode(input.language);
  const enTpl = EMAIL_TEMPLATES.en;
  const locTpl = getEmailTemplateStrings(targetLang);
  const rtl = isRtlLanguage(targetLang);
  const safeName = (input.recipientName || 'Investor').trim().slice(0, 120);

  let enSubject = enTpl.investmentNotificationSubject;
  let locSubject = locTpl.investmentNotificationSubject;
  let enHeading = enTpl.investmentNotificationHeading;
  let locHeading = locTpl.investmentNotificationHeading;
  let enIntro = enTpl.investmentNotificationIntro;
  let locIntro = locTpl.investmentNotificationIntro;

  switch (input.type) {
    case 'verification':
      enSubject = enTpl.verificationSubject;
      locSubject = locTpl.verificationSubject;
      enHeading = enTpl.verificationHeading;
      locHeading = locTpl.verificationHeading;
      enIntro = enTpl.verificationIntro;
      locIntro = locTpl.verificationIntro;
      break;
    case 'password_reset':
      enSubject = enTpl.passwordResetSubject;
      locSubject = locTpl.passwordResetSubject;
      enHeading = enTpl.passwordResetHeading;
      locHeading = locTpl.passwordResetHeading;
      enIntro = enTpl.passwordResetIntro;
      locIntro = locTpl.passwordResetIntro;
      break;
    case 'deposit_submitted':
      enSubject = enTpl.depositSubmittedSubject;
      locSubject = locTpl.depositSubmittedSubject;
      enHeading = enTpl.depositSubmittedHeading;
      locHeading = locTpl.depositSubmittedHeading;
      enIntro = enTpl.depositSubmittedIntro;
      locIntro = locTpl.depositSubmittedIntro;
      break;
    case 'deposit_approved':
      enSubject = enTpl.depositApprovedSubject;
      locSubject = locTpl.depositApprovedSubject;
      enHeading = enTpl.depositApprovedHeading;
      locHeading = locTpl.depositApprovedHeading;
      enIntro = enTpl.depositApprovedIntro;
      locIntro = locTpl.depositApprovedIntro;
      break;
    case 'deposit_rejected':
      enSubject = enTpl.depositRejectedSubject;
      locSubject = locTpl.depositRejectedSubject;
      enHeading = enTpl.depositRejectedHeading;
      locHeading = locTpl.depositRejectedHeading;
      enIntro = enTpl.depositRejectedIntro;
      locIntro = locTpl.depositRejectedIntro;
      break;
    case 'deposit_reversed':
      enSubject = enTpl.depositReversedSubject;
      locSubject = locTpl.depositReversedSubject;
      enHeading = enTpl.depositReversedHeading;
      locHeading = locTpl.depositReversedHeading;
      enIntro = enTpl.depositReversedIntro;
      locIntro = locTpl.depositReversedIntro;
      break;
    case 'withdrawal_update':
      enSubject = enTpl.withdrawalUpdateSubject;
      locSubject = locTpl.withdrawalUpdateSubject;
      enHeading = enTpl.withdrawalUpdateHeading;
      locHeading = locTpl.withdrawalUpdateHeading;
      enIntro = enTpl.withdrawalUpdateIntro;
      locIntro = locTpl.withdrawalUpdateIntro;
      break;
    case 'support_reply':
      enSubject = enTpl.supportReplySubject;
      locSubject = locTpl.supportReplySubject;
      enHeading = enTpl.supportReplyHeading;
      locHeading = locTpl.supportReplyHeading;
      enIntro = enTpl.supportReplyIntro;
      locIntro = locTpl.supportReplyIntro;
      break;
    case 'investment_notification':
    default:
      break;
  }

  let translatedCustomMessage = (input.customMessage || '').trim();
  let translatedCustomSubject = (input.customSubject || '').trim();
  let translationStatus: TranslationStatus =
    targetLang === 'en' ? 'skipped_same_language' : 'dictionary';
  let provider = targetLang === 'en' ? 'identity' : 'dictionary';
  let financialIntegrityVerified = true;

  if (targetLang !== 'en') {
    const dynamicTexts: string[] = [];
    const customMsgIdx = translatedCustomMessage ? dynamicTexts.push(translatedCustomMessage) - 1 : -1;
    const customSubjIdx = translatedCustomSubject ? dynamicTexts.push(translatedCustomSubject) - 1 : -1;

    if (dynamicTexts.length > 0) {
      const batchRes = await translateTextBatch({
        texts: dynamicTexts,
        targetLanguage: targetLang,
        sourceLanguage: 'en',
        context: input.type === 'support_reply' ? 'support' : 'email',
      });
      if (customMsgIdx >= 0 && batchRes[customMsgIdx]) {
        translatedCustomMessage = batchRes[customMsgIdx].translatedText;
        translationStatus = batchRes[customMsgIdx].status;
        provider = batchRes[customMsgIdx].provider;
        financialIntegrityVerified =
          financialIntegrityVerified && batchRes[customMsgIdx].financialIntegrityVerified;
      }
      if (customSubjIdx >= 0 && batchRes[customSubjIdx]) {
        translatedCustomSubject = batchRes[customSubjIdx].translatedText;
        financialIntegrityVerified =
          financialIntegrityVerified && batchRes[customSubjIdx].financialIntegrityVerified;
      }
    }
  }

  const finalOriginalSubject = input.customSubject
    ? `${enSubject}: ${input.customSubject.trim()}`
    : enSubject;
  const finalTranslatedSubject = translatedCustomSubject
    ? `${locSubject}: ${translatedCustomSubject}`
    : locSubject;

  const originalParts: string[] = [`${enTpl.greeting} ${safeName},`, '', enIntro];
  const translatedParts: string[] = [`${locTpl.greeting} ${safeName},`, '', locIntro];

  if (input.code) {
    originalParts.push('', `Code: ${input.code}`, enTpl.verificationExpire);
    translatedParts.push('', `${input.code}`, locTpl.verificationExpire);
  }
  if (input.amountFormatted) {
    originalParts.push(`${enTpl.amountLabel}: ${input.amountFormatted}`);
    translatedParts.push(`${locTpl.amountLabel}: ${input.amountFormatted}`);
  }
  if (input.reference) {
    originalParts.push(`${enTpl.referenceLabel}: ${input.reference}`);
    translatedParts.push(`${locTpl.referenceLabel}: ${input.reference}`);
  }
  if (input.statusLabel) {
    originalParts.push(`${enTpl.statusLabel}: ${input.statusLabel}`);
    translatedParts.push(`${locTpl.statusLabel}: ${input.statusLabel}`);
  }
  if (input.dateFormatted) {
    originalParts.push(`${enTpl.dateLabel}: ${input.dateFormatted}`);
    translatedParts.push(`${locTpl.dateLabel}: ${input.dateFormatted}`);
  }
  if (input.customMessage) {
    originalParts.push('', `${enTpl.notesLabel}: ${input.customMessage.trim()}`);
    translatedParts.push('', `${locTpl.notesLabel}: ${translatedCustomMessage}`);
  }
  originalParts.push('', enTpl.securityNote, enTpl.footerDisclaimer);
  translatedParts.push('', locTpl.securityNote, locTpl.footerDisclaimer);

  const originalBody = originalParts.join('\n');
  const translatedBody = translatedParts.join('\n');

  // Verify no financial entity was altered in the rendered translated email
  const integrity = verifyFinancialIntegrity(originalBody, translatedBody);
  financialIntegrityVerified = financialIntegrityVerified && integrity.valid;

  const dirAttr = rtl ? 'rtl' : 'ltr';
  const alignStyle = rtl ? 'right' : 'left';

  const detailRows: string[] = [];
  if (input.amountFormatted) {
    detailRows.push(
      `<tr><td style="padding:6px 0;color:#94a3b8;font-size:13px;">${escapeHtml(locTpl.amountLabel)}</td><td style="padding:6px 0;color:#f8fafc;font-weight:700;font-size:14px;text-align:${rtl ? 'left' : 'right'};" dir="ltr">${escapeHtml(input.amountFormatted)}</td></tr>`
    );
  }
  if (input.reference) {
    detailRows.push(
      `<tr><td style="padding:6px 0;color:#94a3b8;font-size:13px;">${escapeHtml(locTpl.referenceLabel)}</td><td style="padding:6px 0;color:#e2e8f0;font-family:monospace;font-size:13px;text-align:${rtl ? 'left' : 'right'};" dir="ltr">${escapeHtml(input.reference)}</td></tr>`
    );
  }
  if (input.statusLabel) {
    detailRows.push(
      `<tr><td style="padding:6px 0;color:#94a3b8;font-size:13px;">${escapeHtml(locTpl.statusLabel)}</td><td style="padding:6px 0;color:#f59e0b;font-weight:700;font-size:13px;text-align:${rtl ? 'left' : 'right'};">${escapeHtml(input.statusLabel)}</td></tr>`
    );
  }
  if (input.dateFormatted) {
    detailRows.push(
      `<tr><td style="padding:6px 0;color:#94a3b8;font-size:13px;">${escapeHtml(locTpl.dateLabel)}</td><td style="padding:6px 0;color:#cbd5e1;font-size:13px;text-align:${rtl ? 'left' : 'right'};" dir="ltr">${escapeHtml(input.dateFormatted)}</td></tr>`
    );
  }

  const codeBlock = input.code
    ? `<div style="margin:20px 0;padding:16px 24px;border-radius:10px;background:#0d1b38;border:1px solid #d4af37;font-size:30px;font-weight:700;letter-spacing:8px;text-align:center;color:#f5c542;" dir="ltr">${escapeHtml(input.code)}</div>
       <p style="font-size:12px;color:#94a3b8;margin-top:0;">${escapeHtml(locTpl.verificationExpire)}</p>`
    : '';

  const detailsTable =
    detailRows.length > 0
      ? `<table style="width:100%;border-collapse:collapse;margin:16px 0;padding:12px;background:#0d1b38;border:1px solid #1e3158;border-radius:10px;"><tbody>${detailRows.join('')}</tbody></table>`
      : '';

  const messageBlock = translatedCustomMessage
    ? `<div style="margin:16px 0;padding:14px 16px;border-radius:10px;background:#0d1b38;border-inline-start:3px solid #f59e0b;">
         <div style="font-size:11px;text-transform:uppercase;letter-spacing:0.06em;color:#f59e0b;margin-bottom:6px;">${escapeHtml(locTpl.notesLabel)}</div>
         <div style="font-size:14px;line-height:1.6;color:#f1f5f9;white-space:pre-wrap;">${escapeHtml(translatedCustomMessage)}</div>
       </div>`
    : '';

  const html = `
    <div dir="${dirAttr}" lang="${targetLang}" style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:0 auto;padding:28px;background:#071127;color:#f8fafc;border-radius:14px;border:1px solid #1e3158;text-align:${alignStyle};">
      <div style="font-size:11px;letter-spacing:0.14em;text-transform:uppercase;color:#f59e0b;font-weight:700;margin-bottom:8px;">ORBITINVEST</div>
      <h2 style="margin:0 0 12px 0;font-size:20px;color:#f8fafc;">${escapeHtml(locHeading)}</h2>
      <p style="font-size:14px;color:#e2e8f0;margin:0 0 10px 0;">${escapeHtml(locTpl.greeting)} ${escapeHtml(safeName)},</p>
      <p style="font-size:14px;color:#cbd5e1;line-height:1.6;margin:0 0 12px 0;">${escapeHtml(locIntro)}</p>
      ${codeBlock}
      ${detailsTable}
      ${messageBlock}
      <p style="font-size:12px;color:#94a3b8;line-height:1.5;margin:18px 0 8px 0;">${escapeHtml(locTpl.securityNote)}</p>
      <hr style="border:none;border-top:1px solid #1e3158;margin:16px 0;" />
      <p style="font-size:11px;color:#64748b;line-height:1.5;margin:0;">${escapeHtml(locTpl.footerDisclaimer)}</p>
    </div>
  `.trim();

  return {
    language: targetLang,
    rtl,
    originalSubject: finalOriginalSubject,
    translatedSubject: finalTranslatedSubject,
    originalBody,
    translatedBody,
    html,
    translationStatus,
    provider,
    financialIntegrityVerified,
  };
}
