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

export const TRAITS = [
  {
    id: "cinsiyet",
    label: "Cinsiyet",
    type: "select",
    options: ["Kadın", "Erkek", "Diğer", "Belirtmek istemiyorum"],
  },
  { id: "yas", label: "Yaş", type: "number", min: 18, max: 99 },
  {
    id: "medeni",
    label: "Medeni durum",
    type: "select",
    options: ["Bekâr", "Evli", "Boşanmış", "Dul", "Belirtmek istemiyorum"],
  },
  { id: "boy", label: "Boy", type: "select", options: numberOptions(145, 210, "cm") },
  { id: "kilo", label: "Kilo", type: "select", options: numberOptions(40, 150, "kg") },
  { id: "sehir", label: "Şehir", type: "select", options: CITIES },
  { id: "meslek", label: "Meslek", type: "text", placeholder: "Örneğin öğretmen" },
  {
    id: "cocuk",
    label: "Çocuk durumu",
    type: "select",
    options: ["Çocuğum yok", "Çocuğum var", "Belirtmek istemiyorum"],
  },
  { id: "burc", label: "Burç", type: "select", options: SIGNS },
  { id: "renk", label: "Favori renk", type: "text", placeholder: "Örneğin mavi" },
  { id: "yemek", label: "Yemek", type: "text", placeholder: "Örneğin mantı" },
  { id: "hobi", label: "Hobi", type: "text", placeholder: "Örneğin yürüyüş" },
  { id: "kitap", label: "Kitap", type: "text", placeholder: "Bir kitap adı" },
  { id: "muzik", label: "Müzik", type: "text", placeholder: "Bir tür veya sanatçı" },
  { id: "film", label: "Film", type: "text", placeholder: "Bir film adı" },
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
    medeni: "Belirtmek istemiyorum",
    boy: "Belirtmek istemiyorum",
    kilo: "Belirtmek istemiyorum",
    sehir: "Belirtmek istemiyorum",
    meslek: "Bilgisayar",
    cocuk: "Belirtmek istemiyorum",
    burc: "Terazi",
    renk: "Şeftali",
    yemek: "Çorba",
    hobi: "Kelime bulmak",
    kitap: "Sözlük",
    muzik: "Bip sesi",
    film: "Yok",
  };
  return {
    order: TRAITS.map((trait) => trait.id),
    values,
    adult: true,
    synthetic: true,
  };
}
