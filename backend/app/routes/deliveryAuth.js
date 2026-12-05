import express from "express";
import {
  signupDelivery,
  loginDelivery,
  verifyDeliveryOTP,
  getDeliveryProfile,
  updateDeliveryProfile,
  updateDeliveryDocuments,
  viewDeliveryDocument,
  deleteDeliveryDocument,
  updateDeliveryVehicleInfo,
  deleteDeliveryAccount,
  sendDeliveryVerificationOtp,
  verifyDeliveryVerificationOtp,
} from "../controller/deliveryAuthController.js";
import {
  getDeliveryStats,
  getDeliveryEarnings,
  getDeliveryCodCashSummary,
  submitDeliveryCodCashToAdmin,
  initiateCodDeposit,
  verifyCodDeposit,
  getMyDeliveryOrders,
  requestWithdrawal,
  updateDeliveryLocation,
} from "../controller/deliveryController.js";
import { getRiderWalletSummaryController } from "../controller/adminFinanceController.js";

import { verifyToken, allowRoles } from "../middleware/authMiddleware.js";
import { createDocumentUploader } from "../services/serverDocumentStorageService.js";

const router = express.Router();
const upload = createDocumentUploader("delivery");

// Inline phone verification (step 1 of registration)
router.post("/verification/send-otp", sendDeliveryVerificationOtp);
router.post("/verification/verify-otp", verifyDeliveryVerificationOtp);

router.post(
  "/send-signup-otp",
  upload.any(),
  signupDelivery,
);
router.post("/send-login-otp", loginDelivery);
router.post("/verify-otp", verifyDeliveryOTP);

// Profile routes
router.get("/profile", verifyToken, getDeliveryProfile);
router.put("/profile", verifyToken, upload.any(), updateDeliveryProfile);
router.get("/profile/documents/view", verifyToken, viewDeliveryDocument);
router.put("/profile/documents", verifyToken, upload.any(), updateDeliveryDocuments);
router.delete("/profile/documents/:documentType", verifyToken, deleteDeliveryDocument);
router.put("/profile/vehicle-info", verifyToken, updateDeliveryVehicleInfo);
router.delete("/profile/delete", verifyToken, deleteDeliveryAccount);
router.get("/stats", verifyToken, getDeliveryStats);
router.get("/earnings", verifyToken, getDeliveryEarnings);
router.get("/cod/summary", verifyToken, allowRoles("delivery"), getDeliveryCodCashSummary);
router.post("/cod/pay", verifyToken, allowRoles("delivery"), submitDeliveryCodCashToAdmin);
router.post("/cod/deposit/initiate", verifyToken, allowRoles("delivery"), initiateCodDeposit);
router.post("/cod/deposit/verify", verifyToken, allowRoles("delivery"), verifyCodDeposit);
router.get("/wallet/summary", verifyToken, allowRoles("delivery"), getRiderWalletSummaryController);
router.get(
  "/order-history",
  verifyToken,
  allowRoles("delivery"),
  getMyDeliveryOrders,
);
router.post("/request-withdrawal", verifyToken, requestWithdrawal);
router.post("/location", verifyToken, updateDeliveryLocation);

// NOTE: Delivery-completion OTP generation/validation lives on the
// canonical workflow routes:
//   POST /orders/workflow/:orderId/otp/request
//   POST /orders/workflow/:orderId/otp/verify
// The previous /delivery/orders/:orderId/(generate|validate)-otp
// endpoints were removed once the workflow state machine became the
// single source of truth (see backend/app/services/orderWorkflowService.js
// requestHandoffOtpAtomic / verifyHandoffOtpAndDeliver).

export default router;
