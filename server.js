/**
 * سيرفر Express بديل عن Firebase Cloud Functions.
 *
 * السبب: الدالتين دول (تغيير باسورد عضو، وجلب بيانات أدمن كنيسة لحساب
 * الصيانة) لازم يشتغلوا بصلاحيات Admin SDK كاملة على سيرفر، مش من موبايل
 * العميل مباشرة. أصلاً كانوا Cloud Functions، بس محتاجين خطة Blaze
 * (مربوطة ببطاقة فيزا دولية). هنا بنعمل نفس المنطق بالظبط، لكن كسيرفر
 * Express عادي بنستضيفه مجانًا (Render/Railway/إلخ) من غير أي بطاقة.
 *
 * فرق مهم عن onCall في Firebase Functions: هناك Firebase كانت بتتحقق من
 * الـ ID token تلقائيًا وتحط النتيجة في request.auth. هنا لازم نعمل ده
 * يدويًا في middleware قبل أي route حساس.
 */

const express = require("express");
const cors = require("cors");
const admin = require("firebase-admin");

// ---------------------------------------------------------------------
// تهيئة Firebase Admin SDK
// ---------------------------------------------------------------------
// بنقرأ الـ service account من متغير بيئة (base64) بدل ما نرفع الملف
// نفسه على GitHub - أأمن، ومعظم الاستضافات المجانية (Render إلخ) بتدعم
// environment variables عادي من غير أي بطاقة.
function initFirebaseAdmin() {
  const b64 = process.env.FIREBASE_SERVICE_ACCOUNT_BASE64;
  if (!b64) {
    throw new Error(
      "لازم تحط متغير بيئة FIREBASE_SERVICE_ACCOUNT_BASE64 (شوف README.md لطريقة عمله)"
    );
  }
  const json = Buffer.from(b64, "base64").toString("utf8");
  const serviceAccount = JSON.parse(json);
  admin.initializeApp({
    credential: admin.credential.cert(serviceAccount),
  });
}

initFirebaseAdmin();

const app = express();
app.use(cors());
app.use(express.json());

// ---------------------------------------------------------------------
// Middleware: يتحقق من الـ Firebase ID token اللي الأندرويد بيبعته في
// الـ header (Authorization: Bearer <idToken>)، ويحط النتيجة في req.auth
// بنفس شكل request.auth القديم بتاع onCall عشان الكود تحت متغيرش كتير.
// ---------------------------------------------------------------------
async function verifyFirebaseToken(req, res, next) {
  const authHeader = req.headers.authorization || "";
  const match = authHeader.match(/^Bearer (.+)$/);
  if (!match) {
    return res.status(401).json({ error: { code: "unauthenticated", message: "لازم تكون مسجل دخول" } });
  }
  const idToken = match[1];
  try {
    const decoded = await admin.auth().verifyIdToken(idToken);
    req.auth = { uid: decoded.uid, token: decoded };
    next();
  } catch (e) {
    return res.status(401).json({ error: { code: "unauthenticated", message: "الـ token غير صالح أو منتهي" } });
  }
}

// ---------------------------------------------------------------------
// نفس دالة assertChurchAdminOrSuperAdmin من functions/index.js حرفيًا
// ---------------------------------------------------------------------
async function assertChurchAdminOrSuperAdmin(auth, churchCode) {
  if (auth.token && auth.token.superAdmin === true) {
    return; // حساب صيانة عام، مصرّح له على أي كنيسة
  }
  const db = admin.firestore();
  const callerRoleSnap = await db.collection("userRoles").doc(auth.uid).get();
  if (!callerRoleSnap.exists) {
    const err = new Error("حسابك مش متسجل بأي دور معروف");
    err.httpCode = 403;
    err.code = "permission-denied";
    throw err;
  }
  const callerRole = callerRoleSnap.data();
  const isChurchAdmin =
    callerRole.churchCode === churchCode &&
    (callerRole.role === "PRIEST_ADMIN" || callerRole.role === "HEAD_OF_SERVICE");
  if (!isChurchAdmin) {
    const err = new Error("لازم تكون أدمن (أو أمين خدمة) في نفس الكنيسة عشان تقدر تغيّر باسورد حد فيها");
    err.httpCode = 403;
    err.code = "permission-denied";
    throw err;
  }
}

function sendError(res, e, fallbackCode = 500) {
  const httpCode = e.httpCode || fallbackCode;
  const code = e.code || "internal";
  res.status(httpCode).json({ error: { code, message: e.message || "حدث خطأ غير متوقع" } });
}

// ---------------------------------------------------------------------
// POST /adminResetPassword
// نفس منطق exports.adminResetPassword حرفيًا
// Body: { churchCode, targetQrCode, newPassword }
// ---------------------------------------------------------------------
app.post("/adminResetPassword", verifyFirebaseToken, async (req, res) => {
  try {
    const { churchCode, targetQrCode, newPassword } = req.body || {};

    if (!churchCode || !targetQrCode || !newPassword) {
      const e = new Error("بيانات ناقصة (churchCode / targetQrCode / newPassword)");
      e.httpCode = 400;
      e.code = "invalid-argument";
      throw e;
    }
    if (typeof newPassword !== "string" || newPassword.length < 6) {
      const e = new Error("كلمة المرور لازم تكون 6 حروف/أرقام على الأقل");
      e.httpCode = 400;
      e.code = "invalid-argument";
      throw e;
    }

    await assertChurchAdminOrSuperAdmin(req.auth, churchCode);

    const db = admin.firestore();
    const targetSnap = await db
      .collection("userRoles")
      .where("churchCode", "==", churchCode)
      .where("qrCode", "==", targetQrCode)
      .limit(1)
      .get();

    if (targetSnap.empty) {
      const e = new Error("مفيش حساب دخول مسجل بهذا الرمز في الكنيسة دي");
      e.httpCode = 404;
      e.code = "not-found";
      throw e;
    }

    const targetUid = targetSnap.docs[0].id;
    await admin.auth().updateUser(targetUid, { password: newPassword });

    res.json({ success: true });
  } catch (e) {
    sendError(res, e);
  }
});

// ---------------------------------------------------------------------
// POST /getChurchAdminInfo
// نفس منطق exports.getChurchAdminInfo حرفيًا
// Body: { churchCode }
// ---------------------------------------------------------------------
app.post("/getChurchAdminInfo", verifyFirebaseToken, async (req, res) => {
  try {
    if (!req.auth.token || req.auth.token.superAdmin !== true) {
      const e = new Error("الوظيفة دي لحساب الصيانة العام بس");
      e.httpCode = 403;
      e.code = "permission-denied";
      throw e;
    }

    const { churchCode } = req.body || {};
    if (!churchCode) {
      const e = new Error("كود الكنيسة مطلوب");
      e.httpCode = 400;
      e.code = "invalid-argument";
      throw e;
    }

    const db = admin.firestore();
    const churchSnap = await db.collection("churches").doc(churchCode).get();
    if (!churchSnap.exists) {
      const e = new Error("مفيش كنيسة مسجلة بهذا الكود");
      e.httpCode = 404;
      e.code = "not-found";
      throw e;
    }

    const adminSnap = await db
      .collection("churches")
      .doc(churchCode)
      .collection("users")
      .where("role", "==", "PRIEST_ADMIN")
      .limit(1)
      .get();

    if (adminSnap.empty) {
      const e = new Error("مفيش أدمن مسجل لهذه الكنيسة");
      e.httpCode = 404;
      e.code = "not-found";
      throw e;
    }

    const adminData = adminSnap.docs[0].data();
    res.json({
      churchName: churchSnap.data().churchName || "",
      adminName: adminData.name || "",
      adminUsername: adminData.username || "",
      adminQrCode: adminData.qrCode || "",
      adminEmail: adminData.email || "",
    });
  } catch (e) {
    sendError(res, e);
  }
});

// Health check - عشان تتأكد السيرفر شغال بعد الديبلوي
app.get("/", (req, res) => {
  res.json({ status: "ok", service: "knisti-admin-server" });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Knisti admin server running on port ${PORT}`);
});
