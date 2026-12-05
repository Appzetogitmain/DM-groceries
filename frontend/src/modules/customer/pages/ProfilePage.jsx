import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
    User, MapPin, Package, Wallet, ChevronRight,
    LogOut, Heart, HelpCircle, Bell, Users, Settings, Edit2, Gift, ListOrdered
} from 'lucide-react';
import { useAuth } from '@core/context/AuthContext';
import { useSettings } from '@core/context/SettingsContext';
import { customerApi } from '../services/customerApi';
import { toast } from 'sonner';

import Button from '@/shared/components/ui/Button';
import ConfirmDialog from '@/shared/components/ui/ConfirmDialog';
import { useConfirmDialog } from '@/shared/hooks/useConfirmDialog';
import { useTranslation } from 'react-i18next';

const ProfilePage = () => {
    const navigate = useNavigate();
    const { user, logout, refreshUser } = useAuth();
    const { settings } = useSettings();
    const appName = settings?.appName || 'App';
    const confirm = useConfirmDialog();
    const { t } = useTranslation();

    useEffect(() => {
        refreshUser?.();
    }, []);

    const [avatarError, setAvatarError] = useState(false);

    useEffect(() => {
        setAvatarError(false);
    }, [user?.avatar]);

    const formatIndiaPhone = (value) => {
        const raw = String(value || '').trim();
        if (!raw) return '';
        if (raw.startsWith('+91')) return raw.replace(/^\+91[\s-]*/, '');
        if (raw.startsWith('91') && raw.length >= 12) return raw.replace(/^91[\s-]*/, '');
        return raw;
    };

    const promptDeleteAccount = () => {
        confirm.open({
            title: t('settings.deleteAccount'),
            message: t('settings.deleteAccountConfirm'),
            confirmLabel: t('settings.deleteAccount'),
            cancelLabel: t('common.cancel'),
            onConfirm: async () => {
                try {
                    await customerApi.deleteAccount();
                    toast.success(t('settings.accountDeleted'));
                    logout();
                } catch (error) {
                    toast.error(t('settings.accountDeleteFailed'));
                    console.error("Delete account error:", error);
                    throw error;
                }
            }
        });
    };

    const promptLogout = () => {
        confirm.open({
            title: t('settings.logoutTitle'),
            message: t('settings.logoutConfirm'),
            confirmLabel: t('settings.logoutTitle'),
            cancelLabel: t('common.cancel'),
            onConfirm: () => {
                logout();
            }
        });
    };

    return (
        <div className="min-h-screen bg-white font-sans pb-20">
            {/* Top Green Header */}
            <div className="bg-[#1A4516] pt-12 pb-20 px-6 text-white relative">
                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-4 flex-1 min-w-0 pr-2">
                        <Link 
                            to="/user/profile/edit" 
                            className="h-16 w-16 rounded-full bg-white/20 p-1 shrink-0 block hover:opacity-90 active:scale-95 transition-all"
                            title={t('profile.editProfile')}
                        >
                            <div className="h-full w-full rounded-full bg-white flex items-center justify-center overflow-hidden text-[#1A4516]">
                                {user?.avatar && !avatarError ? (
                                    <img 
                                        src={user.avatar} 
                                        alt={user?.name || t('profile.customerProfile')} 
                                        className="h-full w-full object-cover" 
                                        onError={() => setAvatarError(true)}
                                    />
                                ) : (
                                    <User size={28} />
                                )}
                            </div>
                        </Link>
                        <div className="flex-1 min-w-0">
                            <h2 className="text-[17px] leading-tight font-bold tracking-tight flex items-center flex-wrap gap-1">
                                {t('profile.greeting', { name: user?.name || t('profile.customer') })} <span>👋</span>
                            </h2>
                            <p className="text-white/80 text-sm mt-0.5 font-medium truncate">{formatIndiaPhone(user?.phone) || '98765 43210'}</p>
                            {user?.email ? (
                                <p className="text-white/70 text-xs mt-0.5 font-medium truncate">{user.email}</p>
                            ) : null}
                            {user?.bio ? (
                                <p className="text-white/70 text-xs mt-0.5 font-normal italic line-clamp-1">{user.bio}</p>
                            ) : null}
                        </div>
                    </div>
                    <Link to="/user/profile/edit" className="text-white hover:bg-white/10 p-2 rounded-full transition-colors shrink-0">
                        <Edit2 size={22} />
                    </Link>
                </div>
            </div>

            {/* Overlapping White Container */}
            <div className="bg-white rounded-t-[2.5rem] px-5 pt-8 pb-12 -mt-10 relative z-20 min-h-screen shadow-[0_-8px_30px_rgba(0,0,0,0.08)]">
                <div className="max-w-2xl mx-auto">
                    <div className="px-2 mb-4">
                        <h3 className="font-extrabold text-[#1A4516] text-lg">{t('profile.myAccount')}</h3>
                    </div>
                    <div className="space-y-1">
                        <MenuItem icon={Package} label={t('profile.myOrders')} path="/user/orders" />
                        <MenuItem icon={ListOrdered} label={t('profile.myLists')} path="/user/lists" />
                        <MenuItem icon={MapPin} label={t('profile.myAddresses')} path="/user/addresses" />
                        <MenuItem icon={Wallet} label={t('profile.myWallet')} rightText={`₹${user?.walletBalance || 0}`} path="/user/wallet" />
                        <MenuItem icon={Gift} label={t('profile.myRewards')} path="/user/rewards" />
                        <MenuItem icon={Heart} label={t('profile.myWishlist')} path="/user/wishlist" />
                        <MenuItem icon={Bell} label={t('profile.notifications')} path="/user/notifications" />
                        <MenuItem icon={HelpCircle} label={t('profile.helpSupport')} path="/user/help" />
                        <MenuItem icon={Settings} label={t('settings.title')} path="/user/settings" />
                    </div>

                    <div className="pt-6 space-y-3">
                        <Button
                            onClick={promptDeleteAccount}
                            variant="outline"
                            className="w-full border-red-200 text-red-600 hover:bg-red-50 hover:text-red-700 py-6 rounded-2xl font-bold flex items-center justify-center text-sm shadow-sm"
                        >
                            <LogOut size={20} className="mr-2" /> {t('settings.deleteAccount')}
                        </Button>
                        <Button
                            onClick={promptLogout}
                            variant="outline"
                            className="w-full border-gray-200 text-gray-700 hover:bg-gray-50 hover:text-gray-900 py-6 rounded-2xl font-bold flex items-center justify-center text-sm shadow-sm"
                        >
                            <LogOut size={20} className="mr-2" /> {t('common.logout')}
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
                
                    <div className="text-center pt-8 pb-4">
                        <p className="text-xs text-slate-400 font-medium">{t('profile.version', { version: '2.4.0' })} - {appName}</p>
                    </div>
                </div>
            </div>
        </div>
    );
};

const MenuItem = ({ icon: Icon, label, rightText, onClick, path }) => {
    const content = (
        <div className="flex items-center justify-between py-3.5 px-4 hover:bg-[#F5FBF5] rounded-2xl transition-colors cursor-pointer group">
            <div className="flex items-center gap-4">
                <Icon size={20} className="text-slate-500 group-hover:text-[#1A4516] transition-colors" />
                <span className="text-sm font-bold text-slate-700 group-hover:text-[#1A4516] transition-colors">{label}</span>
            </div>
            <div className="flex items-center gap-2">
                {rightText && <span className="text-sm font-black text-[#1A4516]">{rightText}</span>}
                <ChevronRight size={18} className="text-slate-300 group-hover:translate-x-0.5 group-hover:text-[#1A4516] transition-all" />
            </div>
        </div>
    );

    if (path) {
        return <Link to={path} className="block">{content}</Link>;
    }
    
    return <div onClick={onClick} className="block">{content}</div>;
};

export default ProfilePage;
