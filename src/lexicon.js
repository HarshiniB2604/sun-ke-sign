'use strict';
// Word lists for Hindi (Devanagari + Roman/Hinglish) and English.
// Devanagari entries are written WITHOUT nukta and with anusvara instead of
// chandrabindu, because numbers.normalize() strips/convert those first.

// Index = number value. Space-separated spelling variants.
const ROMAN_NUMBERS = [
  'shunya shoonya sunya', 'ek', 'do', 'teen tin', 'char chaar',
  'paanch panch paach', 'chhah chhe chhai chah che chha cheh', 'saat', 'aath ath', 'nau',
  'das dus', 'gyarah gyaarah gyara gyaara', 'barah baarah bara baara', 'terah tera', 'chaudah chaudha chauda chouda',
  'pandrah pandra pandhra', 'solah sola', 'satrah satra', 'atharah athara athaarah', 'unnis unees unnees',
  'bees bis', 'ikkis ikkees', 'bais baees baais', 'teis teees teyis', 'chaubis chaubees chobis',
  'pachchis pachees pachis pachchees', 'chhabbis chabbis chhabbees', 'sattais sattaees', 'atthais athais atthaees', 'untis untees unatis',
  'tees tis', 'iktis iktees ikattis ikatees', 'battis battees', 'taintis tetis tentees taintees', 'chautis chauntis chautees chontis',
  'paintis paintees paitis', 'chhattis chattis chhattees chattees', 'saintis saintees saitis', 'adtis artis adtees artees', 'untalis untaalees untalees',
  'chalis chaalis chaalees chalees', 'iktalis iktalees', 'bayalis bayalees byalis', 'tentalis taintalis taintalees', 'chavalis chauvalis chawalis',
  'paintalis paintalees', 'chhiyalis chiyalis chhiyalees', 'saintalis saintalees', 'adtalis artalis adtalees', 'unchas unchaas',
  'pachas pachaas pachass', 'ikyavan ikyawan ekyavan', 'bavan baavan bawan', 'tirpan tirepan', 'chauvan chauwan chovan',
  'pachpan', 'chhappan chappan', 'sattavan sattawan', 'atthavan athavan atthawan', 'unsath unsaath',
  'saath sath', 'iksath iksaath', 'basath baasath basaath', 'tirsath tirsaath', 'chaunsath chausath chausaath',
  'painsath painsaath', 'chhiyasath chiyasath chhiyasaath', 'sadsath sarsath sadsaath', 'adsath arsath adsaath', 'unhattar',
  'sattar', 'ikhattar ikahattar', 'bahattar', 'tihattar', 'chauhattar',
  'pachhattar pachattar', 'chhihattar chihattar', 'satattar sathattar', 'athattar athhattar', 'unasi unyasi',
  'assi', 'ikyasi', 'bayasi', 'tirasi', 'chaurasi',
  'pachasi pachaasi', 'chhiyasi', 'sattasi', 'atthasi athasi', 'navasi nawasi',
  'nabbe', 'ikyanbe ikyanve', 'banbe baanve', 'tiranbe tiraanve', 'chauranbe chauraanve',
  'pachanbe pachaanve', 'chhiyanbe chhiyaanve', 'sattanbe sattaanve', 'atthanbe atthaanve', 'ninyanbe ninyaanve',
];

const DEVA_NUMBERS = [
  'शून्य', 'एक', 'दो', 'तीन', 'चार', 'पांच पाच', 'छह छः छै छे', 'सात', 'आठ', 'नौ',
  'दस', 'ग्यारह', 'बारह', 'तेरह', 'चौदह', 'पंद्रह पन्द्रह', 'सोलह', 'सत्रह', 'अठारह', 'उन्नीस',
  'बीस', 'इक्कीस', 'बाईस', 'तेईस', 'चौबीस', 'पच्चीस', 'छब्बीस', 'सत्ताईस', 'अट्ठाईस अठाईस', 'उनतीस',
  'तीस', 'इकतीस', 'बत्तीस', 'तैंतीस तेंतीस', 'चौंतीस', 'पैंतीस', 'छत्तीस', 'सैंतीस', 'अडतीस', 'उनतालीस',
  'चालीस', 'इकतालीस', 'बयालीस', 'तैंतालीस', 'चवालीस चौवालीस', 'पैंतालीस', 'छियालीस', 'सैंतालीस', 'अडतालीस', 'उनचास',
  'पचास', 'इक्यावन', 'बावन', 'तिरपन', 'चौवन', 'पचपन', 'छप्पन', 'सत्तावन', 'अट्ठावन', 'उनसठ',
  'साठ', 'इकसठ', 'बासठ', 'तिरसठ', 'चौंसठ', 'पैंसठ', 'छियासठ', 'सडसठ', 'अडसठ', 'उनहत्तर',
  'सत्तर', 'इकहत्तर', 'बहत्तर', 'तिहत्तर', 'चौहत्तर', 'पचहत्तर', 'छिहत्तर', 'सतहत्तर', 'अठहत्तर', 'उन्यासी उनासी',
  'अस्सी', 'इक्यासी', 'बयासी', 'तिरासी', 'चौरासी', 'पचासी', 'छियासी', 'सत्तासी', 'अट्ठासी', 'नवासी',
  'नब्बे', 'इक्यानबे', 'बानबे', 'तिरानबे', 'चौरानबे', 'पचानबे', 'छियानबे', 'सत्तानबे', 'अट्ठानबे', 'निन्यानबे',
];

const ENGLISH_NUMBERS = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50,
  sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};

// Words that are numbers but also common non-number words ("do" = give,
// "saath" = with, "ek" = a, "tera" = your). Only treated as numbers when the
// next token is a number word, multiplier, or unit.
const AMBIGUOUS = new Set(['do', 'ek', 'saath', 'sath', 'tera', 'char', 'che', 'chha', 'chah', 'sat', 'bara', 'ath', 'one', 'दो', 'एक']);

const MULTIPLIERS = {
  sau: 100, hundred: 100, 'सौ': 100,
  hazaar: 1e3, hazar: 1e3, hajar: 1e3, hajaar: 1e3, hazaar: 1e3, thousand: 1e3, 'हजार': 1e3,
  lakh: 1e5, lac: 1e5, lakhs: 1e5, laakh: 1e5, lacs: 1e5, 'लाख': 1e5,
  crore: 1e7, crores: 1e7, karod: 1e7, karor: 1e7, 'करोड': 1e7,
  million: 1e6,
};

// Stand-alone fractional numbers.
const FRACTIONS = {
  dedh: 1.5, derh: 1.5, dedha: 1.5, 'डेढ': 1.5,
  dhai: 2.5, dhaai: 2.5, adhai: 2.5, 'ढाई': 2.5, 'अढाई': 2.5,
  aadha: 0.5, adha: 0.5, half: 0.5, 'आधा': 0.5,
};

// Modifiers that change the next number: "saadhe teen" = 3.5.
const MODIFIERS = {
  sava: 0.25, savaa: 0.25, sawa: 0.25, 'सवा': 0.25,
  saadhe: 0.5, sadhe: 0.5, saade: 0.5, saadhe: 0.5, 'साढे': 0.5,
  paune: -0.25, pone: -0.25, 'पौने': -0.25,
};

const set = (s) => new Set(s.split(/\s+/).filter(Boolean));

const WORDS = {
  percent: set('% percent pratishat pratisat parsent persent fisadi phisadi pc प्रतिशत प्रतिसत परसेंट पर्सेंट फीसदी फीसद'),
  month: set('mahina mahine mahinaa mahino mahinon maheena maheene mahiney mahena mahene month months monthly maah maah masik maasik pm महीना महीने महीनों महिना महिने माह मासिक मंथ मंथली'),
  year: set('saal sal saala saalana salana saalaana year years yearly annual annually annum varsh varshik vaarshik baras pa साल सालाना वर्ष वार्षिक बरस ईयर इयर'),
  // Words that mark a period word as describing a rate ("har mahine", "per month").
  per: set('har prati per pe हर प्रति पर'),
  of: set('ka ki का की'),
  // "12 mahine ke liye" → duration, not rate unit.
  durationTail: set('liye lie tak तक लिए लिये'),
  currency: set('rupaye rupay rupaiye rupees rupee rupaya rs inr ₹ रुपये रुपए रूपये रुपया रुपैया रु'),
  loan: set('loan lone lon karz karza karja karj udhaar udhar amount rashi raashi principal लोन कर्ज कर्जा उधार राशि रकम rakam'),
  interest: set('byaj byaaj biyaj byaj interest rate sood sud brokerage ब्याज बियाज सूद इंटरेस्ट रेट'),
  emi: set('kisht kist kishth kisth qist kishat kishtein kiston installment installments instalment instalments emi emis किस्त किश्त किस्तें किश्तें ईएमआई'),
  tenure: set('tenure avadhi muddat samay duration अवधि मुद्दत समय'),
  flat: set('flat फ्लैट फ्लेट'),
  reducing: set('reducing ghatta ghatte ghatti diminishing रिड्यूसिंग घटता घटते'),
  gold: set('sona sone gold jewellery jewelry jewel gehne gahne gehna gahna zevar zewar jevar jewar सोना सोने गहने गहना जेवर गोल्ड'),
  land: set('zameen jameen jamin zamin zamir land khet plot जमीन खेत प्लॉट प्लाट'),
  house: set('ghar makaan makan house property मकान घर प्रॉपर्टी प्रोपर्टी'),
  vehicle: set('gaadi gadi bike vehicle car tractor scooty scooter motorcycle गाडी ट्रैक्टर बाइक स्कूटी'),
  girvi: set('girvi giravi girwi collateral security mortgage pledge गिरवी गिरवि सिक्योरिटी'),
  guarantor: set('guarantor guarantors gaurantor garantor guarantee gaurantee garanti jamanatdar zamanatdar jamaanatdar jamanat zamanat गारंटर गारंटी जमानतदार जमानत'),
  negation: set('nahi nahin nai nhi na no not bina without nope नहीं नही ना बिना'),
  negBefore: set('bina without no बिना'),
  yes: set('haan han haa ha hanji haanji ji jee yes yeah yep yup sahi theek thik bilkul correct right ok okay हां हा जी सही ठीक बिल्कुल बिलकुल ओके'),
  no: set('nahi nahin nai nhi na no nope galat wrong गलत नहीं नही ना'),
};

module.exports = {
  ROMAN_NUMBERS, DEVA_NUMBERS, ENGLISH_NUMBERS, AMBIGUOUS, MULTIPLIERS, FRACTIONS, MODIFIERS, WORDS,
};
