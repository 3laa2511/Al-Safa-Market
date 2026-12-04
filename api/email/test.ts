import type { ApiRequest, ApiResponse } from '../../server/httpTypes';
import { handleEmailTest } from '../../server/handlers/orderNotifyHandler';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  return handleEmailTest(req, res);
}
