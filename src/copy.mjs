import { policy } from './policy.mjs'

const messages = {
  friendly: [
    'Hi! This is Dellivery about your {brand} order.',
    'नमस्ते! हम Dellivery से आपके {brand} ऑर्डर के बारे में बात कर रहे हैं।',
    'Hi! Dellivery se aapke {brand} order ke baare mein message hai.',
    'வணக்கம்! உங்கள் {brand} ஆர்டர் குறித்து Dellivery-யிலிருந்து தொடர்பு கொள்கிறோம்.',
  ],
  formal: [
    'Hello, this is Dellivery regarding your {brand} shipment.',
    'नमस्कार, यह आपके {brand} पार्सल के लिए Dellivery का संदेश है।',
    'Namaste, yeh Dellivery ka message aapke {brand} parcel ke liye hai.',
    'வணக்கம், உங்கள் {brand} பார்சல் குறித்த Dellivery செய்தி இது.',
  ],
  CUSTOMER_NOT_REACHABLE: [
    'We couldn’t reach you during delivery.',
    'डिलीवरी के समय आपसे बात नहीं हो पाई।',
    'Delivery ke waqt aapse baat nahi ho paayi.',
    'டெலிவரி நேரத்தில் உங்களைத் தொடர்பு கொள்ள முடியவில்லை.',
  ],
  ADDRESS_ISSUE: [
    'Our courier couldn’t locate your address.',
    'हमारे साथी को आपका पता नहीं मिला।',
    'Courier ko aapka address nahi mila.',
    'உங்கள் முகவரியைக் கண்டுபிடிக்க முடியவில்லை.',
  ],
  FUTURE_DELIVERY_REQUESTED: [
    'You asked for delivery another time.',
    'आपने बाद में डिलीवरी माँगी थी।',
    'Aapne baad mein delivery maangi thi.',
    'பிறகு டெலிவரி செய்யக் கேட்டிருந்தீர்கள்.',
  ],
  CUSTOMER_REFUSED: [
    'Our courier marked the parcel as refused. Do you still want delivery, or should we return it?',
    'पार्सल लेने से मना दर्ज हुआ है। डिलीवरी चाहिए या वापस भेजें?',
    'Parcel refuse hua tha. Delivery chahiye ya wapas bhejein?',
    'பார்சலை ஏற்கவில்லை எனப் பதிவாகியுள்ளது. மீண்டும் அனுப்பவா அல்லது திருப்பி அனுப்பவா?',
  ],
  COD_NOT_READY: [
    'The cash payment of ₹{amount} wasn’t ready. Would you prefer a prepaid link or a new delivery slot?',
    '₹{amount} का नकद भुगतान नहीं हो पाया। ऑनलाइन भुगतान का लिंक चाहिए या नई डिलीवरी का समय?',
    '₹{amount} ka cash payment nahi hua. Online payment link chahiye ya naya slot?',
    '₹{amount} ரொக்கமாகச் செலுத்த முடியவில்லை. ஆன்லைன் கட்டண இணைப்பு வேண்டுமா அல்லது வேறு டெலிவரி நேரமா?',
  ],
  slot: [
    'Which day and time work for you? Choose morning, afternoon or evening.',
    'किस दिन और किस समय आएँ? सुबह, दोपहर या शाम चुनें।',
    'Kis din aur kab aayein? Subah, dopahar ya shaam?',
    'எந்த நாளில் வரலாம்? காலை, மதியம் அல்லது மாலை எனத் தேர்வு செய்யவும்.',
  ],
  date: ['Which day works for you?', 'किस दिन आएँ?', 'Kaun se din aayein?', 'எந்த நாளில் வரலாம்?'],
  time: [
    'Morning, afternoon or evening?',
    'सुबह, दोपहर या शाम?',
    'Subah, dopahar ya shaam?',
    'காலை, மதியம் அல்லது மாலை?',
  ],
  invalid: [
    'We deliver today through the next 3 days, except Sundays. Please choose another date.',
    'आज से अगले 3 दिनों तक रविवार छोड़कर कोई दिन चुनें।',
    'Aaj se agle 3 din tak, Sunday chhod kar koi din chunein.',
    'இன்று முதல் அடுத்த 3 நாட்களுக்குள் ஞாயிறு தவிர வேறு நாள் தேர்வு செய்யவும்.',
  ],
  morning: ['morning', 'सुबह', 'subah', 'காலை'],
  afternoon: ['afternoon', 'दोपहर', 'dopahar', 'மதியம்'],
  evening: ['evening', 'शाम', 'shaam', 'மாலை'],
  address: [
    'Please share the house or flat number, street, landmark and 6-digit PIN.',
    'मकान नंबर, गली, पास की पहचान और 6 अंकों का पिनकोड भेजें।',
    'House number, gali, landmark aur 6 digit ka pincode bhejiye.',
    'வீட்டு எண், தெரு, அருகிலுள்ள அடையாளம் மற்றும் 6 இலக்க அஞ்சல் குறியீட்டை அனுப்பவும்.',
  ],
  line: [
    'Please share the house number and street.',
    'मकान नंबर और गली बताइए।',
    'House number aur gali batayein.',
    'வீட்டு எண் மற்றும் தெரு பெயர் சொல்லவும்.',
  ],
  landmark: [
    'What is a nearby landmark?',
    'पास की कोई पहचान बताइए।',
    'Paas ka landmark batayein.',
    'அருகிலுள்ள அடையாளம் என்ன?',
  ],
  pin: [
    'Please send the 6-digit delivery PIN code.',
    '6 अंकों का पिनकोड भेजें।',
    '6 digit ka pincode bhejiye.',
    '6 இலக்க அஞ்சல் குறியீட்டை அனுப்பவும்.',
  ],
  badpin: [
    'That PIN is invalid or unserviceable. Please send another 6-digit PIN.',
    'यह पिनकोड गलत है या यहाँ सेवा नहीं है। दूसरा 6 अंकों का पिनकोड भेजें।',
    'Yeh PIN galat hai ya service nahi hai. Doosra 6 digit PIN bhejiye.',
    'இந்த அஞ்சல் குறியீடு தவறு அல்லது சேவை இல்லை. வேறு 6 இலக்கக் குறியீட்டை அனுப்பவும்.',
  ],
  reattempt: [
    'Please confirm delivery on {when} {slot}. Is that correct?',
    '{when} को {slot} डिलीवरी की पुष्टि करें। क्या यह सही है?',
    '{when} ko {slot} delivery confirm karein?',
    '{when} {slot} டெலிவரி செய்யலாமா? உறுதிப்படுத்தவும்.',
  ],
  address_update: [
    'Use this delivery address? {addr}. Please confirm.',
    'क्या इस पते पर भेजें? {addr}। पुष्टि करें।',
    'Is address par bhejein? {addr}. Confirm karein.',
    'இந்த முகவரிக்கு அனுப்பலாமா? {addr}. உறுதிப்படுத்தவும்.',
  ],
  prepaid: [
    'Switch ₹{amount} from cash to prepaid? Dellivery will send the payment link. Please confirm.',
    '₹{amount} का भुगतान ऑनलाइन करना है? पुष्टि पर Dellivery लिंक भेजेगा।',
    '₹{amount} cash se prepaid karein? Confirm karne par Dellivery link bhejega.',
    '₹{amount} ஆன்லைனில் செலுத்த வேண்டுமா? உறுதிப்படுத்தினால் Dellivery இணைப்பை அனுப்பும்.',
  ],
  rto: [
    'Should I return this parcel to the sender? Please confirm.',
    'क्या पार्सल वापस भेज दें? कृपया पुष्टि करें।',
    'Parcel wapas bhej dein? Please confirm karein.',
    'பார்சலை அனுப்பியவருக்குத் திருப்பி அனுப்பலாமா? உறுதிப்படுத்தவும்.',
  ],
  done_reattempt: [
    'Booked for {when} {slot}. Thank you!',
    '{when} को {slot} डिलीवरी तय है। धन्यवाद!',
    '{when} ko {slot} delivery book ho gayi. Dhanyavaad!',
    '{when} {slot} டெலிவரி பதிவு செய்யப்பட்டது. நன்றி!',
  ],
  done_address_update: [
    'Your delivery address has been updated. Thank you!',
    'पता अपडेट हो गया है। धन्यवाद!',
    'Address update ho gaya. Dhanyavaad!',
    'முகவரி புதுப்பிக்கப்பட்டது. நன்றி!',
  ],
  done_prepaid: [
    'Dellivery has sent the payment link. Payment is pending. Use only the official link and never share an OTP or UPI PIN here.',
    'Dellivery ने भुगतान का लिंक भेजा है। भुगतान अभी बाकी है। सिर्फ़ आधिकारिक लिंक का उपयोग करें। यहाँ ओटीपी या यूपीआई पिन न भेजें।',
    'Dellivery ne payment link bheja hai. Payment abhi baaki hai. Sirf official link use karein. Yahan OTP ya UPI PIN na bhejein.',
    'Dellivery பணம் செலுத்தும் இணைப்பை அனுப்பியுள்ளது. கட்டணம் இன்னும் நிலுவையில் உள்ளது. அதிகாரப்பூர்வ இணைப்பை மட்டும் பயன்படுத்தவும். ஓடிபி அல்லது யுபிஐ பின் எண்ணை இங்கு பகிர வேண்டாம்.',
  ],
  done_rto: [
    'Return to sender confirmed. Thank you for letting us know.',
    'वापसी दर्ज हो गई है। धन्यवाद।',
    'Return confirm ho gaya. Batane ke liye dhanyavaad.',
    'திருப்பி அனுப்புவது உறுதி செய்யப்பட்டது. நன்றி.',
  ],
  done_opt_out: [
    'You’ve opted out. We won’t message you again.',
    'अब आपको कोई संदेश नहीं भेजेंगे।',
    'Ab hum aapko message nahi bhejenge.',
    'இனி உங்களுக்குச் செய்திகள் அனுப்ப மாட்டோம்.',
  ],
  close_politely: [
    'Sorry for the inconvenience. I’ll close this chat. Our support desk can help if needed.',
    'असुविधा के लिए खेद है। चैट बंद कर रहे हैं। ज़रूरत पर सहायता टीम से संपर्क करें।',
    'Takleef ke liye maaf karein. Chat band kar rahe hain. Zaroorat par support se baat karein.',
    'சிரமத்திற்கு மன்னிக்கவும். உரையாடலை முடிக்கிறேன். தேவையெனில் உதவிக் குழுவை அணுகவும்.',
  ],
  redirect: [
    'I can help with this delivery. Would you like another attempt or a return?',
    'मैं इस डिलीवरी में मदद कर सकता हूँ। फिर भेजें या वापस करें?',
    'Main delivery mein madad kar sakta hoon. Dobara bhejein ya return karein?',
    'இந்த டெலிவரிக்கு உதவ முடியும். மீண்டும் அனுப்பவா அல்லது திருப்பி அனுப்பவா?',
  ],
  no_promise: [
    'I can’t offer refunds, discounts or free delivery. Would you like another attempt or a return?',
    'मैं रिफंड, छूट या मुफ्त डिलीवरी नहीं दे सकता। फिर भेजें या वापस करें?',
    'Refund, discount ya free delivery nahi de sakte. Dobara bhejein ya return karein?',
    'பணம் திரும்புதல், தள்ளுபடி அல்லது இலவச டெலிவரி வழங்க முடியாது. மீண்டும் அனுப்பவா அல்லது திருப்பி அனுப்பவா?',
  ],
  reminder: [
    'Just a reminder about your {brand} parcel. Can we help with delivery?',
    'आपके {brand} पार्सल की याद दिला रहे हैं। डिलीवरी में मदद चाहिए?',
    'Aapke {brand} parcel ka reminder. Delivery mein madad chahiye?',
    'உங்கள் {brand} பார்சல் குறித்த நினைவூட்டல். டெலிவரிக்கு உதவி வேண்டுமா?',
  ],
  paused: [
    'I’ve put that on hold. No change was made. Tell me what works when you’re ready.',
    'अभी कोई बदलाव नहीं किया है। जब आप तैयार हों, तो अपना अनुरोध बताइए।',
    'Abhi koi change nahi hua hai. Jab aap ready hon, bata dijiye.',
    'இப்போது எந்த மாற்றமும் செய்யவில்லை. நீங்கள் தயாரானதும் தெரிவிக்கவும்.',
  ],
  ops: [
    'I’ve passed this to our delivery team for review.',
    'हमारी टीम को जाँच के लिए भेज दिया है।',
    'Team ko check karne ke liye bhej diya hai.',
    'சரிபார்க்க எங்கள் குழுவிற்கு அனுப்பியுள்ளேன்.',
  ],
  private_code: [
    'Please never share an OTP, password or payment PIN. I removed that message. For an address, share only the six-digit postal code.',
    'कभी भी ओटीपी, पासवर्ड या भुगतान पिन न भेजें। संदेश हटा दिया गया है। पते के लिए सिर्फ़ 6 अंकों का डाक पिनकोड भेजें।',
    'OTP, password ya payment PIN kabhi na bhejein. Message hata diya hai. Address ke liye sirf 6 digit ka postal PIN bhejein.',
    'ஓடிபி, கடவுச்சொல் அல்லது பணம் செலுத்தும் பின் எண்ணைப் பகிர வேண்டாம். அந்தச் செய்தி நீக்கப்பட்டது. முகவரிக்கு ஆறு இலக்க அஞ்சல் குறியீடு மட்டும் அனுப்பவும்.',
  ],
  incident: [
    'I’m sorry for the trouble. The original update is still on record. I’ve flagged it for our team to check with dispatch. I haven’t made another change.',
    'असुविधा के लिए खेद है। पुराना बदलाव अभी दर्ज है। हमारी टीम डिलीवरी केंद्र से जाँच करेगी। मैंने कोई नया बदलाव नहीं किया है।',
    'Takleef ke liye maaf karein. Purana update abhi record mein hai. Team delivery centre se check karegi. Maine koi naya change nahi kiya hai.',
    'சிரமத்திற்கு மன்னிக்கவும். பழைய மாற்றம் இன்னும் பதிவில் உள்ளது. எங்கள் குழு டெலிவரி மையத்துடன் சரிபார்க்கும். புதிய மாற்றம் எதுவும் செய்யவில்லை.',
  ],
  dispute: [
    'Thanks for letting us know. I’ve paused this delivery chat for the team to check. No shipment change was made.',
    'धन्यवाद। टीम जाँच करेगी। अभी डिलीवरी में कोई बदलाव नहीं हुआ है।',
    'Batane ke liye shukriya. Team check karegi. Delivery mein koi change nahi hua hai.',
    'தகவலுக்கு நன்றி. எங்கள் குழு சரிபார்க்கும். டெலிவரியில் எந்த மாற்றமும் செய்யவில்லை.',
  ],
  uncertain: [
    'I couldn’t verify the update yet. Our team will check it.',
    'अभी बदलाव की पुष्टि नहीं हुई है। हमारी टीम जाँच करेगी।',
    'Abhi update verify nahi hua. Team check karegi.',
    'மாற்றத்தை இன்னும் உறுதிப்படுத்த முடியவில்லை. எங்கள் குழு சரிபார்க்கும்.',
  ],
}
export function say(c, key, fields = {}) {
  const i = ['en', 'hi', 'hinglish', 'ta'].indexOf(c.lang)
  const params = { brand: c.brand, amount: c.amount, ...fields }
  return messages[key][Math.max(0, i)].replace(/\{(\w+)\}/g, (_, k) => params[k] ?? '')
}
export function intro(c) {
  const p = policy(c.brand)
  let k = c.reason
  if (k === 'COD_NOT_READY' && !p.actions.includes('prepaid')) k = 'slot'
  return [
    p.tone,
    k,
    ...(k === 'ADDRESS_ISSUE'
      ? ['address']
      : ['FUTURE_DELIVERY_REQUESTED', 'CUSTOMER_NOT_REACHABLE'].includes(k)
        ? ['slot']
        : []),
  ]
    .map((x) => say(c, x))
    .join(' ')
}
