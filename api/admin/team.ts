import type { ApiRequest, ApiResponse } from '../../server/httpTypes';
import { handleAdminTeam } from '../../server/handlers/adminTeamHandler';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  return handleAdminTeam(req, res);
}
