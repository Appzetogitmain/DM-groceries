import React, { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@core/context/AuthContext";
import { useSettings } from "@core/context/SettingsContext";
import { UserRole } from "@core/constants/roles";
import {
  Mail,
  Lock,
  User,
  Phone,
  ArrowRight,
  Store,
  ShoppingBag,
  TrendingUp,
  Rocket,
  Globe,
  MapPin,
  LayoutList,
  FileText,
  Upload,
  CheckCircle,
  Navigation,
  Loader2,
  Eye,
  EyeOff,
  Calendar,
  Droplets,
  Camera,
  Image as ImageIcon,
  Building2,
  ShieldCheck,
  X,
  AlertCircle,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import Lottie from "lottie-react";
import sellerAnimation from "../../../assets/INSTANT_6.json";
import { sellerApi } from "../services/sellerApi";
import MapPicker from "../../../shared/components/MapPicker";
import sellerLoginImg from "../../../assets/SellerLogin.png";
import ForgotPasswordModal from "../components/ForgotPasswordModal";
import { useTranslation } from "react-i18next";
import { useSellerLanguage } from "../i18n/SellerLanguageProvider";
import { getLanguageMeta } from "@/shared/i18n/languages";

const createInitialVerificationState = () => ({
  status: "idle",
  otp: "",
  token: "",
  isOtpVisible: false,
  isSending: false,
  isVerifying: false,
  verifiedValue: "",
  timer: 0,
});

const SELLER_DOCUMENT_CONFIG = [
  {
    id: "panCard",
    label: "PAN Card",
    description: "Personal or Company PAN Card (Image / PDF)",
  },
  {
    id: "aadharCard",
    label: "Aadhaar Card",
    description: "Government-issued Aadhaar Card (Image / PDF)",
  },
  {
    id: "tradeLicense",
    label: "Trade License",
    description: "Municipal Trade License / Shop & Establishment (Image / PDF)",
  },
  {
    id: "gstCertificate",
    label: "GST Certificate",
    description: "GST Registration Certificate REG-06 (Image / PDF)",
  },
];

const REQUIRED_DOCUMENT_CONFIG = SELLER_DOCUMENT_CONFIG;

const Auth = () => {
  const { t } = useTranslation();
  const { language, openLanguagePicker } = useSellerLanguage();
  const getInitialState = (key, defaultValue) => {
    const saved = sessionStorage.getItem(key);
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch (e) {
        return defaultValue;
      }
    }
    return defaultValue;
  };

  const [isLogin, setIsLogin] = useState(() => getInitialState('sellerAuth_isLogin', true));
  const [isLoading, setIsLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [signupStep, setSignupStep] = useState(() => getInitialState('sellerAuth_signupStep', 1));
  const [isMapOpen, setIsMapOpen] = useState(false);
  const [activeUploadDoc, setActiveUploadDoc] = useState(null);
  const [agreedToTerms, setAgreedToTerms] = useState(() => getInitialState('sellerAuth_agreedToTerms', false));
  const [isForgotPasswordOpen, setIsForgotPasswordOpen] = useState(false);
  const { login } = useAuth();
  const { settings } = useSettings();
  const navigate = useNavigate();
  const appName = settings?.appName || "App";
  const logoUrl = "/Logo.png";
  const [verifications, setVerifications] = useState({
    email: createInitialVerificationState(),
    phone: createInitialVerificationState(),
  });

  const [formData, setFormData] = useState(() => getInitialState('sellerAuth_formData', {
    email: "",
    password: "",
    name: "",
    shopName: "",
    phone: "",
    locality: "",
    pincode: "",
    city: "",
    state: "",
    category: "",
    description: "",
    lat: null,
    lng: null,
    radius: 5,
    address: "",
    dob: "",
    bloodGroup: "",
  }));

  React.useEffect(() => {
    sessionStorage.setItem('sellerAuth_isLogin', JSON.stringify(isLogin));
  }, [isLogin]);

  React.useEffect(() => {
    sessionStorage.setItem('sellerAuth_signupStep', JSON.stringify(signupStep));
  }, [signupStep]);

  React.useEffect(() => {
    sessionStorage.setItem('sellerAuth_formData', JSON.stringify(formData));
  }, [formData]);

  React.useEffect(() => {
    sessionStorage.setItem('sellerAuth_agreedToTerms', JSON.stringify(agreedToTerms));
  }, [agreedToTerms]);

  React.useEffect(() => {
    const timerId = setInterval(() => {
      setVerifications((prev) => {
        let changed = false;
        const next = { ...prev };
        if (next.email.timer > 0) {
          next.email = { ...next.email, timer: next.email.timer - 1 };
          changed = true;
        }
        if (next.phone.timer > 0) {
          next.phone = { ...next.phone, timer: next.phone.timer - 1 };
          changed = true;
        }
        return changed ? next : prev;
      });
    }, 1000);
    return () => clearInterval(timerId);
  }, []);

  const handleLocationSelect = (location) => {
    setFormData((prev) => ({
      ...prev,
      lat: location.lat,
      lng: location.lng,
      radius: Math.min(Number(location.radius) || 5, 5),
      address: location.address,
      locality: location.locality || prev.locality,
      pincode: location.pincode || prev.pincode,
      city: location.city || prev.city,
      state: location.state || prev.state,
    }));
  };

  const [documents, setDocuments] = useState({
    tradeLicense: null,
    gstCertificate: null,
    panCard: null,
    aadharCard: null,
  });

  const [sellerType, setSellerType] = useState(() =>
    getInitialState("sellerAuth_sellerType", "individual")
  );

  React.useEffect(() => {
    sessionStorage.setItem("sellerAuth_sellerType", JSON.stringify(sellerType));
  }, [sellerType]);

  const handleRemoveDocument = (e, docId) => {
    e.stopPropagation();
    setDocuments((prev) => ({ ...prev, [docId]: null }));
    const cameraInput = document.getElementById(`camera-${docId}`);
    if (cameraInput) cameraInput.value = "";
    const galleryInput = document.getElementById(`gallery-${docId}`);
    if (galleryInput) galleryInput.value = "";
    const pdfInput = document.getElementById(`pdf-${docId}`);
    if (pdfInput) pdfInput.value = "";
  };

  const getMissingRequiredDocuments = () => {
    const missing = [];
    if (!documents.panCard) {
      missing.push({ id: "panCard", label: t("sAuth.docs.panCard.label") });
    }
    if (!documents.aadharCard) {
      missing.push({ id: "aadharCard", label: t("sAuth.docs.aadharCard.label") });
    }
    if (sellerType === "registered_business") {
      if (!documents.tradeLicense && !documents.gstCertificate) {
        missing.push({
          id: "tradeLicense_or_gst",
          label: t("sAuth.docs.tradeOrGst"),
        });
      }
    }
    return missing;
  };

  const getDocumentStatusInfo = (docId) => {
    const isUploaded = Boolean(documents[docId]);
    if (isUploaded) {
      return {
        badgeText: t("sAuth.badge.uploaded"),
        badgeClass: "bg-emerald-100 text-emerald-800 border-emerald-300",
        isFulfilled: true,
      };
    }

    if (docId === "panCard" || docId === "aadharCard") {
      return {
        badgeText: t("sAuth.badge.mandatory"),
        badgeClass: "bg-rose-100 text-rose-800 border-rose-300",
        isFulfilled: false,
      };
    }

    if (sellerType === "individual") {
      return {
        badgeText: t("sAuth.badge.optionalIfAvailable"),
        badgeClass: "bg-slate-100 text-slate-600 border-slate-200",
        isFulfilled: true,
      };
    }

    // sellerType === 'registered_business'
    if (docId === "tradeLicense") {
      if (documents.gstCertificate) {
        return {
          badgeText: t("sAuth.badge.optionalGstProvided"),
          badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
          isFulfilled: true,
        };
      }
      return {
        badgeText: t("sAuth.badge.requiredEitherTradeOrGst"),
        badgeClass: "bg-amber-100 text-amber-800 border-amber-300",
        isFulfilled: false,
      };
    }

    if (docId === "gstCertificate") {
      if (documents.tradeLicense) {
        return {
          badgeText: t("sAuth.badge.optionalTradeProvided"),
          badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
          isFulfilled: true,
        };
      }
      return {
        badgeText: t("sAuth.badge.requiredEitherGstOrTrade"),
        badgeClass: "bg-amber-100 text-amber-800 border-amber-300",
        isFulfilled: false,
      };
    }

    return {
      badgeText: t("sAuth.badge.optional"),
      badgeClass: "bg-slate-100 text-slate-600 border-slate-200",
      isFulfilled: true,
    };
  };

  const getVerificationProgress = () => {
    const totalRequired = sellerType === "registered_business" ? 3 : 2;
    let fulfilledCount = 0;
    if (documents.panCard) fulfilledCount++;
    if (documents.aadharCard) fulfilledCount++;
    if (sellerType === "registered_business") {
      if (documents.tradeLicense || documents.gstCertificate) fulfilledCount++;
    }
    return {
      fulfilledCount,
      totalRequired,
      isComplete: fulfilledCount >= totalRequired,
    };
  };

  const handleCameraCapture = async (e, onFileCaptured) => {
    if (window.flutter_inappwebview && window.flutter_inappwebview.callHandler) {
      e.preventDefault();
      try {
        const response = await window.flutter_inappwebview.callHandler("openCamera");
        if (response && response.success) {
          const byteString = atob(response.base64);
          const ab = new ArrayBuffer(byteString.length);
          const ia = new Uint8Array(ab);
          for (let i = 0; i < byteString.length; i++) {
            ia[i] = byteString.charCodeAt(i);
          }
          const blob = new Blob([ab], { type: response.mimeType });
          const file = new File([blob], response.fileName || "camera_image.jpg", {
            type: response.mimeType,
          });
          onFileCaptured(file);
        }
      } catch (error) {
        console.error("Camera handler error:", error);
        toast.error(t("sAuth.cameraFailed"));
      }
    }
  };

  const updateVerificationState = (field, updates) => {
    setVerifications((prev) => ({
      ...prev,
      [field]: {
        ...prev[field],
        ...updates,
      },
    }));
  };

  const resetVerificationState = (field) => {
    setVerifications((prev) => ({
      ...prev,
      [field]: createInitialVerificationState(),
    }));
  };

  const getVerificationPayload = (field) => {
    const channel = field === "email" ? "email" : "phone";
    return channel === "email"
      ? { channel, email: formData.email }
      : { channel, phone: formData.phone };
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    if (name === "name") {
      // Owner name: only alphabets and spaces
      const cleaned = value.replace(/[^a-zA-Z\s]/g, "");
      setFormData({ ...formData, [name]: cleaned });
    } else if (name === "email") {
      // Business email: trim leading spaces, disallow spaces inside
      const cleaned = value.replace(/\s+/g, "").toLowerCase();
      if (cleaned !== formData.email) {
        resetVerificationState("email");
      }
      setFormData({ ...formData, [name]: cleaned });
    } else if (name === "phone") {
      // Contact number: only digits, max 10 characters
      const digitsOnly = value.replace(/[^0-9]/g, "").slice(0, 10);
      if (digitsOnly !== formData.phone) {
        resetVerificationState("phone");
      }
      setFormData({ ...formData, [name]: digitsOnly });
    } else if (name === "city" || name === "state") {
      // City & State: only alphabets and spaces
      const cleaned = value.replace(/[^a-zA-Z\s]/g, "");
      setFormData({ ...formData, [name]: cleaned });
    } else if (name === "pincode") {
      const digitsOnly = value.replace(/[^0-9]/g, "").slice(0, 6);
      setFormData({ ...formData, [name]: digitsOnly });
    } else if (name === "password") {
      // Password: allow any characters, min length 6
      setFormData({ ...formData, [name]: value });
    } else {
      setFormData({ ...formData, [name]: value });
    }
  };

  const handleDocumentChange = (e, docName) => {
    const file = e.target.files[0];
    if (!file) return;

    if (e.target.id.startsWith("pdf-")) {
      if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
        toast.error(t("sAuth.invalidPdf"));
        e.target.value = "";
        return;
      }
    } else if (e.target.id.startsWith("gallery-") || e.target.id.startsWith("camera-")) {
      if (!file.type.startsWith("image/")) {
        toast.error(t("sAuth.invalidImage"));
        e.target.value = "";
        return;
      }
    }

    setDocuments({ ...documents, [docName]: file });
  };

  const handleSendVerificationOtp = async (field) => {
    const currentValue = formData[field];
    const isEmailField = field === "email";

    if (
      (isEmailField &&
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(currentValue || "")) ||
      (!isEmailField && !/^[0-9]{10}$/.test(currentValue || ""))
    ) {
      toast.error(
        isEmailField
          ? t("sAuth.validEmailBeforeOtp")
          : t("sAuth.validPhoneBeforeOtp"),
      );
      return;
    }

    updateVerificationState(field, {
      isSending: true,
      isOtpVisible: true,
      otp: "",
      token: "",
      status: "sending",
    });

    try {
      await sellerApi.sendVerificationOtp(getVerificationPayload(field));
      updateVerificationState(field, {
        isSending: false,
        isOtpVisible: true,
        status: "otp-sent",
        timer: 60,
      });
      toast.success(
        isEmailField
          ? t("sAuth.otpSentEmail")
          : t("sAuth.otpSentPhone"),
      );
    } catch (error) {
      updateVerificationState(field, {
        isSending: false,
        status: "idle",
      });
      toast.error(error.response?.data?.message || t("sAuth.otpSendFailed"));
    }
  };

  const handleVerifyOtp = async (field) => {
    const verificationState = verifications[field];
    if (!/^\d{4}$/.test(verificationState.otp || "")) {
      toast.error(t("sAuth.enterValidOtp"));
      return;
    }

    updateVerificationState(field, {
      isVerifying: true,
    });

    try {
      const response = await sellerApi.verifyVerificationOtp({
        ...getVerificationPayload(field),
        otp: verificationState.otp,
      });
      const verificationToken =
        response.data?.result?.verificationToken || "";

      updateVerificationState(field, {
        isVerifying: false,
        isOtpVisible: false,
        status: "verified",
        otp: "",
        token: verificationToken,
        verifiedValue: formData[field],
      });
      toast.success(
        field === "email"
          ? t("sAuth.emailVerified")
          : t("sAuth.phoneVerified"),
      );
    } catch (error) {
      updateVerificationState(field, {
        isVerifying: false,
      });
      toast.error(error.response?.data?.message || t("sAuth.otpVerifyFailed"));
    }
  };

  const handlePanelWheel = (e) => {
    const panel = e.currentTarget;
    if (panel.scrollHeight <= panel.clientHeight) {
      return;
    }

    e.preventDefault();
    panel.scrollTop += e.deltaY;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    try {
      // Basic client-side validation for signup
      if (!isLogin) {
        const email = formData.email || "";
        const phone = formData.phone || "";
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          toast.error(t("sAuth.validBusinessEmail"));
          setIsLoading(false);
          return;
        }
        if (!/^[0-9]{10}$/.test(phone)) {
          toast.error(t("sAuth.validContact"));
          return;
        }
        if (signupStep === 1) {
          if (verifications.email.status !== "verified" || !verifications.email.token) {
            toast.error(t("sAuth.verifyEmailFirst"));
            return;
          }
          if (verifications.phone.status !== "verified" || !verifications.phone.token) {
            toast.error(t("sAuth.verifyPhoneFirst"));
            return;
          }
        }
      }
      // Password: min 6 characters
      const pwd = (formData.password || "").trim();
      if (pwd.length < 6) {
        toast.error(
          t("sAuth.passwordMin"),
        );
        return;
      }

      if (!isLogin && signupStep < 3) {
        setSignupStep((prev) => prev + 1);
        return;
      }

      if (!isLogin) {
        const missingRequiredDocuments = getMissingRequiredDocuments();
        if (missingRequiredDocuments.length > 0) {
          const names = missingRequiredDocuments.map(d => d.label).join(` ${t("sAuth.and")} `);
          toast.error(t("sAuth.pleaseUpload", { names }));
          return;
        }
      }

      setIsLoading(true);
      // Note: backend expects a single address string, derive from city + state
      const address =
        formData.address ||
        [
          formData.locality,
          formData.city,
          formData.state,
          formData.pincode,
        ]
          .filter(Boolean)
          .join(", ");

      const response = isLogin
        ? await sellerApi.login({
          email: formData.email,
          password: formData.password,
        })
        : await (() => {
          const signupPayload = new FormData();

          Object.entries({
            ...formData,
            sellerType,
            businessType: sellerType === "registered_business" ? "Registered Business" : "Individual / Proprietorship",
            address,
            lat: formData.lat,
            lng: formData.lng,
            radius: formData.radius,
            emailVerificationToken: verifications.email.token,
            phoneVerificationToken: verifications.phone.token,
          }).forEach(([key, value]) => {
            if (value !== null && value !== undefined && value !== "") {
              signupPayload.append(key, value);
            }
          });

          Object.entries(documents).forEach(([key, file]) => {
            if (file) {
              signupPayload.append(key, file);
            }
          });

          return sellerApi.signup(signupPayload);
        })();

      if (isLogin) {
        const payload = response.data?.result || response.data;
        const { token, seller } = payload;
        
        login({
          ...seller,
          token,
          role: "seller",
        });
        toast.success(t("sAuth.welcomeBackPartner"));
        
        // Use a slight delay and a hard redirect to ensure AuthContext 
        // state and localStorage are fully persisted and router mounts cleanly.
        setTimeout(() => {
          window.location.href = "/seller";
        }, 100);
      } else {
        setIsLogin(true);
        setSignupStep(1);
        setSellerType("individual");
        setDocuments({
          tradeLicense: null,
          gstCertificate: null,
          panCard: null,
          aadharCard: null,
        });
        setVerifications({
          email: createInitialVerificationState(),
          phone: createInitialVerificationState(),
        });
        setFormData((prev) => ({
          ...prev,
          password: "",
        }));
        toast.success(
          t("sAuth.applicationSubmitted"),
        );
        navigate("/seller/pending-approval", {
          replace: true,
          state: {
            approvalRequired: true,
            applicationStatus: "pending",
          },
        });
      }
    } catch (error) {
      if (isLogin && error.response?.status === 403) {
        const applicationStatus =
          error.response?.data?.result?.applicationStatus || "pending";
        const rejectionReason =
          error.response?.data?.result?.rejectionReason || "";
        navigate("/seller/pending-approval", {
          replace: true,
          state: {
            approvalRequired: true,
            applicationStatus,
            rejectionReason,
          },
        });
      }
      toast.error(error.response?.data?.message || t("sAuth.authFailed"));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-[#fcfaff] p-2 sm:p-6 font-['Outfit'] overflow-hidden relative">
      {/* Elegant Ambient Background */}
      <div className="absolute inset-0 z-0 overflow-hidden pointer-events-none">
        <div className="absolute top-[-10%] left-[-5%] w-[60%] h-[60%] bg-[#1A4516]/5 rounded-full blur-[120px]" />
        <div className="absolute bottom-[-5%] right-[-5%] w-[40%] h-[40%] bg-slate-50/50 rounded-full blur-[100px]" />
      </div>

      <motion.div
        initial={{ opacity: 0, scale: 0.98 }}
        animate={{ opacity: 1, scale: 1 }}
        className="relative z-10 w-full max-w-[950px] min-h-0 sm:min-h-[580px] max-h-[calc(100dvh-1rem)] sm:max-h-[90vh] bg-white rounded-2xl shadow-[0_50px_120px_rgba(0,0,0,0.06)] border border-slate-100 flex flex-col md:flex-row overflow-hidden">
        
        {/* Visual Side Panel - Deep Green & Logo & Grocery Basket */}
        <div className="hidden md:flex w-[45%] bg-[#0B3B24] relative flex-col items-center justify-between p-8 pt-10 pb-6 overflow-hidden">
          {/* Subtle leaves light shape in background */}
          <div className="absolute inset-0 opacity-10 pointer-events-none">
            <div className="absolute top-0 left-0 w-64 h-64 bg-white/20 rounded-full blur-3xl -translate-x-1/2 -translate-y-1/2" />
            <div className="absolute bottom-0 right-0 w-80 h-80 bg-white/10 rounded-full blur-3xl translate-x-1/2 translate-y-1/2" />
          </div>

          <motion.div
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.8 }}
            className="relative z-10 w-full flex flex-col items-center text-center">
            
            {/* Circular Logo Outer Line */}
            <div className="w-22 h-22 rounded-full p-2 flex items-center justify-center mb-4 bg-white shadow-sm">
              <img
                src="/Logo.png"
                alt="DM Groceries Logo"
                className="w-16 h-16 object-contain filter brightness-100"
              />
            </div>

            <h2 className="text-white text-xl font-extrabold tracking-wide uppercase">
              DM Groceries
            </h2>
            <p className="text-white/60 text-[10px] font-black tracking-widest mt-1 uppercase font-mono">
              → And Vegetables ←
            </p>
          </motion.div>

          {/* Grocery Basket Image */}
          <motion.div
            initial={{ opacity: 0, y: 30 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.8, delay: 0.2 }}
            className="relative z-10 w-full flex justify-center mt-auto">
            <img
              src={sellerLoginImg}
              alt="Fresh Farm Vegetables Basket"
              className="w-full max-w-[270px] h-auto object-contain rounded-xl drop-shadow-[0_15px_30px_rgba(0,0,0,0.4)]"
            />
          </motion.div>
        </div>

        {/* Form Content Side */}
        <div
          className="w-full md:w-[55%] min-h-0 p-4 min-[400px]:p-6 sm:p-8 md:p-10 flex flex-col bg-white overflow-y-auto overscroll-contain touch-pan-y relative [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]"
          onWheelCapture={handlePanelWheel}
          style={{ WebkitOverflowScrolling: "touch" }}>
          
          <AnimatePresence mode="wait">
            <motion.div
              key={isLogin ? "login" : `signup-step-${signupStep}`}
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              transition={{ duration: 0.5, ease: [0.23, 1, 0.32, 1] }}
              className="my-auto w-full space-y-6 py-2">
              
              <div className="space-y-2">
                {/* Mobile Logo (Visible only on mobile screens) */}
                <div className="md:hidden flex justify-center mb-6">
                  <div className="w-20 h-20 rounded-full p-1.5 flex items-center justify-center bg-white shadow-sm border border-slate-100">
                    <img
                      src="/Logo.png"
                      alt="DM Groceries Logo"
                      className="w-16 h-16 object-contain"
                    />
                  </div>
                </div>
                
                <h1 className="text-2xl font-black text-slate-800 tracking-tight">
                  {isLogin ? t("sAuth.welcomeBack") : t("sAuth.sellerRegister")}
                </h1>
                <p className="text-slate-500 font-medium text-xs">
                  {isLogin
                    ? t("sAuth.sellerLogin")
                    : t("sAuth.stepOf", { step: signupStep, total: 3, name: signupStep === 1 ? t("sAuth.stepStore") : signupStep === 2 ? t("sAuth.stepLocation") : t("sAuth.stepDocs") })}
                </p>
                <button
                  type="button"
                  onClick={openLanguagePicker}
                  className="mt-2 inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-slate-200 bg-white text-[11px] font-bold text-[#1A4516] hover:bg-slate-50 transition-colors"
                >
                  <Globe size={12} />
                  {t("common.language")}: {getLanguageMeta(language).nativeName}
                </button>
              </div>

              <form onSubmit={handleSubmit} className="space-y-4">
                {/* LOGIN OR SIGNUP STEP 1 */}
                {(isLogin || signupStep === 1) && (
                  <>
                    {!isLogin && (
                      <div className="grid grid-cols-1 min-[420px]:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] sm:text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1 ml-0.5">{t("sAuth.ownerName")}</label>
                          <div className="relative group">
                            <input
                              type="text"
                              name="name"
                              required
                              placeholder={t("sAuth.ownerName")}
                              className="w-full px-3.5 py-3 sm:py-2.5 bg-slate-50 border border-slate-200/80 rounded-lg text-base sm:text-xs font-bold text-slate-700 outline-none focus:bg-white focus:border-[#1A4516] focus:ring-2 focus:ring-[#1A4516]/10 transition-all placeholder:text-slate-300"
                              value={formData.name}
                              onChange={handleChange}
                            />
                          </div>
                        </div>
                        <div>
                          <label className="block text-[11px] sm:text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1 ml-0.5">{t("sAuth.shopName")}</label>
                          <div className="relative group">
                            <input
                              type="text"
                              name="shopName"
                              required
                              placeholder={t("sAuth.shopName")}
                              className="w-full px-3.5 py-3 sm:py-2.5 bg-slate-50 border border-slate-200/80 rounded-lg text-base sm:text-xs font-bold text-slate-700 outline-none focus:bg-white focus:border-[#1A4516] focus:ring-2 focus:ring-[#1A4516]/10 transition-all placeholder:text-slate-300"
                              value={formData.shopName}
                              onChange={handleChange}
                            />
                          </div>
                        </div>
                      </div>
                    )}

                    <div>
                      <label className="block text-[11px] sm:text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1 ml-0.5">{t("sAuth.email")}</label>
                      <div className="relative group flex items-center">
                        <input
                          type="email"
                          name="email"
                          required
                          inputMode="email"
                          autoComplete="email"
                          placeholder={t("sAuth.enterEmail")}
                          className="w-full px-3.5 py-3 sm:py-2.5 bg-slate-50 border border-slate-200/80 rounded-lg text-base sm:text-xs font-bold text-slate-700 outline-none focus:bg-white focus:border-[#1A4516] focus:ring-2 focus:ring-[#1A4516]/10 transition-all placeholder:text-slate-300 pr-[120px]"
                          value={formData.email}
                          onChange={handleChange}
                        />
                        {!isLogin && (
                          <button
                            type="button"
                            onClick={() => handleSendVerificationOtp("email")}
                            disabled={
                              verifications.email.isSending ||
                              verifications.email.status === "verified" ||
                              (verifications.email.isOtpVisible && verifications.email.timer > 0) ||
                              !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email || "")
                            }
                            className={`absolute right-1.5 px-3 py-1.5 rounded-md text-[10px] font-black uppercase tracking-wider transition-all ${verifications.email.status === "verified"
                              ? "bg-emerald-100 text-emerald-700 cursor-default"
                              : "bg-[#1A4516] text-white hover:bg-[#133A10] disabled:opacity-50 disabled:cursor-not-allowed"
                              }`}>
                            {verifications.email.isSending ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : verifications.email.status === "verified" ? (
                              t("sAuth.verified")
                            ) : verifications.email.isOtpVisible ? (
                              verifications.email.timer > 0 ? t("sAuth.resendIn", { seconds: verifications.email.timer }) : t("sAuth.resend")
                            ) : (
                              t("sAuth.verify")
                            )}
                          </button>
                        )}
                      </div>
                    </div>

                    {!isLogin && verifications.email.isOtpVisible && verifications.email.status !== "verified" && (
                      <div className="flex flex-col gap-1.5 mt-2">
                        <div className="flex items-center gap-2 rounded-lg border border-slate-100 bg-slate-50/60 p-2">
                          <input
                            type="text"
                            inputMode="numeric"
                            maxLength={4}
                            placeholder={t("sAuth.enterEmailOtp")}
                            value={verifications.email.otp}
                            onChange={(e) =>
                              updateVerificationState("email", {
                                otp: e.target.value.replace(/\D/g, "").slice(0, 4),
                              })
                            }
                            className="flex-1 min-w-0 bg-transparent text-base sm:text-xs font-bold text-slate-700 outline-none placeholder:text-slate-300"
                          />
                          <button
                            type="button"
                            onClick={() => handleVerifyOtp("email")}
                            disabled={verifications.email.isVerifying || verifications.email.otp.length !== 4}
                            className="rounded-md bg-white px-3 py-2 text-[10px] whitespace-nowrap font-black uppercase tracking-wider text-slate-700 shadow-xs border border-slate-200 hover:bg-slate-50 disabled:opacity-50"
                          >
                            {verifications.email.isVerifying ? t("sAuth.checking") : t("sAuth.confirmOtp")}
                          </button>
                        </div>
                        <p className="text-[11px] text-slate-400 ml-1 leading-snug">
                          {t("sAuth.checkSpamPrefix")} <strong className="text-slate-500">{t("sAuth.spamOrJunk")}</strong> {t("sAuth.checkSpamSuffix")}
                        </p>
                      </div>
                    )}
                    {!isLogin && verifications.email.status === "verified" && (
                      <div className="flex items-center gap-1.5 text-[9px] font-black text-emerald-600 px-1">
                        <CheckCircle className="h-3.5 w-3.5" />
                        <span>{t("sAuth.emailVerified")}</span>
                      </div>
                    )}

                    {!isLogin && (
                      <>
                        <div>
                          <label className="block text-[11px] sm:text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1 ml-0.5">{t("sAuth.contactNumber")}</label>
                          <div className="relative group flex items-center">
                            <input
                              type="tel"
                              name="phone"
                              required
                              placeholder={t("sAuth.contactNumber")}
                              className="w-full px-3.5 py-3 sm:py-2.5 bg-slate-50 border border-slate-200/80 rounded-lg text-base sm:text-xs font-bold text-slate-700 outline-none focus:bg-white focus:border-[#1A4516] focus:ring-2 focus:ring-[#1A4516]/10 transition-all placeholder:text-slate-300 pr-[120px]"
                              value={formData.phone}
                              onChange={handleChange}
                            />
                            <button
                              type="button"
                              onClick={() => handleSendVerificationOtp("phone")}
                              disabled={
                                verifications.phone.isSending ||
                                verifications.phone.status === "verified" ||
                                (verifications.phone.isOtpVisible && verifications.phone.timer > 0) ||
                                !/^[0-9]{10}$/.test(formData.phone || "")
                              }
                              className={`absolute right-1.5 px-3 py-1.5 rounded-md text-[10px] font-black uppercase tracking-wider transition-all ${verifications.phone.status === "verified"
                                ? "bg-emerald-100 text-emerald-700 cursor-default"
                                : "bg-[#1A4516] text-white hover:bg-[#133A10] disabled:opacity-50 disabled:cursor-not-allowed"
                                }`}>
                              {verifications.phone.isSending ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : verifications.phone.status === "verified" ? (
                                t("sAuth.verified")
                              ) : verifications.phone.isOtpVisible ? (
                                verifications.phone.timer > 0 ? t("sAuth.resendIn", { seconds: verifications.phone.timer }) : t("sAuth.resend")
                              ) : (
                                t("sAuth.verify")
                              )}
                            </button>
                          </div>
                        </div>
                        {verifications.phone.isOtpVisible && verifications.phone.status !== "verified" && (
                          <div className="flex items-center gap-2 rounded-lg border border-slate-100 bg-slate-50/60 p-2">
                            <input
                              type="text"
                              inputMode="numeric"
                              maxLength={4}
                              placeholder={t("sAuth.enterPhoneOtp")}
                              value={verifications.phone.otp}
                              onChange={(e) =>
                                updateVerificationState("phone", {
                                  otp: e.target.value.replace(/\D/g, "").slice(0, 4),
                                })
                              }
                              className="flex-1 min-w-0 bg-transparent text-base sm:text-xs font-bold text-slate-700 outline-none placeholder:text-slate-300"
                            />
                            <button
                              type="button"
                              onClick={() => handleVerifyOtp("phone")}
                              disabled={verifications.phone.isVerifying || verifications.phone.otp.length !== 4}
                              className="rounded-md bg-white px-3 py-2 text-[10px] whitespace-nowrap font-black uppercase tracking-wider text-slate-700 shadow-xs border border-slate-200 hover:bg-slate-50 disabled:opacity-50"
                            >
                              {verifications.phone.isVerifying ? t("sAuth.checking") : t("sAuth.confirmOtp")}
                            </button>
                          </div>
                        )}
                        {verifications.phone.status === "verified" && (
                          <div className="flex items-center gap-1.5 text-[9px] font-black text-emerald-600 px-1">
                            <CheckCircle className="h-3.5 w-3.5" />
                            <span>{t("sAuth.phoneVerified")}</span>
                          </div>
                        )}
                      </>
                    )}

                    <div>
                      <label className="block text-[11px] sm:text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1 ml-0.5">{t("sAuth.password")}</label>
                      <div className="relative group">
                        <input
                          type={showPassword ? "text" : "password"}
                          name="password"
                          required
                          minLength={6}
                          autoComplete="current-password"
                          placeholder={t("sAuth.enterPassword")}
                          className="w-full px-3.5 py-3 sm:py-2.5 bg-slate-50 border border-slate-200/80 rounded-lg text-base sm:text-xs font-bold text-slate-700 outline-none focus:bg-white focus:border-[#1A4516] focus:ring-2 focus:ring-[#1A4516]/10 transition-all placeholder:text-slate-300 pr-12"
                          value={formData.password}
                          onChange={handleChange}
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword(!showPassword)}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 transition-colors px-2"
                          tabIndex="-1">
                          {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                        </button>
                      </div>
                    </div>
                    
                    {!isLogin && (
                      <div className="grid grid-cols-1 min-[420px]:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] sm:text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1 ml-0.5">{t("sAuth.dob")}</label>
                          <div className="relative group">
                            <input
                              type="date"
                              name="dob"
                              max={new Date().toISOString().split("T")[0]}
                              className="w-full px-3.5 py-3 sm:py-2.5 bg-slate-50 border border-slate-200/80 rounded-lg text-base sm:text-xs font-bold text-slate-700 outline-none focus:bg-white focus:border-[#1A4516] focus:ring-2 focus:ring-[#1A4516]/10 transition-all placeholder:text-slate-300"
                              value={formData.dob}
                              onChange={handleChange}
                            />
                          </div>
                        </div>
                        <div>
                          <label className="block text-[11px] sm:text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1 ml-0.5">{t("sAuth.bloodGroup")}</label>
                          <div className="relative group">
                            <select
                              name="bloodGroup"
                              className="w-full px-3.5 py-3 sm:py-2.5 bg-slate-50 border border-slate-200/80 rounded-lg text-base sm:text-xs font-bold text-slate-700 outline-none focus:bg-white focus:border-[#1A4516] focus:ring-2 focus:ring-[#1A4516]/10 transition-all appearance-none"
                              value={formData.bloodGroup}
                              onChange={handleChange}
                            >
                              <option value="" disabled>{t("sAuth.selectBloodGroup")}</option>
                              <option value="A+">A+</option>
                              <option value="A-">A-</option>
                              <option value="B+">B+</option>
                              <option value="B-">B-</option>
                              <option value="O+">O+</option>
                              <option value="O-">O-</option>
                              <option value="AB+">AB+</option>
                              <option value="AB-">AB-</option>
                            </select>
                          </div>
                        </div>
                      </div>
                    )}
                  </>
                )}

                {/* SIGNUP STEP 2 (Shop address and service area) */}
                {!isLogin && signupStep === 2 && (
                  <div className="space-y-3">
                    <div className="pt-1">
                      <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-2 ml-0.5">
                        {t("sAuth.shopLocation")}
                      </p>
                      <button
                        type="button"
                        onClick={() => setIsMapOpen(true)}
                        className={`w-full flex items-center justify-between p-3 rounded-lg border border-dashed transition-all cursor-pointer ${formData.lat
                          ? "border-emerald-200 bg-emerald-50/20"
                          : "border-slate-200 bg-slate-50 hover:border-slate-300"
                          }`}>
                        <div className="flex items-center gap-2.5 flex-1 min-w-0 mr-2">
                          <div
                            className={`p-1.5 rounded-md shrink-0 ${formData.lat ? "bg-emerald-100 text-emerald-700" : "bg-white text-slate-600 shadow-xs"}`}>
                            {formData.lat ? (
                              <CheckCircle className="w-3.5 h-3.5" />
                            ) : (
                              <MapPin className="w-3.5 h-3.5" />
                            )}
                          </div>
                          <div className="text-left flex-1 min-w-0">
                            <p
                              className={`text-[11px] font-extrabold truncate ${formData.lat ? "text-emerald-800" : "text-slate-600"}`}>
                              {formData.lat
                                ? t("sAuth.locationSelected")
                                : t("sAuth.pinOnMap")}
                            </p>
                            <p className="text-[10px] text-slate-400 font-medium truncate">
                              {formData.lat
                                ? `${formData.address} (${formData.radius}km)`
                                : t("sAuth.markLocation")}
                            </p>
                          </div>
                        </div>
                        {formData.lat && (
                          <span className="shrink-0 text-[9px] font-black text-emerald-700 bg-emerald-100 px-1.5 py-0.5 rounded-full uppercase tracking-tighter">
                            {t("sAuth.verified")}
                          </span>
                        )}
                      </button>
                    </div>

                    <div className="grid grid-cols-1 min-[420px]:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] sm:text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1 ml-0.5">{t("sAuth.locality")}</label>
                        <input
                          type="text"
                          name="locality"
                          required
                          placeholder={t("sAuth.localityPh")}
                          className="w-full px-3.5 py-3 sm:py-2.5 bg-slate-50 border border-slate-200/80 rounded-lg text-base sm:text-xs font-bold text-slate-700 outline-none focus:bg-white focus:border-[#1A4516] focus:ring-2 focus:ring-[#1A4516]/10 transition-all placeholder:text-slate-300"
                          value={formData.locality}
                          onChange={handleChange}
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] sm:text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1 ml-0.5">{t("sAuth.pincode")}</label>
                        <input
                          type="text"
                          name="pincode"
                          required
                          placeholder={t("sAuth.pincode")}
                          className="w-full px-3.5 py-3 sm:py-2.5 bg-slate-50 border border-slate-200/80 rounded-lg text-base sm:text-xs font-bold text-slate-700 outline-none focus:bg-white focus:border-[#1A4516] focus:ring-2 focus:ring-[#1A4516]/10 transition-all placeholder:text-slate-300"
                          value={formData.pincode}
                          onChange={handleChange}
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] sm:text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1 ml-0.5">{t("sAuth.city")}</label>
                        <input
                          type="text"
                          name="city"
                          required
                          placeholder={t("sAuth.city")}
                          className="w-full px-3.5 py-3 sm:py-2.5 bg-slate-50 border border-slate-200/80 rounded-lg text-base sm:text-xs font-bold text-slate-700 outline-none focus:bg-white focus:border-[#1A4516] focus:ring-2 focus:ring-[#1A4516]/10 transition-all placeholder:text-slate-300"
                          value={formData.city}
                          onChange={handleChange}
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] sm:text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1 ml-0.5">{t("sAuth.state")}</label>
                        <input
                          type="text"
                          name="state"
                          required
                          placeholder={t("sAuth.state")}
                          className="w-full px-3.5 py-3 sm:py-2.5 bg-slate-50 border border-slate-200/80 rounded-lg text-base sm:text-xs font-bold text-slate-700 outline-none focus:bg-white focus:border-[#1A4516] focus:ring-2 focus:ring-[#1A4516]/10 transition-all placeholder:text-slate-300"
                          value={formData.state}
                          onChange={handleChange}
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] sm:text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1 ml-0.5">{t("sAuth.fullAddress")}</label>
                      <textarea
                        name="address"
                        rows={2}
                        required
                        placeholder={t("sAuth.fullAddressPh")}
                        className="w-full px-3.5 py-3 sm:py-2.5 bg-slate-50 border border-slate-200/80 rounded-lg text-base sm:text-xs font-bold text-slate-700 outline-none focus:bg-white focus:border-[#1A4516] focus:ring-2 focus:ring-[#1A4516]/10 transition-all placeholder:text-slate-300 resize-none"
                        value={formData.address}
                        onChange={handleChange}
                      />
                    </div>
                  </div>
                )}

                {/* SIGNUP STEP 3 (Verification documents) */}
                {!isLogin && signupStep === 3 && (() => {
                  const progress = getVerificationProgress();
                  return (
                    <div className="space-y-3.5">
                      <div className="pt-0.5">
                        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 mb-2 ml-0.5">
                          <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                            {t("sAuth.selectSellerType")}
                          </p>
                          <span className="text-[11px] font-semibold text-slate-400">
                            {t("sAuth.determinesDocs")}
                          </span>
                        </div>

                        {/* Seller Type Selector */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mb-3.5">
                          {/* Individual */}
                          <div
                            onClick={() => setSellerType("individual")}
                            className={cn(
                              "p-3 rounded-xl border-2 transition-all cursor-pointer flex flex-col justify-between select-none",
                              sellerType === "individual"
                                ? "border-[#1A4516] bg-[#1A4516]/5 shadow-xs"
                                : "border-slate-200/80 bg-slate-50/60 hover:border-slate-300 hover:bg-slate-50"
                            )}
                          >
                            <div className="flex items-center justify-between mb-1.5">
                              <div className="flex items-center gap-2">
                                <div className={cn(
                                  "p-1.5 rounded-lg",
                                  sellerType === "individual" ? "bg-[#1A4516] text-white" : "bg-white text-slate-600 shadow-xs"
                                )}>
                                  <User className="w-3.5 h-3.5" />
                                </div>
                                <p className="text-[13px] font-black text-slate-800">{t("sAuth.individual")}</p>
                              </div>
                              <div className={cn(
                                "w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0",
                                sellerType === "individual" ? "border-[#1A4516]" : "border-slate-300"
                              )}>
                                {sellerType === "individual" && <div className="w-2 h-2 rounded-full bg-[#1A4516]" />}
                              </div>
                            </div>
                            <p className="text-[11.5px] text-slate-500 font-medium leading-snug">
                              {t("sAuth.individualHint")}
                            </p>
                          </div>

                          {/* Registered Business */}
                          <div
                            onClick={() => setSellerType("registered_business")}
                            className={cn(
                              "p-3 rounded-xl border-2 transition-all cursor-pointer flex flex-col justify-between select-none",
                              sellerType === "registered_business"
                                ? "border-[#1A4516] bg-[#1A4516]/5 shadow-xs"
                                : "border-slate-200/80 bg-slate-50/60 hover:border-slate-300 hover:bg-slate-50"
                            )}
                          >
                            <div className="flex items-center justify-between mb-1.5">
                              <div className="flex items-center gap-2">
                                <div className={cn(
                                  "p-1.5 rounded-lg",
                                  sellerType === "registered_business" ? "bg-[#1A4516] text-white" : "bg-white text-slate-600 shadow-xs"
                                )}>
                                  <Building2 className="w-3.5 h-3.5" />
                                </div>
                                <p className="text-[13px] font-black text-slate-800">{t("sAuth.registeredBusiness")}</p>
                              </div>
                              <div className={cn(
                                "w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0",
                                sellerType === "registered_business" ? "border-[#1A4516]" : "border-slate-300"
                              )}>
                                {sellerType === "registered_business" && <div className="w-2 h-2 rounded-full bg-[#1A4516]" />}
                              </div>
                            </div>
                            <p className="text-[11.5px] text-slate-500 font-medium leading-snug">
                              {t("sAuth.businessHint")}
                            </p>
                          </div>
                        </div>

                        {/* Document Combination Guide Banner */}
                        <div className="p-3 bg-gradient-to-r from-emerald-50/70 via-slate-50 to-slate-50 border border-emerald-100/90 rounded-xl mb-3">
                          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 mb-2">
                            <div className="flex items-center gap-1.5">
                              <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
                              <span className="text-xs font-black text-slate-800 uppercase tracking-wide">
                                {t("sAuth.requiredCombination")}
                              </span>
                            </div>
                            <span className={cn(
                              "text-[10px] font-black px-2 py-0.5 rounded-full border uppercase tracking-tight whitespace-nowrap",
                              progress.isComplete
                                ? "bg-emerald-100 text-emerald-800 border-emerald-300"
                                : "bg-amber-100 text-amber-800 border-amber-300"
                            )}>
                              {t("sAuth.readyCount", { done: progress.fulfilledCount, total: progress.totalRequired })}
                            </span>
                          </div>
                          <p className="text-xs text-slate-600 font-medium leading-relaxed">
                            {sellerType === "individual" ? (
                              <>
                                {t("sAuth.individualRule")}
                              </>
                            ) : (
                              <>
                                {t("sAuth.businessRule")}
                              </>
                            )}
                          </p>
                        </div>

                        <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-2 ml-0.5">
                          {t("sAuth.uploadDocs")}
                        </p>

                        {/* Document Upload Cards */}
                        <div className="space-y-2.5">
                          {SELLER_DOCUMENT_CONFIG.map((doc) => {
                            const status = getDocumentStatusInfo(doc.id);
                            const file = documents[doc.id];
                            return (
                              <React.Fragment key={doc.id}>
                                <div className="relative">
                                  <input
                                    type="file"
                                    id={`camera-${doc.id}`}
                                    className="hidden"
                                    accept="image/*"
                                    capture="environment"
                                    onChange={(e) => handleDocumentChange(e, doc.id)}
                                  />
                                  <input
                                    type="file"
                                    id={`gallery-${doc.id}`}
                                    className="hidden"
                                    accept="image/*"
                                    onChange={(e) => handleDocumentChange(e, doc.id)}
                                  />
                                  <input
                                    type="file"
                                    id={`pdf-${doc.id}`}
                                    className="hidden"
                                    accept=".pdf,application/pdf"
                                    onChange={(e) => handleDocumentChange(e, doc.id)}
                                  />

                                  <div
                                    onClick={() => setActiveUploadDoc(doc.id)}
                                    className={cn(
                                      "flex flex-col gap-3 p-3.5 rounded-xl border border-dashed transition-all cursor-pointer group sm:flex-row sm:items-center sm:justify-between",
                                      file
                                        ? "border-emerald-300 bg-emerald-50/30 hover:border-emerald-400"
                                        : "border-slate-200 bg-slate-50/70 hover:border-slate-300 hover:bg-slate-50"
                                    )}
                                  >
                                    <div className="flex items-start gap-3 flex-1 min-w-0">
                                      <div
                                        className={cn(
                                          "p-2.5 rounded-lg shrink-0 transition-colors",
                                          file
                                            ? "bg-emerald-100 text-emerald-700"
                                            : "bg-white text-slate-500 shadow-2xs group-hover:text-slate-700"
                                        )}
                                      >
                                        {file ? <CheckCircle className="w-5 h-5" /> : <Upload className="w-5 h-5" />}
                                      </div>
                                      <div className="text-left flex-1 min-w-0">
                                        <div className="flex items-center gap-x-2 gap-y-1 flex-wrap">
                                          <p className={cn("text-[13px] font-black", file ? "text-emerald-900" : "text-slate-800")}>
                                            {t(`sAuth.docs.${doc.id}.label`, { defaultValue: doc.label })}
                                          </p>
                                          <span className={cn("text-[10px] font-black px-1.5 py-0.5 rounded-md border tracking-tight whitespace-nowrap", status.badgeClass)}>
                                            {status.badgeText}
                                          </span>
                                        </div>
                                        <p className="text-[11.5px] text-slate-500 font-medium leading-snug mt-1 break-words">
                                          {file ? `${file.name} (${(file.size / 1024).toFixed(1)} KB)` : t(`sAuth.docs.${doc.id}.description`, { defaultValue: doc.description })}
                                        </p>
                                      </div>
                                    </div>

                                    {file ? (
                                      <button
                                        type="button"
                                        onClick={(e) => handleRemoveDocument(e, doc.id)}
                                        className="inline-flex items-center justify-center gap-1.5 w-full sm:w-auto shrink-0 rounded-lg border border-rose-200 bg-white px-3 py-2 text-xs font-bold text-rose-600 hover:bg-rose-50 transition-colors"
                                      >
                                        <X className="w-4 h-4" />
                                        {t("sAuth.remove")}
                                      </button>
                                    ) : (
                                      <span className="inline-flex items-center justify-center w-full sm:w-auto shrink-0 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 shadow-2xs group-hover:border-slate-300">
                                        {t("sAuth.upload")}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </React.Fragment>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {/* Terms and conditions checkbox (Step 3 only) */}
                {!isLogin && signupStep === 3 && (
                  <div className="flex items-start gap-2.5 px-1 py-2">
                    <input
                      type="checkbox"
                      id="agreeTerms"
                      checked={agreedToTerms}
                      onChange={(e) => setAgreedToTerms(e.target.checked)}
                      className="mt-0.5 rounded border-gray-300 text-[#1A4516] focus:ring-[#1A4516] cursor-pointer"
                    />
                    <label htmlFor="agreeTerms" className="text-[10px] text-slate-500 font-medium leading-tight cursor-pointer">
                      {t("sAuth.agreeTo")}{" "}
                      <span onClick={(e) => { e.preventDefault(); navigate('/seller/support'); }} className="text-[#1A4516] font-bold hover:underline">{t("sAuth.support")}</span>
                      {" "}&amp;{" "}
                      <span onClick={(e) => { e.preventDefault(); navigate('/seller/privacy'); }} className="text-[#1A4516] font-bold hover:underline">{t("sAuth.privacyPolicy")}</span>
                      .
                    </label>
                  </div>
                )}

                {/* Remember Me checkbox & Forgot password */}
                {isLogin && (
                  <div className="flex items-center justify-between px-1 text-xs">
                    <label className="flex items-center gap-1.5 font-semibold text-slate-500 cursor-pointer">
                      <input
                        type="checkbox"
                        className="rounded border-gray-300 text-[#1A4516] focus:ring-[#1A4516]"
                      />
                      {t("sAuth.rememberMe")}
                    </label>
                    <button
                      type="button"
                      className="font-bold text-[#1A4516] hover:text-[#133A10] transition-colors"
                      onClick={() => setIsForgotPasswordOpen(true)}
                    >
                      {t("sAuth.forgotPassword")}
                    </button>
                  </div>
                )}

                <div className="flex gap-3 pt-2">
                  {!isLogin && signupStep > 1 && (
                    <button
                      type="button"
                      onClick={() => setSignupStep((prev) => Math.max(1, prev - 1))}
                      className="w-1/3 bg-slate-100 text-slate-600 rounded-lg py-3.5 text-xs font-black tracking-wider transition-all hover:bg-slate-200">
                      {t("sAuth.back")}
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={isLoading || (!isLogin && signupStep === 3 && !agreedToTerms)}
                    className={`${!isLogin && signupStep > 1 ? "w-2/3" : "w-full"} bg-[#1A4516] hover:bg-[#133A10] text-white rounded-lg py-3.5 text-xs font-black tracking-widest shadow-md transition-all active:scale-[0.98] disabled:opacity-50 flex items-center justify-center gap-2 group cursor-pointer`}>
                    {isLoading
                      ? t("sAuth.working")
                      : isLogin
                        ? t("sAuth.login")
                        : signupStep < 3
                          ? t("sAuth.nextStep")
                          : t("sAuth.submitApplication")}
                    <ArrowRight
                      className="group-hover:translate-x-1 transition-transform"
                      size={16}
                    />
                  </button>
                </div>
              </form>

              <div className="pt-2.5 border-t border-slate-100 flex flex-col items-center gap-2.5 text-center">
                {!isLogin && (
                  <p className="text-slate-500 font-bold text-xs">
                    {t("sAuth.alreadyPartOfUs")}{" "}
                    <button
                      type="button"
                      onClick={() => {
                        setIsLogin(true);
                        setSignupStep(1);
                        setVerifications({
                          email: createInitialVerificationState(),
                          phone: createInitialVerificationState(),
                        });
                      }}
                      className="text-[#1A4516] hover:text-[#133A10] font-extrabold transition-colors px-1">
                      {t("sAuth.signIn")}
                    </button>
                  </p>
                )}
                
                {isLogin && (
                  <p className="text-slate-400 font-medium text-[10px]">
                    {t("sAuth.wantToRegister")}{" "}
                    <button
                      type="button"
                      onClick={() => {
                        setIsLogin(false);
                        setSignupStep(1);
                      }}
                      className="text-[#1A4516] hover:underline font-bold"
                    >
                      {t("sAuth.registerHere")}
                    </button>
                  </p>
                )}

                {/* Support & Privacy Policy links (login + all signup steps) */}
                <div className="flex items-center justify-center gap-2 text-[10px] font-medium text-slate-400">
                  <button
                    type="button"
                    onClick={() => navigate('/seller/support')}
                    className="text-[#1A4516] hover:underline font-bold"
                  >
                    {t("sAuth.support")}
                  </button>
                  <span aria-hidden="true">•</span>
                  <button
                    type="button"
                    onClick={() => navigate('/seller/privacy')}
                    className="text-[#1A4516] hover:underline font-bold"
                  >
                    {t("sAuth.privacyPolicy")}
                  </button>
                </div>
              </div>
            </motion.div>
          </AnimatePresence>
        </div>
      </motion.div>


      {isMapOpen && (
        <MapPicker
          isOpen={isMapOpen}
          onClose={() => setIsMapOpen(false)}
          onConfirm={handleLocationSelect}
          preferCurrentLocationOnOpen={true}
          initialLocation={
            formData.lat ? { lat: formData.lat, lng: formData.lng } : null
          }
          initialRadius={Math.min(Number(formData.radius) || 5, 20)}
          maxRadius={20}
        />
      )}

      {/* Action Sheet for Document Upload */}
      <AnimatePresence>
        {activeUploadDoc && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setActiveUploadDoc(null)}
              className="fixed inset-0 bg-black/40 z-[100] backdrop-blur-sm"
            />
            <motion.div
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={{ type: "spring", damping: 25, stiffness: 200 }}
              className="fixed bottom-0 left-0 right-0 z-[101] bg-white rounded-t-3xl shadow-2xl p-6 pb-[calc(env(safe-area-inset-bottom)+2.5rem)] flex flex-col gap-3"
            >
              <div className="w-12 h-1.5 bg-slate-200 rounded-full mx-auto mb-4" />
              <h3 className="text-sm font-black text-slate-800 text-center uppercase tracking-wider mb-2">
                {t("sAuth.uploadDoc", { doc: t(`sAuth.docs.${activeUploadDoc}.label`, { defaultValue: REQUIRED_DOCUMENT_CONFIG.find(d => d.id === activeUploadDoc)?.label || "" }) })}
              </h3>
              
              <button
                type="button"
                onClick={(e) => {
                  if (window.flutter_inappwebview) {
                    handleCameraCapture(e, (file) => {
                      setDocuments((prev) => ({ ...prev, [activeUploadDoc]: file }));
                      setActiveUploadDoc(null);
                    });
                  } else {
                    document.getElementById(`camera-${activeUploadDoc}`).click();
                    setActiveUploadDoc(null);
                  }
                }}
                className="w-full flex items-center justify-center gap-3 py-3.5 bg-slate-50 hover:bg-emerald-50 text-slate-700 hover:text-emerald-700 rounded-xl font-bold transition-colors border border-slate-100"
              >
                <Camera className="w-5 h-5" /> {t("sAuth.openCamera")}
              </button>
              
              <button
                type="button"
                onClick={() => {
                  document.getElementById(`gallery-${activeUploadDoc}`).click();
                  setActiveUploadDoc(null);
                }}
                className="w-full flex items-center justify-center gap-3 py-3.5 bg-slate-50 hover:bg-emerald-50 text-slate-700 hover:text-emerald-700 rounded-xl font-bold transition-colors border border-slate-100"
              >
                <ImageIcon className="w-5 h-5" /> {t("sAuth.chooseGallery")}
              </button>
              
              <button
                type="button"
                onClick={() => {
                  document.getElementById(`pdf-${activeUploadDoc}`).click();
                  setActiveUploadDoc(null);
                }}
                className="w-full flex items-center justify-center gap-3 py-3.5 bg-slate-50 hover:bg-emerald-50 text-slate-700 hover:text-emerald-700 rounded-xl font-bold transition-colors border border-slate-100"
              >
                <FileText className="w-5 h-5" /> {t("sAuth.uploadPdf")}
              </button>
              
              <button
                type="button"
                onClick={() => setActiveUploadDoc(null)}
                className="w-full mt-2 py-3 text-slate-400 hover:text-slate-600 font-bold uppercase tracking-wider text-xs"
              >
                {t("common.cancel")}
              </button>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      <ForgotPasswordModal 
        isOpen={isForgotPasswordOpen} 
        onClose={() => setIsForgotPasswordOpen(false)} 
      />
    </div>
  );
};

export default Auth;
