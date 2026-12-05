import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import Card from "@shared/components/ui/Card";
import PageHeader from "@shared/components/ui/PageHeader";
import Badge from "@shared/components/ui/Badge";
import {
  DollarSign,
  Truck,
  Package,
  TrendingUp,
  ShoppingBag,
  XCircle,
  ArrowUpRight,
  Plus,
  Eye,
} from "lucide-react";
import {
  HiOutlineTruck,
  HiOutlineXMark,
  HiOutlineMapPin,
  HiOutlinePhone,
  HiOutlineBanknotes,
  HiOutlineChevronDown,
  HiOutlineCreditCard,
} from "react-icons/hi2";
import { motion, AnimatePresence } from "framer-motion";
import {
  AreaChart,
  Area,
  BarChart,
  Bar,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { formatOrderId } from "@/lib/utils";
import { cn } from "@/lib/utils";
import { sellerApi } from "../services/sellerApi";
import { toast } from "sonner";
import { useSellerOrders } from "../context/SellerOrdersContext";
import { useTranslation } from "react-i18next";
import { translateStatus, translatePaymentMethod, formatDate, weekdayShort } from "../i18n/format";

const BAR_COLORS = [
  "#0B3B24", // Deep Forest Green
  "#0F2537", // Deep Ocean Blue
  "#722F37", // Wine Red / Maroon
  "#8B5A2B", // Bronze Gold
  "#3A1F5D", // Deep Purple / Violet
  "#0A5C61", // Deep Teal
  "#2C3E50", // Slate Dark Blue
];

const Dashboard = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { orders: ordersFromContext, ordersLoading, refreshOrders } =
    useSellerOrders();
  const [loading, setLoading] = useState(true);
  const [statsData, setStatsData] = useState(null);
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [isOrderModalOpen, setIsOrderModalOpen] = useState(false);
  const [subscription, setSubscription] = useState(null);
  const [subLoading, setSubLoading] = useState(true);
  const [isShopOpen, setIsShopOpen] = useState(true);
  const [shopToggling, setShopToggling] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const fetchStatsAndSub = async () => {
      try {
        setLoading(true);
        setSubLoading(true);
        
        const [statsRes, subRes, shopRes] = await Promise.all([
          sellerApi.getStats().catch(() => ({ data: { success: false } })),
          sellerApi.getCurrentSubscription().catch(() => ({ data: null })),
          sellerApi.getShopStatus().catch(() => ({ data: null })),
        ]);

        if (cancelled) return;
        if (statsRes.data.success) setStatsData(statsRes.data.result);
        setSubscription(subRes.data?.result);
        if (shopRes.data?.result) setIsShopOpen(shopRes.data.result.isShopOpen ?? true);
      } catch (error) {
        if (!cancelled) {
          console.error("Dashboard Fetch Error:", error);
          toast.error(t("sDash.loadFailed"));
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
          setSubLoading(false);
        }
      }
    };
    fetchStatsAndSub();
    return () => { cancelled = true; };
  }, []);

  const safeOrders = Array.isArray(ordersFromContext) ? ordersFromContext : [];
  const loadingOrStats = loading || ordersLoading;

  const revenueChartData = React.useMemo(() => {
    const raw = statsData?.salesTrend ?? statsData?.chartData ?? [];
    const arr = Array.isArray(raw) ? raw : [];
    if (arr.length > 0) {
      return arr.map((d) => ({
        name: d.name ?? d.date ?? "—",
        sales: Number(d.sales ?? d.revenue ?? d.total ?? 0) || 0,
      }));
    }
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date();
      d.setDate(d.getDate() - (6 - i));
      return { name: weekdayShort(d), sales: 0 };
    });
  }, [statsData?.salesTrend, statsData?.chartData]);
  const revenueMax = Math.max(1, ...revenueChartData.map((d) => d.sales));

  const stats = [
    {
      label: t("sDash.totalRevenue"),
      value: statsData?.overview?.totalSales || "₹0",
      change: statsData?.overview?.salesTrend || "0%",
      changeType: (statsData?.overview?.salesTrend || "").startsWith("-") ? "decrease" : "increase",
      icon: DollarSign,
      iconBg: "bg-emerald-50",
      iconColor: "text-emerald-700",
      description: t("sDash.vsLastWeek"),
    },
    {
      label: t("sDash.totalOrders"),
      value: statsData?.overview?.totalOrders || "0",
      change: statsData?.overview?.ordersTrend || "0%",
      changeType: (statsData?.overview?.ordersTrend || "").startsWith("-") ? "decrease" : "increase",
      icon: ShoppingBag,
      iconBg: "bg-emerald-50",
      iconColor: "text-emerald-700",
      description: t("sDash.vsLastWeek"),
    },
    {
      label: t("sDash.avgOrderValue"),
      value: statsData?.overview?.avgOrderValue || "₹0",
      change: "",
      changeType: "increase",
      icon: Package,
      iconBg: "bg-emerald-50",
      iconColor: "text-emerald-700",
      description: t("sDash.perOrder"),
    },
    {
      label: t("sDash.cancelledOrders"),
      value: safeOrders.filter(o => o.status === 'cancelled').length.toString(),
      change: "",
      changeType: "decrease",
      icon: XCircle,
      iconBg: "bg-rose-50",
      iconColor: "text-rose-600",
      description: t("sDash.totalWord"),
    },
  ];

  const handleToggleShop = async () => {
    if (shopToggling) return;
    setShopToggling(true);
    try {
      const res = await sellerApi.toggleShopStatus();
      setIsShopOpen(res.data.result.isShopOpen);
      toast.success(res.data.message);
    } catch (err) {
      toast.error(err?.response?.data?.message || t("sDash.toggleFailed"));
    } finally {
      setShopToggling(false);
    }
  };

  const quickActions = [
    {
      title: t("sDash.qaAddProduct"),
      description: t("sDash.qaAddProductDesc"),
      icon: Plus,
      path: "/seller/products/add",
      variant: "primary", // dark bg, white text
    },
    {
      title: t("sDash.qaProcessOrders"),
      description: t("sDash.qaProcessOrdersDesc"),
      icon: Truck,
      path: "/seller/orders",
      variant: "outline", // white bg, border, primary accent
    },
    {
      title: t("sDash.qaViewEarnings"),
      description: t("sDash.qaViewEarningsDesc"),
      icon: DollarSign,
      path: "/seller/earnings",
      variant: "outline-emerald", // white bg, border, emerald accent
    },
  ];

  const getStatusColor = (status) => {
    const s = (status || "").toLowerCase();
    switch (s) {
      case "pending":
        return "warning";
      case "processing":
      case "confirmed":
        return "info";
      case "packed":
        return "primary";
      case "shipped":
      case "out_for_delivery":
        return "secondary";
      case "delivered":
        return "success";
      case "cancelled":
        return "error";
      default:
        return "secondary";
    }
  };

  const normalizeOrderForModal = (order) => {
    if (!order) return null;
    const addr = order.address;
    const addressStr = [
      addr?.line1,
      addr?.line2,
      addr?.city,
      addr?.state,
      addr?.pincode,
    ]
      .filter(Boolean)
      .join(", ");
    const items = (order.items || []).map((item) => ({
      name: item.name || item.productName || "Item",
      price:
        item.price ??
        (item.quantity
          ? Number(item.totalPrice ?? 0) / Number(item.quantity)
          : 0),
      qty: item.quantity ?? 1,
      image: item.image || "",
    }));
    return {
      id: order.orderId,
      customer: {
        name: order.customer?.name || t("sDash.customer"),
        phone: order.customer?.phone || "",
      },
      address: addressStr || "—",
      items,
      total: Number(order.pricing?.total ?? 0),
      subtotal: Number(order.pricing?.subtotal ?? 0),
      deliveryFee: Number(order.paymentBreakdown?.deliveryFeeCharged ?? order.pricing?.deliveryFee ?? 0),
      handlingFee: Number(order.paymentBreakdown?.handlingFeeCharged ?? order.pricing?.platformFee ?? 0),
      adminCommission: Number(order.paymentBreakdown?.adminProductCommissionTotal ?? 0),
      sellerPayout: Number(order.paymentBreakdown?.sellerPayoutTotal ?? 0),
      status: order.status || "pending",
      payment:
        order.payment?.method === "cash" || order.payment?.method === "cod"
          ? t("paymentMethod.cod")
          : t("sDash.onlinePaid"),
    };
  };

  const handleStatusUpdate = async (orderId, newStatus) => {
    try {
      await sellerApi.updateOrderStatus(orderId, {
        status: newStatus.toLowerCase(),
      });
      toast.success(t("sDash.statusUpdated", { status: translateStatus(t, newStatus) }));
      setSelectedOrder((prev) =>
        prev && prev.id === orderId ? { ...prev, status: newStatus } : prev
      );
      if (typeof refreshOrders === "function") refreshOrders();
    } catch (error) {
      console.error("Failed to update status:", error);
      toast.error(t("sDash.statusUpdateFailed"));
    }
  };

  if (loadingOrStats) {
    return <div className="flex items-center justify-center h-screen font-bold text-slate-600">{t("sDash.updating")}</div>;
  }

  return (
    <div className="ds-section-spacing relative">
      {/* Shop Open / Closed Toggle */}
      <div className={`mb-6 p-4 rounded-xl border-2 flex flex-col sm:flex-row items-center justify-between gap-4 transition-colors ${isShopOpen ? "border-emerald-200 bg-emerald-50" : "border-slate-200 bg-slate-50"}`}>
        <div className="flex items-center gap-3">
          <div className={`p-2 rounded-lg shrink-0 ${isShopOpen ? "bg-emerald-100" : "bg-slate-200"}`}>
            <Package className={`w-6 h-6 ${isShopOpen ? "text-emerald-700" : "text-slate-500"}`} />
          </div>
          <div>
            <h3 className={`font-bold text-lg ${isShopOpen ? "text-emerald-900" : "text-slate-700"}`}>
              {isShopOpen ? t("sDash.shopOpen") : t("sDash.shopClosed")}
            </h3>
            <p className={`text-sm mt-0.5 ${isShopOpen ? "text-emerald-700" : "text-slate-500"}`}>
              {isShopOpen
                ? t("sDash.shopOpenBody")
                : t("sDash.shopClosedBody")}
            </p>
          </div>
        </div>
        <button
          onClick={handleToggleShop}
          disabled={shopToggling}
          className={`relative inline-flex h-8 w-14 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none disabled:opacity-60 disabled:cursor-not-allowed ${isShopOpen ? "bg-emerald-600" : "bg-slate-300"}`}
          aria-label={isShopOpen ? t("sDash.closeShop") : t("sDash.openShop")}
        >
          <span
            className={`pointer-events-none inline-block h-7 w-7 transform rounded-full bg-white shadow-lg transition-transform duration-200 ${isShopOpen ? "translate-x-6" : "translate-x-0"}`}
          />
        </button>
      </div>

      {!subLoading && (!subscription || subscription.status !== 'ACTIVE') && (
        <div className="mb-6 p-4 rounded-xl border-2 border-red-200 bg-red-50 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-3">
            <div className="p-2 bg-red-100 rounded-lg shrink-0">
              <HiOutlineCreditCard className="w-6 h-6 text-red-600" />
            </div>
            <div>
              <h3 className="font-bold text-red-900 text-lg">{t("sDash.subRequired")}</h3>
              <p className="text-red-700 text-sm mt-0.5">{t("sDash.subRequiredBody")}</p>
            </div>
          </div>
          <button 
            onClick={() => navigate('/seller/subscription')}
            className="whitespace-nowrap px-6 py-2.5 bg-red-600 hover:bg-red-700 text-white font-bold rounded-lg shadow-sm transition-colors"
          >
            {t("sDash.choosePlan")}
          </button>
        </div>
      )}

      {/* 50% Order Limit Warning Banner */}
      {!subLoading && subscription && subscription.status === 'ACTIVE' && subscription.isHalfUsed && !subscription.isNearLimit && !subscription.isLimitReached && (
        <div className="mb-6 p-4 rounded-xl border-2 border-blue-300 bg-gradient-to-r from-blue-50 to-indigo-50 flex flex-col sm:flex-row items-center justify-between gap-4 shadow-sm">
          <div className="flex items-start sm:items-center gap-3">
            <div className="p-2 bg-blue-100 rounded-lg shrink-0">
              <ShoppingBag className="w-6 h-6 text-blue-600" />
            </div>
            <div>
              <h3 className="font-bold text-blue-900 text-base">📊 {t("sDash.limit50")}</h3>
              <p className="text-blue-800 text-sm mt-0.5">
                {t("sDash.youHaveUsed")} <span className="font-bold">{subscription.usagePercentage}%</span> {t("sDash.ofYourLimit", { cycle: t(`sDash.cycle.${String(subscription.billingCycle || "").toLowerCase()}`, { defaultValue: subscription.billingCycle?.toLowerCase() || "" }) })}
                ({subscription.ordersUsed}/{subscription.orderLimit}).
                <span className="font-bold"> {subscription.remainingOrders}</span> {t("sDash.ordersRemaining")}
              </p>
            </div>
          </div>
          <button 
            onClick={() => navigate('/seller/subscription')}
            className="whitespace-nowrap px-6 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-lg shadow-sm transition-colors"
          >
            {t("sDash.viewPlan")}
          </button>
        </div>
      )}

      {/* 90% Order Limit Warning Banner */}
      {!subLoading && subscription && subscription.status === 'ACTIVE' && subscription.isNearLimit && !subscription.isLimitReached && (
        <div className="mb-6 p-4 rounded-xl border-2 border-amber-300 bg-gradient-to-r from-amber-50 to-orange-50 flex flex-col sm:flex-row items-center justify-between gap-4 shadow-sm">
          <div className="flex items-start sm:items-center gap-3">
            <div className="p-2 bg-amber-100 rounded-lg shrink-0">
              <ShoppingBag className="w-6 h-6 text-amber-600" />
            </div>
            <div>
              <h3 className="font-bold text-amber-900 text-base">⚠️ {t("sDash.limitAlmost")}</h3>
              <p className="text-amber-800 text-sm mt-0.5">
                {t("sDash.youHaveUsed")} <span className="font-bold">{subscription.usagePercentage}%</span> {t("sDash.ofYourLimit", { cycle: t(`sDash.cycle.${String(subscription.billingCycle || "").toLowerCase()}`, { defaultValue: subscription.billingCycle?.toLowerCase() || "" }) })}
                ({subscription.ordersUsed}/{subscription.orderLimit}).
                {t("sDash.only")} <span className="font-bold">{subscription.remainingOrders}</span> {t("sDash.ordersRemainingUpgrade")}
              </p>
            </div>
          </div>
          <button 
            onClick={() => navigate('/seller/subscription')}
            className="whitespace-nowrap px-6 py-2.5 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-lg shadow-sm transition-colors"
          >
            {t("sDash.upgradePlan")}
          </button>
        </div>
      )}

      {/* Order Limit Reached Banner */}
      {!subLoading && subscription && subscription.status === 'ACTIVE' && subscription.isLimitReached && (
        <div className="mb-6 p-4 rounded-xl border-2 border-red-300 bg-gradient-to-r from-red-50 to-rose-50 flex flex-col sm:flex-row items-center justify-between gap-4 shadow-sm">
          <div className="flex items-start sm:items-center gap-3">
            <div className="p-2 bg-red-100 rounded-lg shrink-0">
              <ShoppingBag className="w-6 h-6 text-red-600" />
            </div>
            <div>
              <h3 className="font-bold text-red-900 text-base">🚫 {t("alerts.limitReached")}</h3>
              <p className="text-red-800 text-sm mt-0.5">
                {t("sDash.usedAll")} <span className="font-bold">{subscription.orderLimit}</span> {t("sDash.ordersInPlan")}
                {t("sDash.blockedUntilUpgrade")}
              </p>
            </div>
          </div>
          <button 
            onClick={() => navigate('/seller/subscription')}
            className="whitespace-nowrap px-6 py-2.5 bg-red-600 hover:bg-red-700 text-white font-bold rounded-lg shadow-sm transition-colors"
          >
            {t("sDash.upgradeNow")}
          </button>
        </div>
      )}

      <PageHeader
        title={t("nav.dashboard")}
        description={t("sDash.welcome")}
      />

      {/* Stats Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {stats.map((stat) => (
          <Card key={stat.label} className="hover:shadow-lg transition-all !p-0">
            <div className="flex items-center gap-2.5 p-2.5">
              <div className={cn("h-9 w-9 rounded-full flex items-center justify-center shrink-0 shadow-sm", stat.iconBg)}>
                <stat.icon className={cn("h-4 w-4", stat.iconColor)} />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">{stat.label}</p>
                <p className="text-lg font-extrabold text-slate-800 leading-tight mt-0.5">{stat.value}</p>
                <div className="flex items-center gap-1 mt-0.5 flex-wrap">
                  {stat.change && (
                    <span
                      className={cn(
                        "text-[10px] font-bold flex items-center gap-0.5",
                        stat.changeType === "increase" ? "text-emerald-700" : "text-red-700"
                      )}
                    >
                      {stat.changeType === "increase" ? "▲" : "▼"} {stat.change.replace(/[+-]/g, '')}
                    </span>
                  )}
                  <span className="text-[9px] text-slate-400 font-medium">{stat.description}</span>
                </div>
              </div>
            </div>
          </Card>
        ))}
      </div>

      {/* Subscription Order Usage */}
      {!subLoading && subscription && subscription.status === 'ACTIVE' && subscription.orderLimit !== null && subscription.orderLimit !== undefined && (
        <div className="mt-4">
          <Card className="!p-0 overflow-hidden">
            <div className="p-4 bg-gradient-to-r from-slate-50 to-white border-b border-slate-100">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <ShoppingBag className="w-4 h-4 text-slate-600" />
                  <h3 className="text-sm font-bold text-slate-700 uppercase tracking-wider">{t("sDash.orderUsage")} — {subscription.planSnapshot?.name || subscription.plan?.name}</h3>
                </div>
                <button 
                  onClick={() => navigate('/seller/subscription')}
                  className="text-xs text-primary-600 font-semibold hover:underline"
                >
                  {t("sDash.viewPlan")} →
                </button>
              </div>
            </div>
            <div className="p-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-4">
                <div className="text-center p-3 bg-blue-50 rounded-xl">
                  <p className="text-2xl font-extrabold text-blue-700">{subscription.ordersUsed || 0}</p>
                  <p className="text-[10px] font-bold text-blue-500 uppercase tracking-wider mt-1">{t("sDash.usedOrders")}</p>
                </div>
                <div className="text-center p-3 bg-slate-50 rounded-xl">
                  <p className="text-2xl font-extrabold text-slate-700">{subscription.orderLimit}</p>
                  <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider mt-1">{t("sDash.totalLimit")}</p>
                </div>
                <div className="text-center p-3 bg-green-50 rounded-xl">
                  <p className="text-2xl font-extrabold text-green-700">{subscription.remainingOrders ?? (subscription.orderLimit - (subscription.ordersUsed || 0))}</p>
                  <p className="text-[10px] font-bold text-green-500 uppercase tracking-wider mt-1">{t("sDash.remaining")}</p>
                </div>
                <div className="text-center p-3 bg-amber-50 rounded-xl">
                  <p className={cn("text-2xl font-extrabold", (subscription.usagePercentage || 0) >= 90 ? "text-red-600" : "text-amber-700")}>
                    {subscription.usagePercentage ?? Math.round(((subscription.ordersUsed || 0) / subscription.orderLimit) * 100)}%
                  </p>
                  <p className="text-[10px] font-bold text-amber-500 uppercase tracking-wider mt-1">{t("sDash.usage")}</p>
                </div>
              </div>
              <div className="w-full bg-gray-200 rounded-full h-2.5">
                <div 
                  className={cn(
                    "h-2.5 rounded-full transition-all duration-500",
                    (subscription.usagePercentage || 0) >= 100 ? "bg-red-500" :
                    (subscription.usagePercentage || 0) >= 90 ? "bg-amber-500" :
                    "bg-primary-500"
                  )} 
                  style={{ width: `${Math.min(subscription.usagePercentage || Math.round(((subscription.ordersUsed || 0) / subscription.orderLimit) * 100), 100)}%` }}
                ></div>
              </div>
            </div>
          </Card>
        </div>
      )}

      {/* Quick Actions */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {quickActions.map((action) => {
          const isPrimary = action.variant === "primary";
          const isEmerald = action.variant === "outline-emerald";
          return (
            <button
              key={action.title}
              onClick={() => navigate(action.path)}
              className={cn(
                "p-6 rounded-xl text-left transition-all duration-200 shadow-sm hover:shadow-md border-2",
                isPrimary && "bg-[#1A4516] border-[#1A4516] text-white hover:bg-[#133A10] hover:border-[#133A10]",
                action.variant === "outline" && "bg-white border-slate-200 text-slate-900 hover:border-[#1A4516] hover:bg-[#1A4516]/5",
                isEmerald && "bg-white border-slate-200 text-slate-900 hover:border-[#1A4516] hover:bg-[#1A4516]/5"
              )}
            >
              <div className="flex items-start gap-4">
                <div className={cn(
                  "p-2 rounded-lg",
                  isPrimary ? "bg-white/20" : isEmerald ? "bg-emerald-50" : "bg-slate-100"
                )}>
                  <action.icon className={cn(
                    "h-5 w-5",
                    isPrimary ? "text-white" : isEmerald ? "text-[#1A4516]" : "text-slate-700"
                  )} />
                </div>
                <div className="flex-1 min-w-0">
                  <h3 className={cn(
                    "font-semibold text-sm",
                    isPrimary ? "text-white" : "text-slate-900"
                  )}>
                    {action.title}
                  </h3>
                  <p className={cn(
                    "text-xs mt-1",
                    isPrimary ? "text-white/90" : "text-slate-600"
                  )}>
                    {action.description}
                  </p>
                </div>
                <ArrowUpRight className={cn(
                  "h-4 w-4 shrink-0",
                  isPrimary ? "text-white/70" : "text-slate-600"
                )} />
              </div>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Revenue Chart */}
        <Card title={t("sDash.revenueOverview")} subtitle={t("sDash.last7Days")} className="lg:col-span-2">
          <div className="h-[300px] min-h-[280px] w-full mt-4">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={revenueChartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="revenueGradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#1A4516" stopOpacity={0.4} />
                    <stop offset="95%" stopColor="#1A4516" stopOpacity={0.05} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                <XAxis
                  dataKey="name"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: "#475569", fontSize: 12, fontWeight: 600 }}
                />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: "#475569", fontSize: 12, fontWeight: 600 }}
                  tickFormatter={(value) => `₹${Number(value).toLocaleString()}`}
                  domain={[0, revenueMax]}
                  allowDataOverflow
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "white",
                    border: "1px solid #e2e8f0",
                    borderRadius: "8px",
                    boxShadow: "0 4px 6px -1px rgb(0 0 0 / 0.1)",
                    color: "#334155",
                  }}
                  formatter={(value) => [`₹${Number(value).toLocaleString()}`, t("sDash.revenue")]}
                  labelFormatter={(label) => t("sDash.dayLabel", { day: label })}
                />
                <Area
                  type="monotone"
                  dataKey="sales"
                  stroke="#1A4516"
                  strokeWidth={2}
                  fill="url(#revenueGradient)"
                  isAnimationActive={true}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>

        {/* Product Performance */}
        <Card title={t("sDash.topCategories")} subtitle={t("sDash.salesByCategory")}>
          <div className="h-[300px] min-h-[280px] w-full mt-4">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={statsData?.categoryMix || []} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#f1f5f9" />
                <XAxis type="number" axisLine={false} tickLine={false} tick={{ fill: "#475569", fontSize: 12 }} />
                <YAxis
                  type="category"
                  dataKey="subject"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: "#475569", fontSize: 12 }}
                  width={80}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "white",
                    border: "1px solid #e2e8f0",
                    borderRadius: "8px",
                    boxShadow: "0 4px 6px -1px rgb(0 0 0 / 0.1)",
                    color: "#334155",
                  }}
                />
                <Bar dataKey="A" radius={[0, 4, 4, 0]}>
                  {(statsData?.categoryMix || []).map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={BAR_COLORS[index % BAR_COLORS.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      {/* Recent Orders */}
      <Card
        title={t("sDash.recentOrders")}
        subtitle={t("sDash.latestTransactions")}
        actions={
          <button
            onClick={() => navigate("/seller/orders")}
            className="text-sm font-medium text-primary hover:text-primary/80 flex items-center gap-1"
          >
            {t("sDash.viewAll")}
            <ArrowUpRight className="h-4 w-4" />
          </button>
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b border-slate-100">
                <th className="text-left py-3 px-4 text-sm font-semibold text-slate-600 uppercase tracking-wider">
                  {t("sDash.orderId")}
                </th>
                <th className="text-left py-3 px-4 text-sm font-semibold text-slate-600 uppercase tracking-wider">
                  {t("sDash.customer")}
                </th>
                <th className="text-left py-3 px-4 text-sm font-semibold text-slate-600 uppercase tracking-wider">
                  {t("common.date")}
                </th>
                <th className="text-left py-3 px-4 text-sm font-semibold text-slate-600 uppercase tracking-wider">
                  {t("common.amount")}
                </th>
                <th className="text-left py-3 px-4 text-sm font-semibold text-slate-600 uppercase tracking-wider">
                  {t("common.status")}
                </th>
                <th className="text-center py-3 px-4 text-sm font-semibold text-slate-600 uppercase tracking-wider">
                  {t("sDash.action")}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {safeOrders.slice(0, 5).map((order) => (
                <tr key={order.orderId} className="hover:bg-slate-50/50 transition-colors">
                  <td className="py-4 px-4 align-middle">
                    <span className="text-sm font-semibold text-slate-900">#{formatOrderId(order.orderId)}</span>
                  </td>
                  <td className="py-4 px-4 align-middle">
                    <div className="flex items-center gap-3">
                      <div className="h-8 w-8 rounded-full bg-slate-100 flex items-center justify-center text-xs font-semibold text-slate-600">
                        {order.customer?.name?.split(" ").map(n => n[0]).join("") || "C"}
                      </div>
                      <span className="text-sm font-medium text-slate-700">{order.customer?.name || t("sDash.customer")}</span>
                    </div>
                  </td>
                  <td className="py-4 px-4 align-middle">
                    <span className="text-sm text-slate-600">{formatDate(order.createdAt)}</span>
                  </td>
                  <td className="py-4 px-4 align-middle">
                    <span className="text-sm font-semibold text-slate-900">₹{order.pricing?.total || 0}</span>
                  </td>
                  <td className="py-4 px-4 align-middle">
                    <Badge variant={getStatusColor(order.status)} className="capitalize">
                      {translateStatus(t, order.status)}
                    </Badge>
                  </td>
                  <td className="py-4 px-4 text-center align-middle">
                    <button
                      onClick={() => {
                        setSelectedOrder(normalizeOrderForModal(order));
                        setIsOrderModalOpen(true);
                      }}
                      className="text-slate-600 hover:text-primary transition-colors p-1"
                    >
                      <Eye className="h-4 w-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <AnimatePresence>
        {isOrderModalOpen && selectedOrder && (
          <div className="fixed inset-0 z-[100] flex items-stretch sm:items-center justify-center p-3 sm:p-6 lg:p-12">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-slate-900/40 backdrop-blur-md"
              onClick={() => setIsOrderModalOpen(false)}
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              className="w-full max-w-lg sm:max-w-2xl relative z-10 bg-white rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
            >
              {/* Modal Header - same as Orders */}
              <div className="flex items-center justify-between px-4 py-3 sm:px-6 sm:py-4 border-b border-slate-100">
                <div className="flex items-center space-x-3">
                  <div className="h-10 w-10 bg-slate-900 text-white rounded-xl flex items-center justify-center shadow-lg">
                    <HiOutlineTruck className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-black text-slate-900">
                      {t("sDash.orderDetails")}
                    </h3>
                    <div className="flex items-center space-x-2 mt-0.5">
                      <Badge
                        variant={getStatusColor(selectedOrder.status)}
                        className="text-[10px] font-black uppercase tracking-widest px-1.5 py-0"
                      >
                        {selectedOrder.status}
                      </Badge>
                      <span className="text-[10px] font-bold text-slate-600 uppercase tracking-widest">
                        #{selectedOrder.id}
                      </span>
                    </div>
                  </div>
                </div>
                <button
                  onClick={() => setIsOrderModalOpen(false)}
                  className="p-2 hover:bg-slate-100 rounded-full transition-colors text-slate-600"
                >
                  <HiOutlineXMark className="h-5 w-5" />
                </button>
              </div>

              <div className="px-4 py-4 sm:px-6 sm:py-5 overflow-y-auto scrollbar-hide flex-1">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6 mb-6 sm:mb-8">
                  <div className="space-y-3 sm:space-y-4">
                    <div>
                      <h4 className="text-xs font-black text-slate-600 uppercase tracking-widest mb-2 flex items-center gap-2">
                        <HiOutlineMapPin className="h-3 w-3 text-primary" />{" "}
                        {t("sDash.deliveryAddress")}
                      </h4>
                      <p className="text-xs font-bold text-slate-800 leading-relaxed bg-slate-50 p-3 rounded-2xl border border-slate-100 shadow-sm">
                        {selectedOrder.address}
                      </p>
                    </div>
                    <div>
                      <h4 className="text-xs font-black text-slate-600 uppercase tracking-widest mb-2 flex items-center gap-2">
                        <HiOutlinePhone className="h-3 w-3 text-brand-500" />{" "}
                        {t("sDash.contactInfo")}
                      </h4>
                      <div className="bg-slate-50 p-3 rounded-2xl border border-slate-100 shadow-sm">
                        <p className="text-xs font-bold text-slate-800">
                          {selectedOrder.customer.name}
                        </p>
                        <p className="text-[11px] font-semibold text-slate-600 mt-0.5">
                          {selectedOrder.customer.phone}
                        </p>
                      </div>
                    </div>
                  </div>
                  <div className="space-y-3 sm:space-y-4">
                    <div className="bg-primary/5 p-3 sm:p-4 rounded-3xl border border-primary/10">
                      <h4 className="text-[10px] font-black text-primary uppercase tracking-widest mb-3">
                        {t("sDash.orderSummary")}
                      </h4>
                      <div className="space-y-2">
                        <div className="flex justify-between text-xs">
                          <span className="font-bold text-slate-600">
                            {t("sDash.itemSubtotal")}
                          </span>
                          <span className="font-black text-slate-900">
                            ₹{selectedOrder.subtotal.toFixed(2)}
                          </span>
                        </div>
                        {selectedOrder.adminCommission > 0 && (
                          <div className="flex justify-between text-xs">
                            <span className="font-bold text-rose-600">
                              {t("sDash.adminCommission")}
                            </span>
                            <span className="font-black text-rose-600">
                              -₹{selectedOrder.adminCommission.toFixed(2)}
                            </span>
                          </div>
                        )}
                        {selectedOrder.deliveryFee > 0 && (
                          <div className="flex justify-between text-xs opacity-60">
                            <span className="font-bold text-slate-600">
                              {t("sDash.customerDeliveryFee")}
                            </span>
                            <span className="font-black text-slate-900">
                              ₹{selectedOrder.deliveryFee.toFixed(2)}
                            </span>
                          </div>
                        )}
                        {selectedOrder.handlingFee > 0 && (
                          <div className="flex justify-between text-xs opacity-60">
                            <span className="font-bold text-slate-600">
                              {t("sDash.customerPlatformFee")}
                            </span>
                            <span className="font-black text-slate-900">
                              ₹{selectedOrder.handlingFee.toFixed(2)}
                            </span>
                          </div>
                        )}
                        <div className="h-px bg-primary/10 my-2" />
                        <div className="flex justify-between text-sm">
                          <span className="font-black text-slate-900">
                            {t("sDash.yourPayout")}
                          </span>
                          <span className="font-black text-emerald-600">
                            ₹{selectedOrder.sellerPayout.toFixed(2)}
                          </span>
                        </div>
                        <div className="flex justify-between text-[10px] opacity-50 mt-1">
                          <span className="font-bold text-slate-500">
                            {t("sDash.grandTotal")}
                          </span>
                          <span className="font-bold text-slate-500">
                            ₹{selectedOrder.total.toFixed(2)}
                          </span>
                        </div>
                      </div>
                    </div>
                    <div className="bg-slate-900 p-3 sm:p-4 rounded-3xl text-white shadow-xl shadow-slate-900/10">
                      <h4 className="text-xs font-black text-slate-600 uppercase tracking-widest mb-2">
                        {t("sDash.paymentStatus")}
                      </h4>
                      <div className="flex items-center gap-2">
                        <HiOutlineBanknotes className="h-5 w-5 text-brand-400" />
                        <span className="text-xs font-bold tracking-tight">
                          {selectedOrder.payment}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                <h4 className="text-xs font-black text-slate-600 uppercase tracking-widest mb-3 sm:mb-4">
                  {t("sDash.itemsOrdered", { count: selectedOrder.items.length })}
                </h4>
                <div className="space-y-3 max-h-52 sm:max-h-64 overflow-y-auto pr-1">
                  {selectedOrder.items.map((item, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between p-3 bg-white ring-1 ring-slate-100 rounded-2xl group hover:shadow-md transition-all"
                    >
                      <div className="flex items-center gap-4">
                        <div className="h-12 w-12 rounded-xl overflow-hidden bg-slate-50 ring-1 ring-slate-200">
                          {item.image ? (
                            <img
                              src={item.image}
                              alt={item.name}
                              className="h-full w-full object-cover group-hover:scale-110 transition-transform duration-500"
                            />
                          ) : (
                            <div className="h-full w-full flex items-center justify-center text-slate-600 text-xs font-bold">
                              —
                            </div>
                          )}
                        </div>
                        <div>
                          <p className="text-xs font-bold text-slate-900">
                            {item.name}
                          </p>
                          <p className="text-[10px] font-semibold text-slate-600 mt-0.5">
                            ₹{Number(item.price).toFixed(2)} × {item.qty}
                          </p>
                        </div>
                      </div>
                      <div className="text-right">
                        <p className="text-xs font-black text-slate-900">
                          ₹{(item.price * item.qty).toFixed(2)}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Modal Footer - same as Orders */}
              <div className="px-4 py-3 sm:px-6 sm:py-4 border-t border-slate-100 bg-slate-50 flex flex-col sm:flex-row gap-3 sm:gap-0 sm:items-center justify-end">
                <div className="flex gap-2 items-center">
                  <button
                    onClick={() => setIsOrderModalOpen(false)}
                    className="px-6 py-2.5 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 transition-all"
                  >
                    {t("sDash.closeCaps")}
                  </button>
                  <div className="relative inline-block w-40">
                    <select
                      value={selectedOrder.status.toLowerCase()}
                      onChange={(e) =>
                        handleStatusUpdate(selectedOrder.id, e.target.value)
                      }
                      className={cn(
                        "w-full text-[10px] pl-3 pr-8 py-2 rounded-xl font-black uppercase tracking-wider border appearance-none cursor-pointer focus:ring-2 focus:ring-offset-1 transition-all outline-none shadow-sm",
                        getStatusColor(selectedOrder.status) === "warning"
                          ? "bg-amber-100 text-amber-700 focus:ring-amber-200"
                          : getStatusColor(selectedOrder.status) === "info"
                            ? "bg-brand-100 text-brand-700 focus:ring-brand-200"
                            : getStatusColor(selectedOrder.status) === "primary"
                              ? "bg-brand-100 text-brand-700 focus:ring-brand-200"
                              : getStatusColor(selectedOrder.status) ===
                                  "secondary"
                                ? "bg-purple-100 text-purple-700 focus:ring-purple-200"
                                : getStatusColor(selectedOrder.status) ===
                                    "success"
                                  ? "bg-brand-100 text-brand-700 focus:ring-brand-200"
                                  : getStatusColor(selectedOrder.status) ===
                                      "error"
                                    ? "bg-rose-100 text-rose-700 focus:ring-rose-200"
                                    : "bg-slate-100 text-slate-700 focus:ring-slate-200"
                      )}
                    >
                      <option value="pending">{t("status.pending")}</option>
                      <option value="confirmed">{t("status.confirmed")}</option>
                      <option value="packed">{t("status.packed")}</option>
                      <option value="out_for_delivery">{t("status.out_for_delivery")}</option>
                      <option value="delivered">{t("status.delivered")}</option>
                      <option value="cancelled">{t("status.cancelled")}</option>
                    </select>
                    <HiOutlineChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 pointer-events-none opacity-60" />
                  </div>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default Dashboard;
