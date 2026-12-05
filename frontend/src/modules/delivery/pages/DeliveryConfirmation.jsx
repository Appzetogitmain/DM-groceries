import React, { useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import {
  CheckCircle,
  Camera,
  IndianRupee,
  ArrowRight,
  ShieldCheck,
  Home,
  X,
} from "lucide-react";
import { motion } from "framer-motion";
import Button from "@/shared/components/ui/Button";
import { formatOrderId } from "@/lib/utils";
import Card from "@/shared/components/ui/Card";
import confetti from "canvas-confetti";

import { useParams } from "react-router-dom";
import { deliveryApi } from "../services/deliveryApi";
import { compressImage } from "@core/utils/imageUtils";
import { captureFromNativeCamera } from "../utils/nativeCamera";
import { toast } from "sonner";
import DeliverySlideButton from "../components/DeliverySlideButton";
import OtpInput from "../components/OtpInput";
import { useDeliveryTranslation as useTranslation } from "../i18n/useDeliveryTranslation";

const DeliveryConfirmation = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { orderId } = useParams();
  const [order, setOrder] = useState(null);
  const [cashCollected, setCashCollected] = useState("");
  const [otpGenerated, setOtpGenerated] = useState(false);
  const [isCompleted, setIsCompleted] = useState(false);
  const [loading, setLoading] = useState(true);
  const [deliveryPhoto, setDeliveryPhoto] = useState(null);
  const [deliveryPhotoPreview, setDeliveryPhotoPreview] = useState(null);
  const photoInputRef = useRef(null);

  useEffect(() => {
    return () => {
      if (deliveryPhotoPreview?.startsWith('blob:')) {
        URL.revokeObjectURL(deliveryPhotoPreview);
      }
    };
  }, [deliveryPhotoPreview]);

  useEffect(() => {
    const fetchOrder = async () => {
      try {
        setLoading(true);
        const res = await deliveryApi.getOrderDetails(orderId);
        if (res.data.success) {
          setOrder(res.data.result);
        }
      } catch (error) {
        toast.error(t("dDeliveryConfirmation.failed_to_load_order_details"));
      } finally {
        setLoading(false);
      }
    };
    fetchOrder();
  }, [orderId]);

  const processDeliveryPhoto = async (file) => {
    if (!file) return;
    try {
      const compressed = await compressImage(file, {
        maxWidth: 1024,
        maxHeight: 1024,
        quality: 0.8,
        maxSizeBytes: 25 * 1024 * 1024,
      });
      setDeliveryPhotoPreview(compressed);
      setDeliveryPhoto(file);
    } catch {
      setDeliveryPhoto(file);
      const reader = new FileReader();
      reader.onload = (ev) => setDeliveryPhotoPreview(ev.target.result);
      reader.readAsDataURL(file);
    }
  };

  const handleTakePhotoClick = async () => {
    const result = await captureFromNativeCamera();
    if (!result.handled) {
      photoInputRef.current?.click();
      return;
    }
    if (result.file) {
      await processDeliveryPhoto(result.file);
    } else if (result.error) {
      toast.error(result.error);
    }
  };

  const handleOtpGenerated = (data) => {
    console.log("OTP generated successfully:", data);
    setOtpGenerated(true);
  };

  const handleOtpGenerationError = (error) => {
    console.error("Failed to generate OTP:", error);
    // Error is already displayed via toast in DeliverySlideButton
  };

  const handleOtpValidationSuccess = (data) => {
    console.log("OTP validated successfully:", data);
    setIsCompleted(true);
    confetti({
      particleCount: 150,
      spread: 70,
      origin: { y: 0.6 },
      colors: ["var(--primary)", "#3b82f6", "#f59e0b"],
    });

    setTimeout(() => {
      navigate("/delivery/dashboard");
    }, 2500);
  };

  const handleOtpValidationError = (error) => {
    console.error("OTP validation error:", error);
    // Error is already displayed via toast in OtpInput
  };

  if (loading) {
    return <div className="min-h-screen flex items-center justify-center">{t("dDeliveryConfirmation.loading")}</div>;
  }

  const orderAmount = order?.pricing?.total || 0;
  const isPrepaid = order?.payment?.method?.toLowerCase() !== 'cash' && order?.payment?.method?.toLowerCase() !== 'cod';

  if (isCompleted) {
    return (
      <div className="min-h-screen bg-brand-50 flex flex-col items-center justify-center p-6 text-center">
        <motion.div
          initial={{ scale: 0 }}
          animate={{ scale: 1 }}
          transition={{ type: "spring", stiffness: 260, damping: 20 }}
          className="bg-white rounded-full p-6 shadow-xl mb-6">
          <CheckCircle className="text-brand-500 w-24 h-24" strokeWidth={1.5} />
        </motion.div>
        <motion.h1
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.2 }}
          className="text-3xl font-bold text-gray-900 mb-2">
         {t("dDeliveryConfirmation.delivery_successful")}
        </motion.h1>
        <motion.p
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.4 }}
          className="text-gray-500 mb-8">{t("dDeliveryConfirmation.order_has_been_delivered", { v1: formatOrderId(orderId) })}</motion.p>
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.6 }}>
          <Button
            onClick={() => navigate("/delivery/dashboard")}
            className="px-8">
           {t("dDeliveryConfirmation.back_to_dashboard")}
          </Button>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="bg-gray-50/50 min-h-screen flex flex-col p-6">
      {/* Header */}
      <div className="flex justify-between items-center mb-6 pt-2 sticky top-0 z-50">
        <h1 className="ds-h2 text-gray-900">{t("dDeliveryConfirmation.confirm_delivery")}</h1>
        <div className="text-xs font-bold text-gray-400">{t("dDeliveryConfirmation.order", { v1: formatOrderId(orderId) })}</div>
      </div>

      <div className="flex-1 space-y-6 max-w-lg mx-auto w-full">
        {/* Payment Card */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4 }}>
          <Card
            className={`p-6 border-l-4 ${isPrepaid ? "border-l-brand-500 bg-brand-50/30" : "border-l-orange-500 bg-orange-50/30"}`}>
            <div className="flex justify-between items-start mb-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-gray-500 mb-1">
                  {isPrepaid ? t("dDeliveryConfirmation.payment_status") : t("dDeliveryConfirmation.amount_to_collect")}
                </p>
                <h2
                  className={`text-4xl font-extrabold ${isPrepaid ? "text-brand-600" : "text-orange-600"}`}>
                  {isPrepaid ? t("dDeliveryConfirmation.paid") : `₹${orderAmount}`}
                </h2>
              </div>
              <div
                className={`p-3 rounded-full ${isPrepaid ? "bg-brand-100 text-brand-600" : "bg-orange-100 text-orange-600"}`}>
                {isPrepaid ? (
                  <CheckCircle size={32} />
                ) : (
                  <IndianRupee size={32} />
                )}
              </div>
            </div>

            {!isPrepaid && (
              <div className="bg-white p-4 rounded-xl border border-orange-100 shadow-sm mt-4">
                <label className="block text-sm font-medium text-gray-700 mb-2">
                 {t("dDeliveryConfirmation.cash_received")}
                </label>
                <div className="relative rounded-md shadow-sm">
                  <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
                    <span className="text-gray-500 sm:text-sm font-bold">
                      ₹
                    </span>
                  </div>
                  <input
                    type="number"
                    className="block w-full rounded-lg border-gray-300 pl-8 pr-4 py-3 focus:border-orange-500 focus:ring-orange-500 text-lg font-bold bg-gray-50 focus:bg-white transition-all outline-none"
                    placeholder="0.00"
                    value={cashCollected}
                    onChange={(e) => setCashCollected(e.target.value)}
                  />
                </div>
                {Number(cashCollected) > orderAmount && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: "auto" }}
                    className="mt-3 p-2 bg-brand-50 border border-brand-100 rounded-lg text-sm text-brand-700 font-medium flex items-center">
                    <CheckCircle size={16} className="mr-2" />
                   {t("dDeliveryConfirmation.return_change")}{" "}
                    <span className="font-bold ml-1">
                      ₹{Number(cashCollected) - orderAmount}
                    </span>
                  </motion.div>
                )}
              </div>
            )}
          </Card>
        </motion.div>

        {/* Security OTP */}
        {!otpGenerated ? (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1, duration: 0.4 }}>
            <Card className="p-6">
              <div className="flex items-center mb-4 text-gray-800">
                <ShieldCheck className="mr-2 text-primary" size={24} />
                <h3 className="font-bold text-lg">{t("dDeliveryConfirmation.generate_delivery_otp")}</h3>
              </div>
              <p className="text-gray-500 text-sm mb-4">
               {t("dDeliveryConfirmation.slide_the_button_below_to")}
              </p>

              <DeliverySlideButton
                orderId={orderId}
                onSuccess={handleOtpGenerated}
                onError={handleOtpGenerationError}
              />
            </Card>
          </motion.div>
        ) : (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1, duration: 0.4 }}>
            <Card className="p-6">
              <OtpInput
                orderId={orderId}
                onSuccess={handleOtpValidationSuccess}
                onError={handleOtpValidationError}
              />
            </Card>
          </motion.div>
        )}

        {/* Proof of Delivery (Optional) */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.2, duration: 0.4 }}>
          <Card className="p-0 overflow-hidden">
            <input
              ref={photoInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => processDeliveryPhoto(e.target.files?.[0])}
            />
            {deliveryPhotoPreview ? (
              <div className="relative">
                <img
                  src={deliveryPhotoPreview}
                  alt={t("dDeliveryConfirmation.delivery_proof")}
                  className="w-full h-48 object-cover"
                />
                <button
                  type="button"
                  onClick={() => { setDeliveryPhoto(null); setDeliveryPhotoPreview(null); }}
                  className="absolute top-2 right-2 p-1.5 bg-black/50 rounded-full text-white hover:bg-black/70 transition-colors"
                >
                  <X size={14} />
                </button>
                <div className="p-3 bg-green-50 flex items-center gap-2">
                  <CheckCircle size={16} className="text-green-600" />
                  <span className="text-sm font-medium text-green-700">{t("dDeliveryConfirmation.photo_captured")}</span>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={handleTakePhotoClick}
                className="w-full p-4 flex flex-col items-center justify-center text-gray-500 hover:bg-gray-50 transition-colors"
              >
                <Camera size={32} className="mb-2 text-gray-400" />
                <span className="font-medium text-sm">{t("dDeliveryConfirmation.take_delivery_photo_optional")}</span>
                <span className="text-xs text-gray-400 mt-0.5">{t("dDeliveryConfirmation.opens_camera_directly")}</span>
              </button>
            )}
          </Card>
        </motion.div>
      </div>
    </div >
  );
};

export default DeliveryConfirmation;

