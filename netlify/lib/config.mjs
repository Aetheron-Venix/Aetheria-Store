// Store settings. Edit here, commit, and Netlify redeploys automatically.
export const CONFIG = {
  storeName: "Aetheria Studio",
  tagline: "Beautiful things, straight from the studio.",

  // Contact
  phoneDisplay: "+91 73567 80923",
  phoneDigits: "917356780923", // country code + number, no "+" or spaces (used for call and WhatsApp links)
  instagramHandle: "_aetheria.studio_", // without the @

  // Money (whole rupees only)
  currency: "INR",
  shippingFee: 60, // charged when the cart is below the free-shipping amount
  freeShippingAbove: 999, // set to 0 to always charge shipping... or a huge number to never give free shipping

  // Payment options shown at checkout
  codEnabled: true, // cash on delivery
  upiEnabled: true, // "UPI after confirmation"
  upiId: "", // e.g. "yourname@bank". Shown to UPI customers. Leave empty if you send it personally.

  maxQtyPerItem: 10,

  // Optional. Leave empty and the live address is detected automatically.
  siteUrl: "",
};

// The part of the settings that the public pages are allowed to see.
export function publicConfig() {
  return {
    storeName: CONFIG.storeName,
    tagline: CONFIG.tagline,
    phoneDisplay: CONFIG.phoneDisplay,
    phoneDigits: CONFIG.phoneDigits,
    instagramHandle: CONFIG.instagramHandle,
    currency: CONFIG.currency,
    shippingFee: CONFIG.shippingFee,
    freeShippingAbove: CONFIG.freeShippingAbove,
    codEnabled: CONFIG.codEnabled,
    upiEnabled: CONFIG.upiEnabled,
    upiId: CONFIG.upiId,
    maxQtyPerItem: CONFIG.maxQtyPerItem,
    razorpayEnabled: Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET),
  };
}
