import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { HiOutlineBell, HiOutlineCheckCircle, HiOutlineExclamationCircle, HiOutlineClock } from 'react-icons/hi2';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@core/context/AuthContext';
import { cn, notificationImageUrl } from '@/lib/utils';
import { describePushSupport, ensureFcmTokenRegistered, hasRegisteredFcmToken } from '@core/firebase/pushClient';

import { useLayoutText } from './LayoutTextContext';
// Push alerts need the browser permission AND a registered device token. When either is missing
// the user only ever sees notifications inside this panel, so say so and offer a one-click fix.
const getPushState = (role) => {
    if (typeof window === 'undefined' || typeof Notification === 'undefined') return 'hidden';
    const support = describePushSupport();
    if (!support.supported || support.reason === 'flutter-native') return 'hidden';
    if (Notification.permission === 'denied') return 'blocked';
    if (Notification.permission === 'granted' && hasRegisteredFcmToken(role)) return 'ok';
    return 'ask';
};

const PushPrompt = ({ role }) => {
    const lt = useLayoutText();
    const [state, setState] = useState(() => getPushState(role));
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    if (state === 'hidden' || state === 'ok') return null;

    const enable = async () => {
        setBusy(true);
        setError('');
        try {
            await ensureFcmTokenRegistered({ role, platform: 'web' });
            setState('ok');
        } catch (err) {
            setError(lt('layout.pushEnableFailed', 'Could not turn on notifications'));
            setState(getPushState(role) === 'blocked' ? 'blocked' : 'ask');
        } finally {
            setBusy(false);
        }
    };

    return (
        <div className="mx-3 mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 flex-shrink-0">
            {state === 'blocked' ? (
                <p className="text-[11px] font-semibold leading-snug text-amber-900">
                    {lt('layout.pushBlocked', 'Notifications are blocked for this site. Click the lock icon next to the address bar, set Notifications to Allow, then refresh the page.')}
                </p>
            ) : (
                <div className="flex items-center justify-between gap-3">
                    <p className="text-[11px] font-semibold leading-snug text-amber-900">
                        {lt('layout.pushOff', 'Pop-up alerts are off on this device. Turn on to get notified instantly.')}
                    </p>
                    <button
                        type="button"
                        onClick={enable}
                        disabled={busy}
                        className="shrink-0 rounded-lg bg-amber-600 px-3 py-1.5 text-[10px] font-black uppercase tracking-wider text-white hover:bg-amber-700 disabled:opacity-60"
                    >
                        {busy ? lt('layout.pleaseWait', 'Please wait...') : lt('layout.turnOn', 'Turn on')}
                    </button>
                </div>
            )}
            {error && <p className="mt-1.5 text-[10px] font-semibold text-rose-700 break-words">{error}</p>}
        </div>
    );
};

const NotificationPopup = ({ notifications, onMarkAsRead, onMarkAllAsRead, onClose, disableAnimation = false, portaled = false }) => {
    const lt = useLayoutText();
    const navigate = useNavigate();
    const { role } = useAuth();

    const handleNotificationClick = (notif) => {
        const notificationId = notif?._id || notif?.id;
        if (!notif.isRead && onMarkAsRead) {
            onMarkAsRead(notificationId);
        }
        
        // Navigate to the order if orderId is present
        const orderId = notif?.data?.orderId || notif?.orderId;
        if (orderId) {
            const isReturnNotification = 
                (notif?.type && notif.type.toUpperCase().includes('RETURN')) || 
                (notif?.title && notif.title.toLowerCase().includes('return'));

            if (role === 'seller') {
                navigate(isReturnNotification ? `/seller/returns?selected=${orderId}` : `/seller/orders?selected=${orderId}`);
            } else if (role === 'admin') {
                navigate(isReturnNotification ? `/admin/returns?selected=${orderId}` : `/admin/orders/view/${orderId}`);
            } else if (role === 'delivery') {
                navigate(`/delivery/order-details/${orderId}`);
            } else {
                navigate(`/user/orders/${orderId}`);
            }
            if (onClose) onClose();
            return;
        }

        // Other notifications (e.g. "New seller registration") carry a link to the page they are about.
        const link = String(notif?.data?.link || '').trim();
        if (link) {
            try {
                // Links are built from the configured frontend URL; only the in-app path matters.
                const url = new URL(link, window.location.origin);
                if (url.pathname && url.pathname !== '/') {
                    navigate(`${url.pathname}${url.search}`);
                    if (onClose) onClose();
                }
            } catch {
                // malformed link: just leave it marked as read
            }
        }
    };
    return (
        <motion.div
            initial={disableAnimation ? false : { opacity: 0, y: 10, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={disableAnimation ? { opacity: 1 } : { opacity: 0, y: 10, scale: 0.95 }}
            transition={disableAnimation ? { duration: 0 } : { type: "spring", damping: 20, stiffness: 300 }}
            className={cn(
                "bg-white rounded-b-2xl md:rounded-2xl shadow-[0_20px_50px_rgba(0,0,0,0.15)] md:border border-gray-100 overflow-hidden z-[200] flex flex-col",
                "h-[calc(100vh-3.5rem)] max-h-[calc(100vh-3.5rem)] md:h-auto md:max-h-[80vh]",
                portaled
                    ? "fixed top-14 left-0 right-0 md:left-auto md:right-4 md:w-[380px]"
                    : "fixed md:absolute top-14 md:top-full left-0 md:left-auto md:right-0 mt-0 md:mt-4 w-full md:w-[380px]",
            )}
            data-seller-notifications="panel"
            style={{
                zIndex: 200,
                ...(disableAnimation ? { opacity: 1, transform: "none" } : {}),
            }}
        >
            <div className="p-4 border-b border-gray-50 flex items-center justify-between bg-slate-50/50 flex-shrink-0">
                <div className="flex items-center gap-2">
                    <div className="h-8 w-8 rounded-lg bg-primary/10 flex items-center justify-center text-primary">
                        <HiOutlineBell className="h-4 w-4" />
                    </div>
                    <h3 className="text-sm font-black text-slate-900 tracking-tight">{lt('layout.notifications', 'Notifications')}</h3>
                </div>
                {notifications.length > 0 && (
                    <button
                        onClick={onMarkAllAsRead}
                        className="text-[10px] font-black text-primary hover:text-primary/80 uppercase tracking-widest transition-colors"
                    >
                        {lt('layout.markAllRead', 'Mark all as read')}
                    </button>
                )}
            </div>

            <PushPrompt role={role} />

            <div className="flex-1 md:max-h-[400px] overflow-y-auto custom-scrollbar">
                {notifications.length > 0 ? (
                    <div className="divide-y divide-gray-50">
                        {notifications.map((notif) => {
                            const notificationId = notif?._id || notif?.id;
                            const messageText = notif?.message || notif?.body || "";
                            const imageUrl = notificationImageUrl(notif);
                            return (
                                <div
                                    key={notificationId}
                                    className={cn(
                                        "p-4 hover:bg-slate-50 transition-all cursor-pointer group relative",
                                        !notif.isRead && "bg-primary/[0.02]"
                                    )}
                                    onClick={() => handleNotificationClick(notif)}
                                >
                                    {!notif.isRead && (
                                        <div className="absolute left-0 top-0 bottom-0 w-1 bg-primary rounded-r-full" />
                                    )}
                                    <div className="flex gap-4">
                                        {imageUrl ? (
                                            <img
                                                src={imageUrl}
                                                alt=""
                                                className="h-12 w-12 rounded-xl object-cover flex-shrink-0 ring-1 ring-slate-100"
                                                loading="lazy"
                                            />
                                        ) : (
                                        <div className={cn(
                                            "h-10 w-10 rounded-xl flex items-center justify-center flex-shrink-0 transition-transform group-hover:scale-110",
                                            notif.type === 'order' ? "bg-brand-50 text-brand-600" :
                                                notif.type === 'payment' ? "bg-amber-50 text-amber-600" :
                                                    "bg-brand-50 text-brand-600"
                                        )}>
                                            {notif.type === 'order' ? <HiOutlineCheckCircle size={20} /> :
                                                notif.type === 'payment' ? <HiOutlineClock size={20} /> :
                                                    <HiOutlineExclamationCircle size={20} />}
                                        </div>
                                        )}
                                        <div className="flex-1 min-w-0">
                                            <div className="flex items-center justify-between mb-1">
                                                <p className={cn(
                                                    "text-xs font-black tracking-tight",
                                                    notif.isRead ? "text-slate-600" : "text-slate-900"
                                                )}>
                                                    {notif.title}
                                                </p>
                                                <span className="text-[9px] font-bold text-slate-400">
                                                    {new Date(notif.createdAt).toLocaleDateString()}
                                                </span>
                                            </div>
                                            <p className="text-[11px] text-slate-500 font-medium leading-relaxed line-clamp-2">
                                                {messageText}
                                            </p>
                                        </div>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                ) : (
                    <div className="py-12 px-6 text-center">
                        <div className="h-16 w-16 bg-slate-50 rounded-full flex items-center justify-center mx-auto mb-4 border border-slate-100">
                            <HiOutlineBell className="h-8 w-8 text-slate-300" />
                        </div>
                        <p className="text-sm font-black text-slate-900 mb-1">{lt('layout.noNotifications', 'No New Notifications')}</p>
                        <p className="text-xs text-slate-400 font-medium">{lt('layout.noNotificationsBody', "We'll alert you when something happens.")}</p>
                    </div>
                )}
            </div>

            <div className="p-3 bg-slate-50/50 border-t border-gray-50 text-center flex-shrink-0">
                <button
                    onClick={onClose}
                    className="text-[10px] font-black text-slate-400 hover:text-slate-900 uppercase tracking-widest transition-colors"
                >
                    {lt('layout.closePanel', 'Close Panel')}
                </button>
            </div>
        </motion.div>
    );
};

export default NotificationPopup;
