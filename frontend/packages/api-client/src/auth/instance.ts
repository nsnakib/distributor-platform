import { logout, logoutAll, refresh } from '../generated/endpoints/auth/auth';
import { AuthSession } from './session';

/** The one session per tab (FE-1.02), talking to the API through the generated client only. */
export const authSession = new AuthSession();

authSession.configure({
  refresh: async (csrfToken) => (await refresh({ 'X-CSRF-Token': csrfToken })).data,
  logout: async (csrfToken) => {
    await logout({ 'X-CSRF-Token': csrfToken });
  },
  logoutAll: async () => {
    await logoutAll();
  },
});
