
import Razorpay from "razorpay";

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({
      success: false,
      message: "Method not allowed"
    });
  }

  try {
    const { plan } = req.body || {};

    const plans = {
      premium: 4900,
      business: 9900
    };

    if (!plans[plan]) {
      return res.status(400).json({
        success: false,
        message: "Invalid plan"
      });
    }

    if (
      !process.env.RAZORPAY_KEY_ID ||
      !process.env.RAZORPAY_KEY_SECRET
    ) {
      throw new Error("Razorpay keys are missing");
    }

    const razorpay = new Razorpay({
      key_id: process.env.RAZORPAY_KEY_ID,
      key_secret: process.env.RAZORPAY_KEY_SECRET
    });

    const order = await razorpay.orders.create({
      amount: plans[plan],
      currency: "INR",
      receipt: "order_" + Date.now()
    });

    return res.status(200).json({
      success: true,
      order
    });

  } catch (error) {
    console.error("Payment Order Error:", error);

    return res.status(500).json({
      success: false,
      message: "Could not create payment order"
    });
  }
}
