'use strict';
// Everything the app says. Each message has:
//   hi    – Devanagari, sent to the Hindi TTS voice (sounds natural)
//   roman – Hinglish, shown on screen under the Hindi text
// Rule: never tell the user to sign or not sign.

const inr = (n) => Math.round(Number(n)).toLocaleString('en-IN');
const pct = (n) => String(Math.round(Number(n) * 100) / 100);

function ratePhrase(rate, unit) {
  if (rate == null) return { hi: 'पता नहीं', roman: 'pata nahi' };
  if (unit === 'month') return { hi: `${pct(rate)} प्रतिशत महीना`, roman: `${pct(rate)}% mahina` };
  if (unit === 'year') return { hi: `साल का ${pct(rate)} प्रतिशत`, roman: `saal ka ${pct(rate)}%` };
  return { hi: `${pct(rate)} प्रतिशत`, roman: `${pct(rate)}%` };
}

const COLLATERAL = {
  none: { hi: 'कुछ गिरवी नहीं', roman: 'Kuch girvi nahi' },
  gold: { hi: 'सोना', roman: 'Sona' },
  land: { hi: 'ज़मीन', roman: 'Zameen' },
  house: { hi: 'मकान', roman: 'Makaan' },
  vehicle: { hi: 'गाड़ी', roman: 'Gaadi' },
  other: { hi: 'कुछ सामान', roman: 'Kuch saamaan' },
};

const GUARANTOR = {
  true: { hi: 'गारंटर चाहिए', roman: 'Guarantor chahiye' },
  false: { hi: 'गारंटर नहीं चाहिए', roman: 'Guarantor nahi chahiye' },
};

const M = {
  askPromise: { hi: 'नमस्ते। बताइए, एजेंट ने आपको लोन के बारे में क्या बोला?', roman: 'Namaste. Bataiye, agent ne aapko loan ke baare mein kya bola?' },
  didntHear: { hi: 'माफ़ कीजिए, सुनाई नहीं दिया। एक बार फिर बोलिए।', roman: 'Maaf kijiye, sunai nahi diya. Ek baar phir boliye.' },
  noNumbers: { hi: 'मुझे कोई रकम या ब्याज समझ नहीं आया। एजेंट ने कितने का लोन और कितना ब्याज बताया?', roman: 'Mujhe koi rakam ya byaaj samajh nahi aaya. Agent ne kitne ka loan aur kitna byaaj bataya?' },
  askUnit: (rate) => ({ hi: `${pct(rate)} प्रतिशत ब्याज — हर महीने का या साल का?`, roman: `${pct(rate)}% byaaj — har mahine ya saal ka?` }),
  askRate: { hi: 'एजेंट ने ब्याज कितना बताया? जैसे, दो प्रतिशत महीना। पता न हो तो बोलिए — पता नहीं।', roman: 'Agent ne byaaj kitna bataya? Jaise, 2 pratishat mahina. Pata na ho to boliye — "pata nahi".' },
  askEmi: { hi: 'हर महीने की किस्त कितनी बताई? जैसे, पाँच हज़ार रुपये। पता न हो तो बोलिए — पता नहीं।', roman: 'Har mahine ki kisht kitni batayi? Jaise, 5,000 rupaye. Pata na ho to boliye — "pata nahi".' },
  askTenure: { hi: 'लोन कितने समय के लिए बताया? जैसे, बारह महीने या एक साल। पता न हो तो बोलिए — पता नहीं।', roman: 'Loan kitne samay ke liye bataya? Jaise, 12 mahine ya ek saal. Pata na ho to boliye — "pata nahi".' },
  notUnderstood: { hi: 'माफ़ कीजिए, समझ नहीं आया।', roman: 'Maaf kijiye, samajh nahi aaya.' },
  whatWrong: { hi: 'ठीक है। क्या गलत है? सही बात बोलिए, जैसे — नहीं, साठ हज़ार।', roman: 'Theek hai. Kya galat hai? Sahi baat boliye, jaise — "nahi, saath hazaar".' },
  sayYesNo: { hi: 'कृपया हाँ या नहीं बोलिए।', roman: 'Kripya "haan" ya "nahi" boliye.' },
  askDoc: { hi: 'धन्यवाद। अब लोन के कागज़ की फ़ोटो लीजिए, या फ़ाइल चुनिए।', roman: 'Dhanyavaad. Ab loan ke kaagaz ki photo lijiye, ya file chuniye.' },
  readingDoc: { hi: 'कागज़ पढ़ रहा हूँ, थोड़ा रुकिए।', roman: 'Kaagaz padh raha hoon, thoda rukiye.' },
  docSlow: { hi: 'थोड़ा ज़्यादा समय लग रहा है। मैं अभी भी कागज़ पढ़ रहा हूँ, कृपया रुकिए।', roman: 'Thoda zyada samay lag raha hai. Main abhi bhi kaagaz padh raha hoon, kripya rukiye.' },
  docSlower: { hi: 'सेवा पर अभी भीड़ है। बस थोड़ी देर और।', roman: 'Seva par abhi bheed hai. Bas thodi der aur.' },
  docTimeout: { hi: 'कागज़ पढ़ने में बहुत देर लग गई, जवाब नहीं आया। फिर से कोशिश करने के लिए नीचे वाला बटन दबाइए।', roman: 'Kaagaz padhne mein bahut der lag gayi, jawaab nahi aaya. Phir se koshish karne ke liye neeche wala button dabaiye.' },
  demoDoc: { hi: 'यह डेमो कागज़ है, असली नहीं। डेमो के कागज़ से मिला रहे हैं।', roman: 'Yeh demo kaagaz hai, asli nahi. Demo ke kaagaz se mila rahe hain.' },
  noGeminiKey: { hi: 'कागज़ पढ़ने की चाबी सेट नहीं है, इसलिए आपका कागज़ नहीं पढ़ा गया। अभी डेमो कागज़ से मिला रहे हैं।', roman: 'Kaagaz padhne ki key set nahi hai, isliye aapka kaagaz nahi padha gaya. Abhi demo kaagaz se mila rahe hain.' },
  docError: { hi: 'कागज़ ठीक से पढ़ा नहीं गया। फिर से कोशिश कीजिए, या साफ़ रोशनी में दोबारा फ़ोटो लीजिए।', roman: 'Kaagaz theek se padha nahi gaya. Phir se koshish kijiye, ya saaf roshni mein dobara photo lijiye.' },
  analyzing: { hi: 'मिलान कर रहे हैं।', roman: 'Milaan kar rahe hain.' },
};

function fieldParts(f) {
  const hi = [];
  const roman = [];
  const add = (h, r) => { hi.push(h); roman.push(r); };
  if (f.amount != null) add(`लोन ${inr(f.amount)} रुपये`, `Loan ₹${inr(f.amount)}`);
  else add('लोन की रकम नहीं बताई', 'Loan ki rakam nahi batayi');
  const nm = Array.isArray(f.notMentioned) ? f.notMentioned : [];
  if (f.rate != null) {
    const r = ratePhrase(f.rate, f.rateUnit);
    add(`ब्याज ${r.hi}`, `Byaaj ${r.roman}`);
  } else add('ब्याज: एजेंट ने नहीं बताया', 'Byaaj: agent ne nahi bataya');
  if (f.emi != null) add(`किस्त ${inr(f.emi)} रुपये`, `Kisht ₹${inr(f.emi)}`);
  else if (nm.includes('emi')) add('किस्त: एजेंट ने नहीं बताई', 'Kisht: agent ne nahi batayi');
  if (f.tenureMonths != null) add(`समय ${pct(f.tenureMonths)} महीने`, `Samay ${pct(f.tenureMonths)} mahine`);
  else if (nm.includes('tenureMonths')) add('समय: एजेंट ने नहीं बताया', 'Samay: agent ne nahi bataya');
  if (f.collateral) {
    const c = COLLATERAL[f.collateral] || COLLATERAL.other;
    add(f.collateral === 'none' ? c.hi : `गिरवी: ${c.hi}`, f.collateral === 'none' ? c.roman : `Girvi: ${c.roman}`);
  }
  if (f.guarantor != null) add(GUARANTOR[f.guarantor].hi, GUARANTOR[f.guarantor].roman);
  return { hi, roman };
}

function readback(f) {
  const p = fieldParts(f);
  return {
    hi: `आपने बताया: ${p.hi.join('। ')}। सही है?`,
    roman: `Aapne bataya: ${p.roman.join('. ')}. Sahi hai?`,
  };
}

module.exports = { inr, pct, ratePhrase, COLLATERAL, GUARANTOR, M, readback };
