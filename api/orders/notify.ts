import type { ApiRequest, ApiResponse } from '../../server/httpTypes';
import { handleOrderNotify } from '../../server/handlers/orderNotifyHandler';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  return handleOrderNotify(req, res);
}
