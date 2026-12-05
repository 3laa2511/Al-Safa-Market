import type { ApiRequest, ApiResponse } from '../../server/httpTypes';
import { handleAdminSession } from '../../server/handlers/adminSessionHandler.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  return handleAdminSession(req, res);
}
