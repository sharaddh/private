import api from '../api';
import { ApiService, buildQueryString } from './base';
import type {
  ApiResponse,
  PaginatedResponse,
  Order,
  OrderStatus,
  PaginationParams,
  DateRangeParams,
} from '../types';

class OrderService extends ApiService {
  constructor() {
    super('/api/orders');
  }

  async listFiltered(
    params: PaginationParams &
      DateRangeParams & {
        status?: string;
        search?: string;
        dateField?: string;
        orderId?: string;
        view?: 'delivery';
      }
  ): Promise<ApiResponse<PaginatedResponse<Order>>> {
    const qs = buildQueryString(params);
    return api.get<PaginatedResponse<Order>>(`${this.basePath}${qs}`);
  }

  async statusCounts(
    params: DateRangeParams & {
      customerId?: string;
      search?: string;
      dateField?: string;
      view?: 'delivery';
    }
  ): Promise<ApiResponse<Record<string, number>>> {
    const qs = buildQueryString(params);
    return api.get<Record<string, number>>(`${this.basePath}/status-counts${qs}`);
  }

  async stepBack(
    id: string,
    data: {
      expectedStatus: OrderStatus;
      expectedForwardedCount: number;
      expectedUpdatedAt: string;
      undoQuantity?: number;
    }
  ) {
    return api.patch<{ order: Order; partial: boolean; forwardedCount: number }>(
      this.basePath + '/' + id + '/step-back',
      data
    );
  }
  async markDelivered(id: string, actualDeliveryDate: string) {
    return api.patch(this.basePath + '/' + id + '/status', {
      status: 'Delivered',
      actualDeliveryDate,
    });
  }
  async advanceStatus(
    id: string,
    status: OrderStatus,
    advanceQuantity?: number,
    expected?: { expectedStatus: OrderStatus; expectedForwardedCount: number }
  ): Promise<ApiResponse<{ order: Order; partial: boolean; forwardedCount: number }>> {
    return api.patch<{ order: Order; partial: boolean; forwardedCount: number }>(
      `${this.basePath}/${id}/status`,
      {
        status,
        advanceQuantity,
        ...expected,
      }
    );
  }

  async getStockStatus(id: string): Promise<ApiResponse<Order['stockStatus']>> {
    return api.get(`${this.basePath}/${id}/stock-status`);
  }

  async getIncomplete(params?: PaginationParams): Promise<ApiResponse<Order[]>> {
    const qs = params ? buildQueryString(params) : '';
    return api.get<Order[]>(`${this.basePath}/incomplete${qs}`);
  }
}

export const orderService = new OrderService();
