import { apiClient } from '@/shared/services/apiClient';

/**
 * Service boundaries for Admin Module (Analytics, Menu CRUD, Settings).
 */
export const adminService = {
  async getRevenueStats() {
    return apiClient.get('/admin/stats/revenue');
  },
  async updateMenuPricing(itemId, newPrice) {
    return apiClient.patch(`/admin/menu/${itemId}/pricing`, { price: newPrice });
  },
  async getAuditLogs() {
    return apiClient.get('/admin/audit-logs');
  },
};

export default adminService;

