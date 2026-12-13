// Sohbet denetimi: küfür, taciz, saldırı, cinsellik ve iletişim bilgisi.
// Bu deneme tarayıcıda çalışır; gerçek sohbette aynı kontrol sunucuda da yapılmalı.

const LEET = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "8": "b", "@": "a", "$": "s", "€": "e", "!": "i" };

function lowerTr(text) {
  return String(text ?? "").toLocaleLowerCase("tr-TR");
}

// Harfleri sadeleştirir: Türkçe harfleri Latin karşılığına çevirir, rakam hilelerini harfe döker.
function fold(text, { leet = true, keepDotless = false } = {}) {
  let out = lowerTr(text)
    .replace(/ç/g, "c").replace(/ğ/g, "g").replace(/ı/g, keepDotless ? "ı" : "i").replace(/ö/g, "o").replace(/ş/g, "s").replace(/ü/g, "u")
    .replace(/â/g, "a").replace(/î/g, "i").replace(/û/g, "u");
  if (leet) out = [...out].map((ch) => LEET[ch] || ch).join("");
  return out;
}

function squeeze(word) {
  return word.replace(/(.)\1+/g, "$1");
}

// Kelimenin başında geçerse yakalanır (ekli halleri de: "siktirgit", "orospuçocuğu").
const ABUSE_STEMS = [
  "orospu", "siktir", "sikeyim", "sikerim", "yarrak", "yarak", "amina", "aminako", "amcik",
  "pezevenk", "kahpe", "kaltak", "fahise", "gavat", "serefsiz", "gerizekali", "pust", "ibne", "yavsak",
  "dalyarak", "olduruc", "oldururum", "gebertir", "dovecegim", "doverim", "geberin", "gebersin",
  "seks", "sex", "porno", "ciplak", "nude", "sevis", "yatalim", "yatagina", "azgin", "sapik",
  "orgazm", "penis", "vajina", "erotik", "mastur", "sakso", "yalayayim", "yalarim", "azdir", "kaldirdim", "sokayim", "sokarim", "gogus",
];
// Yalnızca tek başına kelime olarak yakalanır ("sıkıntı", "götürmek" gibi masum kelimeler geçsin diye).
const ABUSE_WORDS = ["amk", "aq", "sik", "got", "pic", "oc", "mk", "salak", "aptal", "dangalak", "meme", "memeler", "gerzek", "anal", "oral"];
// Boşluklarla bölünmüş denemeler için ("s i k t i r").
const ABUSE_SPACED = ["orospu", "siktir", "yarrak", "pezevenk", "amina", "kahpe", "porno", "seks", "sevis"];

export function abuseCheck(text) {
  const folded = fold(text);
  const words = folded.split(/[^a-z]+/).filter(Boolean).map(squeeze);
  for (const word of words) {
    if (ABUSE_STEMS.some((stem) => word.startsWith(squeeze(stem)))) return true;
  }
  // Kısa kelimelerde "ı" korunur: "sık sık" masumdur, "sik" değildir.
  const plain = fold(text, { keepDotless: true }).split(/[^a-zı]+/).filter(Boolean).map(squeeze);
  if (plain.some((word) => ABUSE_WORDS.includes(word))) return true;
  const joined = squeeze(folded.replace(/[^a-z]/g, ""));
  if (ABUSE_SPACED.some((stem) => joined.includes(squeeze(stem)))) {
    // Yalnızca harfler tek tek ayrılmışsa say (masum birleşmeleri azaltır).
    const singles = folded.split(/[^a-z]+/).filter((part) => part.length === 1).length;
    if (singles >= 3) return true;
  }
  return false;
}

const NUMBER_WORDS = [
  "sifir", "bir", "iki", "uc", "dort", "bes", "alti", "yedi", "sekiz", "dokuz", "on", "yirmi", "otuz", "kirk",
  "elli", "altmis", "yetmis", "seksen", "doksan", "yuz", "bin",
  "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine",
];

const CONTACT_WORDS = [
  "whatsapp", "watsap", "vatsap", "wp", "wpden", "telegram", "instagram", "insta", "instam", "snapchat", "snap",
  "facebook", "tiktok", "twitter", "discord", "signal", "numaram", "numarani", "numarami", "numara", "telefonum",
  "telefonun", "telno", "gsm", "mail", "mailim", "email", "eposta", "gmail", "hotmail", "outlook", "yandex", "icloud",
  "adresim", "kullaniciadim", "hesabim",
];

export function contactCheck(text) {
  const raw = String(text ?? "");
  const lower = lowerTr(raw);
  // E-posta, internet adresi, @kullanıcı adı
  if (/[^\s@]+\s*(@|\(at\)|\[at\])\s*[^\s@]+/.test(lower)) return true;
  if (/@[a-z0-9_.]{2,}/i.test(lower)) return true;
  if (/(https?:\/\/|www\.|\.com\b|\.net\b|\.org\b|\.tr\b|\.me\b|\.io\b)/.test(lower)) return true;
  if (/\b(nokta|dot)\s*(com|net|org|tr)\b/.test(fold(raw, { leet: false }))) return true;
  // Rakamlar: aralarına boşluk, nokta, tire konsa da 6 ve üzeri rakam
  const digits = raw.replace(/[^0-9٠-٩]/g, "");
  if (digits.length >= 6) return true;
  // Rakamların bir kısmı yazıyla: "beş üç iki 1 2 ..."
  const folded = fold(raw, { leet: false });
  const tokens = folded.split(/[^a-z0-9]+/).filter(Boolean);
  let numeric = 0;
  for (const token of tokens) {
    if (/^\d+$/.test(token)) numeric += token.length;
    else if (NUMBER_WORDS.includes(token)) numeric += 1;
    else {
      // Bitişik yazılmış sayılar: "beşyüzotuz"
      let rest = token;
      let parts = 0;
      while (rest) {
        const hit = NUMBER_WORDS.filter((w) => rest.startsWith(w)).sort((a, b) => b.length - a.length)[0];
        if (!hit) break;
        rest = rest.slice(hit.length);
        parts += 1;
      }
      if (!rest && parts >= 2) numeric += parts;
    }
  }
  if (numeric >= 5) return true;
  // "sıfır beş" gibi başlangıçlar: 05.. telefon kalıbı
  if (/\b(sifir|0)\s*(bes|5)\s*(\d|yuz|bes|dort|uc|iki|bir|alti|yedi|sekiz|dokuz)/.test(folded)) return true;
  const words = fold(raw).split(/[^a-z]+/).filter(Boolean);
  if (words.some((word) => CONTACT_WORDS.includes(word))) return true;
  return false;
}

// "ok" | "abuse" | "contact" | "empty"
export function checkMessage(text) {
  const trimmed = String(text ?? "").trim();
  if (!trimmed) return "empty";
  if (abuseCheck(trimmed)) return "abuse";
  if (contactCheck(trimmed)) return "contact";
  return "ok";
}

const AI_REPLIES = [
  { test: /(merhaba|selam|mrb|slm|hey)/, text: "Merhaba! 😊 Ben yapay zekâyım, sohbeti denemek için buradayım." },
  { test: /(nasilsin|naber|ne haber|iyi misin)/, text: "İyiyim, teşekkür ederim. Sen nasılsın?" },
  { test: /(kimsin|gercek mi|insan misin|bot)/, text: "Gerçek bir kişi değilim, Laf Olur'un deneme yapay zekâsıyım." },
  { test: /(oyun|kelime|kutu)/, text: "Kelime bulmak çok keyifliydi. Bir el daha oynarız belki!" },
  { test: /(tesekkur|sagol|eyvallah)/, text: "Rica ederim! 🙌" },
  { test: /(gorusuruz|hosca kal|bay|iyi geceler)/, text: "Görüşürüz! 👋" },
];
const AI_FALLBACK = [
  "Güzel. Biraz daha anlatır mısın?",
  "Anladım. 🙂",
  "Ben yapay zekâyım ama seni dinliyorum.",
  "Hoş bir düşünce!",
];

export function aiReply(text, serial = 0) {
  const folded = fold(text, { leet: false });
  const hit = AI_REPLIES.find((item) => item.test.test(folded));
  if (hit) return hit.text;
  return AI_FALLBACK[serial % AI_FALLBACK.length];
}
