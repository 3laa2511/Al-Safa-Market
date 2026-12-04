import type { ApiRequest, ApiResponse } from '../../server/httpTypes';
import { handleEmailStatus } from '../../server/handlers/orderNotifyHandler';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  return handleEmailStatus(req, res);
}
