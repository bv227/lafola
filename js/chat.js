// Sohbet denetimi: küfür, taciz, hakaret, teklif, tehdit, kavga, suç içeriği ve iletişim bilgisi.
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
  // v=50: hakaret / argo (ayırt edici kökler)
  "salak", "aptal", "dangalak", "ahmak", "embesil", "beyinsiz", "haysiyetsiz", "namussuz", "surtuk",
  "sikis", "sikic", "sikim", "sikik", "sikko", "sikeyim", "sikime", "gotveren", "gotlek", "yarram", "yarrag",
  "amkoy", "amcigi", "godos", "kerhane", "kerane", "surtug", "kancik", "serefsis",
  "tecavuz", "tecavus", "taciz", "pedofil", "ensest", "lolita",
  // v=50: tehdit / şiddet
  "oldurur", "oldurece", "oldurcem", "gebert", "gebertece", "bicaklar", "bicaklic", "bogarim", "bogacag", "bogucam",
  "doverim", "doverm", "dovece", "dovucem", "dovuselim", "dovusuruz", "dovusmek",
  // v=50: suç
  "uyusturucu", "eroin", "kokain", "bonzai", "metamfetamin", "ekstazi", "uyustur", "santaj", "torbaci",
];
// Yalnızca tek başına kelime olarak yakalanır ("sıkıntı", "götürmek" gibi masum kelimeler geçsin diye).
// Kısa ve anlamı bağlama göre değişen kelimeler burada ("mal", "it", "adi" gibi).
const ABUSE_WORDS = ["amk", "aq", "sik", "got", "pic", "oc", "mk", "salak", "aptal", "dangalak", "meme", "memeler", "gerzek", "anal", "oral",
  "sg", "sktr", "amq", "mq", "awk", "amnk", "amkya", "amqya", "sgit", "sgtir", "amcik", "aminakoyim", "aminakoyayim", "hassiktir", "haysktir",
  "am", "ami", "amina", "amini", "aminiza", "gotlek",
  "pic", "pici", "picin", "picine", "picler", "picleri", "pickurusu", "piclik", "picsin",
  "mal", "malsin", "malsiniz", "mallik", "malligin", "it", "itsin", "itler", "eseksin", "esekler", "esoglu", "esekoglu",
  "okuzsun", "okuzler", "hiyarsin", "hıyarsın", "hiyarlar", "hıyarlar", "adisin", "adiler", "kancik", "kasarsin", "kasarsın", "kasarlar",
  "keko", "ezik", "eziksin", "ezikler", "lavuk", "lavuksun", "angut", "angutsun", "ibnesi", "ibine", "pust", "pustun", "dallama", "dallamasin",
  "gerzek", "gerizekali", "dangalak", "ahmak", "embesil", "nonos", "zibidi", "hirt", "hirtin",
  "serefsiz", "pisliksin", "kepazesin", "kepaze", "yavsak", "yavsaklar", "denyo", "denyosun",
  "abazan", "manyak", "manyaksin", "manyaklar", "manyakmisin", "salaksin", "aptalsin",
  "esrar", "esrari", "esrarcisi", "esrarcidan", "meth", "tinerci", "hapci", "fidye", "kumarhane",
];
// Liste de aynı şekilde sıkıştırılır ("dallama" -> "dalama").
const ABUSE_WORD_SET = new Set(ABUSE_WORDS.map(squeeze));
// Boşluklarla bölünmüş denemeler için ("s i k t i r").
const ABUSE_SPACED = ["orospu", "siktir", "yarrak", "pezevenk", "amina", "kahpe", "porno", "seks", "sevis",
  "kokain", "eroin", "salak", "aptal", "gerizekali", "dangalak", "uyusturucu", "oldururum", "serefsiz"];

// Nokta, tire, yıldızla bölünmüş yazımlar ("s.i.k.t.i.r", "o*rospu", "s-a-l-a-k").
const MASK_CHARS = /[.*_\-\/\\|+'’"~,]/;

// Çok kelimeli tehdit, teklif, kavga ve suç ifadeleri. Metin sadeleştirilip tek boşluklu hale getirilir.
const ABUSE_PHRASES = [
  // tehdit
  /\b(seni|sizi)\s+(bulurum|bulucam|bulacagim|bulacam|buluruz)\b/,
  /\b(evi?ni|evinizi|nerede oturdugunu|nerde oturdugunu|adresini)\s+(biliyorum|biliyom|biliyoz|ogrendim|bulurum|buldum)\b/,
  /\b(kafani|kafanizi|bacaklarini|kemiklerini|agzini|burnunu|dislerini|kolunu)\s+(\w+\s+)?(kirarim|kiracam|kiracagim|kiricam|patlatirim|patlaticam|dagitirim|dagiticam)\b/,
  /\bagzini\s+burnunu\b/,
  /\b(seni|sizi)\s+(vururum|vuracam|vuracagim|keserim|kesecem|kesecegim|bogarim|bicaklarim|gebertirim|oldururum|oldurcem|oldurecegim|doverim|doverm|dovecegim|paramparca ederim|mahvederim|bitiririm|yakarim|gebertecegim)\b/,
  /\b(seni|sizi)\s+\w+\s+(oldururum|gebertirim|bogarim|bicaklarim)\b/,
  /\bcanina\s+(okurum|okuyacagim|okuycam)\b/,
  /\b(seni|sana)\s+(gebert|oldur)/,
  /\bhesabini\s+(sorarim|soracam|gorurum|gorucem|kesecegim|keserim)\b/,
  /\b(seni|sana)\s+mahveder/,
  /\bgununu\s+(gosteririm|gosteririm|gostercem|gosterecegim)\b/,
  /\bgozunu\s+(oyarim|oyacam|patlatirim)\b/,
  /\bannen(i|in)\s+\w*(sik|am)/,
  // kavga / saldırı
  /\bdovus(elim|uruz|mek)\b/,
  /\bgel\s+(de\s+)?(dovus|kavga|dov)/,
  /\bkavga\s+(edelim|cikar|cikarma|mi istiyorsun|istiyorsan|arama|cikaracagim|cikaricam)\b/,
  /\b(seni|sizi)\s+dover/,
  /\bterbiyesiz(lik)?\s+(yapma|etme|herif|adam)\b/,
  /\bdefol\b/,
  /\bsiktir\s*git\b/,
  /\b(cehennem|cehenem)\s+ol\b/,
  /\bkes\s+sesini\b/,
  // cinsel teklif / taciz
  /\b(odana|evine|otel|otele|bana)\s+(geleyim|gel|gelsene|gelirmisin|gelir misin)\b/,
  /\bgecelik\s+(kac|ne kadar|ucret|fiyat)/,
  /\b(foto|fotograf|fotolarini|fotograflarini|resmini|resimlerini|videonu)\s*\w*\s*(at|gonder|yolla|atsana|gondersene)\b/,
  /\b(at|gonder|yolla)\s+(bana\s+)?(foto|fotograf|resim)\w*/,
  /\b(soyun|soyunsana|soyunur musun)\b/,
  /\b(vucudunu|vucudun)\s+(goster|gormek)/,
  /\b(seninle|senle)\s+(yatmak|birlikte olmak|olmak istiyorum)\b/,
  /\b(beraber|birlikte)\s+(yatalim|uyuyalim)\b/,
  /\bgece(yi)?\s+(beraber|birlikte)\s+gecirelim\b/,
  /\b(benimle|bana)\s+(yat|yatarmisin|yatar misin)\b/,
  /\bpara\s+(karsiligi|veririm|vereyim|icin)\s+\w*\s*(iliski|birlikte|beraber|yat|bulus)/,
  /\b(iliski|birliktelik)\s+(karsiligi|icin)\s+para\b/,
  /\bkac\s+para(ya)?\s+(yatarsin|verirsin|olursun)/,
  /\b(escort|eskort)\b/,
  /\b(sevgili|kadin|kiz)\s+degil\s+\w*\s*yatak\b/,
  // bağlama göre değişen hakaretler
  /\b(sen|siz)\s+(bir\s+)?(esek|okuz|hiyar|adi|alcak|kasar|kopek|it|mal|hayvan|pislik|top|pic|surtuk|manyak)(sin|siniz)?\b/,
  /\b(esek|okuz|hiyar|adi|alcak|kasar|kopek)\s+(herif|adam|kadin|karisin|oglu)\b/,
  /\bgot\s+(herif|veren|lek)\b/,
  /\bkopek\s+gibi\s+(yalvar|surun)/,
  // suç
  /\b(uyusturucu|esrar|eroin|kokain|bonzai|hap|hapsat|mal|ot|silah|tabanca|tufek)\s+(sat|satarim|satiyorum|alirim|alir misin|lazim|bulurum|getir|getiririm|verir misin)\w*/,
  /\b(satilik|satilir)\s+(silah|tabanca|uyusturucu|esrar)\b/,
  /\b(fidye|santaj)\b/,
  /\b(dolandir(alim|iriz|icaz|acagiz|ma plani)|dolandiricilik)\b/,
  /\b(bahis|kumar)\s+(oynayalim|oyna|sitasi|sitesi|oynuyor musun|oynarmisin)\b/,
  /\bkacak\s+(gocmen|mal|sigara|silah)\s*(getir|sat|tasi)/,
  /\b(hirsizlik|soygun)\s+(yapalim|plan)/,
  /\bcocuk\s+(pornosu|istismar)/,
];

function normalizedText(text) {
  return squeeze(fold(text).replace(/[^a-z]+/g, " ").trim());
}

export function abuseCheck(text) {
  const folded = fold(text);
  const words = folded.split(/[^a-z]+/).filter(Boolean).map(squeeze);
  for (const word of words) {
    if (ABUSE_STEMS.some((stem) => word.startsWith(squeeze(stem)))) return true;
  }
  // Kısa kelimelerde "ı" korunur: "sık sık" masumdur, "sik" değildir.
  // "mal mülk", "mal sahibi" gibi masum kullanımlar
  const plain = fold(text, { keepDotless: true }).replace(/\bmal\s+(mulk|sahib|varlig)\w*/g, " ").split(/[^a-zı]+/).filter(Boolean).map(squeeze);
  if (plain.some((word) => ABUSE_WORD_SET.has(word))) return true;
  const norm = normalizedText(text);
  if (ABUSE_PHRASES.some((re) => re.test(norm))) return true;
  // Noktalama ile bölünmüş kelimeler: parçaları birleştirip tekrar dene ("s.a.l.a.k").
  if (MASK_CHARS.test(folded)) {
    const merged = folded.split(/\s+/).map((part) => part.replace(/[.*_\-\/\\|+'’"~,]/g, "")).filter(Boolean);
    const mergedPlain = fold(text, { keepDotless: true }).split(/\s+/).map((part) => part.replace(/[.*_\-\/\\|+'’"~,]/g, "")).filter(Boolean);
    if (merged.some((word) => ABUSE_STEMS.some((stem) => squeeze(word).startsWith(squeeze(stem))))) return true;
    if (mergedPlain.some((word) => ABUSE_WORD_SET.has(squeeze(word)))) return true;
    const all = squeeze(merged.join(""));
    if (ABUSE_SPACED.some((stem) => all.includes(squeeze(stem)))) return true;
  }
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

// v54: iletişim / buluşma / flört engeli. Hepsi CONTACT_FILTER bayrağına bağlıdır (ileride ücretli abonelikte kapatılabilir).
// Küfür, taciz ve cinsellik filtresi (abuseCheck) bu bayraktan bağımsız, her zaman açıktır.
// Kökler, sadeleştirilmiş metinde (Türkçe harfler Latin harfe, rakam hileleri harfe, harf dışı her şey tek boşluğa) kelime başından aranır; ekli halleri de yakalanır.
let contactFilterOn = true;
export function setContactFilter(on) { contactFilterOn = on !== false; }
export function contactFilterEnabled() { return contactFilterOn; }
const CONTACT_PATTERNS = [
  /\be\s*posta/,
  /\be\s*mail/,
  /\bmail/,
  /\bgmail/,
  /\bhotmail/,
  /\boutlook/,
  /\btelefon/,
  /\btel\s*no\b/,
  /\btel\s*numara/,
  /\bnumara/,
  /\bcep(?!he)/,
  /\bceb(?:im|in|ine|inden|ini|ime)\b/,
  /\biletisim/,
  /\bhaberles/,
  /\bgorus(?!um|un\b|u\b|ler)/,
  /\bbulus/,
  /\bulas/,
  /\b[wv]h?atsap/,
  /\bwhats\s*app/,
  /\bwp\b/,
  /\binsta(?!l)/,
  /\btelegram/,
  /\bsnap\s*chat/,
  /\bface\s*book/,
  /\btik\s*tok/,
  /\btwitter/,
  /\bdiscord/,
  /\badres/,
  /\bara\s+beni\b/,
  /\bbeni\s+ara\b/,
  /\barar\s*misin/,
  /\byaz\s+bana\b/,
  /\bbana\s+yaz\b/,
  /\bsev(?!iye|ap|in|k|imli)/,
  /\bask(?:im|in|a|i|la|tan|lar|ina|ini|ima)?\b/,
  /\basig/,
  /\basik\b/,
  /\bbebeg/,
  /\bop(?:uyor|uc|eri|eyi|eli|ucem|ucez|tum|tun|mek|uyom)/,
];
const CONTACT_SPACED = ["whatsapp", "instagram", "telegram", "snapchat", "facebook", "tiktok", "twitter", "hotmail", "gmail", "outlook", "eposta", "email", "telefon", "iletisim"];

function contactNorm(text) {
  return fold(text, { leet: false }).replace(/[0134578]/g, (d) => ({ "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "8": "b" })[d]).replace(/[^a-z]+/g, " ").trim();
}

function contactExtraCheck(text) {
  const norm = contactNorm(text);
  if (CONTACT_PATTERNS.some((re) => re.test(norm))) return true;
  // Harfleri tek tek ayrılmış yazımlar: "w h a t s a p p", "i.n.s.t.a.g.r.a.m"
  const joined = norm.replace(/ /g, "");
  if (CONTACT_SPACED.some((term) => joined.includes(term))) {
    const singles = norm.split(" ").filter((part) => part.length === 1).length;
    if (singles >= 3) return true;
  }
  return false;
}

export function contactCheck(text) {
  if (!contactFilterOn) return false;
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
  return contactExtraCheck(text);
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
