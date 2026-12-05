import React, { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  User,
  Mail,
  Phone,
  Store,
  Shield,
  Edit2,
  Save,
  X,
  Rocket,
  Globe,
  MapPin,
  CheckCircle,
  Share2,
  FileText,
  Calendar,
  Layers,
  Sparkles,
  ShoppingBag,
  TrendingUp,
  Users,
  Award,
  Star,
  Zap,
  ChevronRight,
  HelpCircle,
  BarChart3,
  Wallet,
  LogOut
} from "lucide-react";
import { sellerApi } from "../services/sellerApi";
import { toast } from "sonner";
import { useSellerEarnings } from "../context/SellerEarningsContext";
import { useAuth } from "@core/context/AuthContext";
import Card from "@shared/components/ui/Card";
import Button from "@shared/components/ui/Button";
import ConfirmDialog from "@/shared/components/ui/ConfirmDialog";
import { useConfirmDialog } from "@/shared/hooks/useConfirmDialog";
import MapPicker from "../../../shared/components/MapPicker";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid
} from "recharts";
import { useLocation, useSearchParams } from "react-router-dom";
import { cn } from "@/lib/utils";
import { useTranslation } from "react-i18next";
import { useSellerLanguage } from "../i18n/SellerLanguageProvider";
import { getLanguageMeta } from "@/shared/i18n/languages";
import { sellerLocale, translateStatus } from "../i18n/format";

const SellerProfile = () => {
  const { t } = useTranslation();
  const { language, openLanguagePicker } = useSellerLanguage();
  const { logout } = useAuth();
  const confirm = useConfirmDialog();
  const { refreshEarnings } = useSellerEarnings();
  const [profile, setProfile] = useState(null);
  const [statsData, setStatsData] = useState(null);
  const [subscription, setSubscription] = useState(null);
  const [isEditing, setIsEditing] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isMapOpen, setIsMapOpen] = useState(false);

  const promptDeleteAccount = () => {
    confirm.open({
      title: t("sProfile.deleteAccount"),
      message: t("sProfile.deleteConfirm"),
      confirmLabel: t("sProfile.deleteAccount"),
      cancelLabel: t("common.cancel"),
      onConfirm: async () => {
        try {
          await sellerApi.deleteAccount();
          toast.success(t("sProfile.accountDeleted"));
          logout();
        } catch (error) {
          toast.error(t("sProfile.accountDeleteFailed"));
          console.error("Delete account error:", error);
          throw error;
        }
      }
    });
  };

  const promptLogout = () => {
    confirm.open({
      title: t("layout.logoutTitle"),
      message: t("layout.logoutConfirm"),
      confirmLabel: t("layout.logoutTitle"),
      cancelLabel: t("common.cancel"),
      onConfirm: () => {
        logout();
      }
    });
  };
  const [formData, setFormData] = useState({
    name: "",
    shopName: "",
    phone: "",
    email: "",
    lat: null,
    lng: null,
    radius: 5,
    address: "",
    dob: "",
    locality: "",
    pincode: "",
    city: "",
    state: "",
    bankDetails: {
      bankName: "",
      accountNumber: "",
      ifscCode: "",
      accountHolderName: "",
    }
  });

  const [searchParams] = useSearchParams();
  const location = useLocation();
  const [highlightBank, setHighlightBank] = useState(false);

  useEffect(() => {
    fetchData();
  }, []);

  const [hasCustomRadius, setHasCustomRadius] = useState(false);

  useEffect(() => {
    const shouldEditBank = searchParams.get("edit") === "bank" || location.state?.editBank;
    if (shouldEditBank && !isLoading) {
      setIsEditing(true);
      setHighlightBank(true);

      const timer = setTimeout(() => {
        const bankCard = document.getElementById("bank-details-card");
        if (bankCard) {
          bankCard.scrollIntoView({ behavior: "smooth", block: "center" });
          const firstInput = bankCard.querySelector("input[name='bankName']") || bankCard.querySelector("input");
          if (firstInput) {
            firstInput.focus();
          }
        }
      }, 350);

      const highlightTimer = setTimeout(() => {
        setHighlightBank(false);
      }, 5000);

      return () => {
        clearTimeout(timer);
        clearTimeout(highlightTimer);
      };
    }
  }, [searchParams, location.state, isLoading]);

  const fetchData = async () => {
    try {
      const [profileRes, statsRes, subRes] = await Promise.all([
        sellerApi.getProfile(),
        sellerApi.getStats().catch(() => ({ data: { success: false } })),
        sellerApi.getCurrentSubscription().catch(() => ({ data: { success: false } }))
      ]);
      
      const data = profileRes.data.result;
      setProfile(data);
      if (statsRes.data.success) {
        setStatsData(statsRes.data.result);
      }
      if (subRes.data?.success) {
        setSubscription(subRes.data.result);
        const feats = subRes.data.result?.plan?.features || [];
        const normalizeCode = (code) => String(code || "").toUpperCase().replace(/[_ ]/g, "");
        const hasIt = feats.some(f => normalizeCode(f.code) === "CUSTOMDELIVERYRADIUS" && f.status === "ACTIVE");
        setHasCustomRadius(hasIt);
        
        // Clamp radius if it exceeds their current plan limits
        const maxR = hasIt ? 15 : 5;
        if (data.serviceRadius > maxR) {
          data.serviceRadius = maxR;
        }
      }
      
      setFormData({
        name: data.name,
        shopName: data.shopName,
        phone: data.phone,
        email: data.email,
        lat: data.location?.coordinates[1] || null,
        lng: data.location?.coordinates[0] || null,
        radius: data.serviceRadius || 5,
        address: data.address || "",
        dob: data.dob || "",
        locality: data.locality || "",
        pincode: data.pincode || "",
        city: data.city || "",
        state: data.state || "",
        bankDetails: data.bankDetails || {
          bankName: "",
          accountNumber: "",
          ifscCode: "",
          accountHolderName: "",
        },
      });
    } catch (error) {
      console.error("Profile Fetch Error:", error);
      toast.error(error.response?.data?.message || t("sProfile.fetchFailed"));
    } finally {
      setIsLoading(false);
    }
  };

  const handleLocationSelect = (location) => {
    setFormData((prev) => ({
      ...prev,
      lat: location.lat,
      lng: location.lng,
      radius: location.radius,
      address: location.address,
      locality: location.locality || prev.locality,
      pincode: location.pincode || prev.pincode,
      city: location.city || prev.city,
      state: location.state || prev.state,
    }));
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    if (name === "name") {
      const cleaned = value.replace(/[0-9]/g, "");
      setFormData({ ...formData, [name]: cleaned });
    } else if (name === "phone") {
      const digitsOnly = value.replace(/[^0-9]/g, "").slice(0, 10);
      setFormData({ ...formData, [name]: digitsOnly });
    } else if (name === "email") {
      setFormData({ ...formData, [name]: value.trimStart() });
    } else {
      setFormData({ ...formData, [name]: value });
    }
  };

  const handleBankDetailsChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({
      ...prev,
      bankDetails: {
        ...prev.bankDetails,
        [name]: value
      }
    }));
  };

  const handleSubmit = async (e) => {
    if (e) e.preventDefault();
    if (!/^[0-9]{10}$/.test(formData.phone)) {
      toast.error(t("sProfile.validPhone"));
      return;
    }
    if (!formData.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email)) {
      toast.error(t("forgot.validEmail"));
      return;
    }
    setIsSaving(true);
    try {
      const payload = {
        ...formData,
        lat: formData.lat,
        lng: formData.lng,
        radius: formData.radius,
      };
      await sellerApi.updateProfile(payload);
      toast.success(t("sProfile.updated"));
      setIsEditing(false);
      fetchData();
      refreshEarnings();
    } catch (error) {
      toast.error(error.response?.data?.message || t("sProfile.updateFailed"));
    } finally {
      setIsSaving(false);
    }
  };

  const toggleStatus = async () => {
    try {
      const newStatus = !profile.isActive;
      await sellerApi.updateProfile({ isActive: newStatus });
      setProfile((prev) => ({ ...prev, isActive: newStatus }));
      toast.success(newStatus ? t("sProfile.shopNowActive") : t("sProfile.shopNowInactive"));
    } catch (error) {
      toast.error(t("sDash.toggleFailed"));
    }
  };

  const handleShareProfile = () => {
    const shareUrl = window.location.href;
    navigator.clipboard.writeText(shareUrl);
    toast.success(t("sProfile.linkCopied"));
  };

  const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const performanceData = React.useMemo(() => {
    const raw = statsData?.salesTrend ?? [];
    const arr = Array.isArray(raw) ? raw : [];
    if (arr.length > 0) {
      return arr.map((d) => ({
        name: d.name ?? d.date ?? "—",
        revenue: Number(d.sales ?? d.revenue ?? d.total ?? 0) || 0,
      }));
    }
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date();
      d.setDate(d.getDate() - (6 - i));
      return { name: dayNames[d.getDay()], revenue: 0 };
    });
  }, [statsData?.salesTrend]);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[#154D1A]"></div>
      </div>
    );
  }

  // Derived / fallback fields
  const memberSince = profile?.createdAt
    ? new Date(profile.createdAt).toLocaleDateString(sellerLocale(), { month: "long", year: "numeric" })
    : "July 2024";
  const sellerId = profile?._id ? `SEL-${profile._id.substring(18).toUpperCase()}` : "SEL-5F98A";
  const gstin = profile?.gstin || "22AAAAA0000A1Z5";
  const businessType = profile?.businessType || "Proprietorship";
  const panNumber = profile?.panNumber || "ABCDE1234F";
  const storeCategory = profile?.storeCategory || "Organic & Fresh Groceries";

  return (
    <motion.div
      initial={{ opacity: 0, y: 15 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4 }}
      className="max-w-[1200px] mx-auto p-4 md:p-8 font-['Poppins',_sans-serif] bg-[#F7F9F7] space-y-8 pb-20"
    >
      {/* ==================== TOP HERO SECTION ==================== */}
      <div className="relative bg-gradient-to-br from-[#154D1A] via-[#103D14] to-[#0B290E] rounded-[24px] shadow-xl overflow-hidden p-6 md:p-8 text-white">
        {/* Abstract design elements */}
        <div className="absolute top-0 right-0 w-80 h-80 opacity-10 pointer-events-none">
          <svg viewBox="0 0 100 100" className="w-full h-full text-white fill-none stroke-current" strokeWidth="0.5">
            <circle cx="50" cy="50" r="40" />
            <circle cx="50" cy="50" r="30" />
            <circle cx="50" cy="50" r="20" />
          </svg>
        </div>
        <div className="absolute bottom-4 right-12 w-24 h-24 opacity-20 pointer-events-none">
          <svg viewBox="0 0 20 20" className="w-full h-full text-white fill-current">
            <circle cx="2" cy="2" r="1" />
            <circle cx="6" cy="2" r="1" />
            <circle cx="10" cy="2" r="1" />
            <circle cx="14" cy="2" r="1" />
            <circle cx="2" cy="6" r="1" />
            <circle cx="6" cy="6" r="1" />
            <circle cx="10" cy="6" r="1" />
            <circle cx="14" cy="6" r="1" />
            <circle cx="2" cy="10" r="1" />
            <circle cx="6" cy="10" r="1" />
            <circle cx="10" cy="10" r="1" />
            <circle cx="14" cy="10" r="1" />
          </svg>
        </div>

        <div className="flex flex-col lg:flex-row items-center justify-between gap-6 relative z-10">
          {/* Left Side Info */}
          <div className="flex flex-col md:flex-row items-center gap-6 text-center md:text-left">
            <div className="h-24 w-24 md:h-28 md:w-28 rounded-full bg-white/10 backdrop-blur-md p-1.5 shadow-lg flex-shrink-0">
              <div className="h-full w-full rounded-full bg-white/90 flex items-center justify-center border-2 border-white/20">
                <span className="text-4xl font-extrabold text-[#154D1A]">
                  {profile?.name?.charAt(0)}
                </span>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-center md:justify-start gap-2">
                <span className="px-3 py-0.5 bg-white/20 backdrop-blur-md text-white text-[10px] font-bold uppercase tracking-wider rounded-full border border-white/10">
                  {profile?.role || "Seller"}
                </span>
                <button
                  onClick={toggleStatus}
                  className={`flex items-center gap-1.5 px-3 py-0.5 text-[10px] font-bold uppercase tracking-wider rounded-full border transition-all hover:scale-105 active:scale-95 ${
                    profile?.isActive
                      ? "bg-[#2E7D32] text-white border-[#2E7D32]"
                      : "bg-rose-600 text-white border-rose-500"
                  }`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${profile?.isActive ? "bg-emerald-300 animate-pulse" : "bg-rose-200"}`} />
                  {profile?.isActive ? t("common.active") : t("common.inactive")}
                </button>
              </div>

              <h1 className="text-2xl md:text-3xl font-extrabold tracking-tight leading-none text-white">
                {profile?.name}
              </h1>
              <p className="text-white/80 font-medium text-sm">
                {profile?.shopName}
              </p>

              <div className="flex flex-wrap items-center justify-center md:justify-start gap-x-4 gap-y-1 text-xs text-white/60">
                <span className="flex items-center gap-1">
                  <Calendar size={12} /> Member since {memberSince}
                </span>
                <span className="hidden md:inline">•</span>
                <span className="flex items-center gap-1">
                  <Award size={12} /> ID: {sellerId}
                </span>
              </div>
            </div>
          </div>

          {/* Right Side Actions */}
          <div className="flex flex-col sm:flex-row gap-3 w-full lg:w-auto justify-center">
            {!isEditing ? (
              <Button
                onClick={() => setIsEditing(true)}
                className="w-full sm:w-auto bg-white text-[#154D1A] hover:bg-slate-50 transition-all rounded-xl px-6 py-3 font-bold text-xs flex items-center justify-center gap-2 hover:scale-[1.03] active:scale-[0.97]"
              >
                <Edit2 size={14} /> {t("sProfile.editProfile")}
              </Button>
            ) : (
              <div className="flex gap-2 w-full sm:w-auto">
                <Button
                  onClick={() => setIsEditing(false)}
                  className="flex-1 sm:flex-none bg-white/10 hover:bg-white/20 text-white border border-white/20 transition-all rounded-xl px-4 py-3 text-xs font-bold flex items-center justify-center"
                >
{t("common.cancel")}
                </Button>
                <Button
                  onClick={handleSubmit}
                  disabled={isSaving}
                  className="flex-1 sm:flex-none bg-white text-[#154D1A] hover:bg-slate-50 transition-all rounded-xl px-6 py-3 font-bold text-xs flex items-center justify-center gap-2"
                >
                  {isSaving ? t("common.saving") : <><Save size={14} /> {t("common.save")}</>}
                </Button>
              </div>
            )}
            <Button
              onClick={handleShareProfile}
              className="w-full sm:w-auto bg-white/10 hover:bg-white/20 text-white border border-white/10 transition-all rounded-xl px-6 py-3 font-bold text-xs flex items-center justify-center gap-2 hover:scale-[1.03] active:scale-[0.97]"
            >
              <Share2 size={14} /> {t("sProfile.shareProfile")}
            </Button>
          </div>
        </div>
      </div>

      {/* ==================== SECOND ROW ==================== */}
      <div className="grid grid-cols-1 lg:grid-cols-[7fr_3fr] gap-8">
        {/* Business Information Card */}
        <Card className="p-6 md:p-8 border border-slate-100 shadow-[0_4px_20px_rgba(0,0,0,0.03)] rounded-[20px] bg-white transition-all hover:shadow-[0_8px_30px_rgba(0,0,0,0.05)]">
          <h3 className="text-base font-bold text-slate-800 mb-6 flex items-center gap-2 pb-3 border-b border-slate-50">
            <User size={18} className="text-[#154D1A]" />
{t("sProfile.businessProfile")}
          </h3>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Seller Name */}
            <div className="space-y-1.5 group">
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 ml-1">
{t("sProfile.sellerIdentity")}
              </label>
              <div className="relative flex items-center bg-slate-50/50 border border-slate-100/80 rounded-xl px-4 py-3 transition-all hover:border-[#154D1A]/20 focus-within:border-[#154D1A] focus-within:bg-white">
                <User size={16} className="text-slate-400 mr-3 group-focus-within:text-[#154D1A]" />
                <input
                  type="text"
                  name="name"
                  value={formData.name}
                  onChange={handleChange}
                  disabled={!isEditing}
                  className="w-full bg-transparent border-none outline-none text-xs font-semibold text-slate-700 disabled:opacity-85"
                />
              </div>
            </div>

            {/* Store Name */}
            <div className="space-y-1.5 group">
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 ml-1">
{t("sProfile.storeName")}
              </label>
              <div className="relative flex items-center bg-slate-50/50 border border-slate-100/80 rounded-xl px-4 py-3 transition-all hover:border-[#154D1A]/20 focus-within:border-[#154D1A] focus-within:bg-white">
                <Store size={16} className="text-slate-400 mr-3" />
                <input
                  type="text"
                  name="shopName"
                  value={formData.shopName}
                  onChange={handleChange}
                  disabled={!isEditing}
                  className="w-full bg-transparent border-none outline-none text-xs font-semibold text-slate-700 disabled:opacity-85"
                />
              </div>
            </div>

            {/* Phone Number */}
            <div className="space-y-1.5 group">
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 ml-1">
{t("sProfile.phoneNumber")}
              </label>
              <div className="relative flex items-center bg-slate-50/50 border border-slate-100/80 rounded-xl px-4 py-3 transition-all hover:border-[#154D1A]/20 focus-within:border-[#154D1A] focus-within:bg-white">
                <Phone size={16} className="text-slate-400 mr-3" />
                <input
                  type="tel"
                  name="phone"
                  value={formData.phone}
                  onChange={handleChange}
                  disabled={!isEditing}
                  className="w-full bg-transparent border-none outline-none text-xs font-semibold text-slate-700 disabled:opacity-85"
                />
              </div>
            </div>

            {/* Email Address */}
            <div className="space-y-1.5 group">
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 ml-1">
{t("sProfile.emailAddress")}
              </label>
              <div className="relative flex items-center bg-slate-50/50 border border-slate-100/80 rounded-xl px-4 py-3 transition-all hover:border-[#154D1A]/20 focus-within:border-[#154D1A] focus-within:bg-white">
                <Mail size={16} className="text-slate-400 mr-3" />
                <input
                  type="email"
                  name="email"
                  value={formData.email}
                  onChange={handleChange}
                  disabled={!isEditing}
                  className="w-full bg-transparent border-none outline-none text-xs font-semibold text-slate-700 disabled:opacity-85"
                />
              </div>
            </div>

            {/* Date of Birth */}
            <div className="space-y-1.5 group">
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 ml-1">
{t("sAuth.dob")}
              </label>
              <div className="relative flex items-center bg-slate-50/50 border border-slate-100/80 rounded-xl px-4 py-3 transition-all hover:border-[#154D1A]/20 focus-within:border-[#154D1A] focus-within:bg-white">
                <Calendar size={16} className="text-slate-400 mr-3" />
                <input
                  type="date"
                  name="dob"
                  value={formData.dob}
                  onChange={handleChange}
                  disabled={!isEditing}
                  max={new Date().toISOString().split('T')[0]}
                  className="w-full bg-transparent border-none outline-none text-xs font-semibold text-slate-700 disabled:opacity-85"
                />
              </div>
            </div>

            {/* GST Number */}
            <div className="space-y-1.5">
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 ml-1">
{t("sProfile.gstNumber")}
              </label>
              <div className="relative flex items-center bg-slate-50/50 border border-slate-100/80 rounded-xl px-4 py-3">
                <FileText size={16} className="text-slate-400 mr-3" />
                <span className="text-xs font-semibold text-slate-600">{gstin}</span>
              </div>
            </div>

            {/* Business Type */}
            <div className="space-y-1.5">
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 ml-1">
{t("sProfile.businessType")}
              </label>
              <div className="relative flex items-center bg-slate-50/50 border border-slate-100/80 rounded-xl px-4 py-3">
                <Layers size={16} className="text-slate-400 mr-3" />
                <span className="text-xs font-semibold text-slate-600">{businessType}</span>
              </div>
            </div>

            {/* PAN Number */}
            <div className="space-y-1.5">
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 ml-1">
{t("sProfile.panNumber")}
              </label>
              <div className="relative flex items-center bg-slate-50/50 border border-slate-100/80 rounded-xl px-4 py-3">
                <Shield size={16} className="text-slate-400 mr-3" />
                <span className="text-xs font-semibold text-slate-600">{panNumber}</span>
              </div>
            </div>

            {/* Store Category */}
            <div className="space-y-1.5">
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 ml-1">
{t("sProfile.storeCategory")}
              </label>
              <div className="relative flex items-center bg-slate-50/50 border border-slate-100/80 rounded-xl px-4 py-3">
                <Sparkles size={16} className="text-slate-400 mr-3" />
                <span className="text-xs font-semibold text-slate-600">{storeCategory}</span>
              </div>
            </div>
          </div>
        </Card>

        {/* Security & Trust Card */}
        <Card className="p-6 md:p-8 border border-slate-100 shadow-[0_4px_20px_rgba(0,0,0,0.03)] rounded-[20px] bg-white transition-all hover:shadow-[0_8px_30px_rgba(0,0,0,0.05)] flex flex-col justify-between">
          <div>
            <h3 className="text-base font-bold text-slate-800 mb-6 flex items-center gap-2 pb-3 border-b border-slate-50">
              <Shield size={18} className="text-[#154D1A]" />
{t("sProfile.securityTrust")}
            </h3>

            <div className="space-y-5">
              {/* Row 1 */}
              <div className="flex items-center justify-between pb-3 border-b border-slate-50">
                <div className="flex items-center gap-3">
                  <div className="h-8 w-8 rounded-lg bg-emerald-50 flex items-center justify-center text-emerald-600 shrink-0">
                    <CheckCircle size={16} />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-slate-700">{t("sProfile.verification")}</p>
                    <p className="text-[10px] text-slate-500">{t("sProfile.verifiedMerchant")}</p>
                  </div>
                </div>
                <span className="bg-emerald-500 text-white rounded-full p-0.5 text-[8px]">✔️</span>
              </div>

              {/* Row 2 */}
              <div className="flex items-center justify-between pb-3 border-b border-slate-50">
                <div className="flex items-center gap-3">
                  <div className="h-8 w-8 rounded-lg bg-emerald-50 flex items-center justify-center text-emerald-600 shrink-0">
                    <Shield size={16} />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-slate-700">{t("sProfile.identityCheck")}</p>
                    <p className="text-[10px] text-slate-500">{t("sProfile.kycCompliant")}</p>
                  </div>
                </div>
                <span className="bg-emerald-500 text-white rounded-full p-0.5 text-[8px]">✔️</span>
              </div>

              {/* Row 3 */}
              <div className="flex items-center justify-between pb-3 border-b border-slate-50">
                <div className="flex items-center gap-3">
                  <div className="h-8 w-8 rounded-lg bg-emerald-50 flex items-center justify-center text-emerald-600 shrink-0">
                    <Rocket size={16} />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-slate-700">{t("sProfile.growthTier")}</p>
                    <p className="text-[10px] text-slate-500">{t("sProfile.premiumLevel")}</p>
                  </div>
                </div>
                <span className="bg-emerald-500 text-white rounded-full p-0.5 text-[8px]">✔️</span>
              </div>

              {/* Row 4 */}
              <div className="flex items-center justify-between pb-3 border-b border-slate-50">
                <div className="flex items-center gap-3">
                  <div className="h-8 w-8 rounded-lg bg-emerald-50 flex items-center justify-center text-emerald-600 shrink-0">
                    <Globe size={16} />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-slate-700">{t("sProfile.serviceRegion")}</p>
                    <p className="text-[10px] text-slate-500">{t("sProfile.panIndia")}</p>
                  </div>
                </div>
                <span className="bg-emerald-500 text-white rounded-full p-0.5 text-[8px]">✔️</span>
              </div>

              {/* Row 5 */}
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="h-8 w-8 rounded-lg bg-emerald-50 flex items-center justify-center text-emerald-600 shrink-0">
                    <Star size={16} />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-slate-700">{t("sProfile.sellerRating")}</p>
                    <p className="text-[10px] text-slate-500">{t("sProfile.ratingValue", { value: "4.8 / 5.0" })}</p>
                  </div>
                </div>
                <span className="bg-emerald-500 text-white rounded-full p-0.5 text-[8px]">✔️</span>
              </div>
            </div>
          </div>
        </Card>
      </div>

      {/* ==================== BANK DETAILS ROW ==================== */}
      <Card
        id="bank-details-card"
        className={cn(
          "p-6 md:p-8 border shadow-[0_4px_20px_rgba(0,0,0,0.03)] rounded-[20px] bg-white transition-all duration-500 mb-8",
          highlightBank
            ? "border-emerald-500 ring-4 ring-emerald-500/20 bg-emerald-50/10 shadow-lg shadow-emerald-500/10"
            : "border-slate-100 hover:shadow-[0_8px_30px_rgba(0,0,0,0.05)]"
        )}
      >
        <div className="flex justify-between items-center mb-6 border-b border-slate-50 pb-3 flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <h3 className="text-base font-bold text-slate-800 flex items-center gap-2">
              <Wallet size={18} className="text-[#154D1A]" />
{t("sProfile.bankDetails")}
            </h3>
            {highlightBank && (
              <span className="text-[10px] font-bold text-emerald-700 bg-emerald-100 px-2.5 py-0.5 rounded-full animate-pulse">
{t("sProfile.fillForWithdrawals")}
              </span>
            )}
          </div>
          {isEditing && (
            <Button
              type="button"
              onClick={handleSubmit}
              disabled={isSaving}
              className="bg-[#154D1A] hover:bg-[#103b14] text-white rounded-xl px-4 py-2 text-xs font-bold flex items-center gap-1.5 shadow-sm"
            >
              {isSaving ? t("common.saving") : <><Save size={13} /> {t("sProfile.saveBank")}</>}
            </Button>
          )}
        </div>
        
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5 group">
            <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 ml-1">{t("sProfile.bankName")}</label>
            <div className="relative flex items-center bg-slate-50/50 border border-slate-100/80 rounded-xl px-4 py-3 transition-all hover:border-[#154D1A]/20 focus-within:border-[#154D1A] focus-within:bg-white">
              <input
                type="text"
                name="bankName"
                value={formData.bankDetails.bankName}
                onChange={handleBankDetailsChange}
                disabled={!isEditing}
                placeholder={t("sProfile.bankNamePh")}
                className="w-full bg-transparent border-none outline-none text-xs font-semibold text-slate-700 disabled:opacity-85"
              />
            </div>
          </div>
          
          <div className="space-y-1.5 group">
            <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 ml-1">{t("sProfile.accountNumber")}</label>
            <div className="relative flex items-center bg-slate-50/50 border border-slate-100/80 rounded-xl px-4 py-3 transition-all hover:border-[#154D1A]/20 focus-within:border-[#154D1A] focus-within:bg-white">
              <input
                type="text"
                name="accountNumber"
                value={formData.bankDetails.accountNumber}
                onChange={handleBankDetailsChange}
                disabled={!isEditing}
                placeholder={t("sProfile.accountNumber")}
                className="w-full bg-transparent border-none outline-none text-xs font-semibold text-slate-700 disabled:opacity-85"
              />
            </div>
          </div>
          
          <div className="space-y-1.5 group">
            <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 ml-1">{t("sProfile.ifsc")}</label>
            <div className="relative flex items-center bg-slate-50/50 border border-slate-100/80 rounded-xl px-4 py-3 transition-all hover:border-[#154D1A]/20 focus-within:border-[#154D1A] focus-within:bg-white">
              <input
                type="text"
                name="ifscCode"
                value={formData.bankDetails.ifscCode}
                onChange={handleBankDetailsChange}
                disabled={!isEditing}
                placeholder={t("sProfile.ifsc")}
                className="w-full bg-transparent border-none outline-none text-xs font-semibold text-slate-700 disabled:opacity-85 uppercase"
              />
            </div>
          </div>
          
          <div className="space-y-1.5 group">
            <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 ml-1">{t("sProfile.holderName")}</label>
            <div className="relative flex items-center bg-slate-50/50 border border-slate-100/80 rounded-xl px-4 py-3 transition-all hover:border-[#154D1A]/20 focus-within:border-[#154D1A] focus-within:bg-white">
              <input
                type="text"
                name="accountHolderName"
                value={formData.bankDetails.accountHolderName}
                onChange={handleBankDetailsChange}
                disabled={!isEditing}
                placeholder={t("sProfile.holderNamePh")}
                className="w-full bg-transparent border-none outline-none text-xs font-semibold text-slate-700 disabled:opacity-85"
              />
            </div>
          </div>
        </div>
      </Card>

      {/* ==================== THIRD ROW ==================== */}
      <Card className="p-6 md:p-8 border border-slate-100 shadow-[0_4px_20px_rgba(0,0,0,0.03)] rounded-[20px] bg-white transition-all hover:shadow-[0_8px_30px_rgba(0,0,0,0.05)]">
        <div className="flex justify-between items-center mb-6 border-b border-slate-50 pb-3">
          <h3 className="text-base font-bold text-slate-800 flex items-center gap-2">
            <MapPin size={18} className="text-[#154D1A]" />
{t("sProfile.locationService")}
          </h3>
          {isEditing && (
            <Button
              type="button"
              onClick={() => setIsMapOpen(true)}
              className="bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-lg px-4 py-1.5 text-[10px] font-bold tracking-wider uppercase transition-all"
            >
{t("sProfile.manageLocation")}
            </Button>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          <div className="space-y-4">
            <div className="p-4 bg-slate-50 rounded-xl border border-slate-100 space-y-4">
              <div className="flex items-start gap-3">
                <div className="h-8 w-8 rounded-full bg-emerald-50 text-emerald-800 flex items-center justify-center shrink-0 border border-emerald-100">
                  <MapPin size={16} />
                </div>
                <div>
                  <h4 className="text-xs font-bold text-slate-700">{t("sProfile.storeAddress")}</h4>
                  <p className="text-xs text-slate-500 font-medium leading-relaxed mt-1">
                    {formData.address || "Please set your location on the map to define the address."}
                  </p>
                </div>
              </div>

              {formData.lat && (
                <div className="grid grid-cols-2 gap-4 pt-3 border-t border-slate-200/50">
                  <div>
                    <span className="text-[9px] font-semibold text-slate-400 uppercase tracking-wider block">{t("sProfile.latitude")}</span>
                    <span className="text-xs font-semibold text-slate-600 tabular-nums">{formData.lat.toFixed(6)}</span>
                  </div>
                  <div>
                    <span className="text-[9px] font-semibold text-slate-400 uppercase tracking-wider block">{t("sProfile.longitude")}</span>
                    <span className="text-xs font-semibold text-slate-600 tabular-nums">{formData.lng.toFixed(6)}</span>
                  </div>
                </div>
              )}
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="p-3 bg-slate-50/50 rounded-xl border border-slate-100 text-center">
                <span className="text-[9px] font-semibold text-slate-400 uppercase block">{t("sAuth.pincode")}</span>
                <span className="text-xs font-bold text-slate-700 mt-1 block">{formData.pincode || "—"}</span>
              </div>
              <div className="p-3 bg-slate-50/50 rounded-xl border border-slate-100 text-center">
                <span className="text-[9px] font-semibold text-slate-400 uppercase block">{t("sAuth.state")}</span>
                <span className="text-xs font-bold text-slate-700 mt-1 block">{formData.state || "—"}</span>
              </div>
              <div className="p-3 bg-slate-50/50 rounded-xl border border-slate-100 text-center">
                <span className="text-[9px] font-semibold text-slate-400 uppercase block">{t("sAuth.city")}</span>
                <span className="text-xs font-bold text-slate-700 mt-1 block">{formData.city || "—"}</span>
              </div>
            </div>

            <div className="p-3.5 bg-emerald-50/40 rounded-xl border border-emerald-100/50 flex items-start gap-2">
              <span className="bg-emerald-100 text-emerald-800 rounded-full p-0.5 text-[8px] mt-0.5">✔</span>
              <p className="text-[10px] text-emerald-800 font-medium leading-relaxed">
                Active Service Coverage: <span className="font-bold">{formData.radius} KM</span> radius{formData.city ? ` around ${formData.city}${formData.state ? `, ${formData.state}` : ""}` : ""}.
              </p>
            </div>
          </div>

          <div className="h-48 lg:h-auto rounded-xl border border-slate-100 overflow-hidden relative shadow-inner bg-slate-50">
            {formData.lat ? (
              <div className="absolute inset-0 bg-slate-100 flex items-center justify-center flex-col text-slate-400">
                {/* Simulated map placeholder style */}
                <div className="h-10 w-10 bg-[#154D1A] rounded-full flex items-center justify-center text-white mb-2 shadow-md">
                  <MapPin size={20} />
                </div>
                <span className="text-xs font-bold text-slate-700">{t("sProfile.mapPinSet")}</span>
                <span className="text-[10px] text-slate-500 font-semibold mt-0.5">{formData.city ? t("sProfile.coordsActive", { city: formData.city }) : t("sProfile.locationPinSet")}</span>
              </div>
            ) : (
              <div className="absolute inset-0 flex items-center justify-center text-slate-400">
                <MapPin size={32} className="stroke-[1.5] mb-2" />
                <span className="text-xs font-bold">{t("sProfile.noPin")}</span>
              </div>
            )}
          </div>
        </div>
      </Card>

      {/* ==================== FOURTH ROW (Statistics Cards) ==================== */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: t("nav.orders"), value: statsData?.overview?.totalOrders || "0", icon: ShoppingBag, gradient: "from-emerald-500 to-teal-600" },
          { label: t("sDash.revenue"), value: `₹${statsData?.overview?.totalSales || "0"}`, icon: TrendingUp, gradient: "from-[#154D1A] to-[#2E7D32]" },
          { label: t("sProfile.customers"), value: statsData?.overview?.totalCustomers || "0", icon: Users, gradient: "from-indigo-500 to-blue-600" },
          { label: t("nav.products"), value: statsData?.overview?.totalProducts || "0", icon: Award, gradient: "from-amber-500 to-orange-600" },
        ].map((stat, i) => (
          <motion.div
            key={i}
            whileHover={{ y: -4 }}
            transition={{ type: "spring", stiffness: 300 }}
          >
            <Card className="p-4 border border-slate-100 shadow-[0_4px_15px_rgba(0,0,0,0.02)] rounded-[18px] bg-white flex items-center gap-4 transition-all">
              <div className={`h-11 w-11 rounded-xl bg-gradient-to-br ${stat.gradient} flex items-center justify-center text-white shadow-sm shrink-0`}>
                <stat.icon size={20} />
              </div>
              <div>
                <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">{stat.label}</p>
                <h4 className="text-lg font-bold text-slate-800 leading-tight mt-0.5">{stat.value}</h4>
              </div>
            </Card>
          </motion.div>
        ))}
      </div>

      {/* ==================== FIFTH ROW (Performance Overview) ==================== */}
      <Card className="p-6 md:p-8 border border-slate-100 shadow-[0_4px_20px_rgba(0,0,0,0.03)] rounded-[20px] bg-white transition-all hover:shadow-[0_8px_30px_rgba(0,0,0,0.05)]">
        <h3 className="text-base font-bold text-slate-800 mb-6 flex items-center gap-2 pb-3 border-b border-slate-50">
          <BarChart3 size={18} className="text-[#154D1A]" />
{t("sProfile.performance")}
        </h3>

        <div className="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-8">
          {/* Recharts Area Chart */}
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={performanceData}>
                <defs>
                  <linearGradient id="profileRevenueGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#154D1A" stopOpacity={0.2} />
                    <stop offset="95%" stopColor="#154D1A" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: "#94a3b8", fontSize: 10 }} />
                <YAxis axisLine={false} tickLine={false} tick={{ fill: "#94a3b8", fontSize: 10 }} />
                <Tooltip />
                <Area type="monotone" dataKey="revenue" stroke="#154D1A" strokeWidth={2} fillOpacity={1} fill="url(#profileRevenueGrad)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>

          {/* Quick breakdown metrics */}
          <div className="space-y-4 flex flex-col justify-center">
            <div className="p-4 bg-slate-50 rounded-xl border border-slate-100 flex items-center justify-between">
              <div>
                <span className="text-[10px] font-bold text-slate-400 uppercase">{t("sProfile.monthlyOrders")}</span>
                <p className="text-base font-bold text-slate-800 mt-0.5">{statsData?.overview?.totalOrders || 0} Orders</p>
              </div>
              <span className="text-emerald-700 bg-emerald-50 text-[10px] font-bold px-2 py-0.5 rounded-full">{statsData?.overview?.ordersTrend || "+0%"} MoM</span>
            </div>

            <div className="p-4 bg-slate-50 rounded-xl border border-slate-100 flex items-center justify-between">
              <div>
                <span className="text-[10px] font-bold text-slate-400 uppercase">{t("sProfile.revenueGrowth")}</span>
                <p className="text-base font-bold text-slate-800 mt-0.5">₹{statsData?.overview?.totalSales || 0}</p>
              </div>
              <span className="text-emerald-700 bg-emerald-50 text-[10px] font-bold px-2 py-0.5 rounded-full">{statsData?.overview?.salesTrend || "+0%"} Growth</span>
            </div>

            <div className="p-4 bg-slate-50 rounded-xl border border-slate-100 flex items-center justify-between">
              <div>
                <span className="text-[10px] font-bold text-slate-400 uppercase">{t("sProfile.csat")}</span>
                <p className="text-base font-bold text-slate-800 mt-0.5">{t("sProfile.ratingValue", { value: "4.8 / 5.0" })}</p>
              </div>
              <span className="text-emerald-700 bg-emerald-50 text-[10px] font-bold px-2 py-0.5 rounded-full">{t("sProfile.happy", { percent: 98 })}</span>
            </div>
          </div>
        </div>
      </Card>

      {/* ==================== SIXTH ROW (Membership Card) ==================== */}
      {subscription && subscription.plan ? (
        <Card className="bg-gradient-to-br from-amber-500 via-amber-600 to-yellow-700 text-white p-6 md:p-8 rounded-[20px] shadow-lg relative overflow-hidden">
          <div className="absolute top-0 right-0 w-48 h-48 opacity-10 pointer-events-none translate-x-12 -translate-y-12">
            <Zap size={180} />
          </div>
          <div className="flex flex-col md:flex-row items-center justify-between gap-6 relative z-10">
            <div className="space-y-2 text-center md:text-left">
              <span className="px-3 py-1 bg-white/20 backdrop-blur-md text-white text-[10px] font-bold uppercase tracking-wider rounded-full">
{t("sProfile.sellerProgram")}
              </span>
              <h3 className="text-xl font-bold tracking-tight">Active Plan: {subscription.plan.name}</h3>
              <p className="text-white/80 text-xs font-medium">
                {t("sProfile.planExpires", { date: subscription.endDate ? new Date(subscription.endDate).toLocaleDateString(sellerLocale(), { year: "numeric", month: "long", day: "numeric" }) : t("sProfile.never") })}
              </p>

              <div className="flex flex-wrap gap-2 justify-center md:justify-start pt-2">
                {(subscription.plan.features || []).slice(0, 4).map((f, i) => (
                  <span key={i} className="bg-white/10 px-2.5 py-0.5 rounded text-[10px] font-semibold">
                    ⚡ {f.name || f.code || "Premium Feature"}
                  </span>
                ))}
              </div>
            </div>

            <Button
              type="button"
              onClick={() => window.location.href = "/seller/subscription"}
              className="w-full md:w-auto bg-white text-yellow-800 hover:bg-slate-50 transition-all rounded-xl px-8 py-3.5 font-bold text-xs shadow-md whitespace-nowrap hover:scale-105 active:scale-95"
            >
              {subscription.status === "ACTIVE" ? t("sProfile.managePlan") : t("sProfile.renewPlan")}
            </Button>
          </div>
        </Card>
      ) : (
        <Card className="bg-gradient-to-br from-slate-700 via-slate-800 to-slate-900 text-white p-6 md:p-8 rounded-[20px] shadow-lg relative overflow-hidden">
          <div className="absolute top-0 right-0 w-48 h-48 opacity-10 pointer-events-none translate-x-12 -translate-y-12">
            <Zap size={180} />
          </div>
          <div className="flex flex-col md:flex-row items-center justify-between gap-6 relative z-10">
            <div className="space-y-2 text-center md:text-left">
              <span className="px-3 py-1 bg-white/20 backdrop-blur-md text-white text-[10px] font-bold uppercase tracking-wider rounded-full">
{t("sProfile.basicTier")}
              </span>
              <h3 className="text-xl font-bold tracking-tight">{t("sProfile.activePlanBasic")}</h3>
              <p className="text-white/80 text-xs font-medium">{t("sProfile.upgradeBody")}</p>
            </div>

            <Button
              type="button"
              onClick={() => window.location.href = "/seller/subscription"}
              className="w-full md:w-auto bg-white text-slate-900 hover:bg-slate-50 transition-all rounded-xl px-8 py-3.5 font-bold text-xs shadow-md whitespace-nowrap hover:scale-105 active:scale-95"
            >
{t("sDash.upgradeNow")}
            </Button>
          </div>
        </Card>
      )}

      {/* ==================== SEVENTH ROW (Quick Actions) ==================== */}
      <div className="space-y-4">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 ml-1">{t("sProfile.quickActions")}</h3>
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-4">
          {[
            { label: t("sProfile.manageProducts"), icon: Award, path: "/seller/products" },
            { label: t("sProfile.manageOrders"), icon: ShoppingBag, path: "/seller/orders" },
            { label: t("nav.wallet"), icon: Wallet, path: "/seller/withdrawals" },
            { label: t("sProfile.membership"), icon: Zap, path: "/seller/subscription" },
            { label: t("sProfile.reports"), icon: BarChart3, path: "/seller/analytics" }
          ].map((act, idx) => (
            <motion.a
              href={act.path}
              key={idx}
              whileHover={{ scale: 1.03 }}
              whileTap={{ scale: 0.98 }}
              className="p-4 bg-white border border-slate-100 rounded-xl shadow-[0_2px_10px_rgba(0,0,0,0.01)] hover:shadow-md transition-all text-center flex flex-col items-center justify-center gap-2 group cursor-pointer"
            >
              <div className="h-10 w-10 rounded-full bg-emerald-50 text-emerald-800 group-hover:bg-[#154D1A] group-hover:text-white flex items-center justify-center transition-all">
                <act.icon size={18} />
              </div>
              <span className="text-xs font-bold text-slate-700 group-hover:text-[#154D1A] transition-colors leading-tight">
                {act.label}
              </span>
            </motion.a>
          ))}
        </div>
      </div>

      {/* ==================== LANGUAGE ==================== */}
      <div className="max-w-xl mx-auto md:max-w-none bg-white rounded-2xl border border-slate-100 shadow-sm p-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-full bg-emerald-50 text-[#154D1A] flex items-center justify-center">
            <Globe size={18} />
          </div>
          <div>
            <p className="text-sm font-bold text-slate-800">{t("common.language")}</p>
            <p className="text-xs text-slate-500">{getLanguageMeta(language).nativeName}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={openLanguagePicker}
          className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-[#154D1A] hover:bg-emerald-50 transition-colors"
        >
          {t("sProfile.changeLanguage")}
        </button>
      </div>

      {/* ==================== ACCOUNT ACTIONS (Delete Account & Logout) ==================== */}
      <div className="pt-6 space-y-3 max-w-xl mx-auto md:max-w-none">
        <Button
          type="button"
          onClick={promptDeleteAccount}
          variant="outline"
          className="w-full border-red-200 text-red-600 hover:bg-red-50 hover:text-red-700 py-6 rounded-2xl font-bold flex items-center justify-center text-sm shadow-sm"
        >
          <LogOut size={20} className="mr-2" /> {t("sProfile.deleteAccount")}
        </Button>
        <Button
          type="button"
          onClick={promptLogout}
          variant="outline"
          className="w-full border-gray-200 text-gray-700 hover:bg-gray-50 hover:text-gray-900 py-6 rounded-2xl font-bold flex items-center justify-center text-sm shadow-sm"
        >
          <LogOut size={20} className="mr-2" /> {t("sProfile.logout")}
        </Button>
      </div>

      <ConfirmDialog
        isOpen={confirm.isOpen}
        title={confirm.title}
        message={confirm.message}
        confirmLabel={confirm.confirmLabel}
        cancelLabel={confirm.cancelLabel}
        onConfirm={confirm.handleConfirm}
        onCancel={confirm.close}
        loading={confirm.loading}
        variant="danger"
      />

      {isMapOpen && (
        <MapPicker
          isOpen={isMapOpen}
          onClose={() => setIsMapOpen(false)}
          onConfirm={handleLocationSelect}
          initialLocation={
            formData.lat ? { lat: formData.lat, lng: formData.lng } : null
          }
          initialRadius={formData.radius}
          maxRadius={20}
        />
      )}
    </motion.div>
  );
};

export default SellerProfile;
