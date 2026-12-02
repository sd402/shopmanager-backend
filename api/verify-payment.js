import crypto from "node:crypto";
import { initializeApp, cert, getApps } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import Razorpay from "razorpay";

const allowedOrigin = "https://billbiss.gt.tc";

function setCors(req, res) {
  if (req.headers.origin === allowedOrigin) {
    res.setHeader("Access-Control-Allow-Origin", allowedOrigin);
  }

  res.setHeader("Vary", "Origin");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
}

function getFirebaseApp() {
  if (getApps().length) return getApps()[0];

  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n");

  if (
    !process.env.FIREBASE_PROJECT_ID ||
    !process.env.FIREBASE_CLIENT_EMAIL ||
    !privateKey
  ) {
    throw new Error("Firebase configuration missing");
  }

  return initializeApp({
    credential: cert({
      projectId: process.env.FIREBASE_PROJECT_ID,
      clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
      privateKey
    })
  });
}

export default async function handler(req, res) {
  setCors(req, res);

  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }

  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  if (req.headers.origin !== allowedOrigin) {
    return res.status(403).json({ error: "Origin not allowed" });
  }

  try {
    const authHeader = req.headers.authorization || "";
    const idToken = authHeader.startsWith("Bearer ")
      ? authHeader.slice(7)
      : "";

    if (!idToken) {
      return res.status(401).json({ error: "Login required" });
    }

    const firebaseApp = getFirebaseApp();
    const decoded = await getAuth(firebaseApp).verifyIdToken(idToken);
    const uid = decoded.uid;

    const {
      razorpay_order_id: orderId,
      razorpay_payment_id: paymentId,
      razorpay_signature: signature
    } = req.body || {};

    if (!orderId || !paymentId || !signature) {
      return res.status(400).json({ error: "Payment details missing" });
    }

    const secret = process.env.RAZORPAY_KEY_SECRET;

    if (!secret || !process.env.RAZORPAY_KEY_ID) {
      throw new Error("Razorpay configuration missing");
    }

    const expectedSignature = crypto
      .createHmac("sha256", secret)
      .update(`${orderId}|${paymentId}`)
      .digest("hex");

    const expectedBuffer = Buffer.from(expectedSignature, "hex");
    const receivedBuffer = Buffer.from(signature, "hex");

    if (
      expectedBuffer.length !== receivedBuffer.length ||
      !crypto.timingSafeEqual(expectedBuffer, receivedBuffer)
    ) {
      return res.status(400).json({ error: "Invalid payment signature" });
    }

    const razorpay = new Razorpay({
      key_id: process.env.RAZORPAY_KEY_ID,
      key_secret: secret
    });

    const order = await razorpay.orders.fetch(orderId);
    const payment = await razorpay.payments.fetch(paymentId);

    const plans = {
      Premium: 4900,
      Business: 9900
    };

    const plan = order.notes?.plan;
    const expectedAmount = plans[plan];

    if (
      order.notes?.uid !== uid ||
      !expectedAmount ||
      order.amount !== expectedAmount ||
      order.currency !== "INR" ||
      payment.order_id !== orderId ||
      payment.amount !== expectedAmount ||
      payment.currency !== "INR" ||
      payment.status !== "captured"
    ) {
      return res.status(400).json({
        error: "Payment could not be verified"
      });
    }

    const db = getFirestore(firebaseApp);
    const subscriptionRef = db
      .collection("users")
      .doc(uid)
      .collection("subscription")
      .doc("current");

    const currentPeriodEnd = Timestamp.fromDate(
      new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
    );

    await db.runTransaction(async (transaction) => {
      const existing = await transaction.get(subscriptionRef);

      if (existing.exists && existing.data().paymentId === paymentId) {
        return;
      }

      transaction.set(subscriptionRef, {
        plan,
        status: "active",
        paymentId,
        orderId,
        amount: expectedAmount,
        currency: "INR",
        currentPeriodEnd,
        updatedAt: Timestamp.now()
      });
    });

    return res.status(200).json({
      success: true,
      plan,
      message: "Subscription activated"
    });

  } catch (error) {
    console.error("Payment verification error:", error.message);

    return res.status(500).json({
      error: "Payment verification failed"
    });
  }
}
