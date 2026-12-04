import type { ApiRequest, ApiResponse } from '../../server/httpTypes';
import { handleOrderSubmit } from '../../server/handlers/orderSubmitHandler';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  return handleOrderSubmit(req, res);
}
