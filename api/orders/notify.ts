import type { ApiRequest, ApiResponse } from '../../server/httpTypes';
import { handleOrderNotify } from '../../server/handlers/orderNotifyHandler.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  return handleOrderNotify(req, res);
}
