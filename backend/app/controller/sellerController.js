import Seller from "../models/seller.js";
import { normalizeUiLanguage } from "../constants/languages.js";
import Transaction from "../models/transaction.js";
import { handleResponse, calculateDistance } from "../utils/helper.js";
import { roundCurrency } from "../utils/money.js";
import mongoose from "mongoose";
import { invalidateSellerName } from "../services/entityNameCache.js";
import Wallet from "../models/wallet.js";
import Subscription from "../models/subscription.js";
import { emitNotificationEvent } from "../modules/notifications/notification.emitter.js";
import { NOTIFICATION_EVENTS } from "../modules/notifications/notification.constants.js";
import { invalidate } from "../services/cacheService.js";
import {
  SHOP_CLOSED_REASON_ORDER_LIMIT,
  getLimitReachedSellerIds,
  hasSellerReachedOrderLimit,
} from "../services/sellerOrderLimitService.js";

/* ===============================
   GET SHOP STATUS
================================ */
export const getShopStatus = async (req, res) => {
  try {
    const seller = await Seller.findById(req.user.id).select("isShopOpen isActive shopClosedReason");
    if (!seller) return handleResponse(res, 404, "Seller not found");
    return handleResponse(res, 200, "Shop status fetched", {
      isShopOpen: seller.isShopOpen,
      isActive: seller.isActive,
      shopClosedReason: seller.shopClosedReason || null,
    });
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   TOGGLE SHOP OPEN/CLOSED
================================ */
export const toggleShopStatus = async (req, res) => {
  try {
    const seller = await Seller.findById(req.user.id).select("isShopOpen isActive email shopClosedReason");
    if (!seller) return handleResponse(res, 404, "Seller not found");

    if (!seller.isActive) {
      return handleResponse(res, 403, "Your shop is not approved yet. Contact support.");
    }

    // Can't go online while the subscription order limit is used up
    if (!seller.isShopOpen && (await hasSellerReachedOrderLimit(seller._id, seller))) {
      return handleResponse(
        res,
        403,
        "Your order limit is reached, so your shop is offline. Upgrade or renew your plan to go online again.",
        { isShopOpen: false, shopClosedReason: SHOP_CLOSED_REASON_ORDER_LIMIT },
      );
    }

    seller.isShopOpen = !seller.isShopOpen;
    seller.shopClosedReason = null; // manual open/close clears any automatic reason
    await seller.save();
    await invalidate("cache:sellers:nearby:*").catch(() => {});

    return handleResponse(
      res,
      200,
      seller.isShopOpen ? "Shop is now open" : "Shop is now closed",
      { isShopOpen: seller.isShopOpen },
    );
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   GET NEARBY SELLERS
================================ */
export const getNearbySellers = async (req, res) => {
  try {
    const { lat, lng } = req.query;

    if (!lat || !lng) {
      return handleResponse(res, 400, "Latitude and longitude are required");
    }

    const customerLat = Number(lat);
    const customerLng = Number(lng);

    // Fetch all active/verified sellers
    // We could use $geoNear, but to strictly follow the requirement of individual radii,
    // we'll fetch sellers within a reasonable max distance (e.g. 100km) and then filter.
    const sellers = await Seller.find({
      isActive: true,
      isVerified: true,
      isShopOpen: true,
      location: {
        $near: {
          $geometry: {
            type: "Point",
            coordinates: [customerLng, customerLat],
          },
          $maxDistance: 100000, // 100km max search area for performance
        },
      },
    }).lean();

    // Filter based on individual service radius
    const nearbySellers = sellers.filter((seller) => {
      const sellerLng = seller.location.coordinates[0];
      const sellerLat = seller.location.coordinates[1];
      const distance = calculateDistance(
        customerLat,
        customerLng,
        sellerLat,
        sellerLng,
      );

      // Add distance to seller object for frontend
      seller.distance = distance;

      return distance <= (seller.serviceRadius || 5);
    });

    // Hide sellers whose subscription order limit is used up
    const limitReached = await getLimitReachedSellerIds(
      nearbySellers.map((s) => s._id),
    );
    const visibleSellers = limitReached.size
      ? nearbySellers.filter((s) => !limitReached.has(String(s._id)))
      : nearbySellers;

    return handleResponse(
      res,
      200,
      "Nearby sellers fetched successfully",
      visibleSellers,
    );
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   REQUEST WITHDRAWAL (Seller)
================================ */
export const requestWithdrawal = async (req, res) => {
  try {
    const sellerId = req.user.id;
    const { amount } = req.body;

    if (!amount || amount <= 0) {
      return handleResponse(res, 400, "Please enter a valid amount");
    }

    const seller = await Seller.findById(sellerId).select("bankDetails");
    if (!seller) {
      return handleResponse(res, 404, "Seller not found");
    }

    const hasBankDetails = Boolean(
      seller.bankDetails &&
      seller.bankDetails.accountNumber &&
      seller.bankDetails.accountNumber.trim().length > 0
    );

    if (!hasBankDetails) {
      return handleResponse(
        res,
        400,
        "Please add your bank account details in your profile before requesting a withdrawal"
      );
    }

    const wallet = await Wallet.findOne({ ownerId: sellerId, ownerType: "SELLER" });
    if (!wallet) {
      return handleResponse(res, 404, "Wallet not found");
    }

    const availableBalance = wallet.availableBalance;

    if (roundCurrency(amount) > availableBalance) {
      return handleResponse(
        res,
        400,
        `Insufficient balance. Available: ₹${availableBalance}`,
      );
    }

    // 2. Create Withdrawal Transaction
    // Withdrawals have negative amounts per the model comment
    const withdrawal = await Transaction.create({
      user: sellerId,
      userModel: "Seller",
      type: "Withdrawal",
      amount: -Math.abs(amount),
      status: "Pending",
      reference: `WDR-${Date.now()}`,
      meta: {
        bankDetails: seller.bankDetails,
      },
    });

    // 3. Update Wallet balances
    wallet.availableBalance -= Math.abs(amount);
    wallet.pendingBalance += Math.abs(amount);
    await wallet.save();

    try {
      emitNotificationEvent(NOTIFICATION_EVENTS.ADMIN_WITHDRAWAL_REQUEST, {
        userId: sellerId,
        userRole: "seller",
        sellerId,
        amount: Math.abs(amount),
        reference: withdrawal.reference,
      });
    } catch {
      // ignore notification errors
    }

    return handleResponse(
      res,
      201,
      "Withdrawal request submitted successfully",
      withdrawal,
    );
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   GET SELLER PROFILE
================================ */
export const getSellerProfile = async (req, res) => {
  try {
    const seller = await Seller.findById(req.user.id);
    if (!seller) {
      return handleResponse(res, 404, "Seller not found");
    }
    return handleResponse(
      res,
      200,
      "Seller profile fetched successfully",
      seller,
    );
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   UPDATE SELLER PROFILE
================================ */
export const updateSellerProfile = async (req, res) => {
  try {
    const { name, shopName, phone, address, locality, pincode, city, state, lat, lng, radius, dob, bankDetails, preferredLanguage } = req.body;

    // Find seller
    const seller = await Seller.findById(req.user.id);
    if (!seller) {
      return handleResponse(res, 404, "Seller not found");
    }

    // Update fields if provided
    if (name) seller.name = name;
    if (shopName) seller.shopName = shopName;
    if (phone) seller.phone = phone;
    if (address !== undefined) seller.address = address;
    if (locality !== undefined) seller.locality = locality;
    if (pincode !== undefined) seller.pincode = pincode;
    if (city !== undefined) seller.city = city;
    if (state !== undefined) seller.state = state;
    if (dob) seller.dob = dob;
    
    if (bankDetails) {
      if (!seller.bankDetails) seller.bankDetails = {};
      if (bankDetails.bankName !== undefined) seller.bankDetails.bankName = bankDetails.bankName;
      if (bankDetails.accountNumber !== undefined) seller.bankDetails.accountNumber = bankDetails.accountNumber;
      if (bankDetails.ifscCode !== undefined) seller.bankDetails.ifscCode = bankDetails.ifscCode;
      if (bankDetails.accountHolderName !== undefined) seller.bankDetails.accountHolderName = bankDetails.accountHolderName;
      seller.markModified('bankDetails');
    }

    // Validate and update geo data
    if (lat !== undefined && lng !== undefined) {
      if (lat < -90 || lat > 90)
        return handleResponse(res, 400, "Invalid latitude");
      if (lng < -180 || lng > 180)
        return handleResponse(res, 400, "Invalid longitude");

      seller.location = {
        type: "Point",
        coordinates: [Number(lng), Number(lat)],
      };
    }

    if (radius !== undefined) {
      let maxRadius = 5;
      const sub = await Subscription.findOne({ user: req.user.id });
      if (sub && sub.plan && Array.isArray(sub.plan.features)) {
          const normalizeCode = (code) => String(code || "").toUpperCase().replace(/[_ ]/g, "");
          const hasRadius = sub.plan.features.some(f => normalizeCode(f.code) === "CUSTOMDELIVERYRADIUS" && f.status === "ACTIVE");
          if (hasRadius) maxRadius = 15;
      }
      if (radius < 1 || radius > maxRadius) {
        return handleResponse(res, 400, `Your current plan allows a maximum delivery radius of ${maxRadius} km.`);
      }
      seller.serviceRadius = Number(radius);
    }

    if (preferredLanguage !== undefined) {
      const lang = normalizeUiLanguage(preferredLanguage);
      if (!lang) {
        return handleResponse(res, 400, "Unsupported language");
      }
      seller.preferredLanguage = lang;
    }

    const updatedSeller = await seller.save();

    // Invalidate cached seller name in case shopName changed
    invalidateSellerName(req.user.id).catch((err) => {
      console.warn("[Seller] Name cache invalidation failed:", err.message);
    });

    return handleResponse(
      res,
      200,
      "Profile updated successfully",
      updatedSeller,
    );
  } catch (error) {
    // Handle duplicate phone error
    if (error.code === 11000) {
      return handleResponse(res, 400, "Phone number already in use");
    }
    return handleResponse(res, 500, error.message);
  }
};
