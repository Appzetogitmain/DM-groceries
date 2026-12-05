import React, { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import Card from '@shared/components/ui/Card';
import Badge from '@shared/components/ui/Badge';
import Button from '@shared/components/ui/Button';
import Modal from '@shared/components/ui/Modal';
import {
    Wallet,
    ArrowUpRight,
    Clock,
    CheckCircle2,
    XCircle,
    History,
    Download,
    Building2,
    Info,
    ArrowRight,
    Search,
    AlertCircle
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { motion, AnimatePresence } from 'framer-motion';
import { BlurFade } from "@/components/ui/blur-fade";
import { sellerApi } from "../services/sellerApi";
import { toast } from "sonner";
import { useSellerEarnings } from "../context/SellerEarningsContext";
import Pagination from "@shared/components/ui/Pagination";
import { onWithdrawalUpdated } from "@core/services/orderSocket";
import { createSocketTokenReader } from "@core/utils/authStorage";
import { STORAGE_KEYS } from "@core/utils/storage";
import { useTranslation } from "react-i18next";
import { translateStatus, translateLedgerType, sellerLocale } from "../i18n/format";

const Withdrawals = () => {
    const { t } = useTranslation();
    const { earningsData: data, earningsLoading: loading, refreshEarnings } = useSellerEarnings();
    const navigate = useNavigate();
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [isOnHoldModalOpen, setIsOnHoldModalOpen] = useState(false);
    const [amount, setAmount] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [searchTerm, setSearchTerm] = useState('');
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(10);

    const [isLocked, setIsLocked] = useState(false);
    const [isCheckingPlan, setIsCheckingPlan] = useState(true);

    React.useEffect(() => {
        sellerApi.getCurrentSubscription().then(res => {
            if (res.data?.success) {
                const feats = res.data.result?.plan?.features || [];
                const normalizeCode = (code) => String(code || "").toUpperCase().replace(/[_ ]/g, "");
                // The backend requires MONEY_WITHDRAWAL
                const hasIt = feats.some(f => normalizeCode(f.code) === "MONEYWITHDRAWAL" && f.status === "ACTIVE");
                if (!hasIt) setIsLocked(true);
            } else {
                setIsLocked(true);
            }
        }).catch(() => {
            setIsLocked(true);
        }).finally(() => {
            setIsCheckingPlan(false);
        });
    }, []);

    const ledger = Array.isArray(data?.ledger) ? data.ledger : [];
    const withdrawalHistory = ledger.filter((row) => (row.type || '').toString() === 'Withdrawal');

    React.useEffect(() => {
        const getToken = createSocketTokenReader(STORAGE_KEYS.AUTH_SELLER);
        const unsubscribe = onWithdrawalUpdated(getToken, (payload) => {
            console.log("Withdrawal updated:", payload);
            refreshEarnings();
        });
        return unsubscribe;
    }, [refreshEarnings]);

    const filteredHistory = useMemo(() => {
        const term = searchTerm.toLowerCase();
        const result = withdrawalHistory.filter((item) => {
            const id = (item.id ?? item.ref ?? '').toString().toLowerCase();
            const status = (item.status ?? '').toString().toLowerCase();
            const method = (item.method ?? item.customer ?? '').toString().toLowerCase();
            const amount = Math.abs(Number(item.amount ?? 0)).toString();
            return (
                !term ||
                id.includes(term) ||
                status.includes(term) ||
                method.includes(term) ||
                amount.includes(term)
            );
        });
        // Reset page if out of range
        const totalPages = Math.max(1, Math.ceil(result.length / pageSize));
        if (page > totalPages) {
            setPage(1);
        }
        return result;
    }, [withdrawalHistory, searchTerm, page, pageSize]);

    const paginatedHistory = useMemo(() => {
        const start = (page - 1) * pageSize;
        const end = start + pageSize;
        return filteredHistory.slice(start, end);
    }, [filteredHistory, page, pageSize]);

    const handleDownloadReceipt = (item) => {
        const id = item.id || item.ref || item.reference || 'withdrawal';
        const lines = [];
        lines.push('Withdrawal Receipt');
        lines.push(`ID,${id}`);
        lines.push(`Status,${item.status ?? ''}`);
        lines.push(`Date,${item.date ?? ''}`);
        lines.push(`Time,${item.time ?? ''}`);
        lines.push(`Amount,₹${Math.abs(item.amount ?? 0).toLocaleString()}`);
        lines.push(`Method,${item.customer ?? 'Bank Transfer'}`);
        if (item.reason) {
            lines.push(`Reason,${item.reason}`);
        }
        const csvContent = lines.join('\n');
        const blob = new Blob(["\uFEFF" + csvContent], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `withdrawal-receipt-${id}.csv`;
        a.click();
        URL.revokeObjectURL(url);
        toast.success(t('sTxn.receiptDownloaded'));
    };

    const hasBankDetails = Boolean(
        data?.bankDetails?.accountNumber &&
        data.bankDetails.accountNumber.trim().length > 0
    );

    const handleGoToBankDetails = () => {
        setIsModalOpen(false);
        navigate('/seller/profile?edit=bank', { state: { editBank: true } });
    };

    const handleSubmitRequest = async (e) => {
        e.preventDefault();

        if (!hasBankDetails) {
            toast.error(t('sWithdraw.addBankFirst'));
            handleGoToBankDetails();
            return;
        }

        const settled = Number(data?.balances?.settledBalance ?? 0);
        const pending = Math.abs(Number(data?.balances?.pendingPayouts ?? 0));
        const available = Math.max(0, settled - pending);

        if (!amount || parseFloat(amount) <= 0 || parseFloat(amount) > available) {
            toast.error(t('sWithdraw.validAmount', { amount: available }));
            return;
        }

        try {
            setIsSubmitting(true);
            const response = await sellerApi.requestWithdrawal({ amount: parseFloat(amount) });
            if (response.data.success) {
                toast.success(t('sWithdraw.submitted'));
                setIsModalOpen(false);
                setAmount('');
                refreshEarnings();
            }
        } catch (error) {
            toast.error(error.response?.data?.message || t("sWithdraw.submitFailed"));
        } finally {
            setIsSubmitting(false);
        }
    };

    if (loading || isCheckingPlan) {
        return <div className="flex items-center justify-center h-screen font-black text-slate-600">{t("sWithdraw.loading")}</div>;
    }

    if (isLocked) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[60vh] bg-white rounded-2xl border border-slate-100 p-8 text-center space-y-6">
                <div className="h-24 w-24 bg-rose-50 rounded-full flex items-center justify-center mb-4">
                    <Wallet className="h-10 w-10 text-rose-500" />
                </div>
                <h2 className="text-2xl font-black text-slate-900">{t("sReturns.featureLocked")}</h2>
                <p className="text-slate-600 max-w-md mx-auto text-sm">
                    {t("sWithdraw.locked")}
                </p>
                <Button onClick={() => navigate('/seller/subscription')} className="px-8 py-3 bg-[#1A4516] hover:bg-[#133A10] text-white">
{t("sWithdraw.buySubscription")}
                </Button>
            </div>
        );
    }

    const balances = {
        available: Number(data.balances?.availableBalance ?? 0),
        onHold: Number(data.balances?.onHoldBalance ?? 0),
        pending: Math.abs(Number(data.balances?.pendingPayouts ?? 0)),
        lastWithdrawal: Math.abs(withdrawalHistory.find(w => w.status?.toUpperCase() === 'SETTLED')?.amount ?? 0),
    };

    return (
        <div className="space-y-8 pb-16 animate-in fade-in slide-in-from-bottom-4 duration-700">
            <BlurFade delay={0.1}>
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div>
                        <h1 className="text-2xl font-bold text-slate-800 flex items-center gap-3">
{t("sWithdraw.title")}
                            <div className="p-1.5 bg-emerald-50 rounded-lg">
                                <Wallet className="h-5 w-5 text-emerald-700" />
                            </div>
                        </h1>
                        <p className="text-slate-500 text-base mt-1 font-medium">{t("sWithdraw.subtitle")}</p>
                    </div>
                    <button
                        onClick={() => setIsModalOpen(true)}
                        className="px-6 py-3 bg-[#1A4516] hover:bg-[#133A10] text-white rounded-2xl text-xs font-bold uppercase tracking-wider transition-all shadow-xl active:scale-95 flex items-center gap-2 group"
                    >
                        <ArrowUpRight className="h-4 w-4 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
{t("sWithdraw.newRequest")}
                    </button>
                </div>
            </BlurFade>
 
            {/* Stats Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 max-w-[850px]">
                {[
                    { label: t('sWithdraw.availableBalance'), value: `₹${balances.available.toLocaleString()}`, icon: Wallet, color: 'emerald', sub: t('sWithdraw.readyToWithdraw'), path: '/seller/earnings' },
                    { label: t('sWithdraw.onHold'), value: `₹${balances.onHold.toLocaleString()}`, icon: Clock, color: 'blue', sub: t('sWithdraw.returnWindowOpen'), onClick: () => setIsOnHoldModalOpen(true) },
                    { label: t('sWithdraw.withdrawalPending'), value: `₹${balances.pending.toLocaleString()}`, icon: History, color: 'amber', sub: t('sWithdraw.awaitingApproval') },
                    { label: t('sWithdraw.lastWithdrawal'), value: `₹${balances.lastWithdrawal.toLocaleString()}`, icon: CheckCircle2, color: 'indigo', sub: t('sWithdraw.sentToBank') },
                ].map((stat, i) => (
                    <BlurFade key={i} delay={0.2 + i * 0.1}>
                        <Card 
                            className={`!p-0 border-none shadow-sm ring-1 ring-slate-100 hover:ring-[#1A4516]/20 transition-all bg-white group relative overflow-hidden ${(stat.path || stat.onClick) ? 'cursor-pointer' : ''}`}
                            onClick={() => stat.onClick ? stat.onClick() : (stat.path && navigate(stat.path))}
                        >
                            <div className="flex items-center gap-2.5 p-2.5 relative z-10">
                                <div className={cn(
                                    "h-9 w-9 rounded-full flex items-center justify-center shrink-0 shadow-sm transition-transform group-hover:scale-105",
                                    stat.color === 'emerald' ? 'bg-emerald-50 text-emerald-700' :
                                    stat.color === 'blue' ? 'bg-emerald-50 text-emerald-700' :
                                    stat.color === 'indigo' ? 'bg-emerald-50 text-emerald-700' : 
                                    'bg-amber-50 text-amber-700'
                                )}>
                                    <stat.icon className="h-4 w-4" />
                                </div>
                                <div className="flex-1 min-w-0">
                                    <p className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider truncate">{stat.label}</p>
                                    <h3 className="text-lg font-bold text-slate-800 leading-tight mt-0.5">{stat.value}</h3>
                                    <p className="text-[9px] font-medium text-slate-400 mt-0.5 flex items-center gap-1 uppercase">
                                        <span className="w-0.5 h-2 rounded-full bg-slate-200" />
                                        {stat.sub}
                                    </p>
                                </div>
                            </div>
                        </Card>
                    </BlurFade>
                ))}
            </div>
 
            {/* History Table */}
            <BlurFade delay={0.5}>
                <Card className="border-none shadow-xl ring-1 ring-slate-100 overflow-hidden bg-white rounded-3xl">
                    <div className="p-4 sm:p-6 border-b border-slate-50 flex flex-col md:flex-row justify-between items-center gap-3 sm:gap-4">
                        <h2 className="text-base sm:text-lg font-bold text-slate-800 flex items-center gap-2">
                            <History className="h-5 w-5 text-[#1A4516]" />
{t("sWithdraw.history")}
                        </h2>
                        <div className="relative w-full md:w-64 group">
                            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-500 group-focus-within:text-[#1A4516] transition-colors" />
                            <input
                                type="text"
                                placeholder={t("sWithdraw.searchPh")}
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                                className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border-none rounded-xl text-xs font-semibold outline-none focus:ring-2 focus:ring-[#1A4516]/10 transition-all"
                            />
                        </div>
                    </div>
                    <div className="overflow-x-auto">
                        <table className="w-full text-left min-w-[640px]">
                            <thead>
                                <tr className="bg-slate-50/50 border-b border-slate-100">
                                    <th className="px-8 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">{t("sWithdraw.requestDetails")}</th>
                                    <th className="px-8 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">{t("common.amount")}</th>
                                    <th className="px-8 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider text-center">{t("common.status")}</th>
                                    <th className="px-8 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider text-right">{t("sWithdraw.method")}</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-50">
                                {filteredHistory.length === 0 ? (
                                    <tr>
                                        <td colSpan={4} className="px-8 py-12 text-center text-slate-600 text-sm font-medium">
                                            {withdrawalHistory.length === 0 ? t("sWithdraw.none") : t("sWithdraw.noMatches")}
                                        </td>
                                    </tr>
                                ) : paginatedHistory.map((item, idx) => (
                                    <tr key={item.id || item.ref || item.reference || `wd-${idx}`} className="group hover:bg-slate-50/50 transition-all">
                                        <td className="px-8 py-5">
                                            <p className="text-sm font-black text-slate-900">{item.id}</p>
                                            <p className="text-xs font-bold text-slate-600 mt-0.5 uppercase tracking-tighter">{item.date} • {item.time}</p>
                                        </td>
                                        <td className="px-8 py-5">
                                            <p className="text-sm font-black text-slate-900">₹{Math.abs(item.amount).toLocaleString()}</p>
                                        </td>
                                        <td className="px-8 py-5 text-center">
                                            <Badge
                                                variant={item.status === 'Settled' ? 'success' : (item.status === 'Pending' || item.status === 'Processing') ? 'warning' : 'danger'}
                                                className="text-[8px] font-black px-2.5 py-0.5 uppercase tracking-widest rounded-lg"
                                            >
                                                {item.status === 'Settled' ? <CheckCircle2 className="h-3 w-3 mr-1" /> : (item.status === 'Pending' || item.status === 'Processing') ? <Clock className="h-3 w-3 mr-1" /> : <XCircle className="h-3 w-3 mr-1" />}
                                                {translateStatus(t, item.status)}
                                            </Badge>
                                            {item.reason && <p className="text-[9px] text-rose-500 font-bold mt-1 uppercase italic">{item.reason}</p>}
                                        </td>
                                        <td className="px-8 py-5 text-right">
                                            <p className="text-xs font-bold text-slate-600">{item.customer}</p>
                                            <button
                                                type="button"
                                                onClick={() => handleDownloadReceipt(item)}
                                                className="text-[10px] font-black text-brand-500 hover:text-brand-600 mt-1 uppercase tracking-widest flex items-center gap-1 justify-end ml-auto"
                                            >
                                                Receipt <Download className="h-3 w-3" />
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>

                    {filteredHistory.length > 0 && (
                        <div className="p-4 sm:p-5 border-t border-slate-50 bg-slate-50/40">
                            <Pagination
                                page={page}
                                totalPages={Math.max(1, Math.ceil(filteredHistory.length / pageSize))}
                                total={filteredHistory.length}
                                pageSize={pageSize}
                                onPageChange={(newPage) => setPage(newPage)}
                                onPageSizeChange={(newSize) => {
                                    setPageSize(newSize);
                                    setPage(1);
                                }}
                                loading={loading}
                            />
                        </div>
                    )}
                </Card>
            </BlurFade>

            {/* Request Modal */}
            <Modal
                isOpen={isModalOpen}
                onClose={() => !isSubmitting && setIsModalOpen(false)}
                title={t("sWithdraw.requestWithdrawal")}
            >
                <form onSubmit={handleSubmitRequest} className="space-y-6 py-4">
                    <div className="bg-slate-50 p-6 rounded-2xl border border-slate-100 flex items-center justify-between">
                        <div>
                            <p className="text-xs font-black text-slate-600 uppercase tracking-widest mb-1">{t("sEarnings.available")}</p>
                            <h4 className="text-2xl font-black text-brand-600">₹{balances.available.toLocaleString()}</h4>
                        </div>
                        <div className="h-12 w-12 bg-white rounded-xl flex items-center justify-center shadow-sm">
                            <Info className="h-6 w-6 text-slate-300" />
                        </div>
                    </div>

                    <div className="space-y-4">
                        <div>
                            <label className="text-xs font-black text-slate-600 uppercase tracking-widest mb-2 block ml-1">{t("sWithdraw.enterAmount")}</label>
                            <div className="relative group">
                                <span className="absolute left-5 top-1/2 -translate-y-1/2 text-2xl font-black text-slate-300 group-focus-within:text-brand-500 transition-colors">₹</span>
                                <input
                                    type="number"
                                    value={amount}
                                    onChange={(e) => setAmount(e.target.value)}
                                    placeholder="0.00"
                                    className="w-full pl-12 pr-6 py-4 bg-white ring-1 ring-slate-200 focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500 rounded-2xl text-xl font-black outline-none transition-all placeholder:text-slate-200"
                                />
                            </div>
                        </div>

                        <div
                            role="button"
                            tabIndex={0}
                            onClick={handleGoToBankDetails}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    handleGoToBankDetails();
                                }
                            }}
                            className={cn(
                                "p-4 rounded-2xl border transition-all cursor-pointer group select-none",
                                hasBankDetails
                                    ? "bg-brand-50/50 border-brand-100/50 hover:bg-brand-50 hover:border-brand-300"
                                    : "bg-amber-50/70 border-amber-200 hover:bg-amber-100/80 hover:border-amber-300"
                            )}
                            title={hasBankDetails ? t("sWithdraw.viewBankTitle") : t("sWithdraw.addBankTitle")}
                        >
                            <div className="flex items-center justify-between mb-2">
                                <p className={cn(
                                    "text-[10px] font-black uppercase tracking-widest",
                                    hasBankDetails ? "text-brand-600" : "text-amber-800"
                                )}>
{t("sWithdraw.destination")}
                                </p>
                                <span className={cn(
                                    "text-[10px] font-bold flex items-center gap-1 transition-colors",
                                    hasBankDetails
                                        ? "text-brand-700 group-hover:text-brand-900"
                                        : "text-amber-800 underline group-hover:text-amber-950 font-black"
                                )}>
                                    {hasBankDetails ? t("sWithdraw.editInProfile") : t("sWithdraw.addBankDetails")}
                                    <ArrowRight className="h-3 w-3 group-hover:translate-x-0.5 transition-transform" />
                                </span>
                            </div>

                            <div className="flex items-center gap-4">
                                <div className={cn(
                                    "h-10 w-10 rounded-xl flex items-center justify-center shadow-sm transition-transform group-hover:scale-105",
                                    hasBankDetails ? "bg-white text-brand-500" : "bg-amber-100 text-amber-700"
                                )}>
                                    <Building2 className="h-5 w-5" />
                                </div>
                                <div className="flex-1 min-w-0">
                                    <p className="text-xs font-black text-slate-900 uppercase truncate">
                                        {data?.bankDetails?.bankName || 'No Bank Added'}
                                    </p>
                                    <div className="flex flex-col gap-0.5 mt-1">
                                        {hasBankDetails ? (
                                            <>
                                                <p className="text-[10px] font-bold text-slate-600 uppercase tracking-tighter">
                                                    A/C: {data.bankDetails.accountNumber}
                                                </p>
                                                <p className="text-[10px] font-bold text-slate-600 uppercase tracking-tighter">
                                                    IFSC: {data.bankDetails.ifscCode || 'N/A'}
                                                </p>
                                            </>
                                        ) : (
                                            <p className="text-[10px] font-bold text-amber-700 uppercase tracking-tighter">
{t("sWithdraw.clickAddBank")}
                                            </p>
                                        )}
                                        {data?.bankDetails?.accountHolderName && (
                                            <p className="text-[9px] font-semibold text-slate-400 uppercase tracking-tighter mt-0.5 truncate">
                                                NAME: {data.bankDetails.accountHolderName}
                                            </p>
                                        )}
                                    </div>
                                </div>
                                <div className={cn(
                                    "h-8 w-8 rounded-full flex items-center justify-center transition-all shadow-sm shrink-0",
                                    hasBankDetails
                                        ? "bg-white text-slate-400 group-hover:bg-brand-500 group-hover:text-white"
                                        : "bg-amber-200 text-amber-900 group-hover:bg-amber-500 group-hover:text-white"
                                )}>
                                    <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                                </div>
                            </div>
                        </div>

                        {!hasBankDetails && (
                            <div className="p-3 bg-amber-50 border border-amber-200/80 rounded-xl flex items-start gap-2.5 text-amber-900 text-xs">
                                <AlertCircle className="h-4 w-4 text-amber-600 mt-0.5 shrink-0" />
                                <div className="flex-1">
                                    <p className="font-bold text-[11px] uppercase tracking-wide text-amber-900">
{t("sWithdraw.bankRequired")}
                                    </p>
                                    <p className="text-[11px] text-amber-700 mt-0.5">
{t("sWithdraw.bankRequiredBody")}
                                    </p>
                                    <button
                                        type="button"
                                        onClick={handleGoToBankDetails}
                                        className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-black text-amber-900 underline hover:text-amber-950"
                                    >
                                        Go to Bank Details in Profile <ArrowRight className="h-3 w-3" />
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>

                    <div className="flex flex-col gap-3 pt-4">
                        <button
                            type="submit"
                            disabled={isSubmitting || !hasBankDetails}
                            className={cn(
                                "w-full py-4 rounded-2xl font-black text-xs uppercase tracking-widest shadow-xl flex items-center justify-center gap-2 transition-all",
                                hasBankDetails
                                    ? "bg-slate-900 text-white hover:bg-slate-800 active:scale-95"
                                    : "bg-slate-200 text-slate-400 cursor-not-allowed shadow-none"
                            )}
                        >
                            {isSubmitting ? (
                                <div className="h-4 w-4 border-2 border-white/20 border-t-white rounded-full animate-spin" />
                            ) : !hasBankDetails ? (
                                'ADD BANK DETAILS TO SUBMIT'
                            ) : (
                                'SUBMIT REQUEST'
                            )}
                        </button>
                        <button
                            type="button"
                            onClick={() => setIsModalOpen(false)}
                            className="w-full py-2 text-xs font-black text-slate-600 uppercase tracking-widest hover:text-slate-600 transition-colors"
                        >
{t("sWithdraw.keepFunds")}
                        </button>
                    </div>
                </form>
            </Modal>

            {/* On Hold Details Modal */}
            <Modal
                isOpen={isOnHoldModalOpen}
                onClose={() => setIsOnHoldModalOpen(false)}
                title={t("sWithdraw.onHoldDetails")}
                className="max-w-2xl"
            >
                <div className="p-1">
                    <p className="text-sm text-slate-500 mb-4">
{t("sWithdraw.onHoldBody")}
                    </p>
                    <div className="overflow-x-auto max-h-[60vh] overflow-y-auto">
                        <table className="w-full text-left min-w-[500px]">
                            <thead className="sticky top-0 bg-white">
                                <tr className="bg-slate-50 border-b border-slate-100">
                                    <th className="px-4 py-3 text-xs font-bold text-slate-500 uppercase tracking-wider">{t("sEarnings.orderRef")}</th>
                                    <th className="px-4 py-3 text-xs font-bold text-slate-500 uppercase tracking-wider">{t("common.amount")}</th>
                                    <th className="px-4 py-3 text-xs font-bold text-slate-500 uppercase tracking-wider text-right">{t("sWithdraw.releaseTime")}</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-50">
                                {ledger.filter(row => row.type === 'Order Payment' && row.status === 'Pending').length === 0 ? (
                                    <tr>
                                        <td colSpan={3} className="px-4 py-8 text-center text-slate-600 text-sm font-medium">
{t("sWithdraw.noHold")}
                                        </td>
                                    </tr>
                                ) : ledger.filter(row => row.type === 'Order Payment' && row.status === 'Pending').map((item, idx) => {
                                    let releaseText = 'Pending';
                                    if (item.releaseTime) {
                                        const releaseDate = new Date(item.releaseTime);
                                        if (releaseDate > new Date()) {
                                            const diffMs = releaseDate - new Date();
                                            const hours = Math.floor(diffMs / (1000 * 60 * 60));
                                            const mins = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
                                            releaseText = `in ${hours}h ${mins}m`;
                                        } else {
                                            releaseText = 'Releasing soon';
                                        }
                                    }

                                    return (
                                        <tr key={item.id || idx} className="hover:bg-slate-50/50 transition-all">
                                            <td className="px-4 py-4">
                                                <p className="text-sm font-black text-slate-900">{item.ref}</p>
                                                <p className="text-[10px] font-bold text-slate-500 mt-0.5 uppercase">{item.date}</p>
                                            </td>
                                            <td className="px-4 py-4 text-sm font-black text-brand-600">
                                                ₹{item.amount.toLocaleString()}
                                            </td>
                                            <td className="px-4 py-4 text-right">
                                                <Badge variant="warning" className="text-[10px] px-2 py-0.5 rounded-lg whitespace-nowrap inline-flex items-center">
                                                    <Clock className="h-3 w-3 mr-1" />
                                                    {releaseText}
                                                </Badge>
                                                {item.releaseTime && (
                                                    <p className="text-[10px] font-semibold text-slate-400 mt-1 uppercase">
                                                        {new Date(item.releaseTime).toLocaleString(sellerLocale(), { dateStyle: 'short', timeStyle: 'short' })}
                                                    </p>
                                                )}
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                    <div className="mt-4 pt-4 border-t border-slate-100 flex justify-end">
                        <button
                            type="button"
                            onClick={() => setIsOnHoldModalOpen(false)}
                            className="px-6 py-2 bg-slate-900 text-white rounded-xl text-xs font-bold uppercase tracking-wider hover:bg-slate-800 transition-colors"
                        >
{t("common.close")}
                        </button>
                    </div>
                </div>
            </Modal>
        </div>
    );
};

export default Withdrawals;
