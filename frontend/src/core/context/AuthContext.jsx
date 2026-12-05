import { createContext, useContext, useState, useEffect, useMemo, useRef } from 'react';
import axiosInstance from '@core/api/axios';
import { getWithDedupe } from '@core/api/dedupe';
import { getStoredAuthToken } from '@core/utils/authStorage';
import {
    getActiveRole,
    subscribeActiveRole,
} from '@core/auth/activeRoleStore';
import {
    rawGet,
    rawSet,
    rawRemove,
    clearOnLogout,
    STORAGE_KEYS,
} from '@core/utils/storage';

const AuthContext = createContext(undefined);

const ROLE_STORAGE_KEYS = {
    customer: STORAGE_KEYS.AUTH_CUSTOMER,
    seller: STORAGE_KEYS.AUTH_SELLER,
    admin: STORAGE_KEYS.AUTH_ADMIN,
    delivery: STORAGE_KEYS.AUTH_DELIVERY,
};

const LEGACY_TOKEN_KEY = STORAGE_KEYS.AUTH_LEGACY;

export const AuthProvider = ({ children }) => {
    // Tokens the server rejected (401/404 on profile). Never retried or restored,
    // otherwise a stale token loops: fetch -> 404 -> cleared -> re-synced -> fetch.
    const rejectedTokensRef = useRef(new Set());
    const getSafeToken = (key) => {
        const t = getStoredAuthToken(ROLE_STORAGE_KEYS[key]);
        if (t && rejectedTokensRef.current.has(t)) {
            rawRemove(ROLE_STORAGE_KEYS[key]);
            return null;
        }
        return t;
    };

    const [authData, setAuthData] = useState({
        customer: getSafeToken('customer'),
        seller: getSafeToken('seller'),
        admin: getSafeToken('admin'),
        delivery: getSafeToken('delivery'),
    });

    // Subscribe to the activeRoleStore so this context re-renders whenever the
    // router flips the active portal. The store also falls back to URL
    // inference on first read, so behavior matches the previous implementation
    // before any router has explicitly set a role.
    const [currentRole, setCurrentRole] = useState(getActiveRole());
    useEffect(() => {
        const unsub = subscribeActiveRole((next) => setCurrentRole(next));
        return unsub;
    }, []);

    const [user, setUser] = useState(null);
    const [isLoading, setIsLoading] = useState(true);
    const token = authData[currentRole];
    const isAuthenticated = !!token;

    useEffect(() => {
        let _syncTimer = null;
        const syncStoredTokens = () => {
            if (_syncTimer) clearTimeout(_syncTimer);
            _syncTimer = setTimeout(() => {
                setAuthData(prev => {
                    const next = {
                        customer: getSafeToken('customer'),
                        seller: getSafeToken('seller'),
                        admin: getSafeToken('admin'),
                        delivery: getSafeToken('delivery'),
                    };
                    // Only trigger re-render if a token actually changed
                    const changed = Object.keys(next).some(k => next[k] !== prev[k]);
                    return changed ? next : prev;
                });
            }, 300);
        };

        window.addEventListener('focus', syncStoredTokens);
        window.addEventListener('storage', syncStoredTokens);
        document.addEventListener('visibilitychange', syncStoredTokens);

        return () => {
            if (_syncTimer) clearTimeout(_syncTimer);
            window.removeEventListener('focus', syncStoredTokens);
            window.removeEventListener('storage', syncStoredTokens);
            document.removeEventListener('visibilitychange', syncStoredTokens);
        };
    }, []);

    // Register FCM token after login (non-blocking).
    useEffect(() => {
        if (!token) return;
        let cancelled = false;
        let cleanupDeferredRegistration = null;
        let cleanupBridgeWait = null;

        const registerPush = async () => {
            if (cancelled) return;
            try {
                const {
                    ensureFcmTokenRegistered,
                    hasRegisteredFcmToken,
                    startForegroundPushListener,
                    scheduleFcmRegistrationOnUserGesture,
                } = await import('@core/firebase/pushClient');
                const { hasNativeFlutterBridge } = await import('@core/utils/deviceUtils');
                const AppZetoBridge = (await import('@/lib/appZetoBridge')).default;

                if (cancelled) return;
                await startForegroundPushListener();
                if (hasRegisteredFcmToken(currentRole)) return;

                const nativeApp = hasNativeFlutterBridge() || AppZetoBridge.isFlutterApp();
                if (nativeApp) {
                    await ensureFcmTokenRegistered({
                        role: currentRole,
                        platform: 'app',
                    });
                    return;
                }

                const permission = typeof Notification !== 'undefined' ? Notification.permission : 'default';
                if (permission === 'granted') {
                    await ensureFcmTokenRegistered({
                        role: currentRole,
                        platform: 'web',
                    });
                    return;
                }

                cleanupDeferredRegistration = scheduleFcmRegistrationOnUserGesture({
                    role: currentRole,
                    platform: 'web',
                    onError: (error) => {
                        console.warn('[push] Deferred registration failed:', error?.message || error);
                    },
                });
            } catch (error) {
                console.warn('[push] Auto-registration skipped:', error?.message || error);
            }
        };

        // Fire-and-forget; never block auth/profile load.
        setTimeout(() => {
            registerPush();
        }, 0);

        import('@core/utils/deviceUtils').then(({ subscribeNativeBridgeReady }) => {
            if (cancelled) return;
            cleanupBridgeWait = subscribeNativeBridgeReady(() => {
                registerPush();
            });
        }).catch(() => {});

        return () => {
            cancelled = true;
            if (typeof cleanupDeferredRegistration === 'function') {
                cleanupDeferredRegistration();
            }
            if (typeof cleanupBridgeWait === 'function') {
                cleanupBridgeWait();
            }
        };
    }, [token, currentRole]);

    // Fetch user profile on mount or token change
    useEffect(() => {
        const fetchProfile = async () => {
            if (token && rejectedTokensRef.current.has(token)) {
                setUser(null);
                setIsLoading(false);
                return;
            }
            if (token) {
                try {
                    setIsLoading(true);
                    // Use deduplicated fetch to avoid multiple simultaneous profile calls
                    const endpoint = `/${currentRole}/profile`;
                    const response = await getWithDedupe(endpoint, {}, { ttl: 5000 });
                    setUser(response.data.result);
                } catch (error) {
                    console.error('Failed to fetch profile:', error);
                    const status = error.response?.status;
                    if (status === 401 || status === 404) {
                        rejectedTokensRef.current.add(token);
                        const storageKey = ROLE_STORAGE_KEYS[currentRole];
                        if (storageKey) {
                            rawRemove(storageKey);
                            setAuthData(prev => {
                                const newData = { ...prev };
                                delete newData[currentRole];
                                return newData;
                            });
                        }
                        setUser(null);
                    }
                    // For network timeouts or 5xx errors, we retain the existing user state
                    // to prevent spontaneous logouts in the UI.
                } finally {
                    setIsLoading(false);
                }
            } else {
                setUser(null);
                setIsLoading(false);
            }
        };

        fetchProfile();
    }, [token, currentRole]);

    const login = (userData) => {
        const role = userData.role?.toLowerCase() || 'customer';
        const storageKey = ROLE_STORAGE_KEYS[role];

        if (storageKey && userData.token) {
            // Persist only the raw JWT string; everything else lives in memory
            // until the next profile fetch.
            rawSet(storageKey, userData.token);

            // Guard against state leaking from a previous account on the same
            // browser (e.g. abandoned guest cart, leftover recent searches).
            // Backend cart will replace it as soon as fetchCart resolves.
            rawRemove(STORAGE_KEYS.CART);
            rawRemove(STORAGE_KEYS.WISHLIST);

            setAuthData(prev => ({ ...prev, [role]: userData.token }));
            setUser(userData); // Set full data initially
        } else {
            console.error('Invalid role or missing token for login:', role);
        }
    };

    const logout = async () => {
        const storageKey = ROLE_STORAGE_KEYS[currentRole];
        const previousUserId = user?._id || user?.id || '';

        try {
            const { removeStoredFcmToken } = await import('@core/firebase/pushClient');
            await removeStoredFcmToken({ role: currentRole });
        } catch (error) {
            console.warn('Failed to remove push token during logout:', error);
        }

        if (storageKey) {
            rawRemove(storageKey);
        }

        // Remove the legacy shared token only when it belongs to the current role session.
        if (token && rawGet(LEGACY_TOKEN_KEY) === token) {
            rawRemove(LEGACY_TOKEN_KEY);
        }

        // Centralized sensitive-data cleanup: push tokens, recipient PII,
        // recent searches, support-unread counts, guest cart/wishlist and (for
        // delivery role) the rider's last-known GPS.
        clearOnLogout({
            role: currentRole,
            userId: previousUserId,
        });

        setAuthData((prev) => ({
            ...prev,
            [currentRole]: null,
        }));

        // Clear the current user profile from memory
        setUser(null);

        // Final fallback: redirect based on current path if needed
        // (ProtectedRoute usually handles this, but explicit navigation is safer for some UI edge cases)
        const path = window.location.pathname;
        if (path.startsWith('/admin')) window.location.href = '/admin/auth';
        else if (path.startsWith('/seller')) window.location.href = '/seller/auth';
        else if (path.startsWith('/delivery')) window.location.href = '/delivery/auth';
        else window.location.href = '/login';
    };

    const updateUser = (userData) => {
        if (!userData || typeof userData !== 'object') return;
        setUser((prev) => ({ ...(prev || {}), ...userData }));
    };

    const refreshUser = async () => {
        if (token) {
            try {
                const endpoint = `/${currentRole}/profile`;
                const response = await axiosInstance.get(endpoint);
                const profile = response.data?.result ?? response.data;
                setUser(profile);
                return profile;
            } catch (error) {
                console.error('Failed to refresh profile:', error);
            }
        }
    };

    const value = useMemo(() => ({
        user,
        token,
        role: currentRole,
        isAuthenticated,
        isLoading,
        authData,
        login,
        logout,
        updateUser,
        refreshUser
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }), [user, token, currentRole, isAuthenticated, isLoading, authData]);

    return (
        <AuthContext.Provider value={value}>
            {children}
        </AuthContext.Provider>
    );
};

export const useAuth = () => {
    const context = useContext(AuthContext);
    if (context === undefined) {
        throw new Error('useAuth must be used within an AuthProvider');
    }
    return context;
};
