import type { ApiRequest, ApiResponse } from '../../server/httpTypes';
import { handleAdminOrders } from '../../server/handlers/adminOrdersHandler.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  return handleAdminOrders(req, res);
}
