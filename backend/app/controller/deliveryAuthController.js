import Delivery from "../models/delivery.js";
import { normalizeUiLanguage } from "../constants/languages.js";
import jwt from "jsonwebtoken";
import handleResponse from "../utils/helper.js";
import { sendSmsIndiaHubOtp } from "../services/smsIndiaHubService.js";
import { generateOTP, useRealSMS } from "../utils/otp.js";
import { uploadToCloudinary } from "../services/mediaService.js";
import { fetchDocumentForAdmin } from "../services/adminDocumentProxyService.js";
import {
  buildDocumentUrl,
  deleteServerDocumentFile,
} from "../services/serverDocumentStorageService.js";
import { notifyAdminsNewDeliveryPartner } from "../services/adminRegistrationNotifier.js";
import { clearRiderPresence } from "../services/firebaseService.js";
import {
  issueDeliveryPhoneOtp,
  verifyDeliveryPhoneOtp,
  verifyDeliveryPhoneToken,
} from "../services/deliveryVerificationService.js";

const generateToken = (delivery) =>
    jwt.sign(
        { id: delivery._id, role: "delivery" },
        process.env.JWT_SECRET,
        { expiresIn: process.env.DELIVERY_JWT_EXPIRES_IN || "365d" }
    );

/* ===============================
   SIGNUP – Send OTP
================================ */
export const signupDelivery = async (req, res) => {
    try {
        const {
            name, phone, vehicleType,
            email, address, vehicleNumber,
            drivingLicenseNumber,
            accountHolder, accountNumber, ifsc,
            dob, bloodGroup
        } = req.body;

        if (!name || !phone) {
            return handleResponse(res, 400, "Name and phone are required");
        }

        let delivery = await Delivery.findOne({ phone });

        if (delivery && delivery.isVerified) {
            return handleResponse(res, 400, "This mobile number is already registered. Please sign in instead.");
        }

        // If a phone verification token from the inline step-1 verify flow is provided,
        // skip the separate OTP step and create the account immediately.
        const { phoneVerificationToken } = req.body;
        const hasPreVerifiedPhone = !!phoneVerificationToken;
        if (hasPreVerifiedPhone) {
            try {
                verifyDeliveryPhoneToken({ phone, token: phoneVerificationToken });
            } catch (tokenErr) {
                return handleResponse(res, 400, tokenErr.message);
            }
        }

        let otp = generateOTP();
        if (phone === "6268423925" || phone === "+916268423925" || phone === "9111966732" || phone === "+919111966732" || phone === "8982292201" || phone === "+918982292201") {
            otp = "1234";
        }

        let aadharUrl = delivery?.documents?.aadhar || "";

        let panUrl = delivery?.documents?.pan || "";
        let dlUrl = delivery?.documents?.drivingLicense || "";
        let profileImageUrl = delivery?.profileImage || "";

        // Handle File Uploads via Multer
        if (req.files && Array.isArray(req.files)) {
            for (const file of req.files) {
                if (file.fieldname === "profileImage") {
                    const docUrl = file.filename
                        ? buildDocumentUrl(req, `/uploads/documents/delivery/${file.filename}`)
                        : await uploadToCloudinary(file.buffer, "delivery/profiles");
                    profileImageUrl = docUrl;
                } else if (file.fieldname === "aadhar") {
                    const docUrl = file.filename
                        ? buildDocumentUrl(req, `/uploads/documents/delivery/${file.filename}`)
                        : await uploadToCloudinary(file.buffer, "delivery/documents");
                    aadharUrl = docUrl;
                } else if (file.fieldname === "pan") {
                    const docUrl = file.filename
                        ? buildDocumentUrl(req, `/uploads/documents/delivery/${file.filename}`)
                        : await uploadToCloudinary(file.buffer, "delivery/documents");
                    panUrl = docUrl;
                } else if (file.fieldname === "dl") {
                    const docUrl = file.filename
                        ? buildDocumentUrl(req, `/uploads/documents/delivery/${file.filename}`)
                        : await uploadToCloudinary(file.buffer, "delivery/documents");
                    dlUrl = docUrl;
                }
            }
        }

        const normalizedAadhar = String(req.body?.aadharUrl || req.body?.aadhar || "").trim();
        const normalizedPan = String(req.body?.panUrl || req.body?.pan || "").trim();
        const normalizedDl = String(
            req.body?.drivingLicenseUrl || req.body?.dlUrl || req.body?.dl || "",
        ).trim();
        const normalizedProfileImage = String(req.body?.profileImageUrl || req.body?.profileImage || "").trim();

        if (/^https?:\/\//i.test(normalizedAadhar)) aadharUrl = normalizedAadhar;
        if (/^https?:\/\//i.test(normalizedPan)) panUrl = normalizedPan;
        if (/^https?:\/\//i.test(normalizedDl)) dlUrl = normalizedDl;
        if (/^https?:\/\//i.test(normalizedProfileImage)) profileImageUrl = normalizedProfileImage;

        const deliveryData = {
            name,
            phone,
            vehicleType,
            email,
            address,
            vehicleNumber,
            drivingLicenseNumber,
            accountHolder,
            accountNumber,
            ifsc,
            dob,
            bloodGroup,
            profileImage: profileImageUrl,
            documents: {
                aadhar: aadharUrl,
                pan: panUrl,
                drivingLicense: dlUrl,
            },
            otp,
            otpExpiry: Date.now() + 5 * 60 * 1000,
        };

        if (!delivery) {
            delivery = await Delivery.create(deliveryData);
        } else {
            Object.assign(delivery, deliveryData);
            await delivery.save();
        }

        // If phone was pre-verified inline, skip SMS and return pendingApproval directly.
        if (hasPreVerifiedPhone) {
            notifyAdminsNewDeliveryPartner(delivery);
            return handleResponse(res, 200, "Registration submitted. Pending admin approval.", {
                pendingApproval: true,
            });
        }

        if (useRealSMS()) {
            if (phone === "6268423925" || phone === "+916268423925" || phone === "9111966732" || phone === "+919111966732" || phone === "8982292201" || phone === "+918982292201") {
                console.log(`[Mock SMS] Skipped SMS for test number ${phone}`);
            } else {
                await sendSmsIndiaHubOtp({ phone, otp });
            }
        }

        return handleResponse(res, 200, "OTP sent successfully");
    } catch (error) {
        return handleResponse(res, 500, error.message);
    }
};

/* ===============================
   LOGIN – Send OTP
================================ */
export const loginDelivery = async (req, res) => {
    try {
        const { phone } = req.body;

        if (!phone) {
            return handleResponse(res, 400, "Phone number is required");
        }

        const delivery = await Delivery.findOne({ phone });

        if (!delivery) {
            return handleResponse(res, 404, "Delivery partner not found");
        }
        if (delivery.isDeleted) {
            return handleResponse(res, 403, "Account has been deleted. Please contact support.");
        }
        if (!delivery.isVerified) {
            return handleResponse(res, 403, "Your application is still pending admin approval");
        }

        let otp = generateOTP();
        if (phone === "6268423925" || phone === "+916268423925" || phone === "9111966732" || phone === "+919111966732" || phone === "8982292201" || phone === "+918982292201") {
            otp = "1234";
        }

        delivery.otp = otp;
        delivery.otpExpiry = Date.now() + 5 * 60 * 1000;
        await delivery.save();

        if (useRealSMS()) {
            if (phone === "6268423925" || phone === "+916268423925" || phone === "9111966732" || phone === "+919111966732" || phone === "8982292201" || phone === "+918982292201") {
                console.log(`[Mock SMS] Skipped SMS for test number ${phone}`);
            } else {
                await sendSmsIndiaHubOtp({ phone, otp });
            }
        }

        return handleResponse(res, 200, "OTP sent successfully");
    } catch (error) {
        console.error("loginDelivery Error:", error);
        return handleResponse(res, 500, error.message, { stack: error.stack });
    }
};

/* ===============================
   VERIFY OTP
================================ */
export const verifyDeliveryOTP = async (req, res) => {
    try {
        const { phone, otp } = req.body;

        if (!phone || !otp) {
            return handleResponse(res, 400, "Phone and OTP are required");
        }

        const delivery = await Delivery.findOne({
            phone,
            otp,
            otpExpiry: { $gt: Date.now() },
        });

        if (!delivery) {
            return handleResponse(res, 400, "Invalid or expired OTP");
        }

        if (!delivery.isVerified) {
            // New signup OTP verification
            delivery.otp = undefined;
            delivery.otpExpiry = undefined;
            await delivery.save();
            // Registration is complete once the phone is verified; tell admins to review.
            notifyAdminsNewDeliveryPartner(delivery);
            return handleResponse(res, 200, "Phone verified successfully", {
                pendingApproval: true
            });
        }

        delivery.isOnline = true; // Auto-activate delivery boy on login
        delivery.otp = undefined;
        delivery.otpExpiry = undefined;
        delivery.lastLogin = new Date();

        await delivery.save();

        const token = generateToken(delivery);

        return handleResponse(res, 200, "Login successful", {
            token,
            delivery,
        });
    } catch (error) {
        return handleResponse(res, 500, error.message);
    }
};

/* ===============================
   GET PROFILE
================================ */
export const getDeliveryProfile = async (req, res) => {
    try {
        const delivery = await Delivery.findById(req.user.id);
        if (!delivery) {
            return handleResponse(res, 404, "Delivery partner not found");
        }
        return handleResponse(res, 200, "Profile fetched successfully", delivery);
    } catch (error) {
        return handleResponse(res, 500, error.message);
    }
};

/* ===============================
   UPDATE PROFILE
================================ */
export const updateDeliveryProfile = async (req, res) => {
    try {
        const { name, vehicleType, vehicleNumber, drivingLicenseNumber, currentArea, isOnline, accountHolder, accountNumber, ifsc, dob, email, bloodGroup, address, emergencyContacts, shareLiveLocation, profileVisibility, preferredLanguage } = req.body;

        const delivery = await Delivery.findById(req.user.id);
        if (!delivery) {
            return handleResponse(res, 404, "Delivery partner not found");
        }

        if (preferredLanguage !== undefined) {
            const lang = normalizeUiLanguage(preferredLanguage);
            if (!lang) {
                return handleResponse(res, 400, "Unsupported language");
            }
            delivery.preferredLanguage = lang;
        }
        if (name) delivery.name = name;
        if (vehicleType) delivery.vehicleType = vehicleType;
        if (vehicleNumber) delivery.vehicleNumber = vehicleNumber;
        if (drivingLicenseNumber) delivery.drivingLicenseNumber = drivingLicenseNumber;
        if (currentArea) delivery.currentArea = currentArea;
        if (accountHolder) delivery.accountHolder = accountHolder;
        if (accountNumber) delivery.accountNumber = accountNumber;
        if (ifsc) delivery.ifsc = ifsc;
        if (dob) delivery.dob = dob;
        if (email) delivery.email = email;
        if (bloodGroup) delivery.bloodGroup = bloodGroup;
        if (address) delivery.address = address;

        const profileImageBody = req.body?.profileImage || req.body?.profileImageUrl;
        if (profileImageBody && typeof profileImageBody === "string") {
            const trimmed = profileImageBody.trim();
            if (/^https?:\/\//i.test(trimmed)) {
                delivery.profileImage = trimmed;
            } else if (trimmed.startsWith("data:image/")) {
                const matches = trimmed.match(/^data:([A-Za-z-+/]+);base64,(.+)$/);
                if (matches) {
                    const mimeType = matches[1];
                    const buffer = Buffer.from(matches[2], "base64");
                    try {
                        const uploadedUrl = await uploadToCloudinary(buffer, "delivery/profiles", {
                            mimeType,
                            resourceType: "image",
                        });
                        delivery.profileImage = uploadedUrl;
                    } catch (uploadErr) {
                        console.error("Cloudinary upload failed for rider avatar:", uploadErr);
                    }
                }
            }
        }

        // Handle new privacy/safety fields
        if (shareLiveLocation !== undefined) delivery.shareLiveLocation = shareLiveLocation === 'true' || shareLiveLocation === true;
        if (profileVisibility !== undefined) delivery.profileVisibility = profileVisibility === 'true' || profileVisibility === true;
        if (emergencyContacts) {
            try {
                // If it comes as a stringified JSON from FormData, parse it
                delivery.emergencyContacts = typeof emergencyContacts === 'string' ? JSON.parse(emergencyContacts) : emergencyContacts;
            } catch (err) {
                console.error("Failed to parse emergencyContacts", err);
            }
        }

        if (req.files && Array.isArray(req.files)) {
            for (const file of req.files) {
                if (file.fieldname === "profileImage") {
                    const docUrl = file.filename
                        ? buildDocumentUrl(req, `/uploads/documents/delivery/${file.filename}`)
                        : await uploadToCloudinary(file.buffer, "delivery/profiles");
                    if (delivery.profileImage) await deleteServerDocumentFile(delivery.profileImage);
                    delivery.profileImage = docUrl;
                } else if (file.fieldname === "aadhar") {
                    if (!delivery.documents) delivery.documents = {};
                    const docUrl = file.filename
                        ? buildDocumentUrl(req, `/uploads/documents/delivery/${file.filename}`)
                        : await uploadToCloudinary(file.buffer, "delivery/documents");
                    if (delivery.documents?.aadhar) await deleteServerDocumentFile(delivery.documents.aadhar);
                    delivery.documents.aadhar = docUrl;
                } else if (file.fieldname === "pan") {
                    if (!delivery.documents) delivery.documents = {};
                    const docUrl = file.filename
                        ? buildDocumentUrl(req, `/uploads/documents/delivery/${file.filename}`)
                        : await uploadToCloudinary(file.buffer, "delivery/documents");
                    if (delivery.documents?.pan) await deleteServerDocumentFile(delivery.documents.pan);
                    delivery.documents.pan = docUrl;
                } else if (file.fieldname === "drivingLicense" || file.fieldname === "dl") {
                    if (!delivery.documents) delivery.documents = {};
                    const docUrl = file.filename
                        ? buildDocumentUrl(req, `/uploads/documents/delivery/${file.filename}`)
                        : await uploadToCloudinary(file.buffer, "delivery/documents");
                    if (delivery.documents?.drivingLicense) await deleteServerDocumentFile(delivery.documents.drivingLicense);
                    delivery.documents.drivingLicense = docUrl;
                } else if (file.fieldname === "policeClearance") {
                    if (!delivery.documents) delivery.documents = {};
                    delivery.documents.policeClearance = await uploadToCloudinary(file.buffer, "delivery/documents");
                } else if (file.fieldname === "bankPassbook") {
                    if (!delivery.documents) delivery.documents = {};
                    delivery.documents.bankPassbook = await uploadToCloudinary(file.buffer, "delivery/documents");
                }
            }
        }


        // Capture going-offline transition before the save so we know whether
        // to drop the rider's realtime presence nodes after the write.
        const wasOnline = delivery.isOnline === true;
        const willGoOffline =
            typeof isOnline !== 'undefined' && isOnline === false && wasOnline;
        if (typeof isOnline !== 'undefined') delivery.isOnline = isOnline;

        await delivery.save();

        // Fire-and-forget — never blocks the HTTP response. A failed cleanup
        // is also safe: the scheduled sweep job will pick it up on TTL.
        if (willGoOffline) {
            clearRiderPresence(String(delivery._id)).catch(() => { });
        }

        return handleResponse(res, 200, "Profile updated successfully", delivery);
    } catch (error) {
        return handleResponse(res, 500, error.message);
    }
};

/* ===============================
   UPDATE DOCUMENTS
================================ */

/* ===============================
   DELETE DELIVERY DOCUMENT
================================ */
export const deleteDeliveryDocument = async (req, res) => {
    try {
        const deliveryId = req.user.id;
        const { documentType } = req.params;

        let delivery = await Delivery.findById(deliveryId);
        if (!delivery) {
            return handleResponse(res, 404, "Delivery partner not found");
        }

        let deleted = false;
        if (delivery.pendingDocuments && delivery.pendingDocuments[documentType]) {
            const fileUrl = delivery.pendingDocuments[documentType];
            await deleteServerDocumentFile(fileUrl);
            delivery.pendingDocuments[documentType] = undefined;
            deleted = true;
        }

        if (delivery.documents && delivery.documents[documentType]) {
            const fileUrl = delivery.documents[documentType];
            await deleteServerDocumentFile(fileUrl);
            delivery.documents[documentType] = undefined;
            deleted = true;
        }

        if (!deleted) {
            return handleResponse(res, 404, "Document not found or already deleted");
        }

        await delivery.save();
        return handleResponse(res, 200, "Document deleted successfully from server", delivery);
    } catch (error) {
        console.error("Delete Delivery Document Error:", error);
        return handleResponse(res, 500, error.message || "Failed to delete document");
    }
};

/* ===============================
   VIEW DELIVERY DOCUMENT
================================ */
export const viewDeliveryDocument = async (req, res) => {
    try {
        const rawUrl = req.query.url;
        if (!rawUrl) {
            return handleResponse(res, 400, "Document URL is required");
        }

        const delivery = await Delivery.findById(req.user.id);
        if (!delivery) {
            return handleResponse(res, 404, "Delivery partner not found");
        }

        const { buffer, contentType, fileName } = await fetchDocumentForAdmin(rawUrl);

        res.setHeader("Content-Type", contentType);
        res.setHeader("Content-Disposition", `inline; filename="${fileName}"`);
        res.setHeader("Content-Length", buffer.length);
        res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
        return res.end(buffer);
    } catch (error) {
        console.error("View Delivery Document Error:", error);
        return handleResponse(res, error.statusCode || 500, error.message || "Failed to load document");
    }
};

/* ===============================
   UPDATE DELIVERY DOCUMENTS
================================ */
export const updateDeliveryDocuments = async (req, res) => {
    try {
        const deliveryId = req.user.id;

        let delivery = await Delivery.findById(deliveryId);
        if (!delivery) {
            return handleResponse(res, 404, "Delivery partner not found");
        }

        let pendingDocuments = delivery.pendingDocuments || {};
        
        let hasNewUploads = false;
        if (req.files && Array.isArray(req.files)) {
            for (const file of req.files) {
                let url = "";
                if (file.filename) {
                    url = buildDocumentUrl(req, `/uploads/documents/delivery/${file.filename}`);
                } else if (file.buffer) {
                    url = await uploadToCloudinary(file.buffer, "delivery/documents");
                }

                if (!url) continue;

                const fieldMap = {
                    aadhar: "aadhar",
                    pan: "pan",
                    drivingLicense: "drivingLicense",
                    dl: "drivingLicense",
                    rcBook: "rcBook",
                    policeClearance: "policeClearance",
                    bankPassbook: "bankPassbook",
                };
                const fieldKey = fieldMap[file.fieldname] || file.fieldname;

                // Delete previous pending document from server if replaced
                if (pendingDocuments[fieldKey]) {
                    try {
                        await deleteServerDocumentFile(pendingDocuments[fieldKey]);
                    } catch {
                        // ignore cleanup error
                    }
                }

                pendingDocuments[fieldKey] = url;
                hasNewUploads = true;
            }
        }

        if (hasNewUploads) {
            pendingDocuments.status = "pending";
            pendingDocuments.rejectionReason = "";
            delivery.pendingDocuments = pendingDocuments;
            if (typeof delivery.markModified === "function") {
                delivery.markModified("pendingDocuments");
            }
            await delivery.save();
        }

        return handleResponse(res, 200, "Documents submitted for verification", delivery);
    } catch (error) {
        console.error("Update Delivery Documents Error:", error);
        return handleResponse(res, 500, error.message || "Internal Server Error");
    }
};

/* ===============================
   UPDATE VEHICLE INFO
================================ */
export const updateDeliveryVehicleInfo = async (req, res) => {
    try {
        const deliveryId = req.user.id;
        const { vehicleType, vehicleNumber, drivingLicenseNumber } = req.body;

        let delivery = await Delivery.findById(deliveryId);
        if (!delivery) {
            return handleResponse(res, 404, "Delivery partner not found");
        }

        let pendingVehicleInfo = delivery.pendingVehicleInfo || {};
        
        pendingVehicleInfo = {
            ...pendingVehicleInfo,
            vehicleType: vehicleType || pendingVehicleInfo.vehicleType || delivery.vehicleType,
            vehicleNumber: vehicleNumber || pendingVehicleInfo.vehicleNumber || delivery.vehicleNumber,
            drivingLicenseNumber: drivingLicenseNumber || pendingVehicleInfo.drivingLicenseNumber || delivery.drivingLicenseNumber,
            status: "pending",
            rejectionReason: ""
        };

        delivery.pendingVehicleInfo = pendingVehicleInfo;
        await delivery.save();

        return handleResponse(res, 200, "Vehicle info submitted for verification", delivery);
    } catch (error) {
        console.error("Update Delivery Vehicle Info Error:", error);
        return handleResponse(res, 500, "Internal Server Error");
    }
};

/* ===============================
   INLINE PHONE VERIFICATION (signup step 1)
================================ */
export const sendDeliveryVerificationOtp = async (req, res) => {
    try {
        const { phone } = req.body;
        if (!phone) return handleResponse(res, 400, "Phone number is required");
        const result = await issueDeliveryPhoneOtp({ phone, ipAddress: req.ip });
        return handleResponse(res, 200, "OTP sent to your phone", result);
    } catch (error) {
        return handleResponse(res, error.statusCode || 500, error.message);
    }
};

export const verifyDeliveryVerificationOtp = async (req, res) => {
    try {
        const { phone, otp } = req.body;
        if (!phone || !otp) return handleResponse(res, 400, "Phone and OTP are required");
        const result = await verifyDeliveryPhoneOtp({ phone, otp, ipAddress: req.ip });
        return handleResponse(res, 200, "Phone verified successfully", result);
    } catch (error) {
        return handleResponse(res, error.statusCode || 500, error.message);
    }
};

/* ===============================
   DELETE ACCOUNT
================================ */
export const deleteDeliveryAccount = async (req, res) => {
    try {
        const delivery = await Delivery.findById(req.user.id);
        if (!delivery) {
            return handleResponse(res, 404, "Delivery partner not found");
        }

        delivery.isDeleted = true;
        delivery.isOnline = false;
        await delivery.save();

        clearRiderPresence(String(delivery._id)).catch(() => { });

        return handleResponse(res, 200, "Account deleted successfully");
    } catch (error) {
        return handleResponse(res, 500, error.message);
    }
};
