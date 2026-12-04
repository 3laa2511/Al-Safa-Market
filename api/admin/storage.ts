import type { ApiRequest, ApiResponse } from '../../server/httpTypes';
import { handleAdminStorage } from '../../server/handlers/adminStorageHandler';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  return handleAdminStorage(req, res);
}
