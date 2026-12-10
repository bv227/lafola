function numberOptions(from, to, unit) {
  const options = ["Belirtmek istemiyorum"];
  for (let n = from; n <= to; n += 1) options.push(`${n} ${unit}`);
  return options;
}

export const CITIES = [
  "Adana",
  "Adıyaman",
  "Afyonkarahisar",
  "Ağrı",
  "Aksaray",
  "Amasya",
  "Ankara",
  "Antalya",
  "Ardahan",
  "Artvin",
  "Aydın",
  "Balıkesir",
  "Bartın",
  "Batman",
  "Bayburt",
  "Bilecik",
  "Bingöl",
  "Bitlis",
  "Bolu",
  "Burdur",
  "Bursa",
  "Çanakkale",
  "Çankırı",
  "Çorum",
  "Denizli",
  "Diyarbakır",
  "Düzce",
  "Edirne",
  "Elazığ",
  "Erzincan",
  "Erzurum",
  "Eskişehir",
  "Gaziantep",
  "Giresun",
  "Gümüşhane",
  "Hakkari",
  "Hatay",
  "Iğdır",
  "Isparta",
  "İstanbul",
  "İzmir",
  "Kahramanmaraş",
  "Karabük",
  "Karaman",
  "Kars",
  "Kastamonu",
  "Kayseri",
  "Kırıkkale",
  "Kırklareli",
  "Kırşehir",
  "Kilis",
  "Kocaeli",
  "Konya",
  "Kütahya",
  "Malatya",
  "Manisa",
  "Mardin",
  "Mersin",
  "Muğla",
  "Muş",
  "Nevşehir",
  "Niğde",
  "Ordu",
  "Osmaniye",
  "Rize",
  "Sakarya",
  "Samsun",
  "Siirt",
  "Sinop",
  "Sivas",
  "Şanlıurfa",
  "Şırnak",
  "Tekirdağ",
  "Tokat",
  "Trabzon",
  "Tunceli",
  "Uşak",
  "Van",
  "Yalova",
  "Yozgat",
  "Zonguldak",
  "Belirtmek istemiyorum",
];

export const SIGNS = [
  "Koç",
  "Boğa",
  "İkizler",
  "Yengeç",
  "Aslan",
  "Başak",
  "Terazi",
  "Akrep",
  "Yay",
  "Oğlak",
  "Kova",
  "Balık",
];

export const LOOKING = [
  "Sohbet",
  "Arkadaşlık",
  "Flört",
  "Ciddi ilişki",
  "Evlilik",
  "Henüz bilmiyorum",
];

export const MESLEK_OPTIONS = [
  "Öğrenci",
  "Ev hanımı",
  "Emekli",
  "Memur",
  "Öğretmen",
  "Sağlık çalışanı",
  "Mühendis",
  "Esnaf / Serbest meslek",
  "Özel sektör çalışanı",
  "Sanatçı",
  "Çalışmıyor / İş arıyor",
  "Diğer",
  "Belirtmek istemiyorum",
];

function ageOptions() {
  const options = [];
  for (let n = 18; n <= 99; n += 1) options.push(String(n));
  return options;
}

export function fieldLabel(trait) {
  return trait.required ? trait.label : `${trait.label} (isteğe bağlı)`;
}

export function canonicalLooking(raw) {
  const parts = Array.isArray(raw) ? raw : String(raw ?? "").split(",");
  const picked = new Set(parts.map((item) => String(item).trim()).filter(Boolean));
  return LOOKING.filter((item) => picked.has(item)).join(", ");
}

export function canonicalMeslek(picked, note) {
  const choice = String(picked ?? "").trim();
  const extra = String(note ?? "").trim();
  if (!choice) return { value: "" };
  if (!MESLEK_OPTIONS.includes(choice)) {
    if ([...choice].length > 40) return { error: "Meslek en fazla 40 harf olabilir." };
    return { value: choice };
  }
  if (choice === "Diğer") {
    if ([...extra].length > 40) return { error: "Meslek en fazla 40 harf olabilir." };
    return { value: extra || "Diğer" };
  }
  return { value: choice };
}

export const TRAITS = [
  {
    id: "cinsiyet",
    label: "Cinsiyet",
    required: true,
    type: "select",
    options: ["Kadın", "Erkek", "Diğer", "Belirtmek istemiyorum"],
  },
  { id: "yas", label: "Yaş", required: true, type: "select", options: ageOptions() },
  { id: "sehir", label: "Şehir", required: true, type: "select", options: CITIES },
  {
    id: "medeni",
    label: "Medeni durum",
    required: true,
    type: "select",
    options: ["Bekâr", "Evli", "Boşanmış", "Dul", "Belirtmek istemiyorum"],
  },
  { id: "arayis", label: "Ne arıyorum?", required: true, type: "chips", options: LOOKING, max: 80 },
  { id: "boy", label: "Boy", required: true, type: "select", options: numberOptions(140, 225, "cm") },
  { id: "kilo", label: "Kilo", required: true, type: "select", options: numberOptions(40, 200, "kg") },
  { id: "meslek", label: "Meslek", required: true, type: "meslek", options: MESLEK_OPTIONS },
  {
    id: "cocuk",
    label: "Çocuk durumu",
    type: "select",
    options: ["Çocuğum yok", "Çocuğum var", "Belirtmek istemiyorum"],
  },
  { id: "burc", label: "Burç", required: true, type: "select", options: SIGNS },
  { id: "renk", label: "Favori renk", type: "text", placeholder: "Örneğin mavi" },
  { id: "yemek", label: "Yemek", type: "text", placeholder: "Örneğin mantı" },
  { id: "hobi", label: "Hobi", type: "text", placeholder: "Örneğin yürüyüş" },
  { id: "kitap", label: "Kitap", type: "text", placeholder: "Bir kitap adı" },
  { id: "muzik", label: "Müzik", type: "text", placeholder: "Bir tür veya sanatçı" },
  { id: "film", label: "Film", type: "text", placeholder: "Bir film adı" },
  { id: "cumle", label: "Kendini tek cümleyle anlat", required: true, type: "text", max: 80, placeholder: "Kısa bir cümle" },
];

const BY_ID = Object.fromEntries(TRAITS.map((trait) => [trait.id, trait]));

export function traitById(id) {
  return BY_ID[id];
}

export function traitLabel(id) {
  return BY_ID[id]?.label || id;
}

export function defaultOrder() {
  return TRAITS.map((trait) => trait.id);
}

export function aiProfile() {
  const values = {
    cinsiyet: "Belirtmek istemiyorum",
    yas: "18",
    sehir: "Belirtmek istemiyorum",
    medeni: "Belirtmek istemiyorum",
    arayis: "Sohbet",
    boy: "Belirtmek istemiyorum",
    kilo: "Belirtmek istemiyorum",
    meslek: "Öğretmen",
    cocuk: "Belirtmek istemiyorum",
    burc: "Terazi",
    renk: "Şeftali",
    yemek: "Çorba",
    hobi: "Kelime bulmak",
    kitap: "Sözlük",
    muzik: "Bip sesi",
    film: "Yok",
    cumle: "Kelime bulmayı seven bir rakip.",
  };
  return {
    order: TRAITS.map((trait) => trait.id),
    values,
    adult: true,
    consent: true,
    synthetic: true,
  };
}
