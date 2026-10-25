import { apiClient } from '@/shared/services/apiClient';

/**
 * Service boundaries for Restaurant Module (KDS, Staff, POS).
 */
export const restaurantService = {
  async getActiveKitchenOrders() {
    return apiClient.get('/restaurant/orders/active');
  },
  async updateOrderStatus(orderId, status) {
    return apiClient.patch(`/restaurant/orders/${orderId}/status`, { status });
  },
  async getTableStatusList() {
    return apiClient.get('/restaurant/tables');
  },
};

export default restaurantService;

