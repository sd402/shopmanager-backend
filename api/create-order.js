
import Razorpay from "razorpay";
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";

if (!getApps().length) {
  initializeApp({
    credential: cert({
      projectId: process.env.FIREBASE_PROJECT_ID,
      clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
      privateKey: process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n")
    })
  });
}

const plans = {
  Premium: 4900,
  Business: 9900
};

export default async function handler(req, res) {
  const origin = process.env.WEBSITE_ORIGIN;

  res.setHeader("Access-Control-Allow-Origin", origin || "");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Vary", "Origin");

  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }

  if (req.method !== "POST") {
    return res.status(405).json({
      success: false,
      message: "Method not allowed"
    });
  }

  try {
    if (!origin || req.headers.origin !== origin) {
      return res.status(403).json({
        success: false,
        message: "Website not allowed"
      });
    }

    const token = req.headers.authorization?.replace("Bearer ", "");

    if (!token) {
      return res.status(401).json({
        success: false,
        message: "Login required"
      });
    }

    const decoded = await getAuth().verifyIdToken(token);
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
    console.error("Create order error:", error);
    console.error("ERROR DETAILS:", error.stack);

    return res.status(500).json({
      success: false,
      message: "Could not create payment order"
    });
  }
}
