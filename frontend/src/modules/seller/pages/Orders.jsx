import React, { useState, useMemo, useEffect, useRef } from 'react';
import Card from '@shared/components/ui/Card';
import Button from '@shared/components/ui/Button';
import Badge from '@shared/components/ui/Badge';
import Input from '@shared/components/ui/Input';
import {
    HiOutlineMagnifyingGlass,
    HiOutlineEye,
    HiOutlinePrinter,
    HiOutlineCheck,
    HiOutlineXMark,
    HiOutlineTruck,
    HiOutlineBanknotes,
    HiOutlineClock,
    HiOutlineArchiveBoxXMark,
    HiOutlineChartBar,
    HiOutlineChevronDown,
    HiOutlineChevronRight,
    HiOutlineInboxStack,
    HiOutlineMapPin,
    HiOutlinePhone,
    HiOutlineCalendarDays,
    HiOutlineShieldCheck,
    HiOutlineArrowUturnLeft
} from 'react-icons/hi2';
import { motion, AnimatePresence } from 'framer-motion';
import { cn } from '@/lib/utils';
import { useSearchParams } from 'react-router-dom';

// Maps UI tabs to the backend `status` query param of /orders/seller-orders
const TAB_STATUS_PARAM = {
    All: null,
    Pending: 'pending',
    Confirmed: 'confirmed',
    Packed: 'packed',
    'Out for Delivery': 'out_for_delivery',
    Delivered: 'delivered',
    Returned: 'returned',
    Cancelled: 'cancelled',
};

// Orders Page

import { MagicCard } from '@/components/ui/magic-card';
import { BlurFade } from '@/components/ui/blur-fade';
import ShimmerButton from '@/components/ui/shimmer-button';
import { sellerApi } from '../services/sellerApi';
import { useToast } from '@shared/components/ui/Toast';
import { getLegacyStatusFromOrder } from '@/shared/utils/orderStatus';
import { Loader2 } from 'lucide-react';
import Pagination from '@shared/components/ui/Pagination';
import { DatePicker } from "@/components/ui/date-picker";
import { getOrderStatusVariant } from '../components/orders';
import { useAuth } from '@core/context/AuthContext';
import {
    onSellerOrderNew,
    onSellerOrderCancelled,
    onOrderStatusUpdate,
    onNotificationNew
} from '@/core/services/orderSocket';
import { useTranslation } from "react-i18next";
import { translateStatus, sellerLocale } from "../i18n/format";


const Orders = () => {
    const { t } = useTranslation();
    const { getToken } = useAuth();
    const [orders, setOrders] = useState([]);
    const [summary, setSummary] = useState({
        totalOrders: 0,
        totalAmount: 0,
        pending: 0,
        confirmed: 0,
        packed: 0,
        outForDelivery: 0,
        delivered: 0,
        cancelled: 0,
        returned: 0,
        activeOrders: 0,
    });
    const [loading, setLoading] = useState(true);
    const [activeTab, setActiveTabState] = useState('All');
    const [searchTerm, setSearchTerm] = useState('');
    const [startDate, setStartDate] = useState('');
    const [endDate, setEndDate] = useState('');
    const [isDetailsModalOpen, setIsDetailsModalOpen] = useState(false);
    const [isQuickViewModalOpen, setIsQuickViewModalOpen] = useState(false);
    const [selectedOrder, setSelectedOrder] = useState(null);
    const { showToast } = useToast();
    const [searchParams, setSearchParams] = useSearchParams();
    const selectedOrderId = searchParams.get('selected');
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(10);
    const [total, setTotal] = useState(0);
    const hasMountedRef = useRef(false);
    const latestRequestRef = useRef(0);

    // Changing the status tab always starts from the first page
    const setActiveTab = (tab) => {
        setActiveTabState(tab);
        setPage(1);
    };

    // Initial load: show full-page loader once
    useEffect(() => {
        fetchOrders(page, true).finally(() => {
            hasMountedRef.current = true;
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Subsequent changes (page, page size, tab, date filters): update data without full page "refresh"
    useEffect(() => {
        if (!hasMountedRef.current) return;
        fetchOrders(page, false);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [page, pageSize, activeTab, startDate, endDate]);

    // Real-time socket updates for live orders and KPI counts
    useEffect(() => {
        const handleLiveRefresh = () => {
            fetchOrders(page, false);
        };

        const cleanupNew = onSellerOrderNew(getToken, handleLiveRefresh);
        const cleanupCancelled = onSellerOrderCancelled(getToken, handleLiveRefresh);
        const cleanupStatus = onOrderStatusUpdate(getToken, handleLiveRefresh);
        const cleanupNotification = onNotificationNew(getToken, (payload) => {
            if (payload?.eventType?.includes('ORDER')) {
                handleLiveRefresh();
            }
        });

        const onWindowFocus = () => {
            fetchOrders(page, false);
        };
        window.addEventListener('focus', onWindowFocus);

        return () => {
            cleanupNew();
            cleanupCancelled();
            cleanupStatus();
            cleanupNotification();
            window.removeEventListener('focus', onWindowFocus);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [page, pageSize, activeTab, startDate, endDate, getToken]);

    // Live ticker to transition any pending order that exceeds 5 minutes to Cancelled
    useEffect(() => {
        const hasPending = orders.some(o => o.status === 'pending');
        if (!hasPending) return undefined;

        const interval = setInterval(() => {
            let expiredAny = false;
            setOrders(prev =>
                prev.map(o => {
                    if (o.status === 'pending') {
                        const legacy = getLegacyStatusFromOrder(o);
                        if (legacy === 'cancelled') {
                            expiredAny = true;
                            return { ...o, status: 'cancelled', workflowStatus: 'CANCELLED' };
                        }
                    }
                    return o;
                })
            );
            if (expiredAny) {
                fetchOrders(page, false);
            }
        }, 3000);

        return () => clearInterval(interval);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [orders, page, pageSize, activeTab, startDate, endDate]);

    const fetchOrders = async (requestedPage = 1, showPageLoader = false) => {
        const requestId = ++latestRequestRef.current;
        try {
            if (showPageLoader) {
                setLoading(true);
            }
            // Pagination and status filtering are done on the server so that
            // the rows shown always match the selected page size and page.
            const params = { page: requestedPage, limit: pageSize };
            const statusParam = TAB_STATUS_PARAM[activeTab];
            if (statusParam) params.status = statusParam;
            if (startDate) params.startDate = startDate;
            if (endDate) params.endDate = endDate;

            const response = await sellerApi.getOrders(params);
            // Ignore responses from requests superseded by a newer one
            if (requestId !== latestRequestRef.current) return;

            // Backend returns handleResponse(..., { items, page, limit, total, totalPages })
            const payload = response.data.result || {};
            const rawOrders = Array.isArray(payload.items)
                ? payload.items
                : (response.data.results || []);

            const formattedOrders = (rawOrders || []).map(order => ({
                id: order.orderId,
                _id: order._id,
                customer: {
                    name: order.customer?.name || t('sOrders.unknown'),
                    phone: order.customer?.phone || '',
                    avatar: (order.customer?.name || 'U').charAt(0)
                },
                items: (order.items || []).map(item => ({
                    name: item.name,
                    price: item.price,
                    qty: item.quantity,
                    image: item.image
                })),
                total: order.pricing?.total || 0,
                status: getLegacyStatusFromOrder(order),
                workflowStatus: order.workflowStatus,
                workflowVersion: order.workflowVersion,
                date: order.createdAt
                    ? new Date(order.createdAt).toLocaleDateString(sellerLocale(), { day: 'numeric', month: 'short', year: 'numeric' })
                    : '',
                time: order.createdAt
                    ? new Date(order.createdAt).toLocaleTimeString(sellerLocale(), { hour: '2-digit', minute: '2-digit' })
                    : '',
                address: order.address
                    ? `${order.address.address || ''}, ${order.address.city || ''}`.trim()
                    : '',
                location: order.address?.location || null,
                payment: order.payment?.method === 'cash' || order.payment?.method === 'cod'
                    ? t('paymentMethod.cod')
                    : t('sDash.onlinePaid'),
                activeSellerOtp: order.activeSellerOtp,
                returnStatus: order.returnStatus || null,
                returnDetails: order.returnDetails || null,
                returnItems: order.returnItems || [],
                pricing: order.pricing || {},
                paymentBreakdown: order.paymentBreakdown || {},
            }));

            setOrders(formattedOrders);

            // Compute dynamic summary with smart fallback so KPI cards always reflect live data
            const rawSum = payload.summary || {};
            const fallbackPending = formattedOrders.filter(o => o.status === 'pending').length;
            const fallbackConfirmed = formattedOrders.filter(o => o.status === 'confirmed' || o.status === 'packed').length;
            const fallbackDelivered = formattedOrders.filter(o => o.status === 'delivered').length;
            const fallbackCancelled = formattedOrders.filter(o => o.status === 'cancelled').length;
            const fallbackReturned = formattedOrders.filter(o => (o.returnStatus && o.returnStatus !== 'none') || o.status === 'returned').length;
            const fallbackTotal = typeof payload.total === 'number' ? payload.total : formattedOrders.length;
            const hasServerSummary = rawSum && typeof rawSum.totalOrders === 'number' && (rawSum.totalOrders > 0 || fallbackTotal === 0);

            setSummary({
                totalOrders: hasServerSummary ? Math.max(Number(rawSum.totalOrders), fallbackTotal) : fallbackTotal,
                totalAmount: Number(rawSum.totalAmount || 0),
                pending: hasServerSummary ? Number(rawSum.pending || 0) : fallbackPending,
                confirmed: hasServerSummary ? Math.max(Number(rawSum.confirmed || 0), fallbackConfirmed) : fallbackConfirmed,
                packed: Number(rawSum.packed || 0),
                outForDelivery: Number(rawSum.outForDelivery || 0),
                delivered: hasServerSummary ? Math.max(Number(rawSum.delivered || 0), fallbackDelivered) : fallbackDelivered,
                cancelled: hasServerSummary ? Math.max(Number(rawSum.cancelled || 0), fallbackCancelled) : fallbackCancelled,
                returned: hasServerSummary ? Math.max(Number(rawSum.returned || 0), fallbackReturned) : fallbackReturned,
                activeOrders: (hasServerSummary ? Number(rawSum.pending || 0) : fallbackPending) + (hasServerSummary ? Math.max(Number(rawSum.confirmed || 0), fallbackConfirmed) : fallbackConfirmed),
            });
            const newTotal = typeof payload.total === 'number' ? payload.total : formattedOrders.length;
            setTotal(newTotal);

            // If the current page no longer exists (e.g. orders changed), jump to the last valid page
            const lastPage = Math.max(1, Math.ceil(newTotal / pageSize));
            if (requestedPage > lastPage) {
                setPage(lastPage);
            }
        } catch (error) {
            if (requestId !== latestRequestRef.current) return;
            console.error("Failed to fetch orders:", error);
            showToast(t("sOrders.fetchFailed"), "error");
        } finally {
            if (showPageLoader) {
                setLoading(false);
            }
        }
    };

    // Watch for the 'selected' query param and auto-open the modal
    useEffect(() => {
        if (!loading && selectedOrderId && orders.length > 0 && !isDetailsModalOpen) {
            const order = orders.find(o => o.id === selectedOrderId || o._id === selectedOrderId);
            if (order) {
                setSelectedOrder(order);
                setIsDetailsModalOpen(true);
                
                // Optional: clear the param from URL without refreshing the page
                const newParams = new URLSearchParams(searchParams);
                newParams.delete('selected');
                setSearchParams(newParams, { replace: true });
            }
        }
    }, [loading, selectedOrderId, orders, isDetailsModalOpen, searchParams, setSearchParams]);

    const tabs = ['All', 'Pending', 'Confirmed', 'Packed', 'Out for Delivery', 'Delivered', 'Returned', 'Cancelled'];
    const todayStr = new Date().toISOString().split('T')[0];

    const safeOrders = useMemo(
        () => (Array.isArray(orders) ? orders : []),
        [orders]
    );

    // Status tab filtering is done by the server; only the search box filters the current page.
    const filteredOrders = useMemo(() => {
        const term = searchTerm.toLowerCase();
        if (!term) return safeOrders;
        return safeOrders.filter(order =>
            order.id.toLowerCase().includes(term) ||
            order.customer.name.toLowerCase().includes(term)
        );
    }, [safeOrders, searchTerm]);

    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const rangeStart = total === 0 ? 0 : (page - 1) * pageSize + 1;
    const rangeEnd = Math.min((page - 1) * pageSize + safeOrders.length, total);

    const stats = useMemo(() => [
        {
            label: t('sDash.totalOrders'),
            value: summary.totalOrders,
            icon: HiOutlineArchiveBoxXMark,
            color: 'text-emerald-700',
            bg: 'bg-emerald-50',
            tab: 'All'
        },
        {
            label: t('status.pending'),
            value: summary.pending,
            icon: HiOutlineClock,
            color: 'text-amber-700',
            bg: 'bg-amber-50',
            tab: 'Pending'
        },
        {
            label: t('status.confirmed'),
            value: summary.confirmed,
            icon: HiOutlineCheck,
            color: 'text-emerald-700',
            bg: 'bg-emerald-50',
            tab: 'Confirmed'
        },
        {
            label: t('status.delivered'),
            value: summary.delivered,
            icon: HiOutlineCheck,
            color: 'text-emerald-700',
            bg: 'bg-emerald-50',
            tab: 'Delivered'
        },
        {
            label: t('status.returned'),
            value: summary.returned,
            icon: HiOutlineArrowUturnLeft,
            color: 'text-rose-700',
            bg: 'bg-rose-50',
            tab: 'Returned'
        }
    ], [summary]);

    const getStatusColor = getOrderStatusVariant;

    const handleViewDetails = (order) => {
        setSelectedOrder(order);
        setIsDetailsModalOpen(true);
    };

    const handleStatusUpdate = async (orderId, newStatus) => {
        try {
            await sellerApi.updateOrderStatus(orderId, { status: newStatus.toLowerCase() });
            showToast(t("sDash.statusUpdated", { status: translateStatus(t, newStatus) }), "success");
            fetchOrders(page, false); // Refresh orders & KPIs dynamically
            if (selectedOrder && selectedOrder.id === orderId) {
                setSelectedOrder({ ...selectedOrder, status: newStatus });
            }
        } catch (error) {
            console.error("Failed to update status:", error);
            showToast(t("sDash.statusUpdateFailed"), "error");
        }
    };

    const exportOrders = () => {
        const data = filteredOrders;
        if (!data.length) {
            showToast(t("sOrders.noneToExport"), "warning");
            return;
        }
        const escapeCsv = (v) => {
            const s = String(v ?? "").replace(/"/g, '""');
            return /[",\n\r]/.test(s) ? `"${s}"` : s;
        };
        const headers = [t("sDash.orderId"), t("sDash.customer"), t("sOrders.phone"), t("common.date"), t("sOrders.time"), t("sOrders.totalRs"), t("common.status"), t("sOrders.address"), t("sOrders.payment")];
        const rows = data.map((o) => [
            o.id,
            o.customer?.name ?? "",
            o.customer?.phone ?? "",
            o.date,
            o.time,
            o.total,
            o.status,
            o.address ?? "",
            o.payment ?? "",
        ]);
        const csvContent = [
            headers.map(escapeCsv).join(","),
            ...rows.map((row) => row.map(escapeCsv).join(",")),
        ].join("\n");
        const blob = new Blob(["\uFEFF" + csvContent], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `orders-export-${new Date().toISOString().slice(0, 10)}.csv`;
        a.click();
        URL.revokeObjectURL(url);
        showToast(t("sOrders.exported", { count: data.length }), "success");
    };

    return (
        <div className="space-y-4 sm:space-y-6 pb-20 sm:pb-16">
            <BlurFade delay={0.1}>
                {/* Page Header */}
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 sm:gap-4">
                    <div className="min-w-0">
                        <h1 className="text-2xl sm:text-3xl font-bold text-slate-800 flex flex-wrap items-center gap-2">
                            {t("sOrders.title")}
                            <Badge variant="primary" className="text-[10px] px-1.5 py-0 font-bold tracking-wider uppercase bg-brand-100 text-brand-700">{t("sOrders.realtime")}</Badge>
                        </h1>
                        <p className="text-slate-600 text-sm sm:text-base mt-0.5 font-medium">{t("sOrders.subtitle")}</p>
                    </div>
                    <div className="flex gap-2 flex-shrink-0">
                        <Button
                            onClick={exportOrders}
                            variant="outline"
                            className="flex items-center space-x-1.5 sm:space-x-2 px-3 py-2 sm:px-5 sm:py-2.5 rounded-lg text-xs sm:text-sm font-bold text-slate-600 bg-white hover:bg-slate-50 border-slate-200"
                        >
                            <HiOutlinePrinter className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                            <span className="hidden sm:inline">{t("sOrders.exportAll")}</span>
                        </Button>
                        <ShimmerButton
                            onClick={() => setIsQuickViewModalOpen(true)}
                            className="px-4 py-2 sm:px-6 sm:py-2.5 rounded-lg text-xs sm:text-sm font-bold text-white shadow-xl flex items-center space-x-1.5 sm:space-x-2"
                        >
                            <HiOutlineEye className="h-3.5 w-3.5 sm:h-4 sm:w-4 sm:mr-0" />
                            <span className="hidden sm:inline">{t("sOrders.quickView")}</span>
                        </ShimmerButton>
                    </div>
                </div>
            </BlurFade>

            {/* Quick Stats */}
            {loading ? (
                <div className="min-h-[400px] flex flex-col items-center justify-center bg-white rounded-3xl border border-slate-100 shadow-sm">
                    <Loader2 className="h-10 w-10 text-primary animate-spin" />
                    <p className="text-slate-600 font-bold mt-4 uppercase tracking-widest text-xs">{t("sOrders.fetching")}</p>
                </div>
            ) : (
                <>
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4 max-w-[1080px]">
                        {stats.map((stat, i) => (
                            <BlurFade key={i} delay={0.1 + (i * 0.05)}>
                                <div
                                    onClick={() => setActiveTab(stat.tab)}
                                    className="cursor-pointer"
                                    title={t("sOrders.clickToView", { label: stat.label })}
                                >
                                    <MagicCard
                                        className={cn(
                                            "border-none shadow-sm ring-1 ring-slate-100 p-0 overflow-hidden group bg-white transition-all duration-200 hover:shadow-md hover:ring-2 hover:ring-slate-200",
                                            activeTab === stat.tab && "ring-2 ring-emerald-500 bg-emerald-50/20"
                                        )}
                                        gradientColor={stat.bg.includes('emerald') ? "#ecfdf5" : stat.bg.includes('amber') ? "#fffbeb" : stat.bg.includes('rose') ? "#fff1f2" : "#f8fafc"}
                                    >
                                        <div className="flex items-center gap-2.5 p-2.5 relative z-10">
                                            <div className={cn("h-9 w-9 rounded-full flex items-center justify-center shrink-0 shadow-sm transition-transform group-hover:scale-105 duration-300", stat.bg, stat.color)}>
                                                <stat.icon className="h-4 w-4" />
                                            </div>
                                            <div className="min-w-0">
                                                <p className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider truncate">{stat.label}</p>
                                                <h4 className="text-lg font-bold text-slate-800 leading-tight mt-0.5">{stat.value}</h4>
                                            </div>
                                        </div>
                                    </MagicCard>
                                </div>
                            </BlurFade>
                        ))}
                    </div>

                    {/* Main Content Area */}
                    <BlurFade delay={0.3}>
                        <Card className="border-none shadow-xl ring-1 ring-slate-100 rounded-lg bg-white overflow-visible">
                            {/* Tabs */}
                            <div className="border-b border-slate-100 bg-slate-50/30 overflow-x-auto scrollbar-hide">
                                <div className="flex px-3 sm:px-6 items-center min-w-max">
                                    {tabs.map((tab) => (
                                        <button
                                            key={tab}
                                            onClick={() => setActiveTab(tab)}
                                            className={cn(
                                                "relative py-3 px-2.5 text-xs sm:text-sm font-semibold whitespace-nowrap transition-all duration-300",
                                                activeTab === tab
                                                    ? "text-[#1A4516] scale-105 font-bold"
                                                    : "text-slate-600 hover:text-slate-700"
                                            )}
                                        >
                                            {tab === 'All' ? t('common.all') : translateStatus(t, tab)}
                                            {activeTab === tab && (
                                                <motion.div
                                                    layoutId="tab-underline"
                                                    className="absolute bottom-0 left-0 right-0 h-0.5 bg-[#1A4516] rounded-full mx-2"
                                                />
                                            )}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {/* Toolbox */}
                            <div className="p-3 sm:p-4 border-b border-slate-100 flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between">
                                <div className="relative flex-1 group w-full">
                                    <HiOutlineMagnifyingGlass className="absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 group-focus-within:text-[#1A4516] transition-all" />
                                    <input
                                        type="text"
                                        value={searchTerm}
                                        onChange={(e) => setSearchTerm(e.target.value.trimStart())}
                                        placeholder={t("sOrders.searchPh")}
                                        className="w-full pl-10 pr-4 py-2.5 bg-slate-100/50 border-none rounded-lg text-sm font-semibold text-slate-700 placeholder:text-slate-500 focus:ring-2 focus:ring-[#1A4516]/5 transition-all outline-none"
                                    />
                                </div>
                                <div className="flex gap-3 shrink-0 w-full lg:w-auto items-center justify-end flex-wrap">
                                    <div className="flex items-center gap-2 w-full sm:w-auto justify-end sm:justify-start">
                                        <div className="w-full sm:w-32">
                                            <DatePicker
                                                value={startDate}
                                                max={todayStr}
                                                align="left"
                                                onChange={(value) => {
                                                    if (!value) {
                                                        setStartDate("");
                                                        setPage(1);
                                                        return;
                                                    }
                                                    const today = new Date().toISOString().split("T")[0];
                                                    if (value > today) {
                                                        showToast(t("sOrders.startFuture"), "error");
                                                        return;
                                                    }
                                                    if (endDate && value > endDate) {
                                                        showToast(t("sOrders.startAfterEnd"), "error");
                                                        return;
                                                    }
                                                    setPage(1);
                                                    setStartDate(value);
                                                }}
                                                placeholder={t("sOrders.fromDate")}
                                            />
                                        </div>
                                        <span className="text-xs font-semibold text-slate-600 hidden sm:inline">
                                            to
                                        </span>
                                        <div className="w-full sm:w-32 mt-2 sm:mt-0">
                                            <DatePicker
                                                value={endDate}
                                                max={todayStr}
                                                min={startDate || undefined}
                                                align="right"
                                                popupClassName="mt-4"
                                                disabled={!startDate}
                                                onChange={(value) => {
                                                    if (!value) {
                                                        setEndDate("");
                                                        setPage(1);
                                                        return;
                                                    }
                                                    const today = new Date().toISOString().split("T")[0];
                                                    if (value > today) {
                                                        showToast(t("sOrders.endFuture"), "error");
                                                        return;
                                                    }
                                                    if (startDate && value < startDate) {
                                                        showToast(t("sOrders.endBeforeStart"), "error");
                                                        return;
                                                    }
                                                    setPage(1);
                                                    setEndDate(value);
                                                }}
                                                placeholder={t("sOrders.toDate")}
                                            />
                                        </div>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => { setStartDate(''); setEndDate(''); setPage(1); }}
                                        className="text-xs font-semibold text-slate-600 hover:text-slate-700"
                                    >
                                        {t("sOrders.clearDates")}
                                    </button>
                                </div>
                            </div>

                            {/* Mobile: Card list */}
                            <div className="md:hidden p-3 sm:p-4 space-y-3">
                                {filteredOrders.length === 0 ? (
                                    <div className="flex flex-col items-center justify-center py-12 px-4">
                                        <div className="h-14 w-14 bg-slate-50 rounded-2xl flex items-center justify-center text-slate-300 mb-3">
                                            <HiOutlineInboxStack className="h-7 w-7" />
                                        </div>
                                        <h3 className="text-sm font-bold text-slate-900">{t("sOrders.noneFound")}</h3>
                                        <p className="text-xs text-slate-600 font-medium text-center mt-1">{t("sOrders.adjustFilters")}</p>
                                        <Button variant="outline" className="mt-4 rounded-xl text-xs" onClick={() => { setActiveTab('All'); setSearchTerm(''); }}>CLEAR FILTERS</Button>
                                    </div>
                                ) : (
                                <AnimatePresence mode="popLayout">
                                    {filteredOrders.map((order) => (
                                        <motion.div
                                            key={order.id}
                                            initial={{ opacity: 0, y: 10 }}
                                            animate={{ opacity: 1, y: 0 }}
                                            exit={{ opacity: 0, scale: 0.95 }}
                                            className="bg-white border border-slate-100 rounded-xl p-4 shadow-sm active:bg-slate-50/50"
                                        >
                                            <div className="flex items-start justify-between gap-3">
                                                <div className="min-w-0 flex-1" onClick={() => handleViewDetails(order)}>
                                                    <p className="text-xs font-black text-slate-900 truncate">#{order.id}</p>
                                                    <p className="text-xs font-semibold text-slate-600 mt-0.5 flex items-center gap-1">
                                                        <HiOutlineCalendarDays className="h-3 w-3 shrink-0" />
                                                        {order.date} • {order.time}
                                                    </p>
                                                    {order.activeSellerOtp && (
                                                        <div className="mt-2 bg-amber-50 border border-amber-200 text-amber-800 px-2 py-1.5 rounded-lg flex items-center justify-between shadow-sm max-w-fit">
                                                            <div className="flex items-center gap-1.5">
                                                                <HiOutlineShieldCheck className="h-4 w-4 text-amber-600" />
                                                                <span className="text-[10px] font-bold uppercase tracking-wider">{t("sOrders.pickupOtp")}</span>
                                                            </div>
                                                            <span className="text-sm font-black tracking-widest ml-3 bg-white px-2 py-0.5 rounded shadow-sm">
                                                                {order.activeSellerOtp}
                                                            </span>
                                                        </div>
                                                    )}
                                                    <div className="flex items-center gap-2 mt-2">
                                                        <div className="h-7 w-7 rounded-full bg-slate-900 flex items-center justify-center text-[10px] font-black text-white shrink-0">
                                                            {order.customer.avatar}
                                                        </div>
                                                        <p className="text-xs font-bold text-slate-800 truncate">{order.customer.name}</p>
                                                    </div>
                                                    <p className="text-sm font-black text-slate-900 mt-2">₹{order.total.toLocaleString()}</p>
                                                </div>
                                                <div className="flex flex-col items-end gap-2 shrink-0">
                                                    <Badge variant={getStatusColor(order.status)} className="text-[10px] font-black uppercase px-2 py-0">
                                                        {translateStatus(t, order.status)}
                                                    </Badge>
                                                    <div
                                                        className={cn(
                                                            "w-full min-w-[100px] text-[10px] px-2 py-1.5 rounded-lg font-black uppercase border text-center",
                                                            (order.returnStatus && order.returnStatus !== 'none') ? (
                                                                order.returnStatus === 'returned' || order.returnStatus === 'refund_completed' ? "bg-rose-100 text-rose-700 border-rose-200" : "bg-amber-100 text-amber-700 border-amber-200"
                                                            ) : (
                                                                order.status === 'pending' ? "bg-amber-100 text-amber-700" :
                                                                    order.status === 'delivered' ? "bg-brand-100 text-brand-700" :
                                                                        order.status === 'cancelled' ? "bg-rose-100 text-rose-700" : "bg-slate-100 text-slate-700"
                                                            )
                                                        )}
                                                    >
                                                        {(order.returnStatus && order.returnStatus !== 'none')
                                                            ? (order.returnStatus === 'returned' || order.returnStatus === 'refund_completed' ? translateStatus(t, 'returned') : translateStatus(t, order.returnStatus))
                                                            : translateStatus(t, order.status)}
                                                    </div>
                                                    <button
                                                        onClick={() => handleViewDetails(order)}
                                                        className="p-2 hover:bg-slate-100 rounded-lg text-slate-600"
                                                    >
                                                        <HiOutlineEye className="h-4 w-4" />
                                                    </button>
                                                </div>
                                            </div>
                                        </motion.div>
                                    ))}
                                </AnimatePresence>
                                )}
                            </div>

                            {/* Desktop: Table */}
                            <div className="hidden md:block overflow-x-auto">
                                <table className="w-full text-left border-collapse min-w-[640px]">
                                    <thead>
                                        <tr className="bg-slate-50/50 border-b border-slate-100">
                                            <th className="px-4 lg:px-6 py-3 lg:py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">{t("sDash.orderDetails")}</th>
                                            <th className="px-4 lg:px-6 py-3 lg:py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">{t("sDash.customer")}</th>
                                            <th className="px-4 lg:px-6 py-3 lg:py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">{t("common.total")}</th>
                                            <th className="px-4 lg:px-6 py-3 lg:py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">{t("common.status")}</th>
                                            <th className="px-4 lg:px-6 py-3 lg:py-4 text-xs font-bold text-slate-500 uppercase tracking-wider text-right">{t("common.actions")}</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-50">
                                        <AnimatePresence mode="popLayout">
                                            {filteredOrders.map((order) => (
                                                <motion.tr
                                                    layout
                                                    initial={{ opacity: 0, y: 10 }}
                                                    animate={{ opacity: 1, y: 0 }}
                                                    exit={{ opacity: 0, scale: 0.95 }}
                                                    key={order.id}
                                                    className="hover:bg-slate-50/50 transition-colors group"
                                                >
                                                    <td className="px-4 lg:px-6 py-3 lg:py-4">
                                                        <div>
                                                            <span className="text-xs font-semibold text-slate-800 group-hover:text-[#1A4516] transition-colors cursor-pointer" onClick={() => handleViewDetails(order)}>
                                                                #{order.id}
                                                            </span>
                                                            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 mt-1">
                                                                <HiOutlineCalendarDays className="h-3 w-3" />
                                                                {order.date} • {order.time}
                                                            </div>
                                                            {order.activeSellerOtp && (
                                                                <div className="mt-2 bg-amber-50 border border-amber-200 text-amber-800 px-2.5 py-1.5 rounded-xl flex items-center justify-between shadow-sm inline-flex">
                                                                    <div className="flex items-center gap-1.5 mr-3">
                                                                        <HiOutlineShieldCheck className="h-4 w-4 text-amber-600" />
                                                                        <span className="text-[10px] font-bold uppercase tracking-wider">{t("sOrders.pickupOtp")}</span>
                                                                    </div>
                                                                    <span className="text-sm font-black tracking-widest bg-white px-2 py-0.5 rounded-md shadow-sm">
                                                                        {order.activeSellerOtp}
                                                                    </span>
                                                                </div>
                                                            )}
                                                        </div>
                                                    </td>
                                                    <td className="px-4 lg:px-6 py-3 lg:py-4">
                                                        <div className="flex items-center gap-3">
                                                            <div className="h-8 w-8 rounded-full bg-slate-800 flex items-center justify-center text-[10px] font-bold text-white shadow-sm ring-2 ring-white">
                                                                {order.customer.avatar}
                                                            </div>
                                                            <div>
                                                                <p className="text-xs font-semibold text-slate-800">{order.customer.name}</p>
                                                                <p className="text-xs font-medium text-slate-500">{order.customer.phone}</p>
                                                            </div>
                                                        </div>
                                                    </td>
                                                    <td className="px-4 lg:px-6 py-3 lg:py-4">
                                                        <div className="flex flex-col">
                                                            <span className="text-xs font-semibold text-slate-800">₹{order.total.toLocaleString()}</span>
                                                            <span className="text-xs font-medium text-slate-500">{order.items.length} items</span>
                                                        </div>
                                                    </td>
                                                    <td className="px-4 lg:px-6 py-3 lg:py-4">
                                                        <div className="relative inline-block w-36">
                                                            <div
                                                                className={cn(
                                                                    "w-full text-[10px] px-2.5 py-1.5 rounded-full font-semibold uppercase tracking-wider text-center transition-all shadow-sm",
                                                                    (order.returnStatus && order.returnStatus !== 'none') ? (
                                                                        order.returnStatus === 'returned' || order.returnStatus === 'refund_completed' ? "bg-rose-100 text-rose-800 border border-rose-200" : "bg-amber-100 text-amber-800 border border-amber-200"
                                                                    ) : (
                                                                        order.status === 'pending' ? "bg-amber-100 text-amber-700" :
                                                                            order.status === 'confirmed' ? "bg-emerald-100 text-emerald-800" :
                                                                                order.status === 'packed' ? "bg-emerald-100 text-emerald-800" :
                                                                                    order.status === 'out_for_delivery' ? "bg-purple-100 text-purple-700" :
                                                                                        order.status === 'delivered' ? "bg-emerald-100 text-emerald-800" :
                                                                                            order.status === 'cancelled' ? "bg-rose-100 text-rose-700" :
                                                                                                "bg-slate-100 text-slate-700"
                                                                    )
                                                                )}
                                                            >
                                                                {(order.returnStatus && order.returnStatus !== 'none')
                                                                    ? (order.returnStatus === 'returned' || order.returnStatus === 'refund_completed' ? translateStatus(t, 'returned') : translateStatus(t, order.returnStatus))
                                                                    : translateStatus(t, order.status)}
                                                            </div>
                                                        </div>
                                                    </td>
                                                    <td className="px-4 lg:px-6 py-3 lg:py-4 text-right">
                                                        <div className="flex items-center justify-end space-x-1.5">
                                                            <button
                                                                onClick={() => handleViewDetails(order)}
                                                                className="p-1.5 hover:bg-white hover:text-primary rounded-lg transition-all text-slate-600 shadow-sm ring-1 ring-slate-100"
                                                            >
                                                                <HiOutlineEye className="h-4 w-4" />
                                                            </button>
                                                            {order.status?.toLowerCase() === 'pending' && (
                                                                <>
                                                                    <button
                                                                        onClick={(e) => {
                                                                            e.stopPropagation();
                                                                            handleStatusUpdate(order.id, 'Processing');
                                                                        }}
                                                                        className="p-1.5 hover:bg-brand-50 hover:text-brand-600 rounded-lg transition-all text-slate-600 shadow-sm ring-1 ring-slate-100"
                                                                    >
                                                                        <HiOutlineCheck className="h-4 w-4" />
                                                                    </button>
                                                                    <button
                                                                        onClick={(e) => {
                                                                            e.stopPropagation();
                                                                            handleStatusUpdate(order.id, 'Cancelled');
                                                                        }}
                                                                        className="p-1.5 hover:bg-rose-50 hover:text-rose-600 rounded-lg transition-all text-slate-600 shadow-sm ring-1 ring-slate-100"
                                                                    >
                                                                        <HiOutlineXMark className="h-4 w-4" />
                                                                    </button>
                                                                </>
                                                            )}
                                                        </div>
                                                    </td>
                                                </motion.tr>
                                            ))}
                                        </AnimatePresence>
                                    </tbody>
                                </table>
                                {filteredOrders.length === 0 && (
                                    <div className="flex flex-col items-center justify-center py-20 px-6">
                                        <div className="h-16 w-16 bg-slate-50 rounded-2xl flex items-center justify-center text-slate-300 mb-4">
                                            <HiOutlineInboxStack className="h-8 w-8" />
                                        </div>
                                        <h3 className="text-sm font-bold text-slate-900">{t("sOrders.noneFound")}</h3>
                                        <p className="text-xs text-slate-600 font-medium max-w-xs text-center mt-1">{t("sOrders.noneMatch")}</p>
                                        <Button variant="outline" className="mt-6 rounded-xl text-xs" onClick={() => { setActiveTab('All'); setSearchTerm(''); }}>CLEAR ALL FILTERS</Button>
                                    </div>
                                )}
                            </div>

                            <div className="p-3 sm:p-4 border-t border-slate-50 bg-slate-50/30 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2 px-3 sm:px-6">
                                <p className="text-[10px] sm:text-xs font-bold text-slate-600 uppercase tracking-widest text-center sm:text-left">
                                    {searchTerm
                                        ? `Showing ${filteredOrders.length} of ${safeOrders.length} orders on this page`
                                        : `Showing ${rangeStart}-${rangeEnd} of ${total} Orders`}
                                </p>
                                <div className="flex gap-1 justify-center sm:justify-end">
                                    <button
                                        type="button"
                                        aria-label="Previous page"
                                        disabled={page <= 1}
                                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                                        className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-50 disabled:cursor-not-allowed"
                                    ><HiOutlineChevronRight className="h-3.5 w-3.5 rotate-180" /></button>
                                    <button
                                        type="button"
                                        aria-label="Next page"
                                        disabled={page >= totalPages}
                                        onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                                        className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-50 disabled:cursor-not-allowed"
                                    ><HiOutlineChevronRight className="h-3.5 w-3.5" /></button>
                                </div>
                            </div>
                        </Card>
                    </BlurFade>

                    <div className="mt-3 sm:mt-4 px-2 sm:px-0">
                        <Pagination
                            page={page}
                            totalPages={totalPages}
                            total={total}
                            pageSize={pageSize}
                            onPageChange={(p) => setPage(p)}
                            onPageSizeChange={(newSize) => {
                                setPageSize(newSize);
                                setPage(1);
                            }}
                            loading={loading}
                        />
                    </div>

                    {/* Order Details Modal */}
                    {/* ... (existing details modal) */}

                    {/* Quick View Summary Modal */}
                    <AnimatePresence>
                        {isQuickViewModalOpen && (
                            <div className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-4">
                                <motion.div
                                    initial={{ opacity: 0 }}
                                    animate={{ opacity: 1 }}
                                    exit={{ opacity: 0 }}
                                    className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm"
                                    onClick={() => setIsQuickViewModalOpen(false)}
                                />
                                <motion.div
                                    initial={{ opacity: 0, scale: 0.95, y: 10 }}
                                    animate={{ opacity: 1, scale: 1, y: 0 }}
                                    exit={{ opacity: 0, scale: 0.95, y: 10 }}
                                    className="w-full max-w-lg relative z-10 bg-white rounded-2xl sm:rounded-3xl shadow-2xl overflow-hidden max-h-[90vh] overflow-y-auto"
                                >
                                    <div className="p-4 sm:p-6 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
                                        <div className="flex items-center gap-3 min-w-0">
                                            <div className="h-9 w-9 bg-[#1A4516] text-white rounded-full flex items-center justify-center shadow-lg shadow-[#1A4516]/10 shrink-0">
                                                <HiOutlineChartBar className="h-4.5 w-4.5" />
                                            </div>
                                            <div className="min-w-0">
                                                <h3 className="text-sm sm:text-base font-bold text-slate-800 truncate">{t("sOrders.quickSnapshot")}</h3>
                                                <p className="text-[10px] sm:text-xs font-semibold text-slate-500 uppercase tracking-wider">{t("sOrders.todaysPerformance")}</p>
                                            </div>
                                        </div>
                                        <button onClick={() => setIsQuickViewModalOpen(false)} className="p-2 hover:bg-slate-200 rounded-full transition-colors text-slate-500 shrink-0">
                                            <HiOutlineXMark className="h-5 w-5" />
                                        </button>
                                    </div>
 
                                    <div className="p-4 sm:p-6 space-y-4 sm:space-y-6">
                                        {/* Summary Grid */}
                                        <div className="grid grid-cols-2 gap-3 sm:gap-4">
                                            <div className="p-3 sm:p-4 rounded-2xl bg-emerald-50/40 border border-emerald-100/50">
                                                <p className="text-[10px] sm:text-xs font-semibold text-emerald-800 uppercase tracking-wider mb-1">{t("sDash.totalRevenue")}</p>
                                                <p className="text-base sm:text-lg font-bold text-slate-800 truncate">₹{summary.totalAmount.toLocaleString('en-IN')}</p>
                                            </div>
                                            <div className="p-3 sm:p-4 rounded-2xl bg-emerald-50/40 border border-emerald-100/50">
                                                <p className="text-[10px] sm:text-xs font-semibold text-emerald-800 uppercase tracking-wider mb-1">{t("sDash.avgOrderValue")}</p>
                                                <p className="text-base sm:text-lg font-bold text-slate-800">₹{summary.totalOrders ? (summary.totalAmount / summary.totalOrders).toFixed(0) : '0'}</p>
                                            </div>
                                        </div>
                                    </div>
 
                                    <div className="p-4 sm:p-6 bg-slate-50 border-t border-slate-100">
                                        <button
                                            onClick={() => {
                                                setIsQuickViewModalOpen(false);
                                                setActiveTab('Pending');
                                            }}
                                            className="w-full py-2.5 sm:py-3 text-[10px] sm:text-xs font-bold bg-[#1A4516] hover:bg-[#133A10] text-white rounded-xl shadow-lg shadow-[#1A4516]/10 transition-all uppercase tracking-wider"
                                        >
                                            {t("sOrders.viewAllPending")}
                                        </button>
                                    </div>
                                </motion.div>
                            </div>
                        )}
                    </AnimatePresence>
                    <AnimatePresence>
                        {isDetailsModalOpen && selectedOrder && (
                            <div className="fixed inset-0 z-[100] flex items-stretch sm:items-center justify-center p-3 sm:p-6 lg:p-12">
                                <motion.div
                                    initial={{ opacity: 0 }}
                                    animate={{ opacity: 1 }}
                                    exit={{ opacity: 0 }}
                                    className="fixed inset-0 bg-slate-900/40 backdrop-blur-md"
                                    onClick={() => setIsDetailsModalOpen(false)}
                                />
                                <motion.div
                                    initial={{ opacity: 0, scale: 0.95, y: 10 }}
                                    animate={{ opacity: 1, scale: 1, y: 0 }}
                                    exit={{ opacity: 0, scale: 0.95, y: 10 }}
                                    className="w-full max-w-lg sm:max-w-2xl relative z-10 bg-white rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
                                >
                                    {/* Modal Header */}
                                    <div className="flex items-center justify-between px-4 py-3 sm:px-6 sm:py-4 border-b border-slate-100">
                                        <div className="flex items-center space-x-3">
                                            <div className="h-10 w-10 bg-slate-900 text-white rounded-xl flex items-center justify-center shadow-lg">
                                                <HiOutlineTruck className="h-5 w-5" />
                                            </div>
                                            <div>
                                                <h3 className="text-base font-black text-slate-900">{t("sDash.orderDetails")}</h3>
                                                <div className="flex items-center space-x-2 mt-0.5 min-w-0">
                                                    <Badge variant={getStatusColor(selectedOrder.status)} className="text-[10px] font-black uppercase tracking-widest px-1.5 py-0 shrink-0">{selectedOrder.status}</Badge>
                                                    <span className="text-xs font-bold text-slate-600 uppercase tracking-widest truncate block max-w-[120px] sm:max-w-xs">#{selectedOrder.id}</span>
                                                </div>
                                                {(selectedOrder.date || selectedOrder.time) && (
                                                    <p className="text-[11px] font-bold text-slate-500 mt-1.5 flex items-center gap-1.5">
                                                        <HiOutlineCalendarDays className="h-3.5 w-3.5" />
                                                        {selectedOrder.date}
                                                        {selectedOrder.time && (
                                                            <>
                                                                <span className="text-slate-300">•</span>
                                                                <HiOutlineClock className="h-3.5 w-3.5" />
                                                                {selectedOrder.time}
                                                            </>
                                                        )}
                                                    </p>
                                                )}
                                            </div>
                                        </div>
                                        <button onClick={() => setIsDetailsModalOpen(false)} className="p-2 hover:bg-slate-100 rounded-full transition-colors text-slate-600">
                                            <HiOutlineXMark className="h-5 w-5" />
                                        </button>
                                    </div>

                                    <div className="px-4 py-4 sm:px-6 sm:py-5 overflow-y-auto scrollbar-hide flex-1">
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6 mb-6 sm:mb-8">
                                            <div className="space-y-3 sm:space-y-4">
                                                <div>
                                                    <div className="flex items-center justify-between gap-2 mb-2">
                                                        <h4 className="text-xs font-black text-slate-600 uppercase tracking-widest flex items-center gap-2">
                                                            <HiOutlineMapPin className="h-3 w-3 text-primary" /> {t("sDash.deliveryAddress")}
                                                        </h4>
                                                        {selectedOrder.location &&
                                                            typeof selectedOrder.location.lat === "number" &&
                                                            typeof selectedOrder.location.lng === "number" && (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => {
                                                                        const { lat, lng } = selectedOrder.location;
                                                                        window.open(
                                                                            `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`,
                                                                            "_blank",
                                                                        );
                                                                    }}
                                                                    className="text-[10px] font-bold text-primary hover:underline"
                                                                >
                                                                    {t("sOrders.viewOnMap")}
                                                                </button>
                                                            )}
                                                    </div>
                                                    <p className="text-xs font-bold text-slate-800 leading-relaxed bg-slate-50 p-3 rounded-2xl border border-slate-100 shadow-sm">
                                                        {selectedOrder.address}
                                                    </p>
                                                </div>
                                                <div>
                                                    <h4 className="text-xs font-black text-slate-600 uppercase tracking-widest mb-2 flex items-center gap-2">
                                                        <HiOutlinePhone className="h-3 w-3 text-brand-500" /> {t("sDash.contactInfo")}
                                                    </h4>
                                                    <div className="bg-slate-50 p-3 rounded-2xl border border-slate-100 shadow-sm">
                                                        <p className="text-xs font-bold text-slate-800">{selectedOrder.customer.name}</p>
                                                        <p className="text-xs font-semibold text-slate-600 mt-0.5">{selectedOrder.customer.phone}</p>
                                                    </div>
                                                </div>
                                            </div>
                                            <div className="space-y-3 sm:space-y-4">
                                                <div className="bg-primary/5 p-3 sm:p-4 rounded-3xl border border-primary/10">
                                                    <h4 className="text-xs font-black text-primary uppercase tracking-widest mb-3">{t("sDash.orderSummary")}</h4>
                                                    <div className="space-y-2">
                                                        <div className="flex justify-between text-xs">
                                                            <span className="font-bold text-slate-600">{t("sOrders.subtotal")}</span>
                                                            <span className="font-black text-slate-900">₹{((selectedOrder.paymentBreakdown?.productSubtotal) ?? (selectedOrder.pricing?.subtotal) ?? 0).toFixed(2)}</span>
                                                        </div>
                                                        <div className="flex justify-between text-xs">
                                                            <span className="font-bold text-slate-600">{t("sOrders.deliveryFee")}</span>
                                                            <span className="font-black text-brand-600">₹{((selectedOrder.paymentBreakdown?.deliveryFeeCharged) ?? (selectedOrder.pricing?.deliveryFee) ?? 0).toFixed(2)}</span>
                                                        </div>
                                                        {(((selectedOrder.paymentBreakdown?.handlingFeeCharged) ?? 0) > 0) && (
                                                            <div className="flex justify-between text-xs">
                                                                <span className="font-bold text-slate-600">{t("sOrders.handlingFee")}</span>
                                                                <span className="font-black text-slate-900">₹{selectedOrder.paymentBreakdown.handlingFeeCharged.toFixed(2)}</span>
                                                            </div>
                                                        )}
                                                        {(((selectedOrder.paymentBreakdown?.discountTotal) ?? (selectedOrder.pricing?.discount) ?? 0) > 0) && (
                                                            <div className="flex justify-between text-xs">
                                                                <span className="font-bold text-green-600">{t("sOrders.discount")}</span>
                                                                <span className="font-black text-green-600">-₹{((selectedOrder.paymentBreakdown?.discountTotal) ?? (selectedOrder.pricing?.discount) ?? 0).toFixed(2)}</span>
                                                            </div>
                                                        )}
                                                        <div className="h-px bg-primary/10 my-2" />
                                                        <div className="flex justify-between text-sm">
                                                            <span className="font-black text-slate-900">{t("common.total")}</span>
                                                            <span className="font-black text-primary">₹{selectedOrder.total.toFixed(2)}</span>
                                                        </div>
                                                    </div>
                                                </div>
                                                <div className="bg-slate-900 p-3 sm:p-4 rounded-3xl text-white shadow-xl shadow-slate-900/10">
                                                    <h4 className="text-xs font-black text-slate-600 uppercase tracking-widest mb-2">{t("sDash.paymentStatus")}</h4>
                                                    <div className="flex items-center gap-2">
                                                        <HiOutlineBanknotes className="h-5 w-5 text-brand-400" />
                                                        <span className="text-xs font-bold tracking-tight">{selectedOrder.payment}</span>
                                                    </div>
                                                </div>
                                            </div>
                                        </div>

                                        <h4 className="text-xs font-black text-slate-600 uppercase tracking-widest mb-3 sm:mb-4">Items Ordered ({selectedOrder.items.length})</h4>
                                        <div className="space-y-3 max-h-52 sm:max-h-64 overflow-y-auto pr-1">
                                            {selectedOrder.items.map((item, idx) => {
                                                const returnedItem = Array.isArray(selectedOrder.returnItems) ? selectedOrder.returnItems.find(ri => ri.itemIndex === idx || (ri.product && item.product && ri.product === item.product)) : null;
                                                const isReturned = !!returnedItem;
                                                return (
                                                <div key={idx} className={`flex items-center justify-between p-3 ring-1 ring-slate-100 rounded-2xl group transition-all ${isReturned ? 'bg-amber-50/50 hover:shadow-md' : 'bg-white hover:shadow-md'}`}>
                                                    <div className="flex items-center gap-4">
                                                        <div className="h-12 w-12 rounded-xl overflow-hidden bg-slate-50 ring-1 ring-slate-200">
                                                            <img src={item.image} alt={item.name} className="h-full w-full object-cover group-hover:scale-110 transition-transform duration-500" />
                                                        </div>
                                                        <div>
                                                            <p className="text-xs font-bold text-slate-900 flex items-center gap-2">
                                                                {item.name}
                                                                {isReturned && (
                                                                    <span className="text-[10px] font-bold text-amber-600 bg-amber-100 px-1.5 py-0.5 rounded uppercase tracking-wider">
                                                                        {t("status.returned")}
                                                                    </span>
                                                                )}
                                                            </p>
                                                            <p className="text-xs font-semibold text-slate-600 mt-0.5">
                                                                ₹{item.price.toFixed(2)} × {item.qty} {isReturned && returnedItem.quantity !== item.qty ? <span className="text-amber-600 font-bold ml-1">({t("sOrders.returnedQty", { qty: returnedItem.quantity })})</span> : ''}
                                                            </p>
                                                        </div>
                                                    </div>
                                                    <div className="text-right">
                                                        <p className="text-xs font-black text-slate-900">₹{(item.price * item.qty).toFixed(2)}</p>
                                                    </div>
                                                </div>
                                                )
                                            })}
                                        </div>
                                    </div>

                                    {/* Modal Footer */}
                                    <div className="px-4 py-3 sm:px-6 sm:py-4 border-t border-slate-100 bg-slate-50 flex flex-col sm:flex-row gap-3 sm:gap-0 sm:items-center justify-end">
                                        <div className="flex gap-2 items-center">
                                            <button onClick={() => setIsDetailsModalOpen(false)} className="px-6 py-2.5 rounded-xl text-sm font-bold text-slate-600 hover:bg-slate-100 transition-all">{t("sDash.closeCaps")}</button>
                                            <div className="relative inline-block w-40">
                                                <div
                                                    className={cn(
                                                        "w-full text-xs px-3 py-2 rounded-xl font-black uppercase tracking-wider border text-center shadow-sm",
                                                        getStatusColor(selectedOrder.status) === 'warning' ? "bg-amber-100 text-amber-700" :
                                                            getStatusColor(selectedOrder.status) === 'info' ? "bg-brand-100 text-brand-700" :
                                                                getStatusColor(selectedOrder.status) === 'primary' ? "bg-brand-100 text-brand-700" :
                                                                    getStatusColor(selectedOrder.status) === 'secondary' ? "bg-purple-100 text-purple-700" :
                                                                        getStatusColor(selectedOrder.status) === 'success' ? "bg-brand-100 text-brand-700" :
                                                                            getStatusColor(selectedOrder.status) === 'error' ? "bg-rose-100 text-rose-700" :
                                                                                "bg-slate-100 text-slate-700"
                                                    )}
                                                >
                                                    {translateStatus(t, selectedOrder.status)}
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                </motion.div>
                            </div>
                        )}
                    </AnimatePresence>
                </>
            )}
        </div>
    );
};

export default Orders;
