import Customer from "../models/customer.js";
import Transaction from "../models/transaction.js";
import jwt from "jsonwebtoken";
import handleResponse from "../utils/helper.js";
import { normalizeUiLanguage } from "../constants/languages.js";
import {
    issueCustomerOtp,
    sanitizeCustomer,
    verifyCustomerOtpCode,
} from "../services/otpAuthService.js";
import {
    sendLoginOtpSchema,
    sendSignupOtpSchema,
    validateSchema,
    verifyOtpSchema,
} from "../validation/customerAuthValidation.js";
import { uploadToCloudinary } from "../services/mediaService.js";
import logger from "../services/logger.js";

const generateToken = (customer) =>
    jwt.sign(
        { id: customer._id, role: "customer" },
        process.env.JWT_SECRET,
        { expiresIn: process.env.CUSTOMER_JWT_EXPIRES_IN || "365d" }
    );

/* ===============================
   SIGNUP – Send OTP
================================ */
export const signupCustomer = async (req, res) => {
    try {
        const payload = validateSchema(sendSignupOtpSchema, req.body || {});

        await issueCustomerOtp({
            name: payload.name,
            rawPhone: payload.phone,
            flow: "signup",
            ipAddress: req.ip,
            dob: payload.dob,
            bloodGroup: payload.bloodGroup,
        });

        return handleResponse(res, 200, "If the number is eligible, OTP has been sent");
    } catch (error) {
        return handleResponse(res, error.statusCode || 500, error.message);
    }
};

/* ===============================
   LOGIN – Send OTP
================================ */
export const loginCustomer = async (req, res) => {
    try {
        const payload = validateSchema(sendLoginOtpSchema, req.body || {});

        await issueCustomerOtp({
            rawPhone: payload.phone,
            flow: "login",
            ipAddress: req.ip,
        });

        return handleResponse(res, 200, "If the number is eligible, OTP has been sent");
    } catch (error) {
        return handleResponse(res, error.statusCode || 500, error.message);
    }
};

/* ===============================
   VERIFY OTP – Login / Signup
================================ */
export const verifyCustomerOTP = async (req, res) => {
    try {
        const payload = validateSchema(verifyOtpSchema, req.body || {});
        const customer = await verifyCustomerOtpCode({
            rawPhone: payload.phone,
            otp: payload.otp,
            ipAddress: req.ip,
        });
        const token = generateToken(customer);

        let sanitized = sanitizeCustomer(customer);
        try {
            const { getCustomerBalance } = await import("../services/finance/walletService.js");
            const balance = await getCustomerBalance(customer._id);
            sanitized = { ...sanitized, walletBalance: balance || 0 };
        } catch (e) {
            // fallback if wallet service fails
        }

        return handleResponse(
            res,
            200,
            "Login successful",
            {
                token,
                customer: sanitized,
            }
        );
    } catch (error) {
        return handleResponse(res, error.statusCode || 500, error.message);
    }
};

/* ===============================
   GET PROFILE
================================ */
export const getCustomerProfile = async (req, res) => {
    try {
        const customer = await Customer.findById(req.user.id).lean();
        if (!customer) {
            return handleResponse(res, 404, "Customer not found");
        }

        try {
            const { getCustomerBalance } = await import("../services/finance/walletService.js");
            const balance = await getCustomerBalance(customer._id);
            customer.walletBalance = balance || 0;
        } catch (e) {
            // fallback if wallet service fails
            customer.walletBalance = customer.walletBalance || 0;
        }

        return handleResponse(res, 200, "Profile fetched successfully", customer);
    } catch (error) {
        return handleResponse(res, 500, error.message);
    }
};

/* ===============================
   UPDATE PROFILE
================================ */

export const updateCustomerProfile = async (req, res) => {
    try {
        const { name, email, addresses, dob, notificationsEnabled, avatar, bio, preferredLanguage } = req.body;

        const customer = await Customer.findById(req.user.id);
        if (!customer) {
            return handleResponse(res, 404, "Customer not found");
        }

        if (name !== undefined) customer.name = name;
        if (email !== undefined) {
            const cleanEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
            if (cleanEmail) {
                const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
                if (!emailRegex.test(cleanEmail)) {
                    return handleResponse(res, 400, "Please provide a valid email address");
                }
                const existingUser = await Customer.findOne({
                    email: cleanEmail,
                    _id: { $ne: req.user.id }
                });
                if (existingUser) {
                    return handleResponse(res, 400, "This email address is already in use by another account");
                }
                customer.email = cleanEmail;
            } else {
                customer.email = undefined;
            }
        }
        if (addresses !== undefined) customer.addresses = addresses;
        if (dob !== undefined) customer.dob = dob;
        if (avatar !== undefined) {
            const avatarStr = typeof avatar === "string" ? avatar.trim() : "";
            if (avatarStr.startsWith("data:image/")) {
                const matches = avatarStr.match(/^data:([A-Za-z-+/]+);base64,(.+)$/);
                if (matches) {
                    const mimeType = matches[1];
                    const buffer = Buffer.from(matches[2], "base64");

                    // Validate max 5 MB size limit
                    if (buffer.length > 5 * 1024 * 1024) {
                        return handleResponse(res, 400, "Image size must be up to 5 MB");
                    }

                    try {
                        const uploadedUrl = await uploadToCloudinary(buffer, "users/avatars", {
                            mimeType,
                            resourceType: "image",
                        });
                        customer.avatar = uploadedUrl;
                    } catch (uploadErr) {
                        logger.error("Cloudinary upload failed for avatar, storing compressed string fallback", {
                            error: uploadErr.message,
                        });
                        customer.avatar = avatarStr;
                    }
                } else {
                    customer.avatar = avatarStr;
                }
            } else {
                customer.avatar = avatarStr || undefined;
            }
        }
        if (bio !== undefined) customer.bio = bio;
        if (preferredLanguage !== undefined) {
            const lang = normalizeUiLanguage(preferredLanguage);
            if (!lang) {
                return handleResponse(res, 400, "Unsupported language");
            }
            customer.preferredLanguage = lang;
        }

        await customer.save();

        return handleResponse(res, 200, "Profile updated successfully", customer);
    } catch (error) {
        if (error.code === 11000 && error.keyPattern?.email) {
            return handleResponse(res, 400, "This email address is already in use by another account");
        }
        return handleResponse(res, 500, error.message);
    }
};

/* ===============================
   GET WALLET TRANSACTIONS
================================ */
export const getCustomerTransactions = async (req, res) => {
    try {
        const customerId = req.user.id;
        const { page = 1, limit = 20 } = req.query;
        const skip = (Math.max(1, parseInt(page, 10)) - 1) * Math.min(50, Math.max(1, parseInt(limit, 10)));
        const perPage = Math.min(50, Math.max(1, parseInt(limit, 10)));

        const [transactions, total] = await Promise.all([
            Transaction.find({ user: customerId, userModel: "User" })
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(perPage)
                .populate("order", "orderId")
                .lean(),
            Transaction.countDocuments({ user: customerId, userModel: "User" }),
        ]);

        const items = transactions.map((t) => ({
            _id: t._id,
            type: t.type === "Refund" ? "credit" : "debit",
            title: t.type === "Refund" ? "Refund" : t.type,
            amount: Math.abs(t.amount),
            date: t.createdAt,
            reference: t.reference,
            orderId: t.order?.orderId,
        }));

        return handleResponse(res, 200, "Transactions fetched", {
            items,
            total,
            page: parseInt(page, 10),
            totalPages: Math.ceil(total / perPage) || 1,
        });
    } catch (error) {
        return handleResponse(res, 500, error.message);
    }
};

export const requestWalletWithdrawal = async (req, res) => {
    try {
        const { amount, method, details } = req.body;
        if (!amount || amount <= 0) {
            return handleResponse(res, 400, "Invalid withdrawal amount");
        }
        if (!method || !["UPI", "BANK_ACCOUNT"].includes(method)) {
            return handleResponse(res, 400, "Invalid withdrawal method");
        }
        if (!details) {
            return handleResponse(res, 400, "Withdrawal details are required");
        }

        const { requestCustomerWithdrawal } = await import("../services/finance/walletService.js");
        const payout = await requestCustomerWithdrawal(req.user.id, amount, method, details);

        return handleResponse(res, 200, "Withdrawal request submitted successfully", payout);
    } catch (error) {
        if (error.message === "Insufficient wallet balance") {
            return handleResponse(res, 400, error.message);
        }
        return handleResponse(res, 500, error.message);
    }
};

/* ===============================
   DELETE ACCOUNT
================================ */
export const deleteCustomerAccount = async (req, res) => {
    try {
        const customer = await Customer.findById(req.user.id);
        if (!customer) {
            return handleResponse(res, 404, "Customer not found");
        }

        customer.isDeleted = true;
        customer.isActive = false; // optional, but good for soft delete
        await customer.save();

        return handleResponse(res, 200, "Account deleted successfully");
    } catch (error) {
        return handleResponse(res, 500, error.message);
    }
};
