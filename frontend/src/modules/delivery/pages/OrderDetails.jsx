import React, { useState, useEffect, useMemo, useCallback } from "react";
import { useParams, useNavigate, useLocation } from "react-router-dom";
import { useAuth } from "@/core/context/AuthContext";
import {
  Phone,
  MessageSquare,
  ChevronDown,
  ChevronRight,
  Navigation,
  Package,
  CheckCircle,
  Store,
  User,
  AlertTriangle,
  ShieldCheck,
  IndianRupee,
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import Button from "@/shared/components/ui/Button";
import Card from "@/shared/components/ui/Card";
import { toast } from "sonner";
import { deliveryApi } from "../services/deliveryApi";
import { Loader2 } from "lucide-react";
import DeliveryTrackingMap from "../components/DeliveryTrackingMap";
import { formatOrderId } from "@/lib/utils";
import DeliverySlideButton from "../components/DeliverySlideButton";
import OtpInput from "../components/OtpInput";
import ReturnPickupProofUpload from "../components/ReturnPickupProofUpload";
import {
  getCachedDeliveryPartnerLocation,
  getCurrentPositionWithCache,
} from "../utils/deliveryLastLocation";
import { createSocketTokenReader } from "@core/utils/authStorage";
import { STORAGE_KEYS } from "@core/utils/storage";
import {
  getOrderSocket,
  joinOrderRoom,
  leaveOrderRoom,
  onOrderStatusUpdate,
} from "@/core/services/orderSocket";
import { useDeliveryTranslation as useTranslation } from "../i18n/useDeliveryTranslation";
import { localizeAddress } from "../i18n/format";
import deliveryI18n from "../i18n";
import { deliveryLocale } from "../i18n/format";

const getPublicStatusStage = (internalStep) => {
  if (internalStep >= 4) return 3;
  if (internalStep >= 3) return 2;
  return 1;
};

// Maps return backend status → 5-step UI
// Step 1: Accepted, navigate to customer
// Step 2: At customer, upload proof + customer OTP
// Step 3: In transit, navigate to seller
// Step 4: At seller, request seller OTP
// Step 5: Completed
const orderOfReturn = (s) => {
  if (!s || s === "none") return 1;
  const lower = s.toLowerCase();
  if (["returned", "qc_passed", "qc_failed", "refund_completed"].includes(lower)) return 5;
  if (lower === "return_drop_pending") return 4;
  if (lower === "return_in_transit") return 3;
  if (lower === "return_pickup_assigned") return 1;
  return 1; // return_approved also = 1
};

const PUBLIC_STATUS_STEPS = [
  { id: 1, labelKey: "dOrderDetails.step_confirmed" },
  { id: 2, labelKey: "dOrderDetails.step_out_for_delivery" },
  { id: 3, labelKey: "dOrderDetails.step_delivered" },
];

const getPersistedRiderStep = (order, viewType) => {
  if (!order) return 1;

  // Handle Return Flow Steps (5-step UI)
  if (viewType !== "FORWARD" && order.returnStatus && order.returnStatus !== "none") {
    const rs = order.returnStatus.toLowerCase();
    if (["returned", "qc_passed", "qc_failed", "refund_completed"].includes(rs)) return 5;
    if (rs === "return_drop_pending") return 4;
    if (rs === "return_in_transit") return 3;
    if (rs === "return_pickup_assigned" || rs === "return_approved") return 1;
  }

  const workflowStatus = String(order.workflowStatus || "").toUpperCase();
  const legacyStatus = String(order.status || "").toLowerCase();
  const riderStep = Number(order.deliveryRiderStep) || 0;

  if (
    riderStep >= 4 ||
    workflowStatus === "DELIVERED" ||
    legacyStatus === "delivered"
  ) {
    return 4;
  }

  if (
    riderStep >= 3 ||
    workflowStatus === "OUT_FOR_DELIVERY" ||
    legacyStatus === "out_for_delivery" ||
    order.outForDeliveryAt
  ) {
    return 3;
  }

  if (
    riderStep >= 2 ||
    workflowStatus === "PICKUP_READY" ||
    legacyStatus === "packed" ||
    order.pickupReadyAt
  ) {
    return 2;
  }

  return 1;
};

const DEFAULT_CITY_SPEED_KMPH = 24;

const hasValidLatLng = (location) =>
  location &&
  typeof location.lat === "number" &&
  typeof location.lng === "number" &&
  Number.isFinite(location.lat) &&
  Number.isFinite(location.lng);

const toRadians = (value) => (value * Math.PI) / 180;

const distanceMeters = (from, to) => {
  if (!hasValidLatLng(from) || !hasValidLatLng(to)) return null;
  const r = 6371000;
  const dLat = toRadians(to.lat - from.lat);
  const dLng = toRadians(to.lng - from.lng);
  const lat1 = toRadians(from.lat);
  const lat2 = toRadians(to.lat);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * r * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

const formatArrivalTime = (arrivalMs) =>
  new Date(arrivalMs).toLocaleTimeString(deliveryLocale(), {
    hour: "numeric",
    minute: "2-digit",
  });

const formatArrivingIn = (minutes) => {
  if (!Number.isFinite(minutes) || minutes < 0) return deliveryI18n.t("dOrderDetails.soon");
  const rounded = Math.max(1, Math.round(minutes));
  return deliveryI18n.t("dOrderDetails.min_count", { count: rounded });
};

const formatDistance = (meters) => {
  if (!Number.isFinite(meters) || meters <= 0) return "—";
  if (meters < 1000) {
    return `${Math.max(50, Math.round(meters / 10) * 10)} m`;
  }
  return deliveryI18n.t("common.km", { value: (meters / 1000).toFixed(meters >= 10000 ? 1 : 2) });
};

const estimateMinutesFromDistance = (meters) => {
  if (!Number.isFinite(meters) || meters <= 0) return null;
  return (meters * 60) / (DEFAULT_CITY_SPEED_KMPH * 1000);
};

const OrderDetails = () => {
  const { t } = useTranslation();
  const { orderId } = useParams();
  const location = useLocation();
  const searchParams = new URLSearchParams(location.search);
  const viewType = searchParams.get("type"); // "FORWARD" or "RETURN"

  const { user } = useAuth();
  const [accepting, setAccepting] = useState(false);
  const navigate = useNavigate();
  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(true);
  const [step, setStep] = useState(1); // Internal rider flow: 1 pickup, 2 at store, 3 delivery, 4 delivered
  const [itemsExpanded, setItemsExpanded] = useState(false);
  const [isSlideComplete, setIsSlideComplete] = useState(false);
  const [dragX, setDragX] = useState(0);
  const [showOtpInput, setShowOtpInput] = useState(false);
  const [showSellerOtpInput, setShowSellerOtpInput] = useState(false);
  const [showDropOtpInput, setShowDropOtpInput] = useState(false);
  const [pickupProofSubmitted, setPickupProofSubmitted] = useState(false);
  const [routeStats, setRouteStats] = useState(null);
  const [clockTick, setClockTick] = useState(Date.now());

  const isReturn = viewType === "FORWARD" ? false : !!(order?.returnStatus && order.returnStatus !== "none");

  // Helper to open/close OTP modal and persist to survive camera WebView restarts
  const openOtpModal = useCallback((type) => {
    if (type === "customer") {
      setShowOtpInput(true);
      setShowSellerOtpInput(false);
      setShowDropOtpInput(false);
    } else if (type === "seller") {
      setShowSellerOtpInput(true);
      setShowOtpInput(false);
      setShowDropOtpInput(false);
    } else if (type === "drop") {
      setShowDropOtpInput(true);
      setShowOtpInput(false);
      setShowSellerOtpInput(false);
    }
    if (orderId && type) {
      try { sessionStorage.setItem(`rider_active_otp_${orderId}`, type); } catch {}
    }
  }, [orderId]);

  const closeOtpModal = useCallback(() => {
    setShowOtpInput(false);
    setShowSellerOtpInput(false);
    setShowDropOtpInput(false);
    if (orderId) {
      try { sessionStorage.removeItem(`rider_active_otp_${orderId}`); } catch {}
    }
  }, [orderId]);

  // Restore step and active OTP modal from sessionStorage on mount (protects against camera WebView restarts)
  useEffect(() => {
    if (!orderId) return;
    try {
      const saved = sessionStorage.getItem(`rider_step_${orderId}`);
      if (saved) {
        const savedStep = Number(saved);
        if (savedStep > 1) setStep(savedStep);
      }
      const activeOtp = sessionStorage.getItem(`rider_active_otp_${orderId}`);
      if (activeOtp === "customer") setShowOtpInput(true);
      else if (activeOtp === "seller") setShowSellerOtpInput(true);
      else if (activeOtp === "drop") setShowDropOtpInput(true);
    } catch {}
  }, [orderId]);

  // Persist step changes to survive camera WebView restarts
  const persistStep = useCallback((newStep) => {
    setStep(newStep);
    try {
      sessionStorage.setItem(`rider_step_${orderId}`, String(newStep));
    } catch {}
  }, [orderId]);

  // Cleanup step sessionStorage when delivery/return is complete
  useEffect(() => {
    if (step >= 4) {
      try {
        sessionStorage.removeItem(`rider_step_${orderId}`);
        sessionStorage.removeItem(`rider_active_otp_${orderId}`);
        sessionStorage.removeItem(`proof_imgs_otp_${orderId}`);
      } catch {}
    }
  }, [step, orderId]);

  const fetchOrderDetails = useCallback(async () => {
    if (!orderId) return;
    try {
      const response = await deliveryApi.getOrderDetails(orderId);
      const ord = response.data.result;
      setOrder(ord);
      setStep(getPersistedRiderStep(ord, viewType));
    } catch (error) {
      toast.error(t("dOrderDetails.failed_to_fetch_order_details"));
      navigate("/delivery/dashboard");
    } finally {
      setLoading(false);
    }
  }, [orderId, navigate]);

  useEffect(() => {
    fetchOrderDetails();
  }, [fetchOrderDetails]);

  useEffect(() => {
    const iv = setInterval(() => setClockTick(Date.now()), 30000);
    return () => clearInterval(iv);
  }, []);

  // Listen for order:status:update — immediately hide map when delivered
  useEffect(() => {
    if (!orderId) return undefined;
    const getToken = createSocketTokenReader(STORAGE_KEYS.AUTH_DELIVERY);
    getOrderSocket(getToken);
    joinOrderRoom(orderId, getToken);

    const off = onOrderStatusUpdate(getToken, (payload) => {
      const ws = String(payload?.workflowStatus || "").toUpperCase();
      if (ws === "DELIVERED") {
        setStep(4);
        setOrder((prev) => prev ? { ...prev, status: "delivered", workflowStatus: "DELIVERED" } : prev);
      }
    });

    return () => {
      off();
      leaveOrderRoom(orderId, getToken);
    };
  }, [orderId]);

  const steps = useMemo(() => {

    if (isReturn) {
      return [
        {
          id: 1,
          label: t("dOrderDetails.task_accepted"),
          action: "NAVIGATE TO CUSTOMER",
          color: "bg-brand-500",
          bg: "bg-brand-50",
          text: "text-brand-600",
        },
        {
          id: 2,
          label: t("dOrderDetails.at_customer"),
          action: "UPLOAD PROOF & OTP",
          color: "bg-orange-500",
          bg: "bg-orange-50",
          text: "text-orange-600",
        },
        {
          id: 3,
          label: t("dOrderDetails.in_transit"),
          action: "NAVIGATE TO SELLER",
          color: "bg-purple-600",
          bg: "bg-purple-50",
          text: "text-purple-600",
        },
        {
          id: 4,
          label: t("dOrderDetails.at_seller"),
          action: "SELLER OTP VERIFY",
          color: "bg-green-600",
          bg: "bg-green-50",
          text: "text-green-600",
        },
        {
          id: 5,
          label: t("dOrderDetails.completed"),
          action: "DONE",
          color: "bg-brand-700",
          bg: "bg-brand-50",
          text: "text-brand-700",
        },
      ];
    }

    return [
      {
        id: 1,
        label: t("dOrderDetails.navigate_to_store"),
        action: "ARRIVED AT STORE",
        color: "bg-black ",
        bg: "bg-brand-50",
        text: "text-brand-600",
      },
      {
        id: 2,
        label: t("dOrderDetails.at_store"),
        action: "PICKED UP ORDER",
        color: "bg-orange-500",
        bg: "bg-orange-50",
        text: "text-orange-600",
      },
      {
        id: 3,
        label: t("dOrderDetails.start_delivery"),
        action: "START DELIVERY",
        color: "bg-black ",
        bg: "bg-brand-50",
        text: "text-brand-600",
      },
      {
        id: 4,
        label: t("dOrderDetails.delivering"),
        action: "DELIVERED",
        color: "bg-brand-700",
        bg: "bg-brand-50",
        text: "text-brand-700",
      },
    ];
  }, [order?.returnStatus]);

  // For return flow: 5 steps map to 3 public stages
  // Steps 1-2 = Stage 1 (Return Assigned)
  // Steps 3-4 = Stage 2 (Out for Pickup)
  // Step 5    = Stage 3 (Return Received)
  const publicStatusStage = isReturn
    ? step >= 5 ? 3 : step >= 3 ? 2 : 1
    : getPublicStatusStage(step);
  const cachedRiderLocation = getCachedDeliveryPartnerLocation(30 * 60 * 1000);
  const destinationLocation = order?.address?.location;

  const summary = useMemo(() => {
    const actualDist = order?.distanceSnapshot?.distanceKmActual || order?.paymentBreakdown?.distanceKmActual;
    const finalDistanceStr = actualDist ? t("common.km", { value: actualDist >= 10 ? actualDist.toFixed(1) : actualDist.toFixed(2) }) : t("common.km", { value: 0 });

    if (publicStatusStage === 3 || step >= 4) {
      return {
        arrivalTimeText: t("dOrderDetails.arrived"),
        arrivingInText: t("dOrderDetails.delivered"),
        totalDistanceText: finalDistanceStr,
      };
    }

    if (!order) {
      return {
        arrivalTimeText: "--",
        arrivingInText: "--",
        totalDistanceText: "—",
      };
    }


    const routeDistanceMeters = Number(
      routeStats?.routeDistanceMeters ?? routeStats?.distanceMeters,
    );
    const routeDurationSeconds = Number(routeStats?.routeDurationSeconds);
    const riderLocation = routeStats?.rider || cachedRiderLocation;
    const sellerCoords = order?.seller?.location?.coordinates;
    const sellerLocation =
      Array.isArray(sellerCoords) && sellerCoords.length >= 2
        ? { lat: sellerCoords[1], lng: sellerCoords[0] }
        : null;
    // Return: steps 1-2 navigate to customer, steps 3-4 navigate to seller
    const targetLocation = isReturn
      ? step <= 2
        ? destinationLocation
        : sellerLocation
      : step <= 2
        ? sellerLocation
        : destinationLocation;

    let minutes = null;
    if (Number.isFinite(routeDurationSeconds) && routeDurationSeconds > 0) {
      minutes = routeDurationSeconds / 60;
    } else {
      minutes =
        estimateMinutesFromDistance(routeDistanceMeters) ??
        estimateMinutesFromDistance(distanceMeters(riderLocation, targetLocation));
    }

    if (!Number.isFinite(minutes) || minutes <= 0) {
      minutes = isReturn ? (step <= 2 ? 10 : 8) : step <= 2 ? 10 : 8;
    }

    const arrivalMs = clockTick + minutes * 60 * 1000;
    const totalDistanceMeters =
      routeDistanceMeters || distanceMeters(riderLocation, targetLocation);

    return {
      arrivalTimeText: formatArrivalTime(arrivalMs),
      arrivingInText: formatArrivingIn(minutes),
      totalDistanceText: formatDistance(totalDistanceMeters),
    };
  }, [
    cachedRiderLocation,
    clockTick,
    destinationLocation,
    isReturn,
    order,
    publicStatusStage,
    routeStats,
    step,
  ]);

  const handleNextStep = async () => {
    const currentStep = steps[step - 1];

    try {
      // Return pickup flow: slide button only advances UI steps (1→2, 3→4)
      // OTP flows handle actual status transitions
      if (order?.returnStatus && order.returnStatus !== "none") {
        if (step === 1) {
          // Accepted → Arrived at Customer: just advance UI to show proof upload
          persistStep(2);
          setIsSlideComplete(false);
          setDragX(0);
          window.scrollTo({ top: 0, behavior: "smooth" });
          toast.success(t("dOrderDetails.mark_arrived_at_customer_upload"));
          return;
        } else if (step === 3) {
          // In transit → Arrived at Seller: advance UI to show seller OTP
          persistStep(4);
          setIsSlideComplete(false);
          setDragX(0);
          window.scrollTo({ top: 0, behavior: "smooth" });
          toast.success(t("dOrderDetails.mark_arrived_at_seller_request"));
          return;
        } else {
          // Steps 2 and 4 are handled by OTP flows, not the slide button
          return;
        }
      } else {
        let location;
        try {
          location = await new Promise((resolve, reject) => {
            getCurrentPositionWithCache(resolve, reject, {
              maxCacheAgeMs: 20 * 60 * 1000,
            });
          });
        } catch (err) {
          if (import.meta.env.DEV) {
            console.warn("GPS failed, using fallback location for testing");
            const destCoords = order?.seller?.location?.coordinates;
            location = destCoords && destCoords.length >= 2 
              ? { lat: destCoords[1], lng: destCoords[0] } 
              : { lat: 22.7196, lng: 75.8577 }; // fallback
          } else {
            throw new Error(t("dOrderDetails.location_unavailable_please_enable_gps"));
          }
        }

        if (step === 1) {
          const res = await deliveryApi.markArrivedAtStore(order.orderId, {
            lat: location.lat,
            lng: location.lng,
          });
          persistStep(2);
          await fetchOrderDetails();
          toast.success(t("dOrderDetails.confirmed", { action: currentStep.action }));
        } else if (step === 2) {
          await deliveryApi.requestSellerPickupOtp(order.orderId, {
            lat: location.lat,
            lng: location.lng,
          });
          setShowSellerOtpInput(true);
          toast.success(t("dOrderDetails.otp_sent_to_seller_please"));
        } else if (step === 3) {
          persistStep(4);
          toast.success(t("dOrderDetails.confirmed", { action: currentStep.action }));
        } else {
          navigate(`/delivery/confirm-delivery/${order.orderId}`);
        }

        setIsSlideComplete(false);
        setDragX(0);
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    } catch (error) {
      console.error("Failed to update status", error);
      const message = error?.response?.data?.message || error?.message || (typeof error === "string" ? error : t("dOrderDetails.failed_to_update_status"));
      toast.error(message);
      setIsSlideComplete(false);
      setDragX(0);
    }
  };

  const handleNavigate = () => {
    const sellerCoords = order?.seller?.location?.coordinates;
    const sellerLocation =
      Array.isArray(sellerCoords) && sellerCoords.length >= 2
        ? { lat: sellerCoords[1], lng: sellerCoords[0] }
        : null;
    const customerLocation = order?.address?.location;

    const dest = isReturn
      ? step <= 1
        ? customerLocation
        : sellerLocation
      : step >= 3
        ? customerLocation
        : sellerLocation;

    if (
      dest &&
      typeof dest.lat === "number" &&
      typeof dest.lng === "number" &&
      Number.isFinite(dest.lat) &&
      Number.isFinite(dest.lng)
    ) {
      window.open(
        `https://www.google.com/maps/dir/?api=1&destination=${dest.lat},${dest.lng}`,
        "_blank"
      );
      return;
    }
    window.open("https://maps.google.com", "_blank");
  };

  const containerVariants = {
    hidden: { opacity: 0, y: 20 },
    visible: { opacity: 1, y: 0, transition: { duration: 0.4 } },
  };

  const handleOtpGenerated = (data) => {
    console.log("OTP generated successfully:", data);
    
    // Save the expiration time so the OtpInput timer starts immediately
    const newExpiresAt = data?.result?.expiresAt || data?.data?.expiresAt || data?.expiresAt;
    if (newExpiresAt && order) {
      if (isReturn) {
        setOrder({ ...order, activeReturnOtpExpiresAt: newExpiresAt });
      } else {
        setOrder({ ...order, activeDeliveryOtpExpiresAt: newExpiresAt });
      }
    }
    
    setShowOtpInput(true);
    toast.success(t("dOrderDetails.otp_sent_to_customer"));
  };

  const handleOtpGenerationError = (error) => {
    console.error("Failed to generate OTP:", error);
  };

  const handleOtpValidationSuccess = async (data) => {
    const responsePayload = data?.result || data?.data?.result;
    const updatedOrder = responsePayload?.order || responsePayload;

    closeOtpModal();
    setPickupProofSubmitted(false);
    setIsSlideComplete(false);
    setDragX(0);

    if (isReturn) {
      // Return pickup OTP → navigate to seller for drop-off
      persistStep(3);
      await fetchOrderDetails();
      window.scrollTo({ top: 0, behavior: "smooth" });
      toast.success(t("dOrderDetails.pickup_verified_navigate_to_seller"));
    } else {
      // Standard delivery OTP → order is delivered, hide map immediately
      persistStep(4);
      await fetchOrderDetails();
      window.scrollTo({ top: 0, behavior: "smooth" });
      toast.success(t("dOrderDetails.order_delivered_successfully"));
    }
  };

  const handleOtpValidationError = (error) => {
    console.error("OTP validation error:", error);
  };

  const handleSellerOtpSuccess = async (data) => {
    const responsePayload = data?.result || data?.data?.result;
    const updatedOrder = responsePayload?.order || responsePayload;

    closeOtpModal();
    setIsSlideComplete(false);
    setDragX(0);
    persistStep(3);
    await fetchOrderDetails();
    window.scrollTo({ top: 0, behavior: "smooth" });
    toast.success(t("dOrderDetails.pickup_verified_navigate_to_customer"));
  };

  const handleAcceptReturn = async () => {
    try {
      setAccepting(true);
      const res = await deliveryApi.acceptReturnPickup(order.orderId);
      await fetchOrderDetails();
      toast.success(t("dOrderDetails.return_pickup_task_accepted"));
      persistStep(1);
    } catch (error) {
      console.error("Failed to accept return pickup", error);
      toast.error(error.response?.data?.message || t("dOrderDetails.failed_to_accept_task"));
    } finally {
      setAccepting(false);
    }
  };

  // Check if current rider is assigned to this return
  const isAssignedRider = useMemo(() => {
    if (!order || !user) return false;
    if (!isReturn) return true; // Standard orders are handled differently/already assigned to someone

    const returnRiderId = order.returnDeliveryBoy?._id || order.returnDeliveryBoy;
    return String(returnRiderId) === String(user._id);
  }, [order, user, isReturn]);

  const isReturnWaitAccept = useMemo(() => {
    if (!order) return false;
    return isReturn && !order.returnDeliveryBoy && order.returnStatus === "return_pickup_assigned";
  }, [order, isReturn]);

  // Determine current phase for map
  // Return: steps 1-2 = navigate to customer (pickup), steps 3-4 = navigate to seller (delivery)
  const currentPhase = isReturn ? (step <= 2 ? "pickup" : "delivery") : step <= 2 ? "pickup" : "delivery";

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-white">
        <Loader2 className="animate-spin text-primary" size={48} />
      </div>
    );
  }

  if (!order) return null;

  const orderShortId = formatOrderId(order.orderId);

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 to-white pb-28 font-sans">
      {/* Header */}
      <div className="bg-white/85 backdrop-blur-md sticky top-0 z-30 px-4 py-3 flex items-center justify-between border-b border-slate-100">
        <div className="flex items-center">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => navigate(-1)}
            className="mr-2"
          >
            <ChevronDown className="rotate-90 text-slate-800" size={24} />
          </Button>
          <h1 className="text-base font-bold text-slate-800">{t("dOrderDetails.order", { orderShortId })}</h1>
        </div>
        <div className="flex flex-col items-end">
          <span
            className={`text-xs font-bold px-3 py-1.5 rounded-full uppercase tracking-wide ${publicStatusStage === 1
                ? "bg-brand-100 text-brand-700"
                : publicStatusStage === 2
                  ? "bg-amber-100 text-amber-700"
                  : "bg-brand-100 text-brand-700"
              }`}
          >
            {isReturn ? (
              publicStatusStage === 1 ? t("dOrderDetails.return_assigned") :
                publicStatusStage === 2 ? t("dOrderDetails.out_for_pickup") :
                  t("dOrderDetails.return_received")
            ) : (
              publicStatusStage === 1 ? t("dOrderDetails.confirmed_2") :
                publicStatusStage === 2 ? t("dOrderDetails.out_for_delivery") :
                  t("dOrderDetails.delivered")
            )}
          </span>
          {(order.payment?.method?.toLowerCase() === "cash" ||
            order.payment?.method?.toLowerCase() === "cod") &&
            !isReturn &&
            step < 4 && (
              <span className={`mt-1 text-white text-[10px] font-black px-2 py-0.5 rounded shadow-sm animate-pulse bg-orange-600`}>{t("dOrderDetails.collect_cash", { v1: Math.max(0, (order.pricing?.total || 0) - (order.pricing?.walletAmount || 0)) })}
              </span>
            )}
        </div>
      </div>

      <div className="max-w-2xl mx-auto px-4 py-4 space-y-4">
        {/* Acceptance Guard for Returns */}
        <AnimatePresence>
          {isReturnWaitAccept && (
            <motion.div
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 1.1 }}
              className="bg-black  rounded-[32px] p-8 text-white shadow-xl relative overflow-hidden mb-6"
            >
              <div className="absolute -top-10 -right-10 w-40 h-40 bg-white/10 rounded-full blur-3xl" />
              <div className="absolute -bottom-10 -left-10 w-40 h-40 bg-brand-400/20 rounded-full blur-3xl" />

              <div className="relative z-10 flex flex-col items-center text-center space-y-6">
                <div className="w-16 h-16 bg-white/20 rounded-2xl flex items-center justify-center backdrop-blur-md">
                  <Package className="text-white" size={32} />
                </div>
                <div>
                  <h2 className="text-2xl font-black mb-1 uppercase tracking-tight text-white">
                    {t("dOrderDetails.new_return_task")}
                  </h2>
                  <p className="text-brand-100 text-sm font-medium leading-relaxed">
                    {t("dOrderDetails.pick_up_product_from_customer")}
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-4 w-full pt-4">
                  <div className="bg-white/10 rounded-2xl p-4 backdrop-blur-sm border border-white/10">
                    <p className="text-[10px] uppercase font-bold text-brand-200 mb-1">
                      {t("dOrderDetails.earnings")}
                    </p>
                    <p className="text-xl font-black text-white">
                      ₹{order.returnDeliveryCommission || 0}
                    </p>
                  </div>
                  <div className="bg-white/10 rounded-2xl p-4 backdrop-blur-sm border border-white/10">
                    <p className="text-[10px] uppercase font-bold text-brand-200 mb-1">
                      {t("dOrderDetails.distance")}
                    </p>
                    <p className="text-xl font-black text-white">
                      {summary.totalDistanceText}
                    </p>
                  </div>
                </div>

                {/* Product Detail List */}
                <div className="w-full space-y-3 pt-2">
                  <p className="text-[10px] uppercase font-bold text-brand-200 text-left px-1">
                    {t("dOrderDetails.items_to_pick_up")}
                  </p>
                  <div className="space-y-2 max-h-40 overflow-y-auto pr-1 custom-scrollbar-dark text-left">
                    {(isReturn ? order.returnItems : order.items)?.map((item, i) => (
                      <div key={i} className="flex items-center gap-3 bg-white/10 p-2 rounded-xl border border-white/5">
                        <div className="h-12 w-12 rounded-lg bg-white overflow-hidden flex-shrink-0">
                          <img
                            src={item.image || (item.product?.mainImage) || "/placeholder.png"}
                            alt={item.name}
                            className="h-full w-full object-cover"
                          />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-bold text-white truncate">{item.name}</p>
                          {(item.variantName || item.variantSku || item.variantSlot) && (
                            <div className="mt-1 mb-1.5">
                              <div className="inline-flex items-center justify-center px-2 py-1 bg-[#F5FBF5] border-[1.5px] border-[#1A4516] rounded-md relative overflow-hidden">
                                <div className="absolute top-0 right-0 w-2 h-2 bg-[#1A4516] rounded-bl-[3px]"></div>
                                <span className="text-[#1A4516] font-black text-[10px] pr-1">
                                  {item.variantName || item.variantSku || item.variantSlot}
                                </span>
                              </div>
                            </div>
                          )}
                          <p className="text-[10px] text-brand-200 font-medium">{t("dOrderDetails.qty", { quantity: item.quantity })}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                  {order.returnReason && (
                    <div className="bg-brand-900/30 rounded-xl p-3 border border-brand-400/20 text-left">
                      <p className="text-[10px] uppercase font-bold text-brand-200 mb-1">{t("dOrderDetails.reason_for_return")}</p>
                      <p className="text-xs text-white leading-relaxed line-clamp-2">{order.returnReason}</p>
                      {order.returnReasonDetail && (
                        <p className="text-[10px] text-brand-100 italic mt-1 line-clamp-2">"{order.returnReasonDetail}"</p>
                      )}

                      {order.returnImages?.length > 0 && (
                        <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
                          {order.returnImages.map((img, idx) => (
                            <img key={idx} src={img} alt={t("dOrderDetails.return_proof", { idx })} className="w-10 h-10 rounded-lg object-cover border border-white/20 shrink-0" />
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className="w-full pt-4">
                  <Button
                    isLoading={accepting}
                    onClick={handleAcceptReturn}
                    className="w-full bg-white text-slate-900 hover:bg-slate-50 h-14 rounded-2xl font-black text-lg shadow-lg border-none"
                  >
                    {t("dOrderDetails.accept_task")}
                  </Button>
                </div>
              </div>
            </motion.div>
          )}

          {isReturn && order.returnDeliveryBoy && !isAssignedRider && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="bg-red-50 rounded-2xl p-4 border border-red-100 flex items-center text-red-700 mb-6"
            >
              <AlertTriangle className="mr-3" size={20} />
              <p className="font-bold text-sm">
                {t("dOrderDetails.this_task_has_been_accepted")}
              </p>
            </motion.div>
          )}
        </AnimatePresence>


        {/* Map Section - Hidden when completed */}
        {(isReturn ? step < 5 : step < 4) && (!isReturn || isAssignedRider) && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="rounded-3xl overflow-hidden shadow-lg border border-slate-200/50 bg-white"
          >
            <div className="h-[340px] sm:h-[420px]">
              <DeliveryTrackingMap
                orderId={orderId}
                phase={currentPhase}
                order={order}
                onRouteStatsChange={setRouteStats}
              />
            </div>
          </motion.div>
        )}

        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-[#FFF8E8] rounded-3xl p-4 shadow-sm border border-[#F4D98B] flex items-center justify-between gap-4"
        >
          <div className="flex items-center gap-3">
            <div className="h-11 w-11 bg-[#F6E7BF] rounded-xl flex items-center justify-center text-[#C87400]">
              <Navigation size={20} />
            </div>
            <div>
              <p className="text-[11px] font-bold text-[#C85D00] uppercase tracking-wider">
                {t("dOrderDetails.estimated_time")}
              </p>
              <p className="text-xl font-black text-[#8B3F00] leading-none">
                {summary.arrivalTimeText}
              </p>
            </div>
          </div>
          <div className="text-right flex flex-col items-end gap-2">
            {!(publicStatusStage === 3 || step >= 4) && (
              <div>
                <p className="text-[11px] font-bold text-[#C85D00] uppercase tracking-wider">
                  {t("dOrderDetails.arriving_in")}
                </p>
                <p className="text-xl font-black text-[#8B3F00] leading-none">
                  {summary.arrivingInText}
                </p>
              </div>
            )}
            <div className="inline-flex items-center rounded-full bg-white/80 px-3 py-1.5 text-[11px] font-bold text-[#C87400] ring-1 ring-[#F4D98B]">{t("dOrderDetails.total_distance", { totalDistanceText: summary.totalDistanceText })}
            </div>
          </div>
        </motion.div>

        <motion.div
          className="bg-emerald-50 rounded-3xl p-4 shadow-sm border border-emerald-100 flex items-center justify-between gap-4"
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.1 }}
        >
          <div className="flex items-center gap-3">
            <div className="h-11 w-11 bg-emerald-100 rounded-xl flex items-center justify-center text-emerald-600">
              <IndianRupee size={20} />
            </div>
            <div>
              <p className="text-[11px] font-bold text-emerald-600 uppercase tracking-wider">
                {t("dOrderDetails.expected_earnings")}
              </p>
              <p className="text-xl font-black text-emerald-700 leading-none">
                ₹{isReturn ? (order.returnDeliveryCommission || 0) : (order.paymentBreakdown?.riderPayoutTotal || 0)}
              </p>
            </div>
          </div>
          <div className="text-right flex flex-col items-end gap-2">
            <div className="inline-flex items-center rounded-full bg-white/80 px-3 py-1.5 text-[11px] font-bold text-emerald-600 ring-1 ring-emerald-200">
              {t("dOrderDetails.tip_if_applicable")}
            </div>
          </div>
        </motion.div>

        <Card className="bg-white rounded-3xl p-6 shadow-sm border border-slate-100">
          <div className="flex justify-between items-center px-2 mb-2 relative">
            <div className="absolute top-1/2 left-0 w-full h-1 bg-slate-100 -z-10 rounded-full" />
            <motion.div
              className="absolute top-1/2 left-0 h-1 bg-brand-500 -z-10 rounded-full"
              initial={{ width: "0%" }}
              animate={{
                width: `${((publicStatusStage - 1) / (PUBLIC_STATUS_STEPS.length - 1)) * 100}%`,
              }}
              transition={{ duration: 0.5, ease: "easeInOut" }}
            />
            {PUBLIC_STATUS_STEPS.map(({ id, labelKey }) => (
              <motion.div
                key={id}
                initial={false}
                animate={{
                  scale: id === publicStatusStage ? 1.15 : 1,
                  backgroundColor: id <= publicStatusStage ? "var(--primary)" : "#ffffff",
                  borderColor: id <= publicStatusStage ? "var(--primary)" : "#e5e7eb",
                  color: id <= publicStatusStage ? "#ffffff" : "#9ca3af",
                }}
                className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold border-2 z-10 shadow-sm"
                aria-label={t(labelKey)}
              >
                {id < publicStatusStage ? <CheckCircle size={16} /> : id}
              </motion.div>
            ))}
          </div>
          <div className="flex justify-between mt-2 text-xs text-slate-500 font-medium px-1">
            {PUBLIC_STATUS_STEPS.map(({ id, labelKey }) => (
              <span key={id} className="text-center">
                {t(labelKey)}
              </span>
            ))}
          </div>
        </Card>

        <AnimatePresence mode="wait">
          {/* Customer pickup card: show at return steps 1-2, standard delivery steps 1-2 */}
          {(isReturn ? (step === 1 || step === 2) : step <= 2) && (
            <motion.div
              key="pickup"
              variants={containerVariants}
              initial="hidden"
              animate="visible"
              exit={{ opacity: 0, height: 0 }}
            >
              <Card className="bg-white rounded-3xl shadow-sm border border-slate-100 overflow-hidden">
                <div className="p-4 border-b border-gray-100 bg-orange-50/50 flex items-center justify-between">
                  <div className="flex items-center">
                    <div className="p-2 bg-white rounded-full shadow-sm mr-3">
                      {isReturn ? (
                        <User className="text-orange-600" size={20} />
                      ) : (
                        <Store className="text-orange-600" size={20} />
                      )}
                    </div>
                    <div>
                      <h2 className="font-bold text-gray-800">
                        {isReturn ? t("dOrderDetails.customer_pickup") : t("dOrderDetails.pickup_location")}
                      </h2>
                      <p className="text-xs text-orange-600 font-medium">
                        {isReturn ? t("dOrderDetails.customer_address") : t("dOrderDetails.store_location")}
                      </p>
                    </div>
                  </div>
                  {(isReturn ? order.address?.phone : order.seller?.phone) && (
                    <div className="flex space-x-2">
                      <Button
                        variant="outline"
                        size="icon"
                        className="h-9 w-9"
                        onClick={() =>
                          (window.location.href = `sms:${isReturn ? order.address?.phone : order.seller?.phone}`)
                        }
                      >
                        <MessageSquare size={18} />
                      </Button>
                      <Button
                        variant="outline"
                        size="icon"
                        className="h-9 w-9"
                        onClick={() =>
                          (window.location.href = `tel:${isReturn ? order.address?.phone : order.seller?.phone}`)
                        }
                      >
                        <Phone size={18} />
                      </Button>
                    </div>
                  )}
                </div>
                <div className="p-4">
                  <h3 className="font-bold text-lg mb-1">
                    {isReturn
                      ? order.address?.name || t("dOrderDetails.customer")
                      : order.seller?.shopName || t("dOrderDetails.seller_store")}
                  </h3>
                  <p className="text-gray-500 text-sm mb-4 leading-relaxed">
                    {isReturn
                      ? order.address?.address || t("dOrderDetails.address_not_available")
                      : order.seller?.address || t("dOrderDetails.address_not_available")}
                  </p>
                  <Button onClick={handleNavigate} className="w-full" variant="outline">
                    <Navigation size={18} className="mr-2" />{" "}
                    {isReturn ? t("dOrderDetails.navigate_to_customer") : t("dOrderDetails.navigate_to_store")}
                  </Button>
                </div>
              </Card>
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence mode="wait">
          {/* Seller card: return steps 3-4, standard delivery steps 3-4 */}
          {(isReturn ? (step === 3 || step === 4) : step >= 3) && step < (isReturn ? 5 : 5) && (
            <motion.div
              key="customer"
              variants={containerVariants}
              initial="hidden"
              animate="visible"
            >
              <Card className="bg-white rounded-3xl shadow-sm border border-slate-100 overflow-hidden">
                <div className="p-4 border-b border-gray-100 bg-brand-50/50 flex items-center justify-between">
                  <div className="flex items-center">
                    <div className="p-2 bg-white rounded-full shadow-sm mr-3">
                      {isReturn ? (
                        <Store className="text-brand-600" size={20} />
                      ) : (
                        <User className="text-brand-600" size={20} />
                      )}
                    </div>
                    <div>
                      <h2 className="font-bold text-gray-800">
                        {isReturn ? t("dOrderDetails.return_drop") : t("dOrderDetails.customer_details")}
                      </h2>
                      <div className="flex items-center space-x-2 mt-0.5">
                        <p
                          className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${order.payment?.method?.toLowerCase() === "cash" ||
                              order.payment?.method?.toLowerCase() === "cod"
                              ? "bg-orange-50 text-orange-700 border-orange-200"
                              : "bg-brand-50 text-brand-700 border-brand-200"
                            }`}
                        >
                          {order.payment?.method?.toUpperCase() || t("dOrderDetails.pending")}
                        </p>
                        <p className="text-[10px] text-gray-400 font-medium">{t("dOrderDetails.bill_rs", { total: order.pricing?.total })}</p>
                      </div>
                    </div>
                  </div>
                  <div className="flex space-x-2">
                    {(isReturn ? order.seller?.phone : order.address?.phone) && (
                      <>
                        <Button 
                          variant="outline" 
                          size="icon" 
                          className="h-9 w-9"
                          onClick={() =>
                            (window.location.href = `sms:${isReturn ? order.seller?.phone : order.address?.phone}`)
                          }
                        >
                          <MessageSquare size={18} />
                        </Button>
                        <Button
                          variant="outline"
                          size="icon"
                          className="h-9 w-9"
                          onClick={() =>
                            (window.location.href = `tel:${isReturn ? order.seller?.phone : order.address?.phone}`)
                          }
                        >
                          <Phone size={18} />
                        </Button>
                      </>
                    )}
                  </div>
                </div>
                <div className="p-4">
                  <h3 className="font-bold text-lg mb-1">
                    {isReturn
                      ? order.seller?.shopName || t("dOrderDetails.seller_store")
                      : order.address?.name || t("dOrderDetails.customer")}
                  </h3>
                  <p className="text-gray-500 text-sm mb-1">
                    {localizeAddress(isReturn ? order.seller?.address : order.address?.address)}
                  </p>
                  <p className="text-gray-500 text-sm mb-4">
                    {localizeAddress(isReturn ? order.seller?.address : order.address?.city)}
                  </p>
                  <Button onClick={handleNavigate} className="w-full bg-black hover:bg-brand-700 text-white border-none">
                    <Navigation size={18} className="mr-2" />{" "}
                    {isReturn ? t("dOrderDetails.navigate_to_seller") : t("dOrderDetails.navigate_to_customer")}
                  </Button>
                </div>
              </Card>
            </motion.div>
          )}
        </AnimatePresence>

        <Card className="bg-white rounded-3xl shadow-sm border border-slate-100 overflow-hidden">
          <motion.div
            className="p-4 flex justify-between items-center cursor-pointer hover:bg-gray-50 transition-colors"
            onClick={() => setItemsExpanded(!itemsExpanded)}
          >
            <div className="flex items-center font-bold text-gray-800">
              <div className="p-2 bg-purple-100 text-purple-600 rounded-lg mr-3">
                <Package size={20} />
              </div>
              <div>
                <span>{t("dOrderDetails.order_items")}</span>
                <span className="ml-2 text-xs font-normal text-gray-500 bg-gray-100 px-2 py-0.5 rounded-full">
                  {(isReturn ? order.returnItems : order.items)?.length || 0} {t("dOrderDetails.items")}
                </span>
              </div>
            </div>
            <motion.div animate={{ rotate: itemsExpanded ? 180 : 0 }} transition={{ duration: 0.3 }}>
              <ChevronDown size={20} className="text-gray-400" />
            </motion.div>
          </motion.div>

          <AnimatePresence>
            {itemsExpanded && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: "auto", opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.3 }}
                className="overflow-hidden"
              >
                <div className="p-4 border-t border-gray-100 bg-gray-50/50 space-y-3">
                  {(isReturn ? order.returnItems : order.items)?.map((item, i) => (
                    <div key={i} className="flex justify-between items-center text-sm">
                      <div className="flex items-center">
                        <div className="h-10 w-10 mr-3 rounded-lg bg-gray-100 overflow-hidden flex-shrink-0 border border-gray-200">
                          <img
                            src={item.image || item.product?.mainImage || "/placeholder.png"}
                            alt={item.name}
                            className="h-full w-full object-cover"
                          />
                        </div>
                        <span className="font-bold text-gray-500 mr-3 text-xs w-6 bg-white border border-gray-200 text-center rounded py-0.5">
                          x{item.quantity}
                        </span>
                        <div className="flex flex-col">
                          <span className="text-gray-800 font-medium max-w-[130px] sm:max-w-[180px] truncate" title={item.name}>{item.name}</span>
                          {(item.variantName || item.variantSku || item.variantSlot) && (
                            <div className="mt-1">
                              <div className="inline-flex items-center justify-center px-2.5 py-1 bg-[#F5FBF5] border-[1.5px] border-[#1A4516] rounded-md relative overflow-hidden" title={item.variantName || item.variantSku || item.variantSlot}>
                                <div className="absolute top-0 right-0 w-2.5 h-2.5 bg-[#1A4516] rounded-bl-[3px]"></div>
                                <span className="text-[#1A4516] font-black text-[10px] pr-1 truncate max-w-[100px] sm:max-w-[140px]">
                                  {item.variantName || item.variantSku || item.variantSlot}
                                </span>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                      <span className="font-bold text-gray-600 flex-shrink-0">{t("dOrderDetails.rs", { v1: item.price * item.quantity })}</span>
                    </div>
                  ))}
                  <div className="pt-3 mt-2 border-t border-gray-200 flex justify-between items-center">
                    <span className="text-gray-500 text-sm">{isReturn ? t("dOrderDetails.refund_value") : t("dOrderDetails.total_bill")}</span>
                    <span className="text-lg font-bold text-gray-900">
                      {t("dOrderDetails.rs_2")}{isReturn 
                        ? (order.returnRefundAmount || order.returnItems?.reduce((sum, item) => sum + (item.price * item.quantity), 0) || 0) 
                        : order.pricing?.total}
                    </span>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </Card>



        {/* Return Step 2: Upload proof then request customer pickup OTP */}
        {isReturn && step === 2 && !showOtpInput && isAssignedRider && (
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 }}>
            {!pickupProofSubmitted ? (
              <ReturnPickupProofUpload
                orderId={orderId}
                onSubmitted={() => setPickupProofSubmitted(true)}
              />
            ) : (
              <Card className="p-6 rounded-3xl shadow-sm border border-slate-100">
                <div className="flex items-center mb-4 text-gray-800">
                  <ShieldCheck className="mr-2 text-primary" size={24} />
                  <h3 className="font-bold text-lg">{t("dOrderDetails.request_pickup_otp")}</h3>
                </div>
                <p className="text-gray-500 text-sm mb-4">
                  {t("dOrderDetails.proof_uploaded_slide_to_send")}
                </p>
                <DeliverySlideButton
                  orderId={orderId}
                  onSuccess={handleOtpGenerated}
                  onError={handleOtpGenerationError}
                  isReturn={true}
                  bgColor="bg-orange-500"
                  bgColorLight="bg-orange-50"
                  label={t("dOrderDetails.slide_to_send_customer_otp")}
                />
              </Card>
            )}
          </motion.div>
        )}

        {/* Normal delivery Step 3: generate OTP for customer */}
        {!isReturn && step === 3 && !showOtpInput && (
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3 }}>
            <Card className="p-6 rounded-3xl shadow-sm border border-slate-100">
              <div className="flex items-center mb-4 text-gray-800">
                <ShieldCheck className="mr-2 text-primary" size={24} />
                <h3 className="font-bold text-lg">{t("dOrderDetails.generate_delivery_otp")}</h3>
              </div>
              <p className="text-gray-500 text-sm mb-4">
                {t("dOrderDetails.slide_to_generate_otp_for")}
              </p>
              <DeliverySlideButton
                orderId={orderId}
                onSuccess={handleOtpGenerated}
                onError={handleOtpGenerationError}
                isReturn={false}
              />
            </Card>
          </motion.div>
        )}

        {/* Return Step 4: arrived at seller — request seller drop OTP */}
        {isReturn && step === 4 && !showDropOtpInput && isAssignedRider && (
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 }}>
            <Card className="p-6 rounded-3xl shadow-sm border border-green-100">
              <div className="flex items-center mb-4 text-gray-800">
                <ShieldCheck className="mr-2 text-green-600" size={24} />
                <h3 className="font-bold text-lg">{t("dOrderDetails.request_seller_otp")}</h3>
              </div>
              <p className="text-gray-500 text-sm mb-4">
                {t("dOrderDetails.slide_to_send_otp_to")}
              </p>
              <DeliverySlideButton
                orderId={orderId}
                isReturn={false}
                isReturnDrop={true}
                bgColor="bg-green-600"
                bgColorLight="bg-green-50"
                label={t("dOrderDetails.slide_to_send_seller_otp")}
                onSuccess={(data) => {
                  const newExpiresAt = data?.result?.expiresAt || data?.data?.expiresAt || data?.expiresAt;
                  if (newExpiresAt && order) {
                     setOrder({ ...order, activeReturnOtpExpiresAt: newExpiresAt });
                  }
                  setShowDropOtpInput(true);
                  toast.success(t("dOrderDetails.otp_sent_to_seller"));
                }}
                onError={(err) => toast.error(err?.message || t("dOrderDetails.failed_to_send_seller_otp"))}
              />
            </Card>
          </motion.div>
        )}

        {/* Pickup OTP input */}
        {showOtpInput && (
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }}>
            <Card className="p-6 rounded-3xl shadow-sm border border-slate-100">
              <OtpInput
                orderId={orderId}
                isReturn={isReturn}
                isReturnDrop={false}
                initialExpiresAt={isReturn ? order?.activeReturnOtpExpiresAt : order?.activeDeliveryOtpExpiresAt}
                onSuccess={handleOtpValidationSuccess}
                onError={handleOtpValidationError}
                onCancel={closeOtpModal}
              />
            </Card>
          </motion.div>
        )}

        {/* Seller Pickup OTP input */}
        {showSellerOtpInput && !isReturn && (
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }}>
            <Card className="p-6 rounded-3xl shadow-sm border border-slate-100">
              <OtpInput
                orderId={orderId}
                isReturn={false}
                isReturnDrop={false}
                isSellerPickup={true}
                initialExpiresAt={order?.activeReturnOtpExpiresAt} // Seller pickup uses return_pickup OTP under the hood sometimes, or we don't have this, but safe to pass if present.
                onSuccess={handleSellerOtpSuccess}
                onError={handleOtpValidationError}
                onCancel={closeOtpModal}
              />
            </Card>
          </motion.div>
        )}

        {/* Seller drop OTP input */}
        {isReturn && showDropOtpInput && (
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }}>
            <Card className="p-6 rounded-3xl shadow-sm border border-green-100">
              <OtpInput
                orderId={orderId}
                isReturn={false}
                isReturnDrop={true}
                initialExpiresAt={null} // Return drop doesn't have an active expiration fetched explicitly yet, leave as null
                onSuccess={(data) => {
                  const updatedOrder = data?.result || data?.data?.result;
                  if (updatedOrder) setOrder(updatedOrder);
                  setStep(5);
                  toast.success(t("dOrderDetails.return_complete_commission_credited_to"));
                  setTimeout(() => navigate("/delivery/dashboard"), 1800);
                }}
                onError={handleOtpValidationError}
                onCancel={closeOtpModal}
              />
            </Card>
          </motion.div>
        )}

      </div>

      {/* Slide button: for returns shown at steps 1 and 3 (navigation steps); for standard shown at steps 1-2 */}
      {((isReturn && (step === 1 || step === 3) && isAssignedRider) || (!isReturn && step <= 2)) && !showSellerOtpInput && !showOtpInput && !showDropOtpInput && (
        <div className="fixed bottom-0 left-0 right-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur-md shadow-[0_-4px_20px_-5px_rgba(0,0,0,0.1)]">
          <div className="max-w-2xl mx-auto p-4 pb-[calc(env(safe-area-inset-bottom)+1rem)]">
            <button
              onClick={() => {
                setIsSlideComplete(true);
                handleNextStep();
              }}
              disabled={isSlideComplete}
              className={`w-full h-14 rounded-2xl flex items-center justify-center font-bold text-lg text-white shadow-md active:scale-[0.98] transition-all ${steps[step - 1].color || "bg-primary"}`}
            >
              {isSlideComplete ? (
                <>
                  <Loader2 className="animate-spin mr-2" size={20} />
                  {t("dOrderDetails.processing")}
                </>
              ) : (
                <>
                  {isReturn
                    ? step === 1 ? t("dOrderDetails.arrived_at_customer")
                      : step === 3 ? t("dOrderDetails.arrived_at_seller")
                        : steps[step - 1]?.action
                    : steps[step - 1]?.action}
                </>
              )}
            </button>
          </div>
        </div>
      )}

    </div>
  );
};

export default OrderDetails;
