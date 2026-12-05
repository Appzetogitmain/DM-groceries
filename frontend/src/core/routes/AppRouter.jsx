import React, { lazy, useMemo, useEffect, useState, Suspense } from 'react';
import { createBrowserRouter, RouterProvider, Outlet, Navigate, useLocation } from 'react-router-dom';
import ProtectedRoute from '../guards/ProtectedRoute';
import RoleGuard from '../guards/RoleGuard';
import { UserRole } from '../constants/roles';
import RootErrorBoundary from '../../shared/components/RootErrorBoundary';
import { setActiveRole, ROLES } from '../auth/activeRoleStore';
import { isFlutterWebView, subscribeNativeBridgeReady } from '../utils/deviceUtils';

// Providers for Customer Module
import { WishlistProvider } from '../../modules/customer/context/WishlistContext';
import { CartProvider } from '../../modules/customer/context/CartContext';
import { CartAnimationProvider } from '../../modules/customer/context/CartAnimationContext';
import { ProductDetailProvider } from '../../modules/customer/context/ProductDetailContext';
import { LocationProvider } from '../../modules/customer/context/LocationContext';
import ScrollToTop from '../../modules/customer/components/shared/ScrollToTop';
import CustomerLanguageProvider from '../../modules/customer/i18n/CustomerLanguageProvider';
import SellerLanguageProvider from '../../modules/seller/i18n/SellerLanguageProvider';
import DeliveryLanguageProvider from '../../modules/delivery/i18n/DeliveryLanguageProvider';

// Public Pages
import Auth from '../../modules/seller/pages/Auth';
import ApplicationPending from '../../modules/seller/pages/ApplicationPending';
import AdminAuth from '../../modules/admin/pages/AdminAuth';
import DeliveryAuth from '../../modules/delivery/pages/DeliveryAuth';
import CustomerAuth from '../../modules/customer/pages/CustomerAuth';
import LandingPage from '../../pages/LandingPage';
import JoinUsPage from '../../pages/JoinUsPage';
import ContactPage from '../../pages/ContactPage';

// Customer Pages (lazy-loaded)
const Home = lazy(() => import('../../modules/customer/pages/Home'));
const CategoriesPage = lazy(() => import('../../modules/customer/pages/CategoriesPage'));
const PackagesPage = lazy(() => import('../../modules/customer/pages/PackagesPage'));
const MyListsPage = lazy(() => import('../../modules/customer/pages/MyListsPage'));
const CreateListPage = lazy(() => import('../../modules/customer/pages/CreateListPage'));
const CategoryProductsPage = lazy(() => import('../../modules/customer/pages/CategoryProductsPage'));
const WishlistPage = lazy(() => import('../../modules/customer/pages/WishlistPage'));
const OffersPage = lazy(() => import('../../modules/customer/pages/OffersPage'));
const ShopByStorePage = lazy(() => import('../../modules/customer/pages/ShopByStorePage'));
const ProfilePage = lazy(() => import('../../modules/customer/pages/ProfilePage'));
const OrdersPage = lazy(() => import('../../modules/customer/pages/OrdersPage'));
const OrderTransactionsPage = lazy(() => import('../../modules/customer/pages/OrderTransactionsPage'));
const AddressesPage = lazy(() => import('../../modules/customer/pages/AddressesPage'));
const SettingsPage = lazy(() => import('../../modules/customer/pages/SettingsPage'));
const SupportPage = lazy(() => import('../../modules/customer/pages/SupportPage'));
const ChatPage = lazy(() => import('../../modules/customer/pages/ChatPage'));
const SupportTermsPage = lazy(() => import('../../modules/customer/pages/SupportTermsPage'));
const PrivacyPage = lazy(() => import('../../modules/customer/pages/PrivacyPage'));
const AboutPage = lazy(() => import('../../modules/customer/pages/AboutPage'));
const EditProfilePage = lazy(() => import('../../modules/customer/pages/EditProfilePage'));
const OrderDetailPage = lazy(() => import('../../modules/customer/pages/OrderDetailPage'));
const ProductDetailPage = lazy(() => import('../../modules/customer/pages/ProductDetailPage'));
const CheckoutPage = lazy(() => import('../../modules/customer/pages/CheckoutPage'));
const PaymentStatusPage = lazy(() => import('../../modules/customer/pages/PaymentStatusPage'));
const SearchPage = lazy(() => import('../../modules/customer/pages/SearchPage'));
const WalletPage = lazy(() => import('../../modules/customer/pages/WalletPage'));
const NotificationsPage = lazy(() => import('../../modules/customer/pages/NotificationsPage'));
const MilestoneRewards = lazy(() => import('../../modules/customer/pages/MilestoneRewards'));

// Lazy load heavy modules
const SellerModule = lazy(() => import('../../modules/seller/routes/index'));
const AdminModule = lazy(() => import('../../modules/admin/routes/index'));
const DeliveryModule = lazy(() => import('../../modules/delivery/routes/index'));

import CustomerLayout from '../../modules/customer/components/layout/CustomerLayout';

const CustomerLayoutWrapper = () => {
    useEffect(() => {
        setActiveRole(ROLES.CUSTOMER);
    }, []);

    return (
        <CustomerLanguageProvider>
        <LocationProvider>
            <WishlistProvider>
                <CartProvider>
                    <CartAnimationProvider>
                        <ProductDetailProvider>
                            <ScrollToTop />
                            <CustomerLayout>
                                <Suspense fallback={<div className="flex h-screen items-center justify-center font-outfit">Loading...</div>}>
                                    <Outlet />
                                </Suspense>
                            </CustomerLayout>
                        </ProductDetailProvider>
                    </CartAnimationProvider>
                </CartProvider>
            </WishlistProvider>
        </LocationProvider>
        </CustomerLanguageProvider>
    );
};

// Customer pages live under /user. Old/unprefixed links (bookmarks, push notifications,
// stale code) are forwarded there instead of falling through to the landing page.
const LEGACY_CUSTOMER_SEGMENTS = [
    'categories', 'category', 'offers', 'wishlist', 'orders', 'profile', 'checkout', 'search',
    'wallet', 'addresses', 'settings', 'help', 'chat', 'support', 'privacy', 'about',
    'notifications', 'rewards', 'payment-status', 'transactions', 'shop-by-store', 'product', 'lists',
];

const LegacyCustomerRedirect = () => {
    const { pathname, search, hash } = useLocation();
    return <Navigate to={`/user${pathname}${search}${hash}`} replace />;
};

const RootIndexRoute = () => {
    const location = useLocation();
    const [inApp, setInApp] = useState(() => isFlutterWebView());

    useEffect(() => {
        if (inApp) return;
        const cleanup = subscribeNativeBridgeReady(() => {
            setInApp(true);
        });
        return cleanup;
    }, [inApp]);

    if (inApp) {
        // App users bypass marketing landing page completely and enter the customer store
        const targetSearch = location.search || '';
        return <Navigate to={`/user${targetSearch}`} replace />;
    }

    return <LandingPage />;
};

const CatchAllRedirect = () => {
    return <Navigate to={isFlutterWebView() ? '/user' : '/'} replace />;
};

const AppRouter = () => {
    const router = useMemo(() => createBrowserRouter([
        {
            path: '/',
            element: <Outlet />,
            errorElement: <RootErrorBoundary />,
            children: [
                {
                    path: 'login',
                    element: <CustomerLanguageProvider><CustomerAuth /></CustomerLanguageProvider>,
                },
                {
                    path: 'signup',
                    element: <CustomerLanguageProvider><CustomerAuth /></CustomerLanguageProvider>,
                },
                {
                    path: 'seller/auth',
                    element: <SellerLanguageProvider><Auth /></SellerLanguageProvider>,
                },
                {
                    path: 'seller/pending-approval',
                    element: <SellerLanguageProvider><ApplicationPending /></SellerLanguageProvider>,
                },
                {
                    path: 'admin/auth',
                    element: <AdminAuth />,
                },
                {
                    path: 'delivery/auth',
                    element: <DeliveryLanguageProvider><DeliveryAuth /></DeliveryLanguageProvider>,
                },
                {
                    path: 'delivery/login',
                    element: <Navigate to="/delivery/auth" replace />,
                },
                {
                    path: 'seller/*',
                    element: (
                        <ProtectedRoute>
                            <RoleGuard allowedRoles={[UserRole.SELLER]}>
                                <SellerModule />
                            </RoleGuard>
                        </ProtectedRoute>
                    ),
                },
                {
                    path: 'admin/*',
                    element: (
                        <ProtectedRoute>
                            <RoleGuard allowedRoles={[UserRole.ADMIN]}>
                                <AdminModule />
                            </RoleGuard>
                        </ProtectedRoute>
                    ),
                },
                {
                    path: 'delivery/*',
                    element: (
                        <ProtectedRoute>
                            <RoleGuard allowedRoles={[UserRole.DELIVERY]}>
                                <DeliveryModule />
                            </RoleGuard>
                        </ProtectedRoute>
                    ),
                },
                {
                    path: 'unauthorized',
                    element: <div className="flex h-screen items-center justify-center font-outfit">Unauthorized Access</div>,
                },
                {
                    index: true,
                    element: <RootIndexRoute />,
                },
                {
                    path: 'join',
                    element: <JoinUsPage />,
                },
                {
                    path: 'contact',
                    element: <ContactPage />,
                },
                {
                    path: 'user',
                    element: <CustomerLayoutWrapper />,
                    children: [
                        { index: true, element: <Home /> },
                        { path: 'packages', element: <PackagesPage /> },
                        { path: 'lists', element: <ProtectedRoute><MyListsPage /></ProtectedRoute> },
                        { path: 'lists/create', element: <ProtectedRoute><CreateListPage /></ProtectedRoute> },
                        { path: 'lists/edit/:id', element: <ProtectedRoute><CreateListPage /></ProtectedRoute> },
                        { path: 'categories', element: <CategoriesPage /> },
                        { path: 'category/:categoryName', element: <CategoryProductsPage /> },
                        { path: 'product/:id', element: <ProductDetailPage /> },
                        { path: 'support', element: <SupportTermsPage /> },
                        { path: 'privacy', element: <PrivacyPage /> },
                        { path: 'about', element: <AboutPage /> },
                        { path: 'offers', element: <OffersPage /> },
                        { path: 'shop-by-store', element: <ShopByStorePage /> },
                        { path: 'wishlist', element: <WishlistPage /> },
                        { path: 'orders', element: <ProtectedRoute><OrdersPage /></ProtectedRoute> },
                        { path: 'orders/:orderId', element: <ProtectedRoute><OrderDetailPage /></ProtectedRoute> },
                        { path: 'transactions', element: <ProtectedRoute><OrderTransactionsPage /></ProtectedRoute> },
                        { path: 'addresses', element: <ProtectedRoute><AddressesPage /></ProtectedRoute> },
                        { path: 'settings', element: <ProtectedRoute><SettingsPage /></ProtectedRoute> },
                        { path: 'help', element: <ProtectedRoute><SupportPage /></ProtectedRoute> },
                        { path: 'chat', element: <ProtectedRoute><ChatPage /></ProtectedRoute> },
                        { path: 'checkout', element: <CheckoutPage /> },
                        { path: 'payment-status', element: <PaymentStatusPage /> },
                        { path: 'profile', element: <ProtectedRoute><ProfilePage /></ProtectedRoute> },
                        { path: 'profile/edit', element: <ProtectedRoute><EditProfilePage /></ProtectedRoute> },
                        { path: 'wallet', element: <ProtectedRoute><WalletPage /></ProtectedRoute> },
                        { path: 'notifications', element: <ProtectedRoute><NotificationsPage /></ProtectedRoute> },
                        { path: 'search', element: <SearchPage /> },
                        { path: 'rewards', element: <ProtectedRoute><MilestoneRewards /></ProtectedRoute> },
                    ]
                },
                // Backward-compatibility redirects for direct old links
                // Keeps the sub-path, query string and hash (e.g. /orders/123?x=1 -> /user/orders/123?x=1).
                ...LEGACY_CUSTOMER_SEGMENTS.map((segment) => ({
                    path: `${segment}/*`,
                    element: <LegacyCustomerRedirect />,
                })),
                {
                    path: '*',
                    element: <CatchAllRedirect />
                }
            ]
        }
    ]), []);

    return <RouterProvider router={router} />;
};

export default AppRouter;
