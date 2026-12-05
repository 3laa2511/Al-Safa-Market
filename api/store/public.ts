import type { ApiRequest, ApiResponse } from '../../server/httpTypes';
import { handlePublicStore } from '../../server/handlers/publicStoreHandler.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  return handlePublicStore(req, res);
}
