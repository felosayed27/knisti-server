# Knisti Admin Server

سيرفر Express صغير بديل عن Firebase Cloud Functions (اللي كانت محتاجة خطة
Blaze + بطاقة فيزا دولية). فيه نفس الدالتين بالظبط:

- `POST /adminResetPassword` — تغيير باسورد عضو (أدمن الكنيسة أو superAdmin).
- `POST /getChurchAdminInfo` — بيانات أدمن كنيسة (لحساب الصيانة العام فقط).

كل endpoint بيتطلب `Authorization: Bearer <Firebase ID Token>`.

## خطوات الديبلوي على Render (مجاني، من غير أي بطاقة)

1. اعمل حساب على https://render.com بحساب GitHub بتاعك (من غير Visa).
2. ارفع مجلد `knisti-server` ده على repo جديد في GitHub بتاعك.
3. في Render: **New +** → **Web Service** → اختار الـ repo.
   - **Build Command:** `npm install`
   - **Start Command:** `node server.js`
   - **Instance Type:** Free
4. جهّز متغير البيئة `FIREBASE_SERVICE_ACCOUNT_BASE64`:
   - نزّل ملف الـ Service Account (اللي أنت أصلاً محتاجه في
     `functions/scripts/serviceAccountKey.json`) من Firebase Console →
     Project Settings → Service Accounts.
   - حوّله لـ base64 على جهازك:
     ```bash
     base64 -w 0 serviceAccountKey.json > key.b64.txt
     ```
     (على Mac استخدم `base64 -i serviceAccountKey.json` من غير `-w 0`)
   - انسخ محتوى `key.b64.txt` وحطه كـ Environment Variable في Render باسم
     `FIREBASE_SERVICE_ACCOUNT_BASE64`.
   - **مهم:** متر فعش ملف `serviceAccountKey.json` نفسه على GitHub أبدًا.
5. اضغط **Create Web Service** واستنى الديبلوي يخلص (2-3 دقايق أول مرة).
6. هتاخد رابط زي: `https://knisti-admin-server.onrender.com`
   - افتحه في المتصفح، المفروض يرجعلك: `{"status":"ok","service":"knisti-admin-server"}`
7. روح لملف الأندرويد:
   `app/src/main/java/com/example/data/remote/AdminApiService.kt`
   وغيّر:
   ```kotlin
   const val BASE_URL = "https://REPLACE_ME_AFTER_DEPLOY.onrender.com/"
   ```
   للرابط الحقيقي بتاعك (لازم `/` في الآخر).

## ملحوظة عن Free Tier في Render

الخطة المجانية بتـ"تنام" (sleep) بعد 15 دقيقة من غير استخدام، وأول request
بعد النوم بياخد شوية ثواني إضافية عشان "يصحى". عادي جدًا لتطبيق إدارة
كنيسة مش هيتستخدم بكثافة عالية. لو حسيت إنه بطيء أوي، البديل المدفوع في
Render بسيط (من غير ما يحتاج تعمل حاجة تانية غير الرقم القومي/فيزا محلية
عادي، مش لازم فيزا دولية).

## تشغيل محلي للتجربة (اختياري)

```bash
npm install
export FIREBASE_SERVICE_ACCOUNT_BASE64="<الناتج من base64>"
node server.js
```
