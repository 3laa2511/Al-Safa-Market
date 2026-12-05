import type { ApiRequest, ApiResponse } from '../../server/httpTypes';
import { handleOrderTrack } from '../../server/handlers/orderTrackHandler.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  return handleOrderTrack(req, res);
}
