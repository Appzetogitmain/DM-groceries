import axiosInstance from '@core/api/axios';

/**
 * Admin user, seller, and reports endpoints.
 * Per-domain split (P4.5).
 */
export const adminUsersApi = {
    getStats: () => axiosInstance.get('/admin/stats'),
    getReports: () => axiosInstance.get('/admin/reports'),

    getUsers: (params) => axiosInstance.get('/admin/users', { params }),
    getUserById: (id) => axiosInstance.get(`/admin/users/${id}`),
    getPendingCounts: () => axiosInstance.get('/admin/pending-counts'),
    updateUserStatus: (id, isActive) =>
        axiosInstance.patch(`/admin/users/${id}/status`, { isActive }),

    getSellers: (params) => axiosInstance.get('/admin/sellers', { params }),
    getActiveSellers: (params) =>
        axiosInstance.get('/admin/sellers/active', { params }),
    getSellerLocations: (params) =>
        axiosInstance.get('/admin/sellers/locations', { params }),
    getPendingSellers: (params) =>
        axiosInstance.get('/admin/sellers/pending', { params }),
    approveSeller: (id) => axiosInstance.patch(`/admin/sellers/approve/${id}`),
    rejectSeller: (id, data) =>
        axiosInstance.delete(`/admin/sellers/reject/${id}`, { data }),

    // Landing page "Sell with us -> Register now" leads
    getSellerLeads: (params) => axiosInstance.get('/admin/seller-leads', { params }),
    updateSellerLead: (id, data) => axiosInstance.patch(`/admin/seller-leads/${id}`, data),
    deleteSellerLead: (id) => axiosInstance.delete(`/admin/seller-leads/${id}`),
};

export default adminUsersApi;
