// Dev helper: cancel/reject leftover orders of the flow1 prep retailers RT002 and RT004 (never touches other retailers).
import { api } from './c-flow1-api.mjs';
import { RT } from './c-flow1-prep.mjs';
for (const rid of [RT.RT002, RT.RT004]) {
  const list = (await api('GET', `/orders?retailerId=${rid}&limit=100`)).body.items;
  for (const o of list) {
    if (o.status === 'ON_HOLD') console.log(o.orderNo, 'reject', (await api('POST', `/orders/${o.id}/reject`, { reason: 'cleanup of recording data' })).status);
    else if (o.status === 'ACCEPTED') console.log(o.orderNo, 'cancel', (await api('POST', `/orders/${o.id}/cancel`, { reason: 'cleanup of recording data' })).status);
  }
}
