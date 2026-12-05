import React, { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Search, ShoppingCart, Heart, User, Menu, MapPin } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useWishlist } from '../../context/WishlistContext';
import { useCart } from '../../context/CartContext';
import { useLocation as useAppLocation } from "../../context/LocationContext";
import { useSettings } from '@core/context/SettingsContext';
import LocationDrawer from '../shared/LocationDrawer';
import { cn } from '@/lib/utils';
import { useTranslation } from 'react-i18next';
import { translateEta } from '../../i18n/format';

import useLocalizedLocationName from '../../i18n/useLocalizedLocation';
const Header = () => {
    const { settings } = useSettings();
    const { t } = useTranslation();
    const { count: wishlistCount } = useWishlist();
    const { cartCount } = useCart();
    const location = useLocation();
    const isCheckoutPage = location.pathname === '/checkout' || location.pathname === '/user/checkout';
    const isPackagesPage = location.pathname.startsWith('/user/packages') || location.pathname.startsWith('/packages');
    const [isLocationOpen, setIsLocationOpen] = useState(false);
    const { currentLocation, refreshLocation } = useAppLocation();
    const displayLocationName = useLocalizedLocationName(currentLocation);

    // Search placeholder animation
    const [searchPlaceholder, setSearchPlaceholder] = useState(() => `${t('header.searchPrefix')} `);
    const [typingState, setTypingState] = useState({
        textIndex: 0,
        charIndex: 0,
        isDeleting: false,
        isPaused: false
    });

    const staticText = `${t('header.searchPrefix')} `;
    const translatedPhrases = t('header.searchPhrases', { returnObjects: true });
    const typingPhrases = (Array.isArray(translatedPhrases) && translatedPhrases.length ? translatedPhrases : ['bread', 'milk', 'chocolate', 'eggs', 'chips']).map((p) => `"${p}"`);

    React.useEffect(() => {
        const { textIndex, charIndex, isDeleting, isPaused } = typingState;
        const currentPhrase = typingPhrases[textIndex % typingPhrases.length];

        if (isPaused) {
            const timeout = setTimeout(() => {
                setTypingState(prev => ({ ...prev, isPaused: false, isDeleting: true }));
            }, 2000); // Pause after full phrase
            return () => clearTimeout(timeout);
        }

        const timeout = setTimeout(() => {
            if (!isDeleting) {
                // Typing
                if (charIndex < currentPhrase.length) {
                    setSearchPlaceholder(staticText + currentPhrase.substring(0, charIndex + 1));
                    setTypingState(prev => ({ ...prev, charIndex: prev.charIndex + 1 }));
                } else {
                    // Finished typing
                    setTypingState(prev => ({ ...prev, isPaused: true }));
                }
            } else {
                // Deleting
                if (charIndex > 0) {
                    setSearchPlaceholder(staticText + currentPhrase.substring(0, charIndex - 1));
                    setTypingState(prev => ({ ...prev, charIndex: prev.charIndex - 1 }));
                } else {
                    // Finished deleting
                    setTypingState(prev => ({
                        ...prev,
                        isDeleting: false,
                        textIndex: (prev.textIndex + 1) % typingPhrases.length
                    }));
                }
            }
        }, isDeleting ? 50 : 100);

        return () => clearTimeout(timeout);
    }, [typingState]);

    return (
        <header className="absolute top-4 md:top-8 left-0 right-0 z-[200] px-4">
            <div className="container mx-auto max-w-6xl">
                {/* Mobile Top Row: Location & Profile */}
                <div className="md:hidden flex items-center justify-between mb-4 px-2 animate-in slide-in-from-top duration-500">
                    <button
                        type="button"
                        data-lenis-prevent
                        data-lenis-prevent-touch
                        onClick={() => {
                            refreshLocation();
                            setIsLocationOpen(true);
                        }}
                        className="flex items-center gap-3 cursor-pointer active:scale-95 transition-transform border-0 bg-transparent p-0 text-left"
                    >
                        <div className={cn(
                            "h-10 w-10 rounded-2xl flex items-center justify-center shadow-sm backdrop-blur-md transition-colors",
                            isPackagesPage
                                ? "bg-white border border-slate-200 text-[#1A4516] shadow-sm"
                                : "bg-white/20 border border-white/30 text-white"
                        )}>
                            <MapPin size={22} className={cn("fill-current", isPackagesPage ? "text-[#1A4516]" : "text-white")} />
                        </div>
                        <div className="flex flex-col leading-tight">
                            <span className={cn(
                                "text-[10px] font-black uppercase tracking-widest flex items-center gap-1",
                                isPackagesPage ? "text-slate-600" : "text-white/80"
                            )}>
                                <svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 24 24" fill={isPackagesPage ? "#1A4516" : "white"} stroke={isPackagesPage ? "#1A4516" : "white"} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" /></svg>
                                {translateEta(t, currentLocation.time)}
                            </span>
                            <div className={cn(
                                "flex items-center gap-1 font-black text-base",
                                isPackagesPage ? "text-slate-900" : "text-white"
                            )}>
                                <span className="max-w-[150px] truncate">{displayLocationName}</span> <span className={cn("text-[10px]", isPackagesPage ? "text-slate-500" : "opacity-70")}>▼</span>
                            </div>
                        </div>
                    </button>
                    <div className="flex items-center gap-2">
                        <Link
                            to="/user/wishlist"
                            aria-label={t('nav.wishlist')}
                            className={cn(
                                "relative flex items-center justify-center p-2.5 rounded-2xl shadow-sm active:scale-95 transition-transform backdrop-blur-md",
                                isPackagesPage
                                    ? "bg-white border border-slate-200 text-slate-700 hover:text-slate-900 shadow-sm"
                                    : "bg-white/20 border border-white/30 text-white"
                            )}
                        >
                            <Heart size={20} />
                            {wishlistCount > 0 && (
                                <span className="absolute -top-1 -right-1 min-w-[18px] h-4.5 px-1 rounded-full bg-red-500 text-white text-[10px] font-black flex items-center justify-center border-2 border-white shadow-sm">
                                    {wishlistCount}
                                </span>
                            )}
                        </Link>
                        <Link
                            to="/user/checkout"
                            aria-label={t('nav.cart')}
                            className={cn(
                                "relative flex items-center justify-center p-2.5 rounded-2xl shadow-sm active:scale-95 transition-transform backdrop-blur-md",
                                isPackagesPage
                                    ? "bg-white border border-slate-200 text-slate-700 hover:text-slate-900 shadow-sm"
                                    : "bg-white/20 border border-white/30 text-white"
                            )}
                        >
                            <ShoppingCart size={20} />
                            {cartCount > 0 && (
                                <span className="absolute -top-1 -right-1 min-w-[18px] h-4.5 px-1 rounded-full bg-yellow-400 text-brand-900 text-[10px] font-black flex items-center justify-center border-2 border-brand-800 shadow-sm animate-in zoom-in duration-300">
                                    {cartCount}
                                </span>
                            )}
                        </Link>
                    </div>
                </div>

                {/* Main Header Capsule */}
                <div className={cn(
                    "px-4 md:px-8 h-18 bg-white/95 backdrop-blur-sm rounded-full shadow-2xl flex items-center justify-between border",
                    isPackagesPage ? "border-slate-200/90 shadow-lg md:shadow-xl" : "border-white/20"
                )}>
                    {/* Logo */}
                    <div className={cn(
                        "flex items-center gap-6 mr-4 md:mr-12",
                        isPackagesPage && "w-full md:w-auto justify-between md:justify-start mr-0 md:mr-12"
                    )}>
                        <Link to="/user" className="flex items-center gap-1">
                            <span className="text-2xl md:text-3xl font-black tracking-tight" style={{ color: settings?.primaryColor || 'var(--primary)' }}>{settings?.appName || 'App'}</span>
                        </Link>
                        {isPackagesPage && (
                            <span className="md:hidden inline-flex items-center gap-1 px-3 py-1 rounded-full text-[11px] font-black uppercase tracking-wider bg-emerald-50 text-emerald-900 border border-emerald-200">
                                {t('header.combosAndPacks')}
                            </span>
                        )}

                        {/* Location Selector (Desktop ONLY) */}
                        <button
                            type="button"
                            data-lenis-prevent
                            data-lenis-prevent-touch
                            onClick={() => {
                                refreshLocation();
                                setIsLocationOpen(true);
                            }}
                            className="hidden md:flex items-center gap-2 pl-6 border-l border-slate-200 cursor-pointer active:scale-95 transition-transform border-0 bg-transparent p-0"
                        >
                            <div className="flex flex-col items-start leading-none group">
                                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-0.5 group-hover:text-[var(--primary)] transition-colors">
                                    {t('header.deliveryIn', { time: translateEta(t, currentLocation.time) })}
                                </span>
                                <div className="flex items-center gap-1 font-bold text-slate-700 text-sm group-hover:text-[var(--primary)] transition-colors">
                                    <span className="max-w-[150px] truncate">{displayLocationName}</span> <MapPin size={14} className="fill-current" />
                                </div>
                            </div>
                        </button>
                    </div>

                    {/* Desktop Navigation */}
                    <nav className="hidden md:flex items-center gap-6">
                        <Link to="/user" className="text-sm font-medium transition-colors hover:text-[var(--primary)]">{t('nav.home')}</Link>

                        <Link to="/user/categories" className="text-sm font-medium transition-colors hover:text-[var(--primary)]">{t('nav.categories')}</Link>
                        <Link to="/user/offers" className="text-sm font-medium transition-colors hover:text-[var(--primary)]">{t('nav.offers')}</Link>
                    </nav>

                    {/* Search Bar - Hidden on checkout page and packages page */}
                    {!isCheckoutPage && !isPackagesPage && (
                        <div className="flex-1 flex items-center max-w-sm ml-4 md:ml-8 mr-4 md:mr-8">
                            <div className="relative w-full">
                                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                                <input
                                    type="search"
                                    placeholder={searchPlaceholder}
                                    className="w-full rounded-full border-none bg-slate-100/50 md:bg-white md:border md:border-slate-200 pl-10 pr-4 py-2.5 text-sm focus:ring-2 focus:ring-primary transition-all outline-none"
                                />
                            </div>
                        </div>
                    )}

                    {/* Desktop Right Icons */}
                    <div className="hidden md:flex items-center gap-4">
                        <Link to="/user/wishlist" className="relative flex items-center justify-center p-2 hover:bg-slate-50 rounded-full transition-colors group">
                            <Heart className="h-6 w-6 text-slate-600 group-hover:text-[var(--primary)] transition-colors" />
                            {wishlistCount > 0 && (
                                <span className="absolute top-0 right-0 h-5 w-5 rounded-full bg-primary text-[10px] font-bold text-white flex items-center justify-center border-2 border-white shadow-sm animate-in zoom-in duration-300">
                                    {wishlistCount}
                                </span>
                            )}
                        </Link>

                        <Link to="/user/checkout" id="header-cart-icon" className="relative flex items-center justify-center p-2 hover:bg-slate-50 rounded-full transition-colors group">
                            <ShoppingCart className="h-6 w-6 text-slate-600 group-hover:text-[var(--primary)] transition-colors" />
                            {cartCount > 0 && (
                                <span className="absolute top-0 right-0 h-5 w-5 rounded-full bg-primary text-[10px] font-bold text-white flex items-center justify-center border-2 border-white shadow-sm animate-in zoom-in duration-300">
                                    {cartCount}
                                </span>
                            )}
                        </Link>

                        <Link to="/user/profile" className="flex items-center justify-center">
                            <User className="h-6 w-6 text-slate-600 hover:text-[var(--primary)] transition-colors" />
                        </Link>
                    </div>
                </div>
            </div>

            {/* Location Selection Drawer */}
            <LocationDrawer
                isOpen={isLocationOpen}
                onClose={() => setIsLocationOpen(false)}
            />
        </header>
    );
};

export default Header;

