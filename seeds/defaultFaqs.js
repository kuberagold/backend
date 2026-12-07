// The FAQs the website started with. Loaded into the database once, the first time the FAQ list
// is read and the collection is empty; after that they are edited under Admin > FAQs.
module.exports = [
  {
    "question": "How does Kubera test the purity of my gold or silver?",
    "answer": "We use non-destructive German XRF (X-Ray Fluorescence) spectrometry. In less than 3 minutes, the machine determines the exact elemental composition and pure metal percentage without scratching, scraping, or melting your jewellery.",
    "questionNe": "कुबेरले मेरो सुन वा चाँदीको शुद्धता कसरी जाँच्छ?",
    "answerNe": "हामी क्षतिरहित जर्मन XRF (एक्स-रे फ्लोरेसेन्स) स्पेक्ट्रोमेट्री प्रयोग गर्छौं। ३ मिनेटभन्दा कम समयमै मेसिनले तपाईंको गहना नकोरी, नखुर्केर वा नगलाई सही तत्त्व संरचना र शुद्ध धातुको प्रतिशत निकाल्छ।",
    "showOnHome": false,
    "isActive": true,
    "displayOrder": 10
  },
  {
    "question": "How is today’s gold rate decided?",
    "answer": "Gold and silver rates in Nepal are set each day by the Federation of Nepal Gold and Silver Dealers’ Association (FENEGOSIDA), following the international price and the rupee–dollar exchange rate. Our Live Rates page shows that day’s rate for fine (Chhapawal) gold, Tejabi gold and silver, per tola and per 10 grams.",
    "questionNe": "आजको सुनको भाउ कसरी तय हुन्छ?",
    "answerNe": "नेपालमा सुन र चाँदीको भाउ नेपाल सुनचाँदी व्यवसायी महासंघ (FENEGOSIDA) ले अन्तर्राष्ट्रिय मूल्य र रुपैयाँ–डलर विनिमय दरका आधारमा हरेक दिन तय गर्छ। हाम्रो लाइभ दर पेजमा छापावाल सुन, तेजाबी सुन र चाँदीको त्यस दिनको भाउ प्रति तोला र प्रति १० ग्राममा देखाइन्छ।",
    "showOnHome": true,
    "isActive": true,
    "displayOrder": 20
  },
  {
    "question": "What is the difference between Tejabi and fine (Chhapawal) gold?",
    "answer": "Fine or Chhapawal gold is 24 karat, 99.9% pure, and is the gold in bars and biscuits. Tejabi gold is 22 karat, about 91.6% pure, and is common in jewellery. Because value follows the pure gold content, one tola of Tejabi gold is worth about 91.6/99.9 of one tola of fine gold.",
    "questionNe": "तेजाबी सुन र छापावाल (शुद्ध) सुनमा के फरक छ?",
    "answerNe": "छापावाल सुन २४ क्यारेट, ९९.९% शुद्ध हुन्छ र बिस्कुट तथा बारमा हुने सुन यही हो। तेजाबी सुन २२ क्यारेट, करिब ९१.६% शुद्ध हुन्छ र गहनामा धेरै प्रयोग हुन्छ। मूल्य शुद्ध सुनको मात्राअनुसार हुने भएकाले एक तोला तेजाबी सुनको मूल्य एक तोला छापावाल सुनको करिब ९१.६/९९.९ भाग हुन्छ।",
    "showOnHome": true,
    "isActive": true,
    "displayOrder": 30
  },
  {
    "question": "Why are payments made via Bank Transfer / Cheque instead of cash?",
    "answer": "In strict compliance with Nepal financial directives and Anti-Money Laundering (AML) standards, Kubera Gold Exchange operates on 100% electronic and auditable disbursements. Payments are credited immediately to your bank account via ConnectIPS or Account Payee Cheque.",
    "questionNe": "भुक्तानी नगदको सट्टा बैंक ट्रान्सफर / चेकबाट किन गरिन्छ?",
    "answerNe": "नेपालका वित्तीय निर्देशन र सम्पत्ति शुद्धीकरण निवारण (AML) मापदण्डको कडा पालना गर्दै कुबेर गोल्ड एक्सचेन्जले शतप्रतिशत इलेक्ट्रोनिक र लेखापरीक्षणयोग्य भुक्तानी मात्र गर्छ। भुक्तानी ConnectIPS वा एकाउन्ट पेयी चेकमार्फत तुरुन्तै तपाईंको बैंक खातामा जम्मा हुन्छ।",
    "showOnHome": false,
    "isActive": true,
    "displayOrder": 40
  },
  {
    "question": "How long does payment take?",
    "answer": "Payment is made at the counter as soon as you accept the final valuation: by ConnectIPS bank transfer, credited immediately, or by account payee cheque. The whole visit usually takes 15 to 20 minutes.",
    "questionNe": "भुक्तानी कति समयमा हुन्छ?",
    "answerNe": "अन्तिम मूल्याङ्कन स्वीकार गर्नेबित्तिकै काउन्टरमै भुक्तानी गरिन्छ: ConnectIPS बैंक ट्रान्सफरबाट तुरुन्तै खातामा जम्मा हुन्छ, वा एकाउन्ट पेयी चेकमार्फत। पूरा प्रक्रिया प्रायः १५ देखि २० मिनेटमा सकिन्छ।",
    "showOnHome": false,
    "isActive": true,
    "displayOrder": 50
  },
  {
    "question": "What documents do I need to sell gold or silver?",
    "answer": "Bring your original Citizenship Certificate, National ID or Passport, and your bank account details for the payment. If you have the purchase bill, bring it too; it is helpful but not required.",
    "questionNe": "सुन वा चाँदी बेच्न कुन कागजात चाहिन्छ?",
    "answerNe": "सक्कल नागरिकता प्रमाणपत्र, राष्ट्रिय परिचयपत्र वा राहदानी, र भुक्तानीका लागि बैंक खाताको विवरण लिएर आउनुहोस्। खरिद बिल छ भने त्यो पनि ल्याउनुहोस्; यसले सहयोग गर्छ, तर अनिवार्य छैन।",
    "showOnHome": false,
    "isActive": true,
    "displayOrder": 60
  },
  {
    "question": "Can I sell gold or silver if I lost the original purchase bill?",
    "answer": "Yes. Ancestral jewellery and family heirlooms without original bills can be sold lawfully at Kubera subject to enhanced KYC identification (original Citizenship Certificate, National ID, or Passport) and signing a formal declaration of lawful ownership.",
    "questionNe": "किनेको सक्कली बिल हराए पनि सुन वा चाँदी बेच्न सकिन्छ?",
    "answerNe": "सकिन्छ। सक्कली बिल नभएका पुर्ख्यौली गहना तथा पारिवारिक सम्पत्ति थप KYC पहिचान (सक्कली नागरिकता, राष्ट्रिय परिचयपत्र वा राहदानी) र कानुनी स्वामित्वको औपचारिक घोषणामा हस्ताक्षर गरेर कुबेरमा कानुनी रूपमा बेच्न सकिन्छ।",
    "showOnHome": false,
    "isActive": true,
    "displayOrder": 70
  },
  {
    "question": "Do you buy broken or damaged jewellery?",
    "answer": "Yes. We buy gold and silver in any form: broken chains, single earrings, bent rings, old or damaged ornaments. Value depends on the weight and purity of the metal, not on the condition of the piece.",
    "questionNe": "के तपाईंहरू टुटेफुटेका वा बिग्रेका गहना किन्नुहुन्छ?",
    "answerNe": "हो। हामी जुनसुकै रूपको सुन र चाँदी किन्छौं: चुँडिएका सिक्री, एउटा मात्र झुम्का, बाङ्गिएका औंठी, पुराना वा बिग्रेका गहना। मूल्य धातुको तौल र शुद्धतामा भर पर्छ, गहनाको अवस्थामा होइन।",
    "showOnHome": true,
    "isActive": true,
    "displayOrder": 80
  },
  {
    "question": "Do you buy gold coins and bars?",
    "answer": "Yes. We buy gold coins, bars and biscuits, including 24K Chhapawal (99.9%) bars, as well as 999 silver coins and bars. They are weighed and tested in the same way as jewellery.",
    "questionNe": "के तपाईंहरू सुनका सिक्का र बिस्कुट किन्नुहुन्छ?",
    "answerNe": "हो। हामी २४ क्यारेट छापावाल (९९.९%) बिस्कुटसहित सुनका सिक्का, बार र बिस्कुट, साथै ९९९ चाँदीका सिक्का र बार पनि किन्छौं। यिनलाई पनि गहनाजस्तै तौलिएर जाँच गरिन्छ।",
    "showOnHome": false,
    "isActive": true,
    "displayOrder": 90
  },
  {
    "question": "Do you pay for stones, beads or wax inside jewellery?",
    "answer": "Stones, beads and wax or lac fillings are not gold or silver, so they are not paid for as metal. We show you the total weight, the accepted metal weight and the purity reading before you decide, so you can see exactly what is counted.",
    "questionNe": "गहनाभित्रका पत्थर, मोती वा मैन/लाहाको पनि पैसा पाइन्छ?",
    "answerNe": "पत्थर, मोती र मैन वा लाहा सुन वा चाँदी होइनन्, त्यसैले तिनलाई धातुको रूपमा मूल्य दिइँदैन। तपाईंले निर्णय गर्नुअघि हामी कुल तौल, स्वीकृत धातुको तौल र शुद्धताको नतिजा देखाउँछौं, ताकि के गनिएको छ भन्ने स्पष्ट देख्न सक्नुहुन्छ।",
    "showOnHome": false,
    "isActive": true,
    "displayOrder": 100
  },
  {
    "question": "Is the valuation and purity test really free?",
    "answer": "Yes, 100% complimentary. Our preliminary purity reading and itemized valuation quote carry zero obligation. If you choose not to sell, your articles are returned immediately in identical condition.",
    "questionNe": "के मूल्याङ्कन र शुद्धता परीक्षण साँच्चै निःशुल्क हो?",
    "answerNe": "हो, शतप्रतिशत निःशुल्क। हाम्रो प्रारम्भिक शुद्धता रिडिङ र विस्तृत मूल्याङ्कनमा कुनै बाध्यता छैन। नबेच्ने निर्णय गर्नुभयो भने तपाईंका सामान उही अवस्थामा तुरुन्तै फिर्ता गरिन्छ।",
    "showOnHome": true,
    "isActive": true,
    "displayOrder": 110
  },
  {
    "question": "How long does the entire counter process take?",
    "answer": "A typical customer visit takes approximately 15 to 20 minutes from registration, precision weighing, German XRF testing, to bank transfer settlement.",
    "questionNe": "काउन्टरको पूरा प्रक्रियामा कति समय लाग्छ?",
    "answerNe": "दर्ता, सटीक तौल, जर्मन XRF परीक्षणदेखि बैंक ट्रान्सफर भुक्तानीसम्म सामान्यतया करिब १५ देखि २० मिनेट लाग्छ।",
    "showOnHome": false,
    "isActive": true,
    "displayOrder": 120
  },
  {
    "question": "Will my ornaments be cut or melted during testing?",
    "answer": "Never without your prior written authorization. Our primary testing is surface German XRF, which is completely non-destructive. If internal testing or melting is ever required (e.g. for hollow pieces with potential wax cores), Kubera will explain why and will only proceed with your separate written consent.",
    "questionNe": "परीक्षणका क्रममा मेरा गहना काटिन्छन् वा गलाइन्छन्?",
    "answerNe": "तपाईंको पूर्व लिखित अनुमतिबिना कहिल्यै होइन। हाम्रो मुख्य परीक्षण सतही जर्मन XRF हो, जुन पूर्ण रूपमा क्षतिरहित छ। भित्री परीक्षण वा गलाउनु परेमा (जस्तै भित्र मैन हुन सक्ने खोक्रा गहना), कुबेरले कारण बताउँछ र तपाईंको छुट्टै लिखित सहमतिपछि मात्र अगाडि बढ्छ।",
    "showOnHome": false,
    "isActive": true,
    "displayOrder": 130
  },
  {
    "question": "What types of silver items does Kubera buy?",
    "answer": "We buy pure 999 silver coins and bars, 925 sterling jewellery, silver Pooja utensils (Thali, Kalash, bowls, spoons), and antique or broken silver articles.",
    "questionNe": "कुबेरले कस्ता चाँदीका सामान किन्छ?",
    "answerNe": "हामी ९९९ शुद्ध चाँदीका सिक्का र बिस्कुट, ९२५ स्टर्लिङ गहना, चाँदीका पूजाका भाँडा (थाली, कलश, कचौरा, चम्चा) र पुराना वा भाँचिएका चाँदीका सामान किन्छौं।",
    "showOnHome": false,
    "isActive": true,
    "displayOrder": 140
  },
  {
    "question": "Which areas do you serve?",
    "answer": "Our counter is in Pulchowk, Lalitpur, and customers come to us from across the Kathmandu Valley, including Kathmandu, Lalitpur and Bhaktapur. Check the Branches page for directions and opening hours.",
    "questionNe": "तपाईंहरूले कुन-कुन क्षेत्रमा सेवा दिनुहुन्छ?",
    "answerNe": "हाम्रो काउन्टर पुल्चोक, ललितपुरमा छ, र काठमाडौं, ललितपुर र भक्तपुरसहित काठमाडौं उपत्यकाभरिबाट ग्राहकहरू आउनुहुन्छ। बाटो र खुल्ने समयका लागि शाखा पेज हेर्नुहोस्।",
    "showOnHome": false,
    "isActive": true,
    "displayOrder": 150
  },
  {
    "question": "Do I need an appointment before visiting a branch?",
    "answer": "Walk-ins are always warmly welcome. However, booking an appointment online guarantees priority service with zero counter wait time.",
    "questionNe": "शाखामा आउनुअघि भेटघाट बुक गर्नुपर्छ?",
    "answerNe": "सिधै आउनुहुने ग्राहकलाई सधैं हार्दिक स्वागत छ। तर अनलाइन भेटघाट बुक गर्दा काउन्टरमा नपर्खी प्राथमिकतासहित सेवा पाइन्छ।",
    "showOnHome": false,
    "isActive": true,
    "displayOrder": 160
  }
];
