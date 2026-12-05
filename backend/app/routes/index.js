import customerRoute from "./customerAuth.js";
import deliveryRoute from "./deliveryAuth.js";
import adminRoute from "./adminAuth.js";
import sellerRoute from "./sellerAuth.js";
import categoryRoute from "./categoryRoutes.js";
import productRoute from "./productRoutes.js";
import cartRoute from "./cartRoutes.js";
import wishlistRoute from "./wishlistRoutes.js";
import orderRoute from "./orderRoutes.js";
import paymentRoute from "./paymentRoutes.js";
import notificationRoute from "./notificationRoutes.js";
import pushRoute from "./pushRoutes.js";
import ticketRoute from "./ticketRoutes.js";
import reviewRoute from "./reviewRoutes.js";
import faqRoute from "./faqRoutes.js";
import { publicTestimonialRouter, adminTestimonialRouter } from "./testimonialRoutes.js";
import { publicContactRouter, adminContactRouter } from "./contactRoutes.js";
import { publicSellerLeadRouter, adminSellerLeadRouter } from "./sellerLeadRoutes.js";
import { publicDeliveryLeadRouter, adminDeliveryLeadRouter } from "./deliveryLeadRoutes.js";
import experienceRoute from "./experienceRoutes.js";
import deliveryReviewRoute from "./deliveryReviewRoutes.js";
import offerRoute from "./offerRoutes.js";
import couponRoute from "./couponRoutes.js";
import settingsRoute from "./settingsRoutes.js";
import mapsRoute from "./mapsRoutes.js";
import mediaRoute from "./mediaRoutes.js";
import documentRoute from "./documentRoutes.js";
import healthRoute from "./healthRoutes.js";
import metricsRoute from "./metricsRoutes.js";
import authOtpRoute from "../modules/otp/otp.routes.js";
import milestoneCampaignRoute from "./milestoneCampaignRoutes.js";
import customerMilestoneRoute from "./customerMilestoneRoutes.js";
import sosRoute from "./sosRoutes.js";
import posRoute from "./posRoutes.js";
import subscriptionRoute from "./subscriptionRoutes.js";
import packageRoute from "./packageRoutes.js";
import customerListRoute from "./customerListRoutes.js";

import express from "express";

const setupRoutes = (app) => {
    const router = express.Router();

    // Health and metrics endpoints (no /api prefix for standard paths)
    app.use("/health", healthRoute);
    app.use("/metrics", metricsRoute);

    router.use("/customer", customerRoute);
    router.use("/delivery", deliveryRoute);
    // categoryRoute is mounted twice on purpose:
    //   /admin/categories → admin category management (auth enforced inside the router)
    //   /categories       → public category browsing (read-only handlers)
    // Same router, two URL surfaces. Do not deduplicate without coordinated frontend changes.
    router.use("/admin/categories", categoryRoute);
    router.use("/admin/testimonials", adminTestimonialRouter);
    router.use("/testimonials", publicTestimonialRouter);
    router.use("/admin/contact-messages", adminContactRouter);
    router.use("/contact", publicContactRouter);
    router.use("/admin/seller-leads", adminSellerLeadRouter);
    router.use("/seller-leads", publicSellerLeadRouter);
    router.use("/admin/delivery-leads", adminDeliveryLeadRouter);
    router.use("/delivery-leads", publicDeliveryLeadRouter);
    router.use("/admin/milestone-campaigns", milestoneCampaignRoute);
    router.use("/admin/subscriptions", subscriptionRoute);
    router.use("/admin", adminRoute);
    router.use("/customer/milestones", customerMilestoneRoute);
    router.use("/customer/lists", customerListRoute);
    router.use("/lists", customerListRoute);
    router.use("/seller", sellerRoute);
    router.use("/settings", settingsRoute);
    router.use("/categories", categoryRoute);
    router.use("/products", productRoute);
    router.use("/packages", packageRoute);
    router.use("/cart", cartRoute);
    router.use("/wishlist", wishlistRoute);
    router.use("/orders", orderRoute);
    router.use("/payments", paymentRoute);
    router.use("/pos", posRoute);
    router.use("/maps", mapsRoute);
    router.use("/media", mediaRoute);
    router.use("/documents", documentRoute);
    // experienceRoute, offerRoute, couponRoute are mounted at "/" intentionally:
    // each of these routers declares ABSOLUTE paths internally (e.g.
    //   router.get("/experience", ...), router.get("/offers", ...),
    //   router.get("/admin-offers", ...), router.get("/admin/coupons", ...))
    // Mounting them under an explicit prefix would double the path
    // ("/offers/offers", etc.) and break every existing frontend caller.
    // The right cleanup is to rewrite each router to use a relative prefix
    // and update the frontend in the same PR. Until then, keep the "/" mount.
    router.use("/", experienceRoute);
    router.use("/", offerRoute);
    router.use("/", couponRoute);
    router.use("/notifications", notificationRoute);
    router.use("/auth/otp", authOtpRoute);
    router.use("/push", pushRoute);
    router.use("/tickets", ticketRoute);
    router.use("/reviews", reviewRoute);
    router.use("/delivery-reviews", deliveryReviewRoute);
    router.use("/admin/faqs", faqRoute);
    router.use("/public/faqs", faqRoute); // For public access without admin prefix
    router.use("/", sosRoute);

    app.use("/api", router);
}
export default setupRoutes;
