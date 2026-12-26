import { useMe } from './use-me';

/**
 * Permission names are the API's (API design 4.3), e.g. `users.read`. UI checks are hints only:
 * the API decides and answers 403 PERMISSION_DENIED (engineering standards §6).
 */
export type Permission = string;

export interface PermissionState {
  /** `undefined` while `/me` is loading. */
  allowed: boolean | undefined;
  isLoading: boolean;
}

export const usePermissions = (): { permissions: ReadonlySet<string>; isLoading: boolean } => {
  const me = useMe();
  return {
    permissions: new Set(me.data?.permissions ?? []),
    isLoading: me.isPending,
  };
};

export const usePermission = (permission: Permission): PermissionState => {
  const me = useMe();
  if (!me.data) return { allowed: undefined, isLoading: me.isPending };
  return { allowed: me.data.permissions.includes(permission), isLoading: false };
};
