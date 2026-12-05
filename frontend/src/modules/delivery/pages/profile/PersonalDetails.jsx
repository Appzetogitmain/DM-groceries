import React, { useState, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Save, User, Mail, Phone, MapPin, Calendar, Droplet, Camera, Loader2 } from "lucide-react";
import Button from "@/shared/components/ui/Button";
import Input from "@/shared/components/ui/Input";
import { toast } from "sonner";
import { deliveryApi } from "../../services/deliveryApi";
import { useAuth } from "@core/context/AuthContext";
import { compressImage } from "@core/utils/imageUtils";
import { useDeliveryTranslation as useTranslation } from "../../i18n/useDeliveryTranslation";

const PersonalDetails = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { user: authUser, refreshUser } = useAuth();
  const fileInputRef = useRef(null);
  const [isEditing, setIsEditing] = useState(false);
  const [isBloodGroupOpen, setIsBloodGroupOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [isProcessingImage, setIsProcessingImage] = useState(false);
  const bloodGroups = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];
  const [formData, setFormData] = useState({
    name: "",
    phone: "",
    email: "",
    address: "",
    dob: "",
    bloodGroup: "",
    id: "",
    profileImage: "",
  });

  React.useEffect(() => {
    fetchProfile();
  }, []);

  const fetchProfile = async () => {
    try {
      const res = await deliveryApi.getProfile();
      if (res.data.success || res.data.result) {
        const user = res.data.result || {};
        
        let formattedDob = "";
        if (user.dob) {
          try {
            const d = new Date(user.dob);
            if (!isNaN(d.getTime())) {
              formattedDob = d.toISOString().split("T")[0];
            } else {
              formattedDob = user.dob;
            }
          } catch(e) {}
        }

        setFormData({
          name: user.name || "",
          phone: user.phone || "",
          email: user.email || "",
          address: user.address || "",
          dob: formattedDob,
          bloodGroup: user.bloodGroup || "",
          id: user._id || "",
          profileImage: user.profileImage || authUser?.profileImage || "",
        });
      }
    } catch (error) {
      toast.error(error?.response?.data?.message || t("dPersonalDetails.failed_to_fetch_profile"));
    } finally {
      setLoading(false);
    }
  };

  const handlePhotoSelect = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      toast.error(t("dPersonalDetails.image_size_must_be_up"));
      return;
    }

    setIsProcessingImage(true);
    try {
      const compressed = await compressImage(file, {
        maxWidth: 800,
        maxHeight: 800,
        quality: 0.8,
        maxSizeBytes: 5 * 1024 * 1024,
      });
      setFormData((prev) => ({ ...prev, profileImage: compressed }));
      toast.success(t("dPersonalDetails.photo_selected_and_optimized"));
    } catch (err) {
      console.error("Photo processing error:", err);
      toast.error(t("dPersonalDetails.failed_to_process_photo"));
    } finally {
      setIsProcessingImage(false);
    }
  };

  const handleSave = async () => {
    try {
      await deliveryApi.updateProfile({
        name: formData.name,
        email: formData.email,
        address: formData.address,
        dob: formData.dob,
        bloodGroup: formData.bloodGroup,
        profileImage: formData.profileImage,
      });
      setIsEditing(false);
      await refreshUser();
      toast.success(t("dPersonalDetails.personal_details_updated_successfully"));
    } catch (error) {
      toast.error(error?.response?.data?.message || t("dPersonalDetails.failed_to_update_profile"));
    }
  };

  return (
    <div className="bg-white min-h-screen pb-28 relative font-sans">
      
      {/* Deep Green Header Banner */}
      <div className="bg-[#1A4516] text-white pt-4 pb-12 px-6 relative sticky top-0 z-50">
        <div className="flex items-center">
          <button 
            onClick={() => navigate(-1)} 
            className="p-2 rounded-full hover:bg-white/10 transition-colors mr-2 cursor-pointer"
            aria-label={t("dPersonalDetails.go_back")}
          >
            <ArrowLeft size={18} className="text-white" />
          </button>
          <h1 className="text-lg font-black leading-tight tracking-tight">{t("dPersonalDetails.personal_details")}</h1>
          <div className="ml-auto">
            {isEditing ? (
              <button 
                onClick={handleSave} 
                disabled={isProcessingImage}
                className="h-8 px-4 rounded-full bg-white text-[#1A4516] text-xs font-black hover:bg-gray-100 transition-colors cursor-pointer shadow-sm flex items-center gap-1 disabled:opacity-50"
              >
                <Save size={12} /> {t("dPersonalDetails.save")}
              </button>
            ) : (
              <button 
                onClick={() => setIsEditing(true)} 
                className="h-8 px-4 rounded-full bg-white/10 border border-white/10 hover:bg-white/20 text-white text-xs font-bold transition-colors cursor-pointer"
              >
               {t("dPersonalDetails.edit")}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Main Content Area overlapping with rounded corners */}
      <div className="bg-white rounded-t-[32px] -mt-5 pt-10 px-5 space-y-4 relative z-10">
        
        {/* Hidden File Input for Avatar */}
        <input 
          type="file" 
          ref={fileInputRef} 
          accept="image/*" 
          onChange={handlePhotoSelect} 
          className="hidden" 
        />

        {/* Profile Photo */}
        <div className="flex flex-col items-center justify-center py-4">
          <div className="relative">
            <div 
              className={`w-20 h-20 rounded-full p-0.5 bg-white shadow-md overflow-hidden flex items-center justify-center bg-gray-50 ${isEditing ? 'cursor-pointer ring-2 ring-[#1A4516]/30 hover:ring-[#1A4516]' : ''}`}
              onClick={() => isEditing && !isProcessingImage && fileInputRef.current?.click()}
              title={isEditing ? t("dPersonalDetails.click_to_change_photo") : t("dPersonalDetails.profile_photo")}
            >
              {isProcessingImage ? (
                <div className="flex flex-col items-center justify-center">
                  <Loader2 size={24} className="animate-spin text-[#1A4516]" />
                </div>
              ) : (
                <img
                  src={formData.profileImage || "https://cdn-icons-png.flaticon.com/512/149/149071.png"}
                  alt={t("dPersonalDetails.profile")}
                  className="w-full h-full rounded-full object-cover bg-gray-100"
                  onError={(e) => {
                    e.target.onerror = null;
                    e.target.src = "https://cdn-icons-png.flaticon.com/512/149/149071.png";
                  }}
                />
              )}
            </div>
            {isEditing && (
              <button 
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isProcessingImage}
                className="absolute bottom-0 right-0 bg-[#1A4516] text-white p-1.5 rounded-full shadow-md hover:bg-[#153b12] active:scale-95 transition-all cursor-pointer disabled:opacity-50"
                title={t("dPersonalDetails.change_photo")}
              >
                {isProcessingImage ? <Loader2 size={13} className="animate-spin" /> : <Camera size={13} />}
              </button>
            )}
          </div>
          <p className="mt-2.5 text-[11px] font-bold text-gray-400">{t("dPersonalDetails.delivery_partner_id")} {formData.id ? formData.id.substring(0, 6).toUpperCase() : ""}</p>
          {isEditing && (
            <p className="text-[10px] font-semibold text-[#1A4516] mt-0.5 cursor-pointer" onClick={() => fileInputRef.current?.click()}>
             {t("dPersonalDetails.tap_photo_to_change")}
            </p>
          )}
        </div>

        {/* Form Fields */}
        <div className="space-y-3.5 bg-white p-4 rounded-xl border border-gray-100 shadow-sm">
          <Input
            label={t("dPersonalDetails.full_name")}
            value={formData.name}
            onChange={(e) => setFormData({...formData, name: e.target.value})}
            readOnly={!isEditing} 
            icon={User}
            className={!isEditing ? "bg-gray-50/60 border-transparent text-gray-700" : "bg-white border-gray-200 text-gray-900 focus:ring-2 focus:ring-[#1A4516]/10 focus:border-[#1A4516]"}
          />
          
          <Input
            label={t("dPersonalDetails.phone_number")}
            value={formData.phone}
            readOnly={true} 
            icon={Phone}
            className="bg-gray-50 border-transparent text-gray-400"
            helperText={t("dPersonalDetails.contact_support_to_change_phone")}
          />

          <Input
            label={t("dPersonalDetails.email_address")}
            value={formData.email}
            readOnly={!isEditing}
            onChange={(e) => setFormData({...formData, email: e.target.value})}
            icon={Mail}
            type="email"
            className={!isEditing ? "bg-gray-50/60 border-transparent text-gray-700" : "bg-white border-gray-200 text-gray-900 focus:ring-2 focus:ring-[#1A4516]/10 focus:border-[#1A4516]"}
          />

          <div className="relative">
            <label className="block text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-1 ml-1">{t("dPersonalDetails.current_address")}</label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-gray-400">
                <MapPin size={16} />
              </div>
              <textarea
                value={formData.address}
                readOnly={!isEditing}
                onChange={(e) => setFormData({...formData, address: e.target.value})}
                className={`w-full pl-9 pr-4 py-2 rounded-xl text-xs border outline-none transition-all resize-none ${
                  !isEditing 
                    ? "bg-gray-50/60 border-transparent text-gray-700" 
                    : "bg-white border-gray-200 focus:ring-2 focus:ring-[#1A4516]/10 focus:border-[#1A4516]"
                }`}
                rows={2}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3.5">
            <Input
              label={t("dPersonalDetails.date_of_birth")}
              value={formData.dob}
              type="date"
              readOnly={!isEditing}
              onChange={(e) => setFormData({...formData, dob: e.target.value})}
              icon={Calendar}
              className={!isEditing ? "bg-gray-50/60 border-transparent text-gray-700" : "bg-white border-gray-200 text-gray-900 focus:ring-2 focus:ring-[#1A4516]/10 focus:border-[#1A4516]"}
            />
            <div className="w-full space-y-1 relative">
              <label className="block text-sm font-medium text-gray-700">{t("dPersonalDetails.blood_group")}</label>
              <div 
                onClick={() => isEditing && setIsBloodGroupOpen(!isBloodGroupOpen)}
                className={`flex h-10 w-full rounded-md border px-3 py-2 text-sm justify-between items-center ${
                  !isEditing 
                    ? "bg-gray-50/60 border-transparent text-gray-700" 
                    : "bg-white border-gray-200 text-gray-900 cursor-pointer shadow-sm focus-within:ring-2 focus-within:ring-[#1A4516]/10 focus-within:border-[#1A4516]"
                }`}
              >
                <span>{formData.bloodGroup || t("dPersonalDetails.select_blood_group")}</span>
                {isEditing && (
                  <svg className={`h-4 w-4 text-gray-400 transition-transform ${isBloodGroupOpen ? "rotate-180" : ""}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" />
                  </svg>
                )}
              </div>
              
              {isBloodGroupOpen && isEditing && (
                <div className="absolute z-50 w-full mt-1 bg-white border border-gray-100 rounded-lg shadow-lg overflow-hidden py-1 top-[100%] max-h-48 overflow-y-auto">
                  {bloodGroups.map(bg => (
                    <div 
                      key={bg}
                      onClick={() => {
                        setFormData({...formData, bloodGroup: bg});
                        setIsBloodGroupOpen(false);
                      }}
                      className={`px-4 py-2.5 text-sm cursor-pointer hover:bg-[#1A4516]/5 transition-colors ${
                        formData.bloodGroup === bg ? 'bg-[#1A4516]/10 text-[#1A4516] font-bold' : 'text-gray-700 font-medium'
                      }`}
                    >
                      {bg}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {isEditing && (
            <div className="pt-4">
              <Button onClick={handleSave} className="w-full bg-[#1A4516] hover:bg-[#153b12] text-white py-3">
                <Save size={16} className="mr-2" />
               {t("dPersonalDetails.save_changes")}
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default PersonalDetails;
