import mongoose from "mongoose";
import { normalizePhoneNumber } from "../utils/phone.js";

const addressSchema = new mongoose.Schema({
    label: {
        type: String,
        enum: ["home", "work", "other"],
        default: "home",
    },
    fullAddress: {
        type: String,
        required: true,
    },
    formattedAddress: String,
    placeId: String,
    landmark: String,
    city: String,
    state: String,
    pincode: String,
    location: {
        lat: Number,
        lng: Number,
    },
});

const userSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            trim: true,
        },
        
        avatar: {
            type: String,
        },

        email: {
            type: String,
            lowercase: true,
            trim: true,
            set: (val) => (val && typeof val === "string" && val.trim() ? val.trim().toLowerCase() : undefined),
            unique: true,
            sparse: true, // phone login users ke liye
        },

        phone: {
            type: String,
            required: true,
            unique: true,
            trim: true,
        },

        password: {
            type: String,
            select: false, // response me password na aaye
        },

        dob: {
            type: String,
            trim: true,
        },

        bloodGroup: {
            type: String,
            trim: true,
        },

        bio: {
            type: String,
            trim: true,
        },

        role: {
            type: String,
            enum: ["user", "admin", "delivery", "seller"],
            default: "user",
        },

        isVerified: {
            type: Boolean,
            default: false,
        },

        otp: {
            type: String,
            select: false,
        },

        otpExpiry: {
            type: Date,
            select: false,
        },

        otpHash: {
            type: String,
            select: false,
        },

        otpExpiresAt: {
            type: Date,
            select: false,
        },

        otpFailedAttempts: {
            type: Number,
            default: 0,
            select: false,
        },

        otpLockedUntil: {
            type: Date,
            select: false,
        },

        otpLastSentAt: {
            type: Date,
            select: false,
        },

        otpSessionVersion: {
            type: Number,
            default: 0,
            select: false,
        },

        addresses: [addressSchema],

        /**
         * @deprecated Phase 4 (P4-7). Use the canonical
         * `Wallet({ownerType:"CUSTOMER", ownerId:<userId>}).availableBalance`
         * via `walletService.getCustomerBalance(userId)` instead.
         *
         * This field remains as a denormalised read-cache for
         * frontend backwards compatibility. Every Wallet credit / debit
         * for a customer now $inc's this field in the same Mongo session
         * (Phase 4 P4-3) so the two stay aligned. Will be removed in
         * Phase 7 after every read site has migrated.
         */
        walletBalance: {
            type: Number,
            default: 0,
        },

        isActive: {
            type: Boolean,
            default: true,
        },

        /**
         * When true, the customer app never asks for live location for this
         * account and always uses the first saved address instead.
         * Set directly in the DB for test/demo accounts only (not editable
         * through the profile API).
         */
        useFixedLocation: {
            type: Boolean,
            default: false,
        },

        isDeleted: {
            type: Boolean,
            default: false,
        },

        lastLogin: Date,

        notificationsEnabled: {
            type: Boolean,
            default: true,
        },

        // Customer-panel UI language (ISO 639-1 code, e.g. "en", "hi", "gu").
        // Intentionally no default: an unset value means "the customer has not
        // chosen yet", which lets the frontend fall back to the device-local
        // choice instead of overwriting it with English.
        preferredLanguage: {
            type: String,
            trim: true,
            lowercase: true,
        },
    },
    {
        timestamps: true,
    }
);

userSchema.index({ role: 1, isActive: 1 });

userSchema.pre("validate", function(next) {
    if (this.phone) {
        this.phone = normalizePhoneNumber(this.phone);
    }
    if (this.email === "" || (typeof this.email === "string" && !this.email.trim())) {
        this.email = undefined;
    }
    next();
});

userSchema.pre("findOneAndUpdate", function(next) {
    const update = this.getUpdate();
    if (update) {
        if (update.email === "" || (typeof update.email === "string" && !update.email.trim())) {
            delete update.email;
            if (!update.$unset) update.$unset = {};
            update.$unset.email = 1;
        }
        if (update.$set) {
            if (update.$set.email === "" || (typeof update.$set.email === "string" && !update.$set.email.trim())) {
                delete update.$set.email;
                if (!update.$unset) update.$unset = {};
                update.$unset.email = 1;
            }
        }
    }
    next();
});

// Phase 4 P4-8 — reverse virtual to the canonical Wallet document.
//
// Usage:
//   const user = await User.findById(id).populate("wallet");
//   user.wallet.availableBalance  // canonical
//
// This is opt-in via .populate() — existing queries that don't reference
// `wallet` see zero behavioural change.
userSchema.virtual("wallet", {
    ref: "Wallet",
    localField: "_id",
    foreignField: "ownerId",
    justOne: true,
    match: { ownerType: "CUSTOMER" },
});

// Make sure virtuals surface in `.toJSON()` / `.toObject()` so the
// frontend can read them once it migrates.
userSchema.set("toJSON", { virtuals: true });
userSchema.set("toObject", { virtuals: true });

export default mongoose.model("User", userSchema);
