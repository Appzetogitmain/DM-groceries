import { useEffect, useMemo, useRef, useState } from "react";
import { useParams, Link, useNavigate } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import InvoiceModal from "../components/order/InvoiceModal";
import HelpModal from "../components/order/HelpModal";
import LiveTrackingMap from "../components/order/LiveTrackingMap";
import { showSystemNotification } from "@/core/firebase/pushClient";
import DeliveryOtpDisplay from "../components/DeliveryOtpDisplay";
import OrderProgressTracker from "../components/order/OrderProgressTracker";
import ReturnProgressTracker from "../components/order/ReturnProgressTracker";
import DeliveryPartnerRating from "../components/order/DeliveryPartnerRating";
import PaymentPendingProgressBar from "../components/order/PaymentPendingProgressBar";
import CustomerPaymentReminderModal from "../components/order/CustomerPaymentReminderModal";
import { applyCloudinaryTransform } from "@/core/utils/imageUtils";
import { formatOrderId, cn } from "@/lib/utils";
import {
  ChevronLeft,
  Package,
  Truck,
  CheckCircle,
  Clock,
  MapPin,
  CreditCard,
  Download,
  HelpCircle,
  Phone,
  MessageSquare,
  ArrowRight,
  User,
  Loader2,
  Store,
  Navigation2,
  Camera,
  X,
} from "lucide-react";
import { customerApi } from "../services/customerApi";
import { openRazorpayCheckout, loadRazorpayScript } from "../utils/razorpayCheckout";
import { toast } from "sonner";
import { useSettings } from "@/core/context/SettingsContext";
import { subscribeToOrderLocation, subscribeToOrderTrail, subscribeToOrderRoute } from "@/core/services/trackingClient";
import {
  useOrderIdentifiers,
  resolveOrderIdentifiers,
} from "../hooks/useOrderIdentifiers";
import {
  getOrderSocket,
  joinOrderRoom,
  leaveOrderRoom,
  onOrderStatusUpdate,
  onRiderLocationUpdate,
  onCustomerOtp,
  onDeliveryOtpGenerated,
  onReturnPickupOtp,
  onReturnDropOtp,
} from "@/core/services/orderSocket";
import { getLegacyStatusFromOrder } from "@/shared/utils/orderStatus";
import { createSocketTokenReader } from "@core/utils/authStorage";
import { STORAGE_KEYS } from "@core/utils/storage";
import { useTranslation } from "react-i18next";
import { getLocalizedItemLabel as itemName, localizeAddressText } from "../i18n/format";
import { translatePaymentMethod } from "../utils/orderStatusI18n";

const coordsToLatLng = (coords) => {
  if (!Array.isArray(coords) || coords.length < 2) return null;

  const [lng, lat] = coords;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

  return { lat, lng };
};

const hasValidLatLng = (location) =>
  location &&
  typeof location.lat === "number" &&
  typeof location.lng === "number" &&
  Number.isFinite(location.lat) &&
  Number.isFinite(location.lng);

const DEFAULT_CITY_SPEED_KMPH = 24;
const ROUTE_REFRESH_THRESHOLD_M = 150;
const ROUTE_REFRESH_INTERVAL_MS = 10 * 60 * 1000;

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
  new Date(arrivalMs).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });

const formatArrivingIn = (minutes, t) => {
  if (!Number.isFinite(minutes) || minutes < 0) return t("orderDetail.soon");
  const rounded = Math.max(1, Math.round(minutes));
  return t("orderDetail.minutesShort", { count: rounded });
};

const formatDistance = (meters) => {
  if (!Number.isFinite(meters) || meters <= 0) return "—";
  if (meters < 1000) {
    return `${Math.max(50, Math.round(meters / 10) * 10)} m`;
  }
  return `${(meters / 1000).toFixed(meters >= 10000 ? 1 : 2)} km`;
};

const estimateMinutesFromDistance = (meters) => {
  if (!Number.isFinite(meters) || meters <= 0) return null;
return (meters * 60) / (DEFAULT_CITY_SPEED_KMPH * 1000);
};

const getTrackingRoutePhase = (order) => {
  if (!order) return "pickup";

  const workflowStatus = String(order.workflowStatus || "").toUpperCase();
  const legacyStatus = String(order.status || "").toLowerCase();
  const riderStep = Number(order.deliveryRiderStep) || 0;

  const isDeliveryPhase =
    workflowStatus === "OUT_FOR_DELIVERY" ||
    workflowStatus === "DELIVERED" ||
    legacyStatus === "out_for_delivery" ||
    legacyStatus === "delivered" ||
    riderStep >= 3 ||
    Boolean(order.pickupConfirmedAt);

  return isDeliveryPhase ? "delivery" : "pickup";
};

const matchesOrderIdentifier = (payloadOrderId, identifiers = []) => {
  const normalizedPayloadId = String(payloadOrderId || "").trim();
  if (!normalizedPayloadId) return false;
  return identifiers
    .map((value) => String(value || "").trim())
    .filter(Boolean)
    .includes(normalizedPayloadId);
};

const OrderDetailPage = () => {
  const { t } = useTranslation();
  const { orderId } = useParams();
  const { settings } = useSettings();
  const [showInvoice, setShowInvoice] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(true);
  const [returnDetails, setReturnDetails] = useState(null);
  const [showReturnModal, setShowReturnModal] = useState(false);
  const [requestingReturn, setRequestingReturn] = useState(false);
  const [selectedReturnItems, setSelectedReturnItems] = useState({});
  const [returnReason, setReturnReason] = useState("");
  const [returnReasonDetail, setReturnReasonDetail] = useState("");
  const [returnConditionAssurance, setReturnConditionAssurance] = useState(false);
  const [returnImages, setReturnImages] = useState([]);
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [isProcessingPayment, setIsProcessingPayment] = useState(false);
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [isCancelling, setIsCancelling] = useState(false);
  const fileInputRef = useRef(null);
  const [liveLocation, setLiveLocation] = useState(null);
  const [trail, setTrail] = useState([]);
  const [routePolyline, setRoutePolyline] = useState(null);
  const [handoffOtp, setHandoffOtp] = useState(null);
  const [showPaymentReminder, setShowPaymentReminder] = useState(false);
  const [clockTick, setClockTick] = useState(Date.now());
  const returnWindowMinutes = useMemo(() => {
    // If settings defines a very short window (like 1 min) during testing, override it to 2 days
    const fromSettings = Number(settings?.returnWindowMinutes);
    if (Number.isFinite(fromSettings) && fromSettings > 1) return fromSettings;
    return 2880; // 2 days default, matches backend Setting model default
  }, [settings]);
  const routeOriginRef = useRef(null);
  const routeRequestRef = useRef({ phase: "", startedAt: 0 });
  const [returnCountdown, setReturnCountdown] = useState(null);
  const refreshRef = useRef({ inFlight: false, lastAt: 0 });
  const extraRoomRef = useRef("");

  // Single source of truth for the various ids that may refer to this
  // order (URL param vs canonical order.orderId vs checkoutGroupId). The
  // hook exposes:
  //   - canonicalOrderId : id to use for realtime fan-out (RTDB + sockets)
  //   - identifiersRef   : .current array kept in sync for socket callbacks
  //   - extraRoomId      : canonical id when it differs from the URL param
  // `lookupId` is also available from the hook for callers that need a
  // REST-friendly id; this page derives it ad hoc via `resolveOrderLookupId`
  // because the value is needed against freshly-fetched data before state
  // settles, which the pure helper handles directly.
  const {
    canonicalOrderId,
    identifiersRef,
    extraRoomId,
  } = useOrderIdentifiers(orderId, order);

  const navigate = useNavigate();

  useEffect(() => {
    loadRazorpayScript();
  }, []);
  // Pure helper for resolving the lookup id from a freshly-fetched order
  // before React state has settled (e.g. inside the initial fetch effect).
  const resolveOrderLookupId = (ord) =>
    resolveOrderIdentifiers(ord, orderId).lookupId || "";

  const handleBack = () => {
    const idx = window?.history?.state?.idx;
    if (typeof idx === "number" && idx > 0) {
      navigate(-1);
      return;
    }
    navigate("/user/orders");
  };

  // Scroll to top on load
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  useEffect(() => {
    const isInvalid = !orderId || orderId === "undefined" || orderId === "null";
    if (isInvalid) {
      console.warn(`[OrderDetailPage] Invalid orderId from URL: ${orderId}. Redirecting...`);
      navigate("/user/orders", { replace: true });
      return;
    }

    const fetchOrderDetails = async () => {
      try {
        refreshRef.current.inFlight = true;
        const response = await customerApi.getOrderDetails(orderId);
        const ord = response.data.result;
        setOrder(ord);

        try {
          const retRes = await customerApi.getReturnDetails(resolveOrderLookupId(ord));
          const ret = retRes.data.result;
          setReturnDetails(ret);
          if (ret?.returnPickupOtp || ord.activeReturnOtp?.otp) {
            setHandoffOtp(ret?.returnPickupOtp || ord.activeReturnOtp?.otp);
          }
        } catch {
          setReturnDetails(null);
          if (ord.activeReturnOtp?.otp) {
            setHandoffOtp(ord.activeReturnOtp.otp);
          }
        }
      } catch (error) {
        console.error("Failed to fetch order details:", error);
        toast.error(t("orderDetail.loadFailed"));
      } finally {
        refreshRef.current.inFlight = false;
        setLoading(false);
      }
    };

    if (orderId) {
      fetchOrderDetails();
    }
  }, [orderId]);

  // Auto-refetch when the 5-minute seller acceptance window expires
  useEffect(() => {
    if (!order) return undefined;
    const isPending =
      order.workflowStatus === "SELLER_PENDING" ||
      (order.status === "pending" && !order.sellerAcceptedAt);
    const exp = order.sellerPendingExpiresAt || order.expiresAt;
    if (!isPending || !exp) return undefined;

    const msUntilExpiry = new Date(exp).getTime() - Date.now();
    if (msUntilExpiry <= 0) {
      customerApi.getOrderDetails(orderId).then((res) => {
        if (res.data?.result) setOrder(res.data.result);
      }).catch(() => {});
      return undefined;
    }

    const timer = setTimeout(() => {
      customerApi.getOrderDetails(orderId).then((res) => {
        if (res.data?.result) setOrder(res.data.result);
      }).catch(() => {});
    }, msUntilExpiry + 1000);

    return () => clearTimeout(timer);
  }, [order?.workflowStatus, order?.status, order?.sellerPendingExpiresAt, order?.expiresAt, orderId]);

  useEffect(() => {
    if (!orderId) return undefined;
    const getToken = createSocketTokenReader(STORAGE_KEYS.AUTH_CUSTOMER);
    getOrderSocket(getToken);
    joinOrderRoom(orderId, getToken);

    // Also join using the canonical order.orderId once loaded (may differ from URL param)
    if (order?.orderId && order.orderId !== orderId) {
      joinOrderRoom(order.orderId, getToken);
    }

    const refresh = () => {
      const now = Date.now();
      if (refreshRef.current.inFlight) return;
      if (now - refreshRef.current.lastAt < 2000) return;
      refreshRef.current.lastAt = now;
      refreshRef.current.inFlight = true;
      customerApi
        .getOrderDetails(orderId)
        .then(async (r) => {
          const ord = r.data.result;
          setOrder(ord);
          try {
            const retRes = await customerApi.getReturnDetails(resolveOrderLookupId(ord));
            setReturnDetails(retRes.data.result);
          } catch {
            setReturnDetails(null);
          }
        })
        .catch(() => { })
        .finally(() => {
          refreshRef.current.inFlight = false;
        });
    };

    const offStatus = onOrderStatusUpdate(getToken, (payload) => {
      const isMatched = matchesOrderIdentifier(payload?.orderId, identifiersRef.current) || matchesOrderIdentifier(payload?.checkoutGroupId, identifiersRef.current);
      const isGroupSummaryActive = identifiersRef.current.some(id => String(id).startsWith("CHK-"));
      
      // If it doesn't match our specific order AND we aren't looking at a group summary, ignore it
      if (!isMatched && !isGroupSummaryActive) return;

      // If it explicitly matches the currently known identifiers, apply optimistic update
      if (isMatched) {
        // Immediately update order state from socket payload — no waiting for API re-fetch
        const ws = String(payload?.workflowStatus || "").toUpperCase();
        if (ws) {
          setOrder((prev) => {
            if (!prev) return prev;
            return {
              ...prev,
              workflowStatus: ws,
              // Keep legacy status in sync for components that read order.status
              ...(ws === "DELIVERED" && { status: "delivered" }),
              ...(ws === "DELIVERY_SEARCH" && { status: "confirmed" }),
              ...(ws === "DELIVERY_PARTNER_UNAVAILABLE" && { status: "confirmed" }),
              ...(ws === "OUT_FOR_DELIVERY" && { status: "out_for_delivery" }),
              ...(ws === "CANCELLED" && { status: "cancelled" }),
            };
          });
        }
      }
      
      // If the payload contains returnStatus, update return details immediately
      if (payload?.returnStatus) {
        setReturnDetails((prev) => {
          if (!prev) return { returnStatus: payload.returnStatus };
          return { ...prev, returnStatus: payload.returnStatus };
        });
      }

      refresh();
    });
    if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
      Notification.requestPermission().catch(() => {});
    }

    const offOtp = onCustomerOtp(getToken, (payload) => {
      if (matchesOrderIdentifier(payload?.orderId, identifiersRef.current) && (payload?.code || payload?.otp)) {
        const otpValue = payload.code || payload.otp;
        setHandoffOtp(otpValue);
        toast.info(t("orderDetail.otpReceived"));
        if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
          showSystemNotification({
            title: t("orderDetail.deliveryOtp"),
            body: t("orderDetail.deliveryOtpBody", { otp: otpValue })
          });
        }
      }
    });

    const offDeliveryOtpGen = onDeliveryOtpGenerated(getToken, (payload) => {
      if (matchesOrderIdentifier(payload?.orderId, identifiersRef.current) && payload?.otp) {
        toast.info(t("orderDetail.otpGenerated"));
        if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
          showSystemNotification({
            title: t("orderDetail.otpGeneratedTitle"),
            body: t("orderDetail.deliveryOtpBodyRider", { otp: payload.otp })
          });
        }
      }
    });

    const offReturnOtp = onReturnPickupOtp(getToken, (payload) => {
      if (matchesOrderIdentifier(payload?.orderId, identifiersRef.current) && payload?.otp) {
        setHandoffOtp(payload.otp);
        toast.info(t("orderDetail.returnOtpReceived"));
        if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
          showSystemNotification({
            title: t("layout.returnPickupOtpTitle"),
            body: t("orderDetail.returnOtpBody", { otp: payload.otp })
          });
        }
      }
    });

    const offRiderLocation = onRiderLocationUpdate(getToken, (payload) => {
      const isMatched = matchesOrderIdentifier(payload?.orderId, identifiersRef.current);
      if (!isMatched) return;

      const lat = Number(payload?.lat);
      const lng = Number(payload?.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

      const loc = {
        lat,
        lng,
        heading: Number.isFinite(Number(payload?.heading)) ? Number(payload.heading) : null,
        speed: Number.isFinite(Number(payload?.speed)) ? Number(payload.speed) : null,
        accuracy: Number.isFinite(Number(payload?.accuracy)) ? Number(payload.accuracy) : null,
        lastUpdatedAt: payload?.lastUpdatedAt || payload?.at || new Date().toISOString(),
        source: "socket",
      };

      setLiveLocation(loc);
    });

    return () => {
      offStatus();
      offOtp();
      offDeliveryOtpGen();
      offReturnOtp();
      offRiderLocation();
      leaveOrderRoom(orderId, getToken);
    };
  }, [orderId]);

  useEffect(() => {
    if (!orderId) return undefined;
    const getToken = createSocketTokenReader(STORAGE_KEYS.AUTH_CUSTOMER);

    const nextExtraRoom = extraRoomId;

    if (extraRoomRef.current && extraRoomRef.current !== nextExtraRoom) {
      leaveOrderRoom(extraRoomRef.current, getToken);
      extraRoomRef.current = "";
    }

    if (nextExtraRoom && extraRoomRef.current !== nextExtraRoom) {
      joinOrderRoom(nextExtraRoom, getToken);
      extraRoomRef.current = nextExtraRoom;
    }

    return () => {
      if (extraRoomRef.current) {
        leaveOrderRoom(extraRoomRef.current, getToken);
        extraRoomRef.current = "";
      }
    };
  }, [orderId, extraRoomId]);

  // Subscribe to live tracking from Firebase (if available).
  //
  // Realtime DB writes from the rider/server are keyed on the canonical
  // `order.orderId`. The URL param may be a checkoutGroupId / alias / Mongo
  // _id, so subscribing on the raw URL produces zero updates for those
  // surfaces. We re-pin the subscriptions whenever the resolved canonical
  // id changes (i.e. once the order has loaded).
  useEffect(() => {
    const trackingId = canonicalOrderId;
    if (!trackingId) return;

    console.log(`[OrderDetailPage] Setting up Firebase subscriptions for order ${trackingId}`);
    const offLocation = subscribeToOrderLocation(trackingId, (loc) => {
      console.log(`[OrderDetailPage] Location update:`, loc);
      setLiveLocation(loc);
    });
    const offTrail = subscribeToOrderTrail(trackingId, (t) => {
      console.log(`[OrderDetailPage] Trail update: ${t.length} points`);
      setTrail(t);
    });
    const offRoute = subscribeToOrderRoute(trackingId, (route) => {
      console.log(`[OrderDetailPage] Route update:`, route);
      setRoutePolyline(route);
    });

    return () => {
      console.log(`[OrderDetailPage] Cleaning up Firebase subscriptions for order ${trackingId}`);
      offLocation && offLocation();
      offTrail && offTrail();
      offRoute && offRoute();
    };
  }, [canonicalOrderId]);

  // Payment Reminder Logic - Triggers full screen reminder when <= 2 minutes remain
  useEffect(() => {
    if (order?.workflowStatus === 'SELLER_ACCEPTED' && order?.customerPaymentPendingExpiresAt && order?.paymentStatus !== 'PAID') {
      const expiresAt = new Date(order.customerPaymentPendingExpiresAt).getTime();
      const checkReminder = () => {
        const now = Date.now();
        const remaining = expiresAt - now;
        // Total time is 5 minutes (300,000ms). If 2 minutes or less remain (<= 120,000ms), show urgent reminder!
        if (remaining > 0 && remaining <= 2 * 60 * 1000) {
            setShowPaymentReminder(true);
        } else {
            setShowPaymentReminder(false);
        }
      };

      // Check immediately
      checkReminder();

      // Check every 1 second
      const intervalId = setInterval(checkReminder, 1000);
      return () => clearInterval(intervalId);
    } else {
        setShowPaymentReminder(false);
    }
  }, [order?.workflowStatus, order?.customerPaymentPendingExpiresAt, order?.paymentStatus]);

  useEffect(() => {
    const iv = setInterval(() => setClockTick(Date.now()), 30000);
    return () => clearInterval(iv);
  }, []);

  useEffect(() => {
    if (!order) {
      setReturnCountdown(null);
      return;
    }

    const calculateCountdown = () => {
      if (order.status !== "delivered") {
        setReturnCountdown(null);
        return;
      }
      const windowStart = new Date(order.deliveredAt || order.createdAt).getTime();
      const now = Date.now();
      const windowMs = returnWindowMinutes * 60 * 1000;
      const remaining = Math.max(0, (windowStart + windowMs) - now);

      if (remaining <= 0) {
        setReturnCountdown(0);
        return;
      }

      const mins = Math.floor(remaining / 60000);
      const secs = Math.floor((remaining % 60000) / 1000);
      setReturnCountdown(`${mins}:${secs.toString().padStart(2, "0")}`);
    };

    calculateCountdown();
    const iv = setInterval(calculateCountdown, 1000);
    return () => clearInterval(iv);
  }, [order, returnWindowMinutes]);

  const handleOpenInMaps = () => {
    const loc = order?.address?.location;
    const dest =
      loc &&
        typeof loc.lat === "number" &&
        typeof loc.lng === "number" &&
        Number.isFinite(loc.lat) &&
        Number.isFinite(loc.lng)
        ? loc
        : null;

    const rider =
      liveLocation &&
        typeof liveLocation.lat === "number" &&
        typeof liveLocation.lng === "number"
        ? liveLocation
        : null;

    if (rider && dest) {
      window.open(
        `https://www.google.com/maps/dir/?api=1&origin=${rider.lat},${rider.lng}&destination=${dest.lat},${dest.lng}`,
        "_blank",
      );
      return;
    }

    if (dest) {
      window.open(
        `https://www.google.com/maps/dir/?api=1&destination=${dest.lat},${dest.lng}`,
        "_blank",
      );
      return;
    }

    window.open("https://maps.google.com", "_blank");
  };

  const status = order ? getLegacyStatusFromOrder(order) : null;
  const isAwaitingOnlinePayment =
    Boolean(order) &&
    order.paymentMode === "ONLINE" &&
    order.paymentStatus !== "PAID" &&
    status !== "cancelled";

  const isAwaitingPaymentSelection =
    Boolean(order) &&
    order.workflowStatus === "SELLER_ACCEPTED" &&
    (order.paymentMode === "PENDING" || order.paymentStatus === "AWAITING_PAYMENT_METHOD");

  const isOnlinePaymentEnabled = settings?.onlineEnabled !== false;
  const isCodEnabled = settings?.codEnabled !== false;

  const sellerLocation = coordsToLatLng(order?.seller?.location?.coordinates);
  const baseRoutePhase = getTrackingRoutePhase(order);
  // If we don't have a live rider yet, default to showing the delivery route (store to customer) preview
  const routePhase = hasValidLatLng(liveLocation) ? baseRoutePhase : "delivery";
  
  const routeMatchesPhase =
    routePolyline?.phase
      ? routePolyline.phase === routePhase
      : !!routePolyline?.polyline;
  const activeRoutePolyline = routeMatchesPhase
    ? routePolyline
    : routePolyline?.polyline
    ? routePolyline
    : null;
  const estimatedArrival = useMemo(() => {
    if (!order) {
      return {
        arrivalTimeText: "--",
        arrivingInText: "--",
      };
    }

    if (status === "delivered") {
      return {
        arrivalTimeText: t("orderDetail.arrived"),
        arrivingInText: t("orderStatus.delivered"),
      };
    }

    const targetLocation =
      routePhase === "delivery" ? order?.address?.location : sellerLocation;

    let minutes = null;
    const routeDurationSeconds = Number(activeRoutePolyline?.duration);
    if (Number.isFinite(routeDurationSeconds) && routeDurationSeconds > 0) {
      minutes = routeDurationSeconds / 60;
    } else {
      const routeDistanceMeters = Number(activeRoutePolyline?.distanceMeters);
      minutes =
        estimateMinutesFromDistance(routeDistanceMeters) ??
        estimateMinutesFromDistance(distanceMeters(liveLocation, targetLocation));
    }

    if (!Number.isFinite(minutes) || minutes <= 0) {
      minutes = status === "confirmed" ? 12 : 8;
    }

    const arrivalMs = clockTick + minutes * 60 * 1000;
    const routeDistanceMeters = Number(
      activeRoutePolyline?.distanceMeters ?? activeRoutePolyline?.distance,
    );
    return {
      arrivalTimeText: formatArrivalTime(arrivalMs),
      arrivingInText: formatArrivingIn(minutes, t),
      totalDistanceText: formatDistance(
        routeDistanceMeters ||
        distanceMeters(liveLocation, targetLocation) ||
        distanceMeters(sellerLocation, order?.address?.location),
      ),
    };
  }, [
    activeRoutePolyline?.distanceMeters,
    activeRoutePolyline?.duration,
    liveLocation,
    order,
    routePhase,
    sellerLocation,
    status,
    clockTick,
    t,
  ]);

  useEffect(() => {
    if (!orderId || status === "delivered" || status === "cancelled") return;

    let currentOrigin;
    let effectivePhase = routePhase;

    if (hasValidLatLng(liveLocation)) {
      currentOrigin = { lat: liveLocation.lat, lng: liveLocation.lng };
    } else if (hasValidLatLng(sellerLocation)) {
      currentOrigin = { lat: sellerLocation.lat, lng: sellerLocation.lng };
      effectivePhase = "delivery";
    } else {
      return;
    }
    const originDrift =
      routeOriginRef.current && hasValidLatLng(routeOriginRef.current)
        ? distanceMeters(routeOriginRef.current, currentOrigin)
        : null;
    const routeIsFresh =
      activeRoutePolyline?.polyline &&
      originDrift !== null &&
      originDrift < ROUTE_REFRESH_THRESHOLD_M &&
      effectivePhase === activeRoutePolyline?.phase;

    if (routeIsFresh) return;

    const now = Date.now();
    if (
      routeRequestRef.current.phase === effectivePhase &&
      now - routeRequestRef.current.startedAt < ROUTE_REFRESH_INTERVAL_MS &&
      (originDrift === null || originDrift < ROUTE_REFRESH_THRESHOLD_M)
    ) {
      return;
    }

    routeRequestRef.current = { phase: effectivePhase, startedAt: now };
    let ignore = false;

    const queryOrderId = order?.orderId || orderId;

    customerApi
      .getOrderRoute(queryOrderId, {
        phase: effectivePhase,
        originLat: currentOrigin.lat,
        originLng: currentOrigin.lng,
        _t: now,
      })
      .then((response) => {
        if (ignore) return;
        const nextRoute = response.data?.result;
        if (nextRoute?.polyline) {
          setRoutePolyline(nextRoute);
          routeOriginRef.current = currentOrigin;
        }
      })
      .catch(() => { });

    return () => {
      ignore = true;
    };
  }, [
    activeRoutePolyline?.polyline,
    liveLocation,
    orderId,
    routePhase,
    status,
  ]);

  useEffect(() => {
    if (!order || order.status !== "delivered") return;
    const interval = setInterval(() => setClockTick(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [order]);

  useEffect(() => {
    if (!order || order.status !== "delivered") return;
    const windowStart = new Date(order.deliveredAt || order.createdAt).getTime();
    const windowMs = returnWindowMinutes * 60 * 1000;
    const endMs = windowStart + windowMs;
    const diff = endMs - clockTick;
    
    if (diff <= 0) {
      setReturnCountdown(0);
    } else {
      const h = Math.floor(diff / 3600000);
      const m = Math.floor((diff % 3600000) / 60000);
      const s = Math.floor((diff % 60000) / 1000);
      if (h > 24) {
        setReturnCountdown(`${Math.floor(h/24)}d ${h%24}h`);
      } else {
        setReturnCountdown(`${h.toString().padStart(2, "0")}:${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`);
      }
    }
  }, [clockTick, order, returnWindowMinutes]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-b from-slate-50 to-white">
        <Loader2 className="animate-spin text-brand-600" size={32} />
      </div>
    );
  }

  const canRequestReturn = () => {
    if (!order) return false;
    if (settings?.returnsEnabled === false) return false;
    if (order.status === "cancelled") return false;
    if (order.status !== "delivered") return false;
    if (
      returnDetails &&
      returnDetails.returnStatus &&
      returnDetails.returnStatus !== "none" &&
      returnDetails.returnStatus !== null
    ) {
      return false;
    }
    
    const windowStart = new Date(order.deliveredAt || order.createdAt).getTime();
    const now = Date.now();
    const windowMs = returnWindowMinutes * 60 * 1000;
    return now - windowStart <= windowMs;
  };

  const toggleItemSelection = (index) => {
    setSelectedReturnItems((prev) => {
      const next = { ...prev };
      if (next[index]) {
        delete next[index];
      } else {
        next[index] = { quantity: order.items[index].quantity };
      }
      return next;
    });
  };

  const handleReturnSubmit = async () => {
    if (!order) return;
    if (!Object.keys(selectedReturnItems).length) {
      toast.error(t("orderDetail.selectItemToReturn"));
      return;
    }
    if (!returnReason.trim()) {
      toast.error(t("orderDetail.provideReturnReason"));
      return;
    }
    if (!returnConditionAssurance) {
      toast.error(t("orderDetail.confirmCondition"));
      return;
    }
    if (returnImages.length === 0) {
      toast.error(t("orderDetail.uploadImage"));
      return;
    }

    const payload = {
      items: Object.entries(selectedReturnItems).map(([idx, val]) => ({
        itemIndex: Number(idx),
        quantity: val.quantity,
      })),
      reason: returnReason,
      reasonDetail: returnReasonDetail,
      conditionAssurance: returnConditionAssurance,
      images: returnImages,
    };

    try {
      setRequestingReturn(true);
      await customerApi.requestReturn(order.orderId, payload);
      toast.success(t("orderDetail.returnSubmitted"));
      setShowReturnModal(false);
      setSelectedReturnItems({});
      setReturnReason("");
      setReturnReasonDetail("");
      setReturnConditionAssurance(false);
      setReturnImages([]);

      const [orderRes, retRes] = await Promise.all([
        customerApi.getOrderDetails(orderId),
        customerApi.getReturnDetails(resolveOrderLookupId(order)),
      ]);
      setOrder(orderRes.data.result);
      setReturnDetails(retRes.data.result);
    } catch (error) {
      console.error("Failed to submit return request", error);
      toast.error(
        error.response?.data?.message || t("orderDetail.returnFailed"),
      );
    } finally {
      setRequestingReturn(false);
    }
  };

  const handleCancelOrder = async () => {
    if (!order) return;
    if (!cancelReason.trim()) {
      toast.error(t("orderDetail.provideCancelReason"));
      return;
    }

    try {
      setIsCancelling(true);
      await customerApi.cancelOrder(order.orderId, { reason: cancelReason });
      toast.success(t("orderDetail.cancelled"));
      setShowCancelModal(false);
      setCancelReason("");

      const res = await customerApi.getOrderDetails(orderId);
      setOrder(res.data.result);
    } catch (error) {
      console.error("Failed to cancel order:", error);
      toast.error(
        error.response?.data?.message || t("orderDetail.cancelFailed")
      );
    } finally {
      setIsCancelling(false);
    }
  };

  const handleImageSelect = async (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;

    const remaining = 5 - returnImages.length;
    const toProcess = files.slice(0, remaining);

    setIsUploadingImage(true);
    const newImages = [];

    for (const file of toProcess) {
      try {
        const formData = new FormData();
        formData.append("file", file);
        let url;
        try {
          const { default: axiosInstance } = await import("@core/api/axios");
          const uploadRes = await axiosInstance.post("/media/upload", formData, {
            headers: { "Content-Type": "multipart/form-data" },
          });
          url =
            uploadRes.data?.result?.url ||
            uploadRes.data?.data?.url ||
            uploadRes.data?.url;
        } catch {
          url = await new Promise((resolve) => {
            const reader = new FileReader();
            reader.onload = (e) => resolve(e.target.result);
            reader.readAsDataURL(file);
          });
        }
        if (url) newImages.push(url);
      } catch (err) {
        toast.error(t("profile.photoProcessFailed"));
      }
    }

    setReturnImages((prev) => [...prev, ...newImages].slice(0, 5));
    setIsUploadingImage(false);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const removeImage = (index) => {
    setReturnImages((prev) => prev.filter((_, i) => i !== index));
  };

  // Opens Razorpay Checkout, confirms the signed result with the backend, then
  // lands on the status page (which keeps polling if confirmation is delayed).
  const payWithCheckout = async (checkout, merchantOrderId) => {
    const { paid, response } = await openRazorpayCheckout({ checkout });
    if (!paid) return;
    try {
      await customerApi.confirmRazorpayPayment({
        razorpay_order_id: response?.razorpay_order_id,
        razorpay_payment_id: response?.razorpay_payment_id,
        razorpay_signature: response?.razorpay_signature,
      });
    } catch (err) {
      console.warn("[OrderDetailPage] Payment confirm failed, falling back to polling:", err);
    }
    navigate(`/user/payment-status?merchantOrderId=${merchantOrderId}`);
  };

  const handleRetryPayment = async () => {
    try {
      if (!order) return;
      const paymentRef =
        Number(order.checkoutGroupSize || 1) > 1
          ? (order.checkoutGroupId || order.orderId)
          : order.orderId;
      const response = await customerApi.createPaymentOrder({
        orderRef: paymentRef,
      });
      const result = response.data.result;
      if (response.data.success && result?.checkout) {
        await payWithCheckout(result.checkout, result.merchantOrderId);
      } else if (response.data.success && result?.redirectUrl) {
        window.location.href = result.redirectUrl;
      } else {
        toast.error(response.data.message || t("orderDetail.paymentInitFailed"));
      }
    } catch (err) {
      console.error("[OrderDetailPage] Retry payment error:", err);
      toast.error(
        err?.response?.data?.message ||
        t("orderDetail.paymentStartFailed"),
      );
    }
  };

  const handleSelectPaymentMethod = async (method) => {
    try {
      if (!order) return;
      if (method === "ONLINE" && !isOnlinePaymentEnabled) {
        toast.error(t("orderDetail.onlineDisabledSelectCod"));
        return;
      }
      setIsProcessingPayment(true);
      const paymentRef =
        Number(order.checkoutGroupSize || 1) > 1
          ? (order.checkoutGroupId || order.orderId)
          : order.orderId;
      const response = await customerApi.selectPaymentMethod(paymentRef, { paymentMode: method });
      if (method === "ONLINE" && response.data.result?.checkout) {
        const { checkout, merchantOrderId: merchantRef } = response.data.result;
        await payWithCheckout(checkout, merchantRef);
      } else if (method === "ONLINE" && response.data.result?.redirectUrl) {
        window.location.href = response.data.result.redirectUrl;
      } else if (method === "COD") {
        setShowPaymentReminder(false);
        toast.success(t("layout.codConfirmed"));
        const res = await customerApi.getOrderDetails(canonicalOrderId || orderId);
        if (res?.data?.result) {
          setOrder(res.data.result);
        }
      } else {
        setShowPaymentReminder(false);
        toast.success(t("orderDetail.paymentMethodUpdated"));
        const res = await customerApi.getOrderDetails(canonicalOrderId || orderId);
        if (res?.data?.result) {
          setOrder(res.data.result);
        }
      }
    } catch (err) {
      console.error("[OrderDetailPage] Select payment error:", err);
      toast.error(
        err?.response?.data?.message ||
        t("orderDetail.paymentMethodFailed"),
      );
    } finally {
      setIsProcessingPayment(false);
    }
  };

  if (!order) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-gradient-to-b from-slate-50 to-white">
        <Package size={64} className="text-slate-300 mb-4" />
        <h3 className="text-lg font-bold text-slate-800">{t("orderDetail.notFound")}</h3>
        <Link to="/user/orders" className="text-[#1A4516] font-bold mt-4 hover:text-[#0a3000]">
          {t("orderDetail.backToOrders")}
        </Link>
      </div>
    );
  }

  const isPaid = ["PAID", "CAPTURED", "COMPLETED"].includes(order.paymentStatus?.toUpperCase());
  const uncancelableStatuses = ["out_for_delivery", "delivered", "cancelled"];
  const canCancel = !isPaid && !uncancelableStatuses.includes(order.status?.toLowerCase());

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 to-white pb-16 font-sans">
      {/* Minimal Header */}
      <div className="bg-white/80 backdrop-blur-md sticky top-0 z-30 px-3 py-2 flex items-center justify-between border-b border-slate-100">
        <button
          type="button"
          onClick={handleBack}
          className="p-2 -ml-2 rounded-full hover:bg-slate-100 transition-colors"
        >
          <ChevronLeft size={24} className="text-slate-800" />
        </button>
        <div className="flex-1 text-center">
          <h1 className="text-base font-bold text-[#1A4516]">{t("orderDetail.order")}</h1>
          <p className="text-xs text-slate-500 font-medium">#{formatOrderId(order.orderId)}</p>
        </div>
        <div className="w-10" />
      </div>

      <div className="max-w-2xl mx-auto px-3 py-2 space-y-3">
        {/* 5-Minute Payment Pending Progress Bar & Live Countdown */}
        {(isAwaitingPaymentSelection || isAwaitingOnlinePayment || (order?.workflowStatus === 'SELLER_ACCEPTED' && order?.customerPaymentPendingExpiresAt && order?.paymentStatus !== 'PAID')) && (
          <PaymentPendingProgressBar
            order={order}
            onPayNow={handleSelectPaymentMethod}
            isProcessingPayment={isProcessingPayment}
            isOnlinePaymentEnabled={isOnlinePaymentEnabled}
            onExpired={async () => {
              try {
                const res = await customerApi.getOrderDetails(orderId);
                if (res.data?.result) setOrder(res.data.result);
              } catch (_) {}
            }}
          />
        )}
        {/* Payment Selection Card - Post Seller Acceptance */}
        {isAwaitingPaymentSelection && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="bg-[#F5FBF5] rounded-2xl p-4 shadow-sm border border-[#1A4516]/20 relative overflow-hidden"
          >
            <div className="absolute top-0 right-0 p-3 opacity-10">
              <CreditCard size={64} className="text-[#1A4516]" />
            </div>
            <div className="relative z-10">
              <div className="flex items-center gap-2 mb-2">
                <span className="w-2 h-2 rounded-full bg-[#1A4516] animate-pulse" />
                <h3 className="text-sm font-black text-[#1A4516] uppercase tracking-tight">{t("orderDetail.accepted")}</h3>
              </div>
              <p className="text-xs text-[#1A4516] font-medium leading-relaxed mb-4">
                {t("orderDetail.acceptedBodyPrefix")} <span className="font-bold">₹{order.pricing.total}</span> {t("orderDetail.acceptedBodySuffix")}
              </p>
              {!isOnlinePaymentEnabled && (
                <div className="mb-3 px-3.5 py-2.5 bg-amber-50 border border-amber-200/80 rounded-xl text-amber-900 text-xs font-semibold flex items-center gap-2">
                  <span>⚠️ {t("orderDetail.onlineOffline")}</span>
                </div>
              )}
              <div className={cn("grid gap-3", isOnlinePaymentEnabled && isCodEnabled ? "grid-cols-2" : "grid-cols-1")}>
                {isOnlinePaymentEnabled && (
                  <button
                    onClick={() => handleSelectPaymentMethod("ONLINE")}
                    disabled={isProcessingPayment}
                    className="bg-[#1A4516] text-white px-4 py-3 rounded-xl text-xs font-bold hover:bg-[#0a3000] active:scale-95 transition-all shadow-md flex flex-col items-center justify-center gap-1 disabled:opacity-70"
                  >
                    <CreditCard size={18} />
                    {t("orderDetail.payOnline")}
                  </button>
                )}
                {isCodEnabled && (
                  <button
                    onClick={() => handleSelectPaymentMethod("COD")}
                    disabled={isProcessingPayment}
                    className={cn(
                      "px-4 py-3 rounded-xl text-xs font-bold active:scale-95 transition-all shadow-sm flex flex-col items-center justify-center gap-1 disabled:opacity-70",
                      isOnlinePaymentEnabled
                        ? "bg-white text-[#1A4516] border-2 border-[#1A4516] hover:bg-slate-50"
                        : "bg-[#1A4516] text-white hover:bg-[#0a3000]"
                    )}
                  >
                    <MapPin size={18} />
                    {t("payment.methods.cod")}
                  </button>
                )}
              </div>
            </div>
          </motion.div>
        )}

        {/* Payment Required Card - Only for Online Pending Orders */}
        {isAwaitingOnlinePayment && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="bg-[#F5FBF5] rounded-2xl p-4 shadow-sm border border-[#1A4516]/20 relative overflow-hidden"
          >
            <div className="absolute top-0 right-0 p-3 opacity-10">
              <CreditCard size={64} className="text-[#1A4516]" />
            </div>
            <div className="relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex-1">
                <div className="flex items-center gap-2 mb-1">
                  <span className="w-2 h-2 rounded-full bg-[#1A4516] animate-pulse" />
                  <h3 className="text-sm font-black text-[#1A4516] uppercase tracking-tight">{t("orderDetail.paymentRequired")}</h3>
                </div>
                <p className="text-xs text-[#1A4516] font-medium leading-relaxed">
                  {isOnlinePaymentEnabled
                    ? t("orderDetail.completePayment", { amount: order.pricing.total })
                    : t("orderDetail.switchToCodBody", { amount: order.pricing.total })}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {isOnlinePaymentEnabled ? (
                  <button
                    onClick={() => handleSelectPaymentMethod("ONLINE")}
                    disabled={isProcessingPayment}
                    className="bg-[#1A4516] text-white px-4 py-2.5 rounded-xl text-xs font-bold hover:bg-[#0a3000] active:scale-95 transition-all shadow-md flex items-center gap-1.5 disabled:opacity-70"
                  >
                    <CreditCard size={14} />
                    {t("orderDetail.payNow")}
                  </button>
                ) : (
                  <button
                    onClick={() => handleSelectPaymentMethod("COD")}
                    disabled={isProcessingPayment}
                    className="bg-[#1A4516] text-white px-4 py-2.5 rounded-xl text-xs font-bold hover:bg-[#0a3000] active:scale-95 transition-all shadow-md flex items-center gap-1.5 disabled:opacity-70"
                  >
                    <MapPin size={14} />
                    {t("orderDetail.switchToCod")}
                  </button>
                )}
              </div>
            </div>
          </motion.div>
        )}

        {/* Enhanced Map with Cleaner Design - Hide when delivered or cancelled */}
        {!isAwaitingOnlinePayment && !isAwaitingPaymentSelection && status !== "delivered" && status !== "cancelled" && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="rounded-3xl overflow-hidden shadow-lg border border-slate-200/50"
          >
            <LiveTrackingMap
              status={order.workflowStatus || order.status}
              eta={estimatedArrival.arrivingInText}
              riderName={
                (status?.startsWith("return_")
                  ? order.returnDeliveryBoy?.name
                  : order.deliveryBoy?.name) || t("orderDetail.deliveryPartner")
              }
              riderPlate={
                status?.startsWith("return_")
                  ? order.returnDeliveryBoy?.vehicle?.plateNumber
                  : order.deliveryBoy?.vehicle?.plateNumber
              }
              riderImage={
                status?.startsWith("return_")
                  ? order.returnDeliveryBoy?.profileImage
                  : order.deliveryBoy?.profileImage
              }
              riderRating={
                status?.startsWith("return_")
                  ? order.returnDeliveryBoy?.averageRating
                  : order.deliveryBoy?.averageRating
              }
              riderPhone={
                (status?.startsWith("return_")
                  ? (order.returnDeliveryBoy?.phone || order.returnDeliveryBoy?.phoneNumber)
                  : (order.deliveryBoy?.phone || order.deliveryBoy?.phoneNumber)) || ""
              }
              riderLocation={liveLocation}
              sellerLocation={sellerLocation}
              destinationLocation={
                order.address?.location?.lat
                  ? order.address.location
                  : activeRoutePolyline?.destination || null
              }
              routePhase={routePhase}
              routePolyline={activeRoutePolyline}
              onOpenInMaps={handleOpenInMaps}
            />
          </motion.div>
        )}

        {/* Order Progress Tracker - New Component */}
        {!isAwaitingOnlinePayment && !isAwaitingPaymentSelection && (
          <OrderProgressTracker
            order={order}
            estimatedArrivalText={estimatedArrival.arrivalTimeText}
            arrivingInText={estimatedArrival.arrivingInText}
            totalDistanceText={estimatedArrival.totalDistanceText}
          />
        )}

        {/* Delivery Partner Rating */}
        {order.status === "delivered" && order.deliveryBoy && (
          <DeliveryPartnerRating orderId={order._id} deliveryBoy={order.deliveryBoy} />
        )}

        {/* Proximity-based Delivery OTP Display */}
        <DeliveryOtpDisplay
          orderId={order?.orderId || orderId}
          checkoutGroupId={order?.checkoutGroupId || orderId}
          initialOtpData={order?.activeDeliveryOtp || null}
        />



        {/* Pickup Location Card - Redesigned */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.15 }}
          className="bg-white rounded-3xl p-3.5 shadow-sm border border-slate-100"
        >
          <div className="flex items-start gap-4">
            <div className="h-12 w-12 rounded-2xl bg-orange-50 flex items-center justify-center flex-shrink-0">
              <Store size={24} className="text-orange-600" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 mb-1">
                <p className="text-xs font-bold text-orange-600 uppercase tracking-wider">{t("orderDetail.pickupLocation")}</p>
              </div>
              <h4 className="font-bold text-slate-900 text-base mb-1">{order.seller?.shopName || t("orderDetail.storeLocation")}</h4>
              <p className="text-sm text-slate-500 leading-relaxed">
                {order.seller?.address || t("orderDetail.addressUnavailable")}
              </p>
            </div>
            <button
              onClick={handleOpenInMaps}
              className="h-10 w-10 rounded-full bg-slate-100 flex items-center justify-center hover:bg-slate-200 transition-colors flex-shrink-0"
            >
              <Navigation2 size={18} className="text-slate-700" />
            </button>
          </div>
        </motion.div>

        {/* Delivery Address Card - Redesigned */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.2 }}
          className="bg-white rounded-3xl p-3.5 shadow-sm border border-slate-100"
        >
          <div className="flex items-start gap-4">
            <div className="h-12 w-12 rounded-2xl bg-[#F5FBF5] flex items-center justify-center flex-shrink-0">
              <MapPin size={24} className="text-[#1A4516]" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 mb-1">
                <p className="text-xs font-bold text-[#1A4516] uppercase tracking-wider">{t("checkout.deliveryAddress")}</p>
                <span className="bg-[#F5FBF5] text-[#1A4516] text-[10px] px-2 py-0.5 rounded-full font-bold">
                  {order.address.type}
                </span>
              </div>
              <h4 className="font-bold text-[#1A4516] text-base mb-1">{order.address.name}</h4>
              <p className="text-sm text-slate-500 leading-relaxed">
                {localizeAddressText(`${order.address.address}, ${order.address.city}`)}
              </p>
              {order.address?.location &&
                typeof order.address.location.lat === "number" &&
                typeof order.address.location.lng === "number" && (
                  <p className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-[#1A4516] bg-[#F5FBF5] px-2 py-1 rounded-lg">
                    <CheckCircle size={14} className="text-[#1A4516]" />
                    {t("orderDetail.preciseLocation")}
                  </p>
                )}
              <p className="text-sm text-slate-800 font-semibold mt-3 flex items-center gap-2">
                <Phone size={16} className="text-slate-400" />
                {order.address.phone}
              </p>
            </div>
          </div>
        </motion.div>

        {/* Order Items - Compact Design */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.25 }}
          className="bg-white rounded-3xl p-3.5 shadow-sm border border-slate-100"
        >
          <h3 className="text-base font-bold text-[#1A4516] mb-3 flex items-center gap-2">
            <Package size={18} className="text-slate-400" />
            {t("orderDetail.orderItems")}
          </h3>
          <div className="space-y-3">
            {order.items.map((item, idx) => {
              const returnedItem = Array.isArray(returnDetails?.returnItems) ? returnDetails.returnItems.find(ri => ri.itemIndex === idx || (ri.product && item.product && ri.product === item.product)) : null;
              const isReturned = !!returnedItem;
              return (
              <div
                key={idx}
                className={`flex items-center gap-3 p-3 rounded-2xl transition-colors ${isReturned ? 'bg-amber-50/50' : 'hover:bg-slate-50'}`}>
                <div className="h-14 w-14 bg-slate-50 rounded-xl overflow-hidden flex-shrink-0 border border-slate-100">
                  <img
                    src={applyCloudinaryTransform(item.image)}
                    alt={itemName(item)}
                    loading="lazy"
                    className="h-full w-full object-cover"
                  />
                </div>
                <div className="flex-1 min-w-0">
                  <h4 className="font-semibold text-slate-800 text-sm mb-0.5 truncate flex items-center gap-2">
                    {itemName(item)}
                    {isReturned && (
                      <span className="text-[10px] font-bold text-amber-600 bg-amber-100 px-1.5 py-0.5 rounded uppercase tracking-wider">
                        {t("orderDetail.returned")}
                      </span>
                    )}
                  </h4>
                  <p className="text-slate-500 text-xs font-medium">
                    {t("orderDetail.qtyLabel", { qty: item.quantity })} {isReturned && returnedItem.quantity !== item.quantity ? <span className="text-amber-600 font-bold ml-1">({t("orderDetail.returnedQty", { qty: returnedItem.quantity })})</span> : ''}
                  </p>
                </div>
                <div className="text-right flex-shrink-0">
                  <p className="font-bold text-slate-900">
                    ₹{item.price * item.quantity}
                  </p>
                </div>
              </div>
            )})}
          </div>
        </motion.div>

        {/* Bill Summary - Cleaner Design */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.3 }}
          className="bg-white rounded-3xl p-3.5 shadow-sm border border-slate-100"
        >
          <h3 className="text-base font-bold text-[#1A4516] mb-3">{t("orderDetail.billSummary")}</h3>
          <div className="space-y-2.5 text-sm">
            <div className="flex justify-between text-slate-600">
              <span>{t("checkout.itemTotal")}</span>
              <span className="font-semibold">₹{order.pricing.subtotal}</span>
            </div>
            <div className="flex justify-between text-slate-600">
              <span>{t("checkout.deliveryFee")}</span>
              <span
                className={
                  order.pricing.deliveryFee === 0 ? "text-[#1A4516] font-bold" : "font-semibold"
                }>
                {order.pricing.deliveryFee === 0
                  ? t("common.free")
                  : `₹${order.pricing.deliveryFee}`}
              </span>
            </div>
            {order.pricing.platformFee > 0 && (
              <div className="flex justify-between text-slate-600">
                <span>{t("checkout.handlingFee")}</span>
                <span className="font-semibold">₹{order.pricing.platformFee}</span>
              </div>
            )}
            {order.pricing.taxAmount > 0 && (
              <div className="flex justify-between text-slate-600">
                <span>{t("orderDetail.tax")}</span>
                <span className="font-semibold">₹{order.pricing.taxAmount}</span>
              </div>
            )}
            {order.pricing.tip > 0 && (
              <div className="flex justify-between text-slate-600">
                <span>{t("orderDetail.tip")}</span>
                <span className="font-semibold">₹{order.pricing.tip}</span>
              </div>
            )}
            <div className="border-t border-slate-100 mt-3 pt-3 flex justify-between items-center">
              <span className="text-base font-bold text-slate-900">
                {t("orderDetail.totalAmount")}
              </span>
              <span className="text-xl font-black text-[#1A4516]">
                ₹{order.pricing.total}
              </span>
            </div>
          </div>

          {/* Payment Method */}
          <div className="mt-4 bg-slate-50 rounded-2xl p-3.5 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="h-9 w-9 bg-white rounded-xl flex items-center justify-center shadow-sm">
                <CreditCard size={18} className="text-slate-700" />
              </div>
              <div>
                <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                  {t("orderDetail.payment")}
                </p>
                <p className="text-sm font-bold text-slate-900">
                  {translatePaymentMethod(t, order.payment.method)}
                </p>
              </div>
            </div>
          </div>
        </motion.div>

        {/* Action Buttons - Redesigned */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.35 }}
          className="grid grid-cols-2 gap-3"
        >
          <button
            onClick={() => setShowInvoice(true)}
            className="py-3.5 rounded-2xl bg-white border-2 border-slate-200 text-slate-700 font-bold hover:bg-slate-50 transition-all flex items-center justify-center gap-2 text-sm shadow-sm hover:shadow-md active:scale-[0.98]">
            <Download size={18} /> {t("orderDetail.invoice")}
          </button>
          <button
            onClick={() => setShowHelp(true)}
            className="py-3.5 rounded-2xl bg-white border-2 border-slate-200 text-slate-700 font-bold hover:bg-slate-50 transition-all flex items-center justify-center gap-2 text-sm shadow-sm hover:shadow-md active:scale-[0.98]">
            <HelpCircle size={18} /> {t("orderDetail.help")}
          </button>
          {canCancel && (
            <button
              onClick={() => setShowCancelModal(true)}
              className="py-3.5 rounded-2xl bg-rose-50 border-2 border-rose-100 text-rose-600 font-bold hover:bg-rose-100 transition-all flex items-center justify-center gap-2 text-sm shadow-sm hover:shadow-md active:scale-[0.98] col-span-2">
              <X size={18} /> {t("orderDetail.cancelOrder")}
            </button>
          )}
        </motion.div>

        {/* Return Section - Only if applicable */}
        {(canRequestReturn() || (returnDetails && returnDetails.returnStatus && returnDetails.returnStatus !== "none")) && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.4 }}
            className="bg-white rounded-3xl p-3.5 shadow-sm border border-slate-100"
          >
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-base font-bold text-[#1A4516]">
                {t("orderDetail.returnRefund")}
              </h3>
              {canRequestReturn() && returnCountdown !== 0 && returnCountdown !== null && (
                <div className="flex items-center gap-1.5 px-3 py-1 bg-amber-50 text-amber-700 rounded-full text-xs font-bold ring-1 ring-amber-200">
                  <Clock size={12} />
                  {t("orderDetail.endsIn", { time: returnCountdown })}
                </div>
              )}
            </div>

            {returnDetails &&
              returnDetails.returnStatus &&
              returnDetails.returnStatus !== "none" ? (
              <div className="space-y-4 text-sm">
                <ReturnProgressTracker returnStatus={returnDetails.returnStatus} />

                {/* Return OTP Display for Customer if pickup is assigned */}
                {returnDetails.returnStatus === "return_pickup_assigned" && (
                  <div className="bg-[#F5FBF5] rounded-2xl p-4 border border-[#1A4516]/20">
                    <div className="flex items-center gap-3 mb-2">
                      <div className="h-8 w-8 rounded-full bg-[#1A4516]/10 flex items-center justify-center">
                        <Truck size={16} className="text-[#1A4516]" />
                      </div>
                      <p className="text-sm font-bold text-[#1A4516]">{t("orderDetail.returnPickupAssigned")}</p>
                    </div>
                    <p className="text-xs text-[#1A4516]/80 mb-3 ml-11">
                      A delivery partner is coming to collect your return. Please share this OTP when they arrive:
                    </p>
                    <div className="ml-11 flex items-center gap-2">
                      {handoffOtp ? (
                        <div className="flex gap-2">
                          {handoffOtp.split('').map((digit, i) => (
                            <div key={i} className="h-10 w-8 bg-white border-2 border-[#1A4516]/30 rounded-lg flex items-center justify-center text-lg font-black text-[#1A4516] shadow-sm">
                              {digit}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-xs font-bold text-slate-400 italic">{t("orderDetail.waitingForRiderOtp")}</p>
                      )}
                    </div>
                  </div>
                )}

                {returnDetails.returnStatus === "return_rejected" && (
                  <p className="text-sm text-rose-600 font-medium bg-rose-50 p-3 rounded-xl border border-rose-100">
                    {t("orderDetail.returnRejected")}{" "}
                    {returnDetails.returnRejectedReason || t("orderDetail.noReason")}
                  </p>
                )}
                {returnDetails.returnRefundAmount > 0 &&
                  returnDetails.returnStatus === "refund_completed" && (
                    <div className="bg-[#F5FBF5] p-4 rounded-2xl border border-[#1A4516]/20">
                      <p className="text-xs font-bold text-[#1A4516] uppercase tracking-wider mb-1">{t("orderDetail.refundSuccessful")}</p>
                      <p className="text-sm text-[#1A4516] font-medium">
                        {order.paymentMethod === 'cod' ? t("orderDetail.refundCreditedCash", { amount: returnDetails.returnRefundAmount }) : t("orderDetail.refundCreditedWallet", { amount: returnDetails.returnRefundAmount })}
                      </p>
                    </div>
                  )}
              </div>
            ) : (
              <p className="text-sm text-slate-500 mb-4 bg-slate-50 p-3 rounded-xl border border-slate-100">
                {t("orderDetail.returnWindow", { window: returnWindowMinutes >= 1440 ? t("orderDetail.days", { count: Math.round(returnWindowMinutes / 1440) }) : returnWindowMinutes >= 60 ? t("orderDetail.hours", { count: Math.round(returnWindowMinutes / 60) }) : t("orderDetail.minutesLong", { count: returnWindowMinutes }) })}
              </p>
            )}

            {canRequestReturn() && (
              <button
                onClick={() => setShowReturnModal(true)}
                className="w-full py-4 rounded-2xl bg-slate-900 text-white text-sm font-bold shadow-lg shadow-slate-900/10 hover:bg-slate-800 transition-all active:scale-[0.98]">
                {t("orderDetail.requestReturn")}
              </button>
            )}
          </motion.div>
        )}
      </div>

      {/* Modals */}
      <InvoiceModal
        isOpen={showInvoice}
        onClose={() => setShowInvoice(false)}
        order={order}
      />
      <HelpModal isOpen={showHelp} onClose={() => setShowHelp(false)} />

      {/* Return Request Modal */}
      {showReturnModal && (
        <div className="fixed inset-0 z-[600] flex items-center justify-center px-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="absolute inset-0 bg-black/40 backdrop-blur-sm"
            onClick={() => !requestingReturn && setShowReturnModal(false)}
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="relative z-10 w-full max-w-md bg-white rounded-3xl shadow-2xl p-6 space-y-4"
          >
            <h3 className="text-lg font-black text-slate-900">
              {t("orderDetail.requestReturn")}
            </h3>
            <p className="text-xs text-slate-500">
              {t("orderDetail.selectItemsBody")}
            </p>
            <div className="max-h-48 overflow-y-auto space-y-3">
              {order.items.map((item, idx) => {
                const checked = !!selectedReturnItems[idx];
                return (
                  <label
                    key={idx}
                    className="flex items-center gap-3 p-3 rounded-2xl border border-slate-100 hover:bg-slate-50 cursor-pointer transition-colors">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleItemSelection(idx)}
                      className="h-4 w-4 rounded border-slate-300 text-slate-900"
                    />
                    <div className="flex-1">
                      <p className="text-sm font-bold text-slate-800">
                        {itemName(item)}
                      </p>
                      <p className="text-xs text-slate-500">
                        {t("orderDetail.qtyLabel", { qty: item.quantity })} • ₹{item.price * item.quantity}
                      </p>
                    </div>
                  </label>
                );
              })}
            </div>

            <div className="space-y-4">
              <div className="space-y-2">
                <label className="text-xs font-bold text-slate-600">
                  {t("orderDetail.reasonForReturn")}
                </label>
                <select
                  value={returnReason}
                  onChange={(e) => setReturnReason(e.target.value)}
                  className="w-full rounded-2xl border border-slate-200 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-slate-900/10"
                >
                  <option value="" disabled>{t("orderDetail.selectReason")}</option>
                  <option value="Defective product">{t("orderDetail.reasons.defective")}</option>
                  <option value="Wrong item delivered">{t("orderDetail.reasons.wrongItem")}</option>
                  <option value="Not as expected">{t("orderDetail.reasons.notAsExpected")}</option>
                  <option value="Size issue">{t("orderDetail.reasons.size")}</option>
                  <option value="Other">{t("orderDetail.reasons.other")}</option>
                </select>
              </div>

              <div className="space-y-2">
                <label className="text-xs font-bold text-slate-600">
                  {t("orderDetail.detailedIssue")}
                </label>
                <textarea
                  rows={2}
                  value={returnReasonDetail}
                  onChange={(e) => setReturnReasonDetail(e.target.value)}
                  className="w-full rounded-2xl border border-slate-200 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-slate-900/10"
                  placeholder={t("orderDetail.describeIssuePh")}
                />
              </div>

              <div className="space-y-2">
                <p className="text-xs font-bold text-slate-600 uppercase">
                  {t("orderDetail.photos", { count: returnImages.length, max: 5 })} *
                </p>
                <div className="flex gap-2 overflow-x-auto pb-2">
                  {returnImages.map((img, index) => (
                    <div key={index} className="relative w-16 h-16 rounded-xl overflow-hidden border border-slate-200 shrink-0">
                      <img src={img} alt="proof" className="w-full h-full object-cover" />
                      <button
                        type="button"
                        onClick={() => removeImage(index)}
                        className="absolute top-1 right-1 w-5 h-5 bg-black/60 rounded-full flex items-center justify-center cursor-pointer hover:bg-black/80"
                      >
                        <X size={12} className="text-white" />
                      </button>
                    </div>
                  ))}
                  {returnImages.length < 5 && (
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={isUploadingImage}
                      className="w-16 h-16 rounded-xl border-2 border-dashed border-slate-300 flex flex-col items-center justify-center bg-slate-50 hover:bg-slate-100 transition-colors shrink-0"
                    >
                      {isUploadingImage ? (
                        <Loader2 className="w-5 h-5 text-slate-400 animate-spin" />
                      ) : (
                        <Camera className="w-5 h-5 text-slate-400" />
                      )}
                    </button>
                  )}
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={handleImageSelect}
                  className="hidden"
                />
              </div>

              <label className="flex items-start gap-3 p-3 rounded-2xl bg-amber-50 border border-amber-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={returnConditionAssurance}
                  onChange={(e) => setReturnConditionAssurance(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-amber-300 text-amber-600"
                />
                <span className="text-xs font-semibold text-amber-900 leading-tight">
                  {t("orderDetail.conditionConfirm")}
                </span>
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => !requestingReturn && setShowReturnModal(false)}
                className="px-4 py-2 rounded-xl text-sm font-bold text-slate-600 hover:bg-slate-100 transition-colors"
                disabled={requestingReturn}>
                {t("common.cancel")}
              </button>
              <button
                onClick={handleReturnSubmit}
                className="px-4 py-2 rounded-xl text-sm font-bold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-70 transition-all"
                disabled={requestingReturn}>
                {requestingReturn ? t("wallet.submitting") : t("wallet.submitRequest")}
              </button>
            </div>
          </motion.div>
        </div>
      )}

      {/* Cancel Order Modal */}
      {showCancelModal && (
        <div className="fixed inset-0 z-[600] flex items-center justify-center px-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="absolute inset-0 bg-black/40 backdrop-blur-sm"
            onClick={() => !isCancelling && setShowCancelModal(false)}
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="relative z-10 w-full max-w-md bg-white rounded-3xl shadow-2xl p-6 space-y-4"
          >
            <h3 className="text-lg font-black text-rose-600 flex items-center gap-2">
              <X size={24} /> {t("orderDetail.cancelOrder")}
            </h3>
            <p className="text-sm text-slate-600 font-medium">
              {t("orderDetail.cancelConfirm")}
            </p>

            <div className="space-y-2">
              <label className="text-xs font-bold text-slate-600">
                {t("orderDetail.reasonForCancel")} *
              </label>
              <textarea
                rows={3}
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                className="w-full rounded-2xl border border-slate-200 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-rose-500/20"
                placeholder={t("orderDetail.cancelReasonPh")}
                disabled={isCancelling}
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => !isCancelling && setShowCancelModal(false)}
                className="px-4 py-2 rounded-xl text-sm font-bold text-slate-600 hover:bg-slate-100 transition-colors"
                disabled={isCancelling}>
                {t("common.close")}
              </button>
              <button
                onClick={handleCancelOrder}
                className="px-4 py-2 rounded-xl text-sm font-bold text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-70 transition-all shadow-md shadow-rose-600/20"
                disabled={isCancelling}>
                {isCancelling ? t("orderDetail.cancelling") : t("orderDetail.confirmCancel")}
              </button>
            </div>
          </motion.div>
        </div>
      )}

      {/* 2-Minute Remaining Urgent Full-Screen Payment Reminder Modal */}
      <CustomerPaymentReminderModal
        isOpen={showPaymentReminder}
        orderId={order?.orderId}
        expiresAt={order?.customerPaymentPendingExpiresAt}
        amount={order?.pricing?.total ?? order?.total}
        isOnlinePaymentEnabled={isOnlinePaymentEnabled}
        isCodEnabled={isCodEnabled}
        isLoading={isProcessingPayment}
        onPayNow={() => {
          handleSelectPaymentMethod("ONLINE");
        }}
        onPayCod={() => {
          handleSelectPaymentMethod("COD");
        }}
        onClose={() => setShowPaymentReminder(false)}
      />
    </div>
  );
};

export default OrderDetailPage;
