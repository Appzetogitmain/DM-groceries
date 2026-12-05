import { io } from "socket.io-client";
import { resolveSocketBaseUrl } from "@core/api/resolveApiBaseUrl";
import { isFlutterWebView, subscribeNativeBridgeReady } from "@core/utils/deviceUtils";
import { APP_RESUME_EVENT } from "@/lib/appZetoBridge";

let socket = null;
let socketUrl = "";
let wakeListenersInstalled = false;
let webViewTransportLockInstalled = false;

function socketBaseUrl() {
  return resolveSocketBaseUrl();
}

function isPollingOnlySocket(client) {
  const transports = client?.io?.opts?.transports;
  return Array.isArray(transports) && transports.length === 1 && transports[0] === "polling";
}

function installWebViewTransportLock() {
  if (webViewTransportLockInstalled || typeof window === "undefined") return;
  webViewTransportLockInstalled = true;
  subscribeNativeBridgeReady(() => {
    if (!socket) return;
    if (isPollingOnlySocket(socket)) return;
    try {
      socket.io.opts.transports = ["polling"];
      socket.io.opts.upgrade = false;
      if (socket.connected || socket.disconnected) {
        socket.disconnect();
        socket.connect();
      }
    } catch {
      /* ignore */
    }
  });
}

function installSocketWakeListeners() {
  if (wakeListenersInstalled || typeof window === "undefined") return;
  wakeListenersInstalled = true;

  const wake = () => {
    if (!socket) return;
    try {
      if (socket.disconnected) socket.connect();
    } catch {
      /* ignore */
    }
  };

  window.addEventListener("focus", wake);
  window.addEventListener("online", wake);
  window.addEventListener("pageshow", wake);
  window.addEventListener(APP_RESUME_EVENT, wake);
  document.addEventListener("visibilitychange", wake);
}

/**
 * Singleton Socket.IO client with JWT auth.
 */
export function getOrderSocket(getToken) {
  const token = typeof getToken === "function" ? getToken() : getToken;
  if (!token) {
    console.warn('[orderSocket] No token available, cannot connect');
    return null;
  }

  const url = socketBaseUrl();
  const inWebView = isFlutterWebView();
  installWebViewTransportLock();

  // If base URL changes (env switch), recreate the client.
  if (socket && socketUrl && socketUrl !== url) {
    try {
      socket.removeAllListeners();
      socket.disconnect();
    } catch {
      /* ignore */
    }
    socket = null;
  }

  if (!socket) {
    socketUrl = url;
    console.log('[orderSocket] Creating new Socket.IO connection to:', url);

    // Important: capture the instance so logs don't reference a later-overwritten module variable.
    // Flutter / Android WebView often hangs on the websocket upgrade, so stay on HTTP
    // long-polling there. Token is sent in both auth and query because some WebViews
    // drop the Socket.IO handshake auth payload.
    const s = io(url, {
      autoConnect: false,
      auth: { token },
      query: { token },
      // Android/iOS WebViews often hang forever on the websocket upgrade.
      // Stay on HTTP long-polling in Flutter; desktop browsers can still upgrade.
      transports: inWebView ? ["polling"] : ["polling", "websocket"],
      upgrade: !inWebView,
      withCredentials: true,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: inWebView ? 1000 : 2000,
      reconnectionDelayMax: inWebView ? 8000 : 10000,
      timeout: 20000,
    });

    s.on("connect", () => {
      console.log("[orderSocket] Socket connected, ID:", s.id);
      // Re-join any order rooms that were registered before reconnect
      if (Array.isArray(s._orderRooms)) {
        s._orderRooms.forEach((roomId) => s.emit("join_order", roomId));
      }
      if (Array.isArray(s._ticketRooms)) {
        s._ticketRooms.forEach((roomId) => s.emit("join_ticket", roomId));
      }
    });

    s.on("disconnect", (reason) => {
      console.log("[orderSocket] Socket disconnected, reason:", reason);
    });

    s.on("connect_error", (error) => {
      console.error("[orderSocket] Socket connection error:", error);
    });

    socket = s;
    installSocketWakeListeners();
    s.connect();
    return socket;
  }

  // Refresh auth token — if token changed (different role), force reconnect
  if (socket.auth?.token !== token) {
    socket.auth = { token };
    socket.io.opts.query = { ...(socket.io.opts.query || {}), token };
    // If already connected with a different token, reconnect so server re-authenticates
    if (socket.connected) {
      socket.disconnect();
      socket.connect();
    } else if (socket.disconnected) {
      socket.connect();
    }
  } else if (socket.disconnected) {
    socket.connect();
  }
  
  return socket;
}

export function wakeOrderSocket() {
  if (!socket) return;
  try {
    if (socket.disconnected) socket.connect();
  } catch {
    /* ignore */
  }
}

export function disconnectOrderSocket() {
  if (socket) {
    try {
      socket.removeAllListeners();
    } catch {
      /* ignore */
    }
    socket.disconnect();
    socket = null;
    socketUrl = "";
  }
}

export function joinOrderRoom(orderId, getToken) {
  const s = getOrderSocket(getToken);
  if (!s || !orderId) return;
  if (!Array.isArray(s._orderRooms)) s._orderRooms = [];
  if (!s._orderRooms.includes(orderId)) s._orderRooms.push(orderId);
  s.emit("join_order", orderId);
}

export function leaveOrderRoom(orderId, getToken) {
  const s = getOrderSocket(getToken);
  if (!s || !orderId) return;
  if (Array.isArray(s._orderRooms)) {
    s._orderRooms = s._orderRooms.filter((id) => id !== orderId);
  }
  s.emit("leave_order", orderId);
}

export function joinTicketRoom(ticketId, getToken) {
  const s = getOrderSocket(getToken);
  if (!s || !ticketId) return;
  const id = String(ticketId).trim();
  if (!id) return;
  if (!Array.isArray(s._ticketRooms)) s._ticketRooms = [];
  if (!s._ticketRooms.includes(id)) s._ticketRooms.push(id);
  s.emit("join_ticket", id);
}

export function leaveTicketRoom(ticketId, getToken) {
  const s = getOrderSocket(getToken);
  if (!s || !ticketId) return;
  const id = String(ticketId).trim();
  if (!id) return;
  if (Array.isArray(s._ticketRooms)) {
    s._ticketRooms = s._ticketRooms.filter((rid) => rid !== id);
  }
  s.emit("leave_ticket", id);
}

export function onOrderStatusUpdate(getToken, handler) {
  const s = getOrderSocket(getToken);
  if (!s || typeof handler !== "function") return () => {};
  s.on("order:status:update", handler);
  return () => s.off("order:status:update", handler);
}

export function onRiderLocationUpdate(getToken, handler) {
  const s = getOrderSocket(getToken);
  if (!s || typeof handler !== "function") return () => {};
  s.on("rider:location:update", handler);
  return () => s.off("rider:location:update", handler);
}

export function onTicketMessage(getToken, handler) {
  const s = getOrderSocket(getToken);
  if (!s || typeof handler !== "function") return () => {};
  s.on("ticket:message", handler);
  return () => s.off("ticket:message", handler);
}

export function onTicketCreated(getToken, handler) {
  const s = getOrderSocket(getToken);
  if (!s || typeof handler !== "function") return () => {};
  s.on("ticket:created", handler);
  return () => s.off("ticket:created", handler);
}

/**
 * In-app "new notification" socket delta. Fires whenever the backend
 * persists a Notification row for the currently-authenticated user
 * (admin / seller / customer / delivery). The payload is intentionally
 * a small ping — consumers typically just refetch the canonical list /
 * unread count rather than try to merge by id.
 */
export function onNotificationNew(getToken, handler) {
  const s = getOrderSocket(getToken);
  if (!s || typeof handler !== "function") return () => {};
  s.on("notification:new", handler);
  return () => s.off("notification:new", handler);
}

export function onDeliveryBroadcast(getToken, handler) {
  const s = getOrderSocket(getToken);
  if (!s || typeof handler !== "function") return () => {};
  s.on("delivery:broadcast", handler);
  return () => s.off("delivery:broadcast", handler);
}

export function onDeliveryBroadcastWithdrawn(getToken, handler) {
  const s = getOrderSocket(getToken);
  if (!s || typeof handler !== "function") return () => {};
  s.on("delivery:broadcast:withdrawn", handler);
  return () => s.off("delivery:broadcast:withdrawn", handler);
}

export function onOrderCanceledCustomer(getToken, handler) {
  const s = getOrderSocket(getToken);
  if (!s || typeof handler !== "function") return () => {};
  s.on("order:canceled", handler);
  return () => s.off("order:canceled", handler);
}

export function onWithdrawalUpdated(getToken, handler) {
  const s = getOrderSocket(getToken);
  if (!s || typeof handler !== "function") return () => {};
  s.on("withdrawal:updated", handler);
  return () => s.off("withdrawal:updated", handler);
}

export function onSellerOrderNew(getToken, handler) {
  const s = getOrderSocket(getToken);
  if (!s || typeof handler !== "function") return () => {};
  s.on("order:new", handler);
  return () => s.off("order:new", handler);
}

export function onSellerOrderReminder(getToken, handler) {
  const s = getOrderSocket(getToken);
  if (!s || typeof handler !== "function") return () => {};
  s.on("order:reminder", handler);
  return () => s.off("order:reminder", handler);
}

export function onSellerOrderCancelled(getToken, handler) {
  const s = getOrderSocket(getToken);
  if (!s || typeof handler !== "function") return () => {};
  s.on("order:cancelled", handler);
  return () => s.off("order:cancelled", handler);
}

export function onSellerDeliveryArrived(getToken, handler) {
  const s = getOrderSocket(getToken);
  if (!s || typeof handler !== "function") return () => {};
  s.on("seller:delivery:arrived", handler);
  return () => s.off("seller:delivery:arrived", handler);
}

export function onSellerReturnRequested(getToken, handler) {
  const s = getOrderSocket(getToken);
  if (!s || typeof handler !== "function") return () => {};
  s.on("return:requested", handler);
  return () => s.off("return:requested", handler);
}

export function onCustomerOtp(getToken, handler) {
  const s = getOrderSocket(getToken);
  if (!s || typeof handler !== "function") return () => {};
  s.on("order:otp", handler);
  return () => s.off("order:otp", handler);
}

export function onCustomerPaymentReminder(getToken, handler) {
  const s = getOrderSocket(getToken);
  if (!s || typeof handler !== "function") return () => {};
  s.on("order:payment_reminder", handler);
  return () => s.off("order:payment_reminder", handler);
}

export function onCustomerOrderCancelled(getToken, handler) {
  const s = getOrderSocket(getToken);
  if (!s || typeof handler !== "function") return () => {};
  s.on("order:cancelled", handler);
  return () => s.off("order:cancelled", handler);
}

export function onReturnPickupOtp(getToken, handler) {
  const s = getOrderSocket(getToken);
  if (!s || typeof handler !== "function") return () => {};
  s.on("return:pickup:otp", handler);
  return () => s.off("return:pickup:otp", handler);
}

export function onReturnDropOtp(getToken, handler) {
  const s = getOrderSocket(getToken);
  if (!s || typeof handler !== "function") return () => {};
  s.on("return:drop:otp", handler);
  return () => s.off("return:drop:otp", handler);
}

export function onSellerPickupOtp(getToken, handler) {
  const s = getOrderSocket(getToken);
  if (!s || typeof handler !== "function") return () => {};
  s.on("seller:pickup:otp", handler);
  return () => s.off("seller:pickup:otp", handler);
}

export function onDeliveryOtpGenerated(getToken, handler) {
  const s = getOrderSocket(getToken);
  if (!s || typeof handler !== "function") {
    console.warn('[orderSocket] onDeliveryOtpGenerated: Socket not available or invalid handler');
    return () => {};
  }
  
  console.log('[orderSocket] Registering delivery:otp:generated listener');
  
  const wrappedHandler = (payload) => {
    console.log('[orderSocket] delivery:otp:generated event received:', payload);
    handler(payload);
  };
  
  s.on("delivery:otp:generated", wrappedHandler);
  return () => {
    console.log('[orderSocket] Unregistering delivery:otp:generated listener');
    s.off("delivery:otp:generated", wrappedHandler);
  };
}

export function onDeliveryOtpValidated(getToken, handler) {
  const s = getOrderSocket(getToken);
  if (!s || typeof handler !== "function") {
    console.warn('[orderSocket] onDeliveryOtpValidated: Socket not available or invalid handler');
    return () => {};
  }
  
  console.log('[orderSocket] Registering delivery:otp:validated listener');
  
  const wrappedHandler = (payload) => {
    console.log('[orderSocket] delivery:otp:validated event received:', payload);
    handler(payload);
  };
  
  s.on("delivery:otp:validated", wrappedHandler);
  return () => {
    console.log('[orderSocket] Unregistering delivery:otp:validated listener');
    s.off("delivery:otp:validated", wrappedHandler);
  };
}

export function onSosAlertTriggered(getToken, handler) {
  const s = getOrderSocket(getToken);
  if (!s || typeof handler !== "function") return () => {};
  s.on("sos-alert-triggered", handler);
  return () => s.off("sos-alert-triggered", handler);
}

export function onSosAlertResolved(getToken, handler) {
  const s = getOrderSocket(getToken);
  if (!s || typeof handler !== "function") return () => {};
  s.on("sos-alert-resolved", handler);
  return () => s.off("sos-alert-resolved", handler);
}
