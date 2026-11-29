import { requireBridgeRole } from '../_lib/auth.js';
import { createOrderReadHandler } from '../../api-server/src/services/controlledOrderReadHttp.js';

export default createOrderReadHandler(requireBridgeRole);
