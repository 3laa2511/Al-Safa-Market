import type { ApiRequest, ApiResponse } from '../../server/httpTypes';
import { handleAdminCatalog } from '../../server/handlers/adminCatalogHandler.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  return handleAdminCatalog(req, res);
}
