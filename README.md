# בית הלר · אתר השכרה

אתר סטטי (HTML, CSS ו-JavaScript, בלי שלב בנייה) שמציג לשוכרים את בית הלר ברחובות: הבניין בתלת־ממד, שטחים להשכרה לפי קומה, גלריה, מיקום וטופס יצירת קשר.

## עדכון פרטים
כל הפרטים המשתנים נמצאים בקובץ `data/site.json`:
- `developer`, `address`, `phone`, `whatsapp`, `email`, `mapUrl`: פרטי הפרויקט ויצירת הקשר. שדה ריק מוצג באתר כ-[__].
- `floors[].units`: היחידות בכל קומה, עם השדות `area` (מ״ר), `facing` ו-`status` (למשל "פנוי").
- `sampleData`: כש-`true` מוצגת תווית "נתוני דוגמה". צריך לשנות ל-`false` אחרי הכנסת הנתונים האמיתיים.

הטופס שולח את הפנייה למייל (`email`), ואם אין מייל, לוואטסאפ (`whatsapp`). אם שניהם ריקים, הטופס מציג הודעה שהוא עדיין לא מחובר.

## הרצה מקומית
```
python3 -m http.server 8000
```
ואז פותחים http://localhost:8000

## מקורות
- המודלים וההדמיות הם מהאתר הקודם (beit-heller-viewer). המודלים נדחסו עם gltf-transform ו-meshopt, ומודל הבניין ירד מ-40MB ל-6MB. הם נטענים רק כשהמבקר לוחץ על "פתיחת הבניין בתלת־ממד".
- three.js 0.180 (MIT), meshoptimizer decoder (MIT), הגופן Heebo (OFL).

## לפני השקה
- למלא את `data/site.json` ולשנות את `sampleData` ל-`false`.
- להסיר את `<meta name="robots" content="noindex,nofollow">` מ-`index.html`.
