import { requireBridgeRole } from '../_lib/auth.js';
import { createOrderRecoveryHandler } from '../../api-server/src/services/controlledOrderReadHttp.js';

export default createOrderRecoveryHandler(requireBridgeRole);
