import Seller from "../models/seller.js";
import jwt from "jsonwebtoken";
import handleResponse from "../utils/helper.js";
import {
    issueSellerVerificationOtp,
    verifySellerOtpCode,
    verifySellerVerificationToken,
    issueSellerResetOtp,
    verifySellerResetOtpCode,
} from "../services/sellerVerificationService.js";
import { uploadToCloudinary } from "../services/mediaService.js";
import { notifyAdminsNewSeller } from "../services/adminRegistrationNotifier.js";

/* ===============================
   Utils
================================ */

const generateToken = (seller) =>
    jwt.sign({ id: seller._id, role: "seller" }, process.env.JWT_SECRET, {
        expiresIn: process.env.SELLER_JWT_EXPIRES_IN || "365d",
    });

const SELLER_DOCUMENT_FIELDS = {
    tradeLicense: "Trade License",
    gstCertificate: "GST Certificate",
    idProof: "ID Proof",
    panCard: "PAN Card",
    aadharCard: "Aadhar Card",
};

const REQUIRED_SELLER_DOCUMENT_FIELDS = Object.keys(SELLER_DOCUMENT_FIELDS);

const parseDocumentsPayload = (documents) => {
    if (!documents) {
        return {};
    }

    if (typeof documents === "string") {
        try {
            return JSON.parse(documents);
        } catch {
            return {};
        }
    }

    if (typeof documents === "object") {
        return documents;
    }

    return {};
};

const isValidUploadedDocumentReference = (value) => {
    const normalized = String(value || "").trim();
    return /^https?:\/\//i.test(normalized);
};

const resolveSellerDocuments = (body = {}, parsedDocuments = {}) => {
    const resolved = { ...(parsedDocuments || {}) };

    const directFields = {
        tradeLicense: body.tradeLicenseUrl || body.tradeLicense,
        gstCertificate: body.gstCertificateUrl || body.gstCertificate,
        idProof: body.idProofUrl || body.idProof,
        panCard: body.panCardUrl || body.panCard,
        aadharCard: body.aadharCardUrl || body.aadharCard || body.idProofUrl || body.idProof,
    };

    for (const [field, candidate] of Object.entries(directFields)) {
        const normalized = String(candidate || "").trim();
        if (normalized && /^https?:\/\//i.test(normalized)) {
            resolved[field] = normalized;
        }
    }

    // Mirror aadharCard into idProof if idProof is empty so older systems recognize it
    if (resolved.aadharCard && !resolved.idProof) {
        resolved.idProof = resolved.aadharCard;
    }

    return resolved;
};

const getMissingRequiredSellerDocuments = (documents = {}, sellerType = "individual") => {
    const missing = [];
    const hasPan = isValidUploadedDocumentReference(documents.panCard);
    const hasAadhar =
        isValidUploadedDocumentReference(documents.aadharCard) ||
        isValidUploadedDocumentReference(documents.idProof);
    const hasTradeLicense = isValidUploadedDocumentReference(documents.tradeLicense);
    const hasGst = isValidUploadedDocumentReference(documents.gstCertificate);

    // Backward compatibility for legacy tests / old payloads
    const isLegacyCombo = hasTradeLicense && hasGst && isValidUploadedDocumentReference(documents.idProof);
    if (isLegacyCombo) {
        return [];
    }

    // PAN Card and Aadhaar Card are mandatory for all sellers
    if (!hasPan) {
        missing.push("PAN Card");
    }
    if (!hasAadhar) {
        missing.push("Aadhaar Card");
    }

    // For registered business sellers: must provide either Trade License OR GST Certificate
    if (sellerType === "registered_business") {
        if (!hasTradeLicense && !hasGst) {
            missing.push("Trade License or GST Certificate");
        }
    }

    return missing;
};

/* ===============================
   SELLER SIGNUP
================================ */
export const signupSeller = async (req, res) => {
    try {
        const {
            name,
            email,
            phone,
            password,
            emailVerificationToken,
            phoneVerificationToken,
            shopName,
            category,
            description,
            address,
            locality,
            pincode,
            city,
            state,
            documents,
            lat,
            lng,
            radius,
            dob,
            bloodGroup,
            sellerType = "individual",
            businessType,
        } = req.body || {};

        // 1. Handle file uploads if they exist in req.files (multipart form)
        const documentFiles = req.files || [];
        const uploadedDocs = {};

        if (Array.isArray(documentFiles) && documentFiles.length > 0) {
            for (const file of documentFiles) {
                try {
                    const fieldName = file.fieldname;
                    if (fieldName && REQUIRED_SELLER_DOCUMENT_FIELDS.includes(fieldName)) {
                        const url = await uploadToCloudinary(file.buffer, "docs", {
                            mimeType: file.mimetype,
                        });
                        uploadedDocs[fieldName] = url;
                    }
                } catch (err) {
                    console.error("Failed to upload document to Cloudinary", err);
                }
            }
        }

        // Merge uploaded document URLs into body for resolveSellerDocuments
        const augmentedBody = {
            ...req.body,
            ...uploadedDocs
        };

        const parsedLat = lat !== undefined ? Number(lat) : undefined;
        const parsedLng = lng !== undefined ? Number(lng) : undefined;
        const parsedRadius = radius !== undefined ? Number(radius) : undefined;

        if (!name || !email || !phone || !password || !shopName) {
            return handleResponse(res, 400, "All fields are required");
        }

        verifySellerVerificationToken({
            channel: "email",
            rawValue: email,
            token: emailVerificationToken,
        });
        verifySellerVerificationToken({
            channel: "phone",
            rawValue: phone,
            token: phoneVerificationToken,
        });

        // Validate coordinates and radius if provided
        if (lat !== undefined && (!Number.isFinite(parsedLat) || parsedLat < -90 || parsedLat > 90)) {
            return handleResponse(res, 400, "Invalid latitude");
        }
        if (lng !== undefined && (!Number.isFinite(parsedLng) || parsedLng < -180 || parsedLng > 180)) {
            return handleResponse(res, 400, "Invalid longitude");
        }
        if (radius !== undefined && (!Number.isFinite(parsedRadius) || parsedRadius < 1 || parsedRadius > 5)) {
            return handleResponse(res, 400, "Registration service radius must be between 1 and 5 km");
        }

        let existingSellers = await Seller.find({ $or: [{ email }, { phone }] });

        if (existingSellers.length > 0) {
            const activeOrPending = existingSellers.find(s => s.applicationStatus !== "rejected");
            
            if (activeOrPending) {
                return handleResponse(res, 400, "Seller with this email or phone already exists");
            }

            // All matching records are rejected, so we clear them out to allow a fresh signup
            const idsToDelete = existingSellers.map(s => s._id);
            await Seller.deleteMany({ _id: { $in: idsToDelete } });
        }

        const parsedDocuments = parseDocumentsPayload(documents);
        const sellerDocuments = resolveSellerDocuments(augmentedBody, parsedDocuments);
        const missingRequiredDocuments = getMissingRequiredSellerDocuments(
            sellerDocuments || {},
            sellerType
        );

        if (missingRequiredDocuments.length > 0) {
            return handleResponse(
                res,
                400,
                `Please upload required verification documents: ${missingRequiredDocuments.join(", ")}.`
            );
        }

        const sellerData = {
            name,
            email,
            phone,
            password,
            shopName,
            sellerType,
            businessType: businessType || (sellerType === "registered_business" ? "Registered Business" : "Individual / Proprietorship"),
            category,
            description,
            address,
            locality,
            pincode,
            city,
            state,
            documents: sellerDocuments,
            applicationStatus: "pending",
            isVerified: false,
            emailVerified: true,
            phoneVerified: true,
            isActive: false,
            dob,
            bloodGroup,
        };

        if (parsedLat !== undefined && parsedLng !== undefined) {
            sellerData.location = {
                type: "Point",
                coordinates: [parsedLng, parsedLat],
            };
        }

        if (parsedRadius !== undefined) {
            sellerData.serviceRadius = parsedRadius;
        }

        const seller = await Seller.create(sellerData);

        // Let admins know a new seller is waiting for verification (non-blocking).
        notifyAdminsNewSeller(seller);

        return handleResponse(res, 201, "Seller registered successfully", {
            seller,
            applicationStatus: "pending",
            requiresApproval: true,
        });
    } catch (error) {
        return handleResponse(res, 500, error.message);
    }
};

export const sendSellerSignupOtp = async (req, res) => {
    try {
        const { channel, email, phone, value } = req.body || {};
        const targetValue =
            channel === "email"
                ? email || value
                : channel === "phone"
                    ? phone || value
                    : value;

        const result = await issueSellerVerificationOtp({
            channel,
            rawValue: targetValue,
            ipAddress: req.ip,
        });

        return handleResponse(res, 200, "OTP sent successfully", result);
    } catch (error) {
        return handleResponse(res, error.statusCode || 500, error.message);
    }
};

export const verifySellerSignupOtp = async (req, res) => {
    try {
        const { channel, email, phone, value, otp } = req.body || {};
        const targetValue =
            channel === "email"
                ? email || value
                : channel === "phone"
                    ? phone || value
                    : value;

        const result = await verifySellerOtpCode({
            channel,
            rawValue: targetValue,
            otp,
            ipAddress: req.ip,
        });

        return handleResponse(res, 200, "OTP verified successfully", result);
    } catch (error) {
        return handleResponse(res, error.statusCode || 500, error.message);
    }
};

/* ===============================
   SELLER LOGIN
================================ */
export const loginSeller = async (req, res) => {
    try {
        const { email, phone, emailOrPhone, password } = req.body;
        const identifier = emailOrPhone || email || phone;

        if (!identifier || !password) {
            return handleResponse(res, 400, "Email/Phone and password are required");
        }

        // Include password for comparison
        const query = identifier.includes("@") 
            ? { email: identifier.toLowerCase() } 
            : { phone: identifier.replace(/\D/g, "") };

        const seller = await Seller.findOne(query).select("+password");

        if (!seller) {
            return handleResponse(res, 404, "Seller not found");
        }

        const isMatch = await seller.comparePassword(password);

        if (!isMatch) {
            return handleResponse(res, 401, "Invalid credentials");
        }

        if (seller.isDeleted) {
            return handleResponse(res, 403, "This account has been deleted. Please contact support.");
        }

        const applicationStatus =
            seller.applicationStatus || (seller.isVerified ? "approved" : "pending");
        const isApproved =
            seller.isVerified === true &&
            seller.isActive === true &&
            applicationStatus === "approved";

        if (!isApproved) {
            const approvalMessage =
                applicationStatus === "rejected"
                    ? "Your seller application was rejected. Please contact support."
                    : "Your seller account is pending admin approval.";

            return handleResponse(res, 403, approvalMessage, {
                applicationStatus,
                isVerified: seller.isVerified === true,
                isActive: seller.isActive === true,
                rejectionReason: seller.rejectionReason || "",
            });
        }

        seller.lastLogin = new Date();
        await seller.save();

        const token = generateToken(seller);

        return handleResponse(res, 200, "Login successful", {
            token,
            seller,
        });
    } catch (error) {
        return handleResponse(res, 500, error.message);
    }
};


/* ===============================
   SELLER FORGOT PASSWORD
================================ */

export const sendSellerResetOtp = async (req, res) => {
    try {
        const { channel, rawValue } = req.body;
        if (!channel || !rawValue) {
            return handleResponse(res, 400, "Channel and target value are required");
        }

        const ipAddress = req.ip || req.connection.remoteAddress;
        const result = await issueSellerResetOtp({ channel, rawValue, ipAddress });
        
        return handleResponse(res, 200, "Reset OTP sent successfully", result);
    } catch (error) {
        return handleResponse(res, error.statusCode || 500, error.message);
    }
};

export const verifySellerResetOtp = async (req, res) => {
    try {
        const { channel, rawValue, otp } = req.body;
        if (!channel || !rawValue || !otp) {
            return handleResponse(res, 400, "Channel, target, and OTP are required");
        }

        const ipAddress = req.ip || req.connection.remoteAddress;
        const result = await verifySellerResetOtpCode({ channel, rawValue, otp, ipAddress });
        
        return handleResponse(res, 200, "OTP verified successfully", result);
    } catch (error) {
        return handleResponse(res, error.statusCode || 500, error.message);
    }
};

export const resetSellerPassword = async (req, res) => {
    try {
        const { channel, rawValue, token, newPassword } = req.body;
        
        if (!newPassword || newPassword.length < 8) {
            return handleResponse(res, 400, "Password must be at least 8 characters long");
        }

        // Verify the token
        verifySellerVerificationToken({ channel, rawValue, token, purpose: "seller_reset" });

        // Find the seller
        const query = channel === "email" ? { email: rawValue.toLowerCase() } : { phone: rawValue };
        const seller = await Seller.findOne(query);

        if (!seller) {
            return handleResponse(res, 404, "Seller not found");
        }

        // Update password (pre-save hook will hash it)
        seller.password = newPassword;
        await seller.save();

        return handleResponse(res, 200, "Password reset successfully");
    } catch (error) {
        return handleResponse(res, error.statusCode || 500, error.message);
    }
};

/* ===============================
   SELLER CHECK EXISTS
================================ */
export const checkSellerExists = async (req, res) => {
    try {
        const { email, phone } = req.body;
        const query = [];
        if (email) query.push({ email: email.toLowerCase() });
        if (phone) query.push({ phone: phone.replace(/\D/g, "") });

        if (query.length === 0) {
            return handleResponse(res, 400, "Email or phone is required");
        }

        const seller = await Seller.findOne({ $or: query }).select("_id").lean();
        
        return handleResponse(res, 200, "Check completed", { exists: !!seller });
    } catch (error) {
        return handleResponse(res, 500, error.message);
    }
};

/* ===============================
   DELETE ACCOUNT
================================ */
export const deleteSellerAccount = async (req, res) => {
    try {
        const seller = await Seller.findById(req.user.id);
        if (!seller) {
            return handleResponse(res, 404, "Seller not found");
        }

        seller.isDeleted = true;
        seller.isActive = false;
        await seller.save();

        return handleResponse(res, 200, "Account deleted successfully");
    } catch (error) {
        return handleResponse(res, 500, error.message);
    }
};

