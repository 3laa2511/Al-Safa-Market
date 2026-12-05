import type { ApiRequest, ApiResponse } from '../server/httpTypes';
import { handleHealth } from '../server/handlers/healthHandler.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  return handleHealth(req, res);
}
