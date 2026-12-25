import { ExamplePage, Product } from '@/types';

const SPREAD = { width: 2000, height: 1000 };
const WORKSHEET = { width: 1414, height: 2000 };

function topicExamplePages(topic: string): ExamplePage[] {
  return [
    { src: `/example-pages/${topic}-1.png`, source: 'book', ...SPREAD },
    { src: `/example-pages/${topic}-2.png`, source: 'book', ...SPREAD },
    { src: `/example-pages/${topic}-3.png`, source: 'workbook', ...WORKSHEET },
    { src: `/example-pages/${topic}-4.png`, source: 'workbook', ...WORKSHEET },
  ];
}

const examplePagesByTopic = {
  ai: topicExamplePages('ai'),
  encryption: topicExamplePages('encryption'),
  algorithms: topicExamplePages('algorithms'),
};

export const products: Product[] = [
  // Books
  {
    id: 'ai-book',
    slug: 'ai',
    name: 'בינה מלאכותית לילדים',
    description: 'הילדים של היום סקרנים, והטכנולוגיה היא חלק בלתי נפרד מהעולם שלהם. איך הטלפון מזהה את הפנים שלנו? איך יוטיוב יודע בדיוק איזה סרטון נרצה לראות עכשיו? ואיך כותבים למחשב "פרומפט" שיוצר ציור של גיבורי-על בתוך רגע?\n\nהבינה המלאכותית (AI) היא כבר לא מדע בדיוני, אלא המציאות היומיומית של כולנו. הספר מזמין את הקוראים הצעירים למסע מרתק מאחורי הקלעים של הטכנולוגיה, בשפה פשוטה, בגובה העיניים ועם המון דוגמאות מהחיים. זו הזדמנות נהדרת להפוך את המפגש עם הטכנולוגיה לחוויה של גילוי, ולתת לילדים מפתח להבין איך הקסם הזה עובד באמת.',
    price: 75,
    image: '/AI.png',
    color: 'blue',
    type: 'book',
    features: [
      'נגלה איך מחשבים מציירים, כותבים סיפורים ויוצרים מוזיקה – ואיך גם אנחנו יכולים ליצור בעזרתם דברים חדשים.',
      'נבין איך אפליקציות לומדות את הטעם שלנו, ויודעות להציע לנו את השיר או הסרטון הבא.',
      'נראה איך מחשב לומד להבדיל בין חתול לכלב, ומה קורה כשהוא מתבלבל.',
      'נכיר את "מבחן טיורינג" ואת משחק החיקוי, ונבדוק: האם תצליחו לזהות אם אתם מתכתבים עם רובוט או עם חבר?',
    ],
    audience: 'לכל ילד וילדה (גילאי 6-13) סקרנים שרוצים להכיר את שפת העתיד, ולהורים שרוצים לפתוח בפניהם דלת לעולם חדש ומרתק.',
    examplePages: examplePagesByTopic.ai,
  },
  {
    id: 'encryption-book',
    slug: 'encryption',
    name: 'סודות ההצפנה לילדים',
    description: 'אנחנו משתמשים בהצפנה כל יום, אבל האם אנחנו יודעים איך היא עובדת? איך אפשר לקנות משחקים באינטרנט בלי שמישהו יגנוב לנו את הכסף? איך אנחנו שולחים הודעה פרטית לחבר ובטוחים שאף אחד אחר לא קורא אותה? ואיך אפשר להוכיח שאנחנו יודעים סיסמה סודית – בלי לגלות אותה לאף אחד?\n\nהספר לוקח את הקוראים הצעירים למסע מרתק אל מאחורי הקלעים של אבטחת המידע – מימי המרגלים העתיקים ועד לטכנולוגיה המתקדמת של ימינו. הספר הופך את המתמטיקה והלוגיקה למשחק בלשי מרתק, ומעניק לילדים הבנה עמוקה על איך העולם הדיגיטלי (והאמיתי) שומר על הסודות שלנו.\n\nזה לא רק ספר קריאה – בפנים מחכים לכם עזרים מיוחדים והפתעות שהופכים את הלימוד למשחק בילוש אמיתי.',
    price: 75,
    image: '/encryption.png',
    color: 'pink',
    type: 'book',
    features: [
      'נגלה איך יוליוס קיסר ולוחמים ספרטנים העבירו מסרים סודיים בשדה הקרב.',
      'נבין איך "מפתח ציבורי" ו"מפתח פרטי" שומרים עלינו כשאנחנו גולשים ברשת.',
      'נכיר צפנים שנחשבו במשך מאות שנים לבטוחים – ונגלה איך בכל זאת אפשר לשבור אותם.',
    ],
    audience: 'לכל ילד וילדה (גילאי 8-13) סקרנים שרוצים לגלות מה קורה מאחורי הקלעים של העולם הדיגיטלי, ולהורים שרוצים לפתוח בפניהם דלת לעולם חדש ומרתק.',
    examplePages: examplePagesByTopic.encryption,
  },
  {
    id: 'algorithms-book',
    slug: 'algorithms',
    name: 'אלגוריתמים לילדים',
    description: 'חשבתם פעם איך מנוע החיפוש מכיר כל כך הרבה אתרים? איך ה-Waze יודע בדיוק איזו דרך היא המהירה ביותר? ואיך רובוט שואב-אבק יודע לאן לנסוע בבית בלי להיתקע בקירות? התשובה היא מילה אחת קטנה-גדולה: אלגוריתם.\n\nהספר לוקח את הילדים למסע מרתק אל מאחורי הקלעים של החשיבה המחשבית. נגלה שהאלגוריתמים הם "מתכונים" חכמים לפתרון בעיות – שנמצאים בשימוש עוד מימי המצרים הקדמונים ועד למשחקי המחשב של היום. הספר מעניק לילדים כלים לחשוב בצורה לוגית, לתכנן צעדים קדימה ולפתור בעיות כמו מתכנתים אמיתיים.',
    price: 75,
    image: '/algorythm.png',
    color: 'green',
    type: 'book',
    features: [
      'נבין איך "חיפוש בינארי" עוזר לנו למצוא מילה במילון (או אריה במדבר!) במהירות שיא.',
      'נלמד איך המחשב מסדר דברים מהקטן לגדול בעזרת "מיון בועות".',
      'נגלה סדרת מספרים מפורסמת שמסבירה איך ארנבים מתרבים.',
      'נבין איך גרפים עוזרים למצוא את המסלול המהיר ביותר בין שתי נקודות (בדיוק כמו בתוכנת ניווט).',
      'נכיר את "הנפה של ארטוסתנס" – שיטה עתיקה ומבריקה למציאת מספרים ראשוניים.',
    ],
    audience: 'לכל ילד וילדה (גילאי 8-13) סקרנים שרוצים להבין את השפה שבה המחשבים מדברים, ולהורים שרוצים לפתוח בפניהם דלת לעולם חדש ומרתק.',
    examplePages: examplePagesByTopic.algorithms,
  },
  // Workbooks
  {
    id: 'ai-workbook',
    slug: 'ai-workbook',
    name: 'חוברת פעילויות - בינה מלאכותית',
    description: 'קראתם את הספר? עכשיו הגיע הזמן לתרגל ולשחק! איך מנצחים את ההורים ב"משחק החיקוי"? איזו דמות מצוירת אתם (ומה הקשר לבינה מלאכותית)? ואיך כותבים למחשב בקשה שתגרום לו לצייר חד-קרן בחלל?\n\nחוברת הפעילויות לוקחת את המושגים הגדולים של הבינה המלאכותית והופכת אותם למשחקים, חידות ואתגרים כיפיים. זה המקום שבו הילדים עוברים מכיסא הצופה לכיסא הממציא: הם מתנסים, יוצרים, מציירים ומפעילים את הראש. החוברת מתאימה לעבודה עצמית, וגם לפעילות משותפת ומהנה עם חברים ומשפחה.',
    price: 30,
    image: '/AI-workbook.png',
    color: 'blue',
    type: 'workbook',
    features: [
      'נלמד איך לכתוב "פרומפט" מנצח שיעזור לנו לתכנן ארוחה, לכתוב סיפור או ליצור תמונה מיוחדת.',
      'נגלה איזו דמות מצוירת אנחנו – ונבין תוך כדי איך מחשב מקבל החלטות באמצעות "עץ החלטה".',
      'נשחק את "משחק החיקוי" עם המשפחה – האם תצליחו לבלבל את ההורים ולגרום להם לחשוב שאתם מישהו אחר?',
      'נצייר באמצעות פיקסלים – נבין איך המחשב "רואה" תמונות דרך מספרים וריבועים קטנים.',
    ],
    audience: 'לכל ילד וילדה (גילאי 6-13) שאוהבים חידות, יצירה ואתגרים, ורוצים לקחת את הידע שלהם צעד אחד קדימה דרך הידיים והראש.',
    examplePages: examplePagesByTopic.ai,
  },
  {
    id: 'encryption-workbook',
    slug: 'encryption-workbook',
    name: 'חוברת פעילויות - סודות ההצפנה',
    description: 'קראתם את הספר? עכשיו הגיע הזמן להיות מרגלים! איך מכינים בבית דיו סתרים שרק אתם תוכלו לראות? איך בונים מכשיר הצפנה עתיק מגלילי נייר טואלט? והאם תצליחו לפצח הודעה סודית גם אם אין לכם את המפתח שלה?\n\nחוברת הפעילויות לוקחת את המושגים המרתקים מעולם ההצפנה והופכת אותם למשחקים, יצירה ואתגרים מחשבתיים. זה המקום שבו הילדים עוברים מכיסא הלומד לכיסא המפענח: הם גוזרים, מרכיבים, כותבים בדיו נעלמת ומפעילים את הראש. החוברת מתאימה לעבודה עצמית, וגם לפעילות משותפת ומהנה עם חברים ומשפחה.',
    price: 30,
    image: '/encryption-workbook.png',
    color: 'pink',
    type: 'workbook',
    features: [
      'נבנה "סקייטל" ספרטני – מכשיר הצפנה אמיתי מרצועות נייר וגלילים, ונשלח מסרים סודיים לחברים.',
      'נרקח דיו סתרים – ניסוי מדעי קטן במטבח שיאפשר לכם לכתוב הודעות שנעלמות ומופיעות מחדש.',
      'נתקשר עם פנסים – נלמד את קוד מורס וננסה להעביר מסרים בחושך באמצעות הבהובים.',
      'נפצח צפנים כמו מקצוענים – נשתמש בטבלאות תדירות אותיות כדי לגלות מה כתוב בהודעה, גם כשהצופן לא ידוע לנו.',
      'נלמד את "שפת הבי"ת" – ונבין איך שיר האירוויזיון המפורסם קשור להצפנה.',
    ],
    audience: 'לכל ילד וילדה (גילאי 8-13) שאוהבים חידות, יצירה ואתגרים, ורוצים לקחת את הידע שלהם צעד אחד קדימה דרך הידיים והראש.',
    examplePages: examplePagesByTopic.encryption,
  },
  {
    id: 'algorithms-workbook',
    slug: 'algorithms-workbook',
    name: 'חוברת פעילויות - אלגוריתמים',
    description: 'קראתם את הספר? עכשיו הגיע הזמן לפתור בעיות! איך עוזרים לשף מבולבל לסדר את המתכון לעוגה? איך מנצחים במשחק "מגדלי האנוי" בעזרת טריק סודי? ואיך מוצאים את הדרך החוצה ממבוך ענק?\n\nחוברת הפעילויות לוקחת את המושגים המופשטים של האלגוריתמים והופכת אותם למשחקים, יצירה ואתגרים שאפשר לגעת בהם. זה המקום שבו הילדים עוברים מתיאוריה לפרקטיקה: הם גוזרים, צובעים, פותרים חידות ומפתחים חשיבה לוגית חדה. החוברת מתאימה לעבודה עצמית, וגם לפעילות משותפת ומהנה עם חברים ומשפחה.',
    price: 30,
    image: '/algorythm-workbook.png',
    color: 'green',
    type: 'workbook',
    features: [
      'נפתור את חידת "מגדלי האנוי" – נגזור דסקיות ונלמד איך להעביר מגדל שלם מצד לצד לפי חוקים נוקשים.',
      'נגלה איך צורה חוזרת על עצמה שוב ושוב (רקורסיה) ויוצרת ציור מרהיב של משולש שרפינסקי.',
      'נשחק את "משחק הניחושים" – ונלמד אסטרטגיה שתעזור לנו לנחש כל מספר בין 1 ל-100 ב-7 ניחושים בלבד!',
      'נעזור לרובוט במבוך – נשתמש באלגוריתם "חיפוש לעומק" כדי לצבוע את הדרך ולמצוא את היציאה.',
      'נמיין ונצבע – נבצע "מיון טופולוגי" כדי לגלות באילו צבעים צריך לצבוע ציור מורכב.',
    ],
    audience: 'לכל ילד וילדה (גילאי 8-13) שאוהבים חידות, יצירה ואתגרים, ורוצים לקחת את הידע שלהם צעד אחד קדימה דרך הידיים והראש.',
    examplePages: examplePagesByTopic.algorithms,
  },
  // New series: חידה! לכל המשפחה
  {
    id: 'riddles-book-1',
    slug: 'riddles',
    name: 'חידה! לכל המשפחה',
    description: 'מוכנים לגלות עד כמה המוח שלכם גמיש, חד ומלא דמיון?\n\nחידה! הוא לא עוד ספר חידות – הוא מגרש משחקים ממכר לכל המשפחה, שמחבר בין הומור שנון, איורים שובי לב וחשיבה מבריקה מחוץ לקופסה. כאן, השפה העברית, עולם הריגול ועקרונות הלוגיקה הופכים להרפתקה שפשוט אי אפשר להניח מהיד.',
    // List price ₪120, settled on 25.12.2026; the sitewide sale takes it to ₪102.
    price: 120,
    image: '/riddles/cover.jpg',
    color: 'blue',
    type: 'book',
    series: 'riddles',
    landingPath: '/riddles',
    features: [
      'משחקי מילים: הגדרות תרתי משמע שנונות, מילים שמסתתרות זו בתוך זו, צמדים מפתיעים ומפעל מילים עשיר.',
      'הצפנה: פתקי ריגול חשאיים, צפנים סודיים ורמזים שמתחבאים ממש מול העיניים.',
      'מספרים ותבניות: סדרות מספרים מפתיעות, משחקי חשבון וחידות היגיון מאתגרות במיוחד.',
    ],
    audience: 'מתאים לכל מי שאוהב לחשוב. לגילאי 7 ומעלה, וגם למבוגרים.',
  },
  {
    id: 'riddles-book-2',
    slug: 'riddles-2',
    name: 'חידה! 2',
    // The first book's text with this one's chapters, as the client asked.
    description: 'מוכנים לגלות עד כמה המוח שלכם גמיש, חד ומלא דמיון?\n\nחידה! הוא לא עוד ספר חידות – הוא מגרש משחקים ממכר לכל המשפחה, שמחבר בין הומור שנון, איורים שובי לב וחשיבה מבריקה מחוץ לקופסה. כאן, השפה העברית, עקרונות הלוגיקה והראייה המרחבית הופכים להרפתקה שפשוט אי אפשר להניח מהיד.',
    // The pre-sale price of ₪86 is the sitewide sale's 15% off this.
    price: 102,
    image: '/riddles/cover-2.jpg',
    color: 'green',
    type: 'book',
    series: 'riddles',
    preorder: { shipsBy: 'פברואר 2027' },
    landingPath: '/riddles#riddles-2',
    features: [
      'שעשועי לשון: מילים שמתחבאות בתוך מילים ומעגלי צירופים.',
      'חידות היגיון: ריבועי קסם, מגדלי חיות, מאזניים ותעלומות.',
      'ראייה מרחבית: מבט-על וציורים בקו אחד רציף.',
    ],
    audience: 'מתאים לכל מי שאוהב לחשוב. לגילאי 7 ומעלה, וגם למבוגרים.',
  },
];

// The original trilogy only: these feed the bundles, companion pairs and the
// homepage book grid. Series products (see Product.series) stay out.
export const books = products.filter(p => p.type === 'book' && !p.series);
export const workbooks = products.filter(p => p.type === 'workbook' && !p.series);
export const riddlesBook = products.find(p => p.id === 'riddles-book-1')!;
export const riddlesBook2 = products.find(p => p.id === 'riddles-book-2')!;

// Where a product's page lives: its dedicated landing page when it has one.
export function productHref(product: Pick<Product, 'slug' | 'landingPath'>): string {
  return product.landingPath ?? `/products/${product.slug}`;
}

// Bundle definitions
export const bundles = [
  {
    id: 'bundle-books',
    slug: 'bundle',
    name: 'מארז הספרים',
    subtitle: 'שלושת הספרים',
    description: 'כל שלושת הספרים במחיר מיוחד! בינה מלאכותית, סודות ההצפנה ואלגוריתמים - הבסיס המושלם להבנת עולם הטכנולוגיה.',
    price: 210,
    originalPrice: 225,
    savings: 15,
    bookIds: ['ai-book', 'encryption-book', 'algorithms-book'],
    workbookIds: [] as string[],
    workbookQuantity: 0,
  },
  {
    id: 'bundle-complete',
    slug: 'bundle',
    name: 'מארז החוקרים הצעירים',
    subtitle: 'הטרילוגיה המלאה',
    description: 'למה רק לקרוא כשאפשר גם ליצור? מארז החוקרים הצעירים הוא החוויה הטכנולוגית השלמה. הוא מאגד את שלושת הספרים שכל ילד סקרן חייב להכיר – בינה מלאכותית, הצפנה ואלגוריתמים – יחד עם שלוש חוברות פעילות תואמות. זו המתנה המושלמת לילדים שלא מסתפקים בלהשתמש בטכנולוגיה, אלא רוצים להבין איך היא עובדת ומיד להפשיל שרוולים ולהתנסות בעצמם. מה במארז? שלושה ספרי קריאה מרתקים + שלוש חוברות יצירה, משחק ואתגר.',
    price: 270,
    originalPrice: 315,
    savings: 45,
    bookIds: ['ai-book', 'encryption-book', 'algorithms-book'],
    workbookIds: ['ai-workbook', 'encryption-workbook', 'algorithms-workbook'],
    workbookQuantity: 1,
  },
  {
    id: 'bundle-ultimate',
    slug: 'bundle',
    name: 'מארז המומחים',
    subtitle: 'למשפחות וכיתות',
    description: 'המארז המושלם למשפחות או לכיתות! שלושת הספרים עם שש חוברות פעילות (שתיים מכל סוג) - כדי שכולם יוכלו להתנסות יחד.',
    price: 320,
    originalPrice: 405,
    savings: 85,
    bookIds: ['ai-book', 'encryption-book', 'algorithms-book'],
    workbookIds: ['ai-workbook', 'encryption-workbook', 'algorithms-workbook'],
    workbookQuantity: 2,
  },
];

// The host bundle: for a group, one book and a workbook per child. Sold on its
// own page (/bundle/host), outside the three tiers above.
export const hostBundle = {
  id: 'bundle-host',
  name: 'מארז בית מארח',
  price: 380,
  savings: 205,
  bookIds: ['ai-book', 'encryption-book', 'algorithms-book'],
  workbookIds: ['ai-workbook', 'encryption-workbook', 'algorithms-workbook'],
  workbookQuantity: 4,
};

// The same for a single topic: its book and four of its workbooks.
export const hostTopicBundle = {
  id: 'bundle-host-topic',
  name: 'מארז נושא אחד',
  price: 160,
  savings: 35,
  workbookQuantity: 4,
};

// Bundles with the riddles books. Their sale prices are the client's own rather
// than the sitewide 15% (which would be ₪164 and ₪382), so each one is written
// out. The cart's side of each is in lib/bundle-discount.ts; tests tie the two.
export const riddlesBundle = {
  id: 'bundle-riddles',
  name: 'מארז חידות',
  price: 193,
  salePrice: 172,
  savings: 29,
  bookIds: ['riddles-book-1', 'riddles-book-2'],
  workbookIds: [] as string[],
  workbookQuantity: 0,
};

// Every book in the shop, with one of each workbook. The name also appears in
// lib/bundle-discount.ts.
export const libraryBundle = {
  id: 'bundle-library',
  name: 'ספריית המדענים',
  price: 450,
  salePrice: 390,
  savings: 87,
  bookIds: ['ai-book', 'encryption-book', 'algorithms-book', 'riddles-book-1', 'riddles-book-2'],
  workbookIds: ['ai-workbook', 'encryption-workbook', 'algorithms-workbook'],
  workbookQuantity: 1,
};

// Default bundle for backward compatibility (Bundle 2 - most popular)
export const bundle = bundles[1];

export function getProductBySlug(slug: string): Product | undefined {
  return products.find((p) => p.slug === slug);
}

const productsById = new Map(products.map((p) => [p.id, p]));

export function getProductById(id: string): Product | undefined {
  return productsById.get(id);
}

export function getAllProducts(): Product[] {
  return products;
}
