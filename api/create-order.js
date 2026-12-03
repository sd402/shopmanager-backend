
import Razorpay from "razorpay";
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";

const allowedOrigin = "https://billbiss.gt.tc";

const plans = {
  Premium: 4900,
  Business: 9900
};

function setCors(req, res) {
  res.setHeader("Vary", "Origin");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type, Authorization"
  );

  if (req.headers.origin === allowedOrigin) {
    res.setHeader("Access-Control-Allow-Origin", allowedOrigin);
  }
}

function getFirebaseApp() {
  if (getApps().length) return getApps()[0];

  const privateKey =
    process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n");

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

  // Preflight must finish before Firebase initialization
  if (req.method === "OPTIONS") {
    if (req.headers.origin !== allowedOrigin) {
      return res.status(403).end();
    }
    return res.status(204).end();
  }

  if (req.method !== "POST") {
    return res.status(405).json({
      success: false,
      message: "Method not allowed"
    });
  }

  if (req.headers.origin !== allowedOrigin) {
    return res.status(403).json({
      success: false,
      message: "Website not allowed"
    });
  }

  try {
    const token = req.headers.authorization?.startsWith("Bearer ")
      ? req.headers.authorization.slice(7)
      : "";

    if (!token) {
      return res.status(401).json({
        success: false,
        message: "Login required"
      });
    }

    if (
      !process.env.RAZORPAY_KEY_ID ||
      !process.env.RAZORPAY_KEY_SECRET
    ) {
      throw new Error("Razorpay configuration missing");
    }

    const firebaseApp = getFirebaseApp();
    const decoded = await getAuth(firebaseApp).verifyIdToken(token);

    const plan = req.body?.plan;

    if (!plans[plan]) {
      return res.status(400).json({
        success: false,
        message: "Invalid plan"
      });
    }

    const razorpay = new Razorpay({
      key_id: process.env.RAZORPAY_KEY_ID,
      key_secret: process.env.RAZORPAY_KEY_SECRET
    });

    const order = await razorpay.orders.create({
      amount: plans[plan],
      currency: "INR",
      receipt: "sm_" + Date.now(),
      notes: {
        userId: decoded.uid,
        plan
      }
    });

    return res.status(200).json({
      success: true,
      keyId: process.env.RAZORPAY_KEY_ID,
      amount: order.amount,
      currency: order.currency,
      orderId: order.id
    });

  } catch (error) {
    console.error("Create order error:", error.stack || error);

    return res.status(500).json({
      success: false,
      message: "Could not create payment order"
    });
  }
}
