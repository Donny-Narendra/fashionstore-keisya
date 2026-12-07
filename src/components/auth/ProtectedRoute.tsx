import React, { useEffect } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { ACTIVE_SESSION_STORAGE_KEY, useAuth } from '../../contexts/AuthContext';

export default function ProtectedRoute({
  children,
  requireAdmin = false,
  requirePosAccess = false,
  requireOpnameAccess = false,
  requiredFeature,
}: {
  children: React.ReactNode;
  requireAdmin?: boolean;
  requirePosAccess?: boolean;
  requireOpnameAccess?: boolean;
  requiredFeature?: string;
}) {
  const { user, loading, sessionError, logout } = useAuth();
  const location = useLocation();

  let localSessionId: string | null = null;
  try {
    localSessionId =
      typeof sessionStorage !== 'undefined'
        ? sessionStorage.getItem(ACTIVE_SESSION_STORAGE_KEY)
        : null;
  } catch {
    localSessionId = null;
  }

  const isSessionMismatch = Boolean(
    user?.active_session_id &&
      localSessionId &&
      user.active_session_id !== localSessionId
  );

  useEffect(() => {
    if (isSessionMismatch) {
      logout();
    }
  }, [isSessionMismatch, logout]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-surface">
        <div className="animate-spin h-8 w-8 text-primary border-4 border-t-transparent rounded-full"></div>
      </div>
    );
  }

  if (!user || isSessionMismatch) {
    const authError =
      sessionError ||
      (isSessionMismatch
        ? 'Sesi Anda telah berakhir atau digunakan di perangkat lain. Silakan login kembali.'
        : undefined);
    return (
      <Navigate
        to="/login"
        state={{
          from: location,
          ...(authError ? { authError } : {}),
        }}
        replace
      />
    );
  }

  if (!user.is_active) {
    return (
      <Navigate
        to="/login"
        state={{
          from: location,
          authError: 'Akun Anda telah dinonaktifkan oleh Admin.',
        }}
        replace
      />
    );
  }

  const isAdmin = user.role === 'admin';
  const canAccessPos = user.can_access_pos !== false;
  const canAccessOpname = user.can_access_opname !== false;
  const opnameOnlyLogin = Boolean(user.opname_only);

  const defaultOperatorRoute =
    (!canAccessPos || opnameOnlyLogin) && canAccessOpname
      ? '/operator/stock-opname'
      : '/admin/kasir';

  if (requireAdmin && !isAdmin) {
    return <Navigate to={defaultOperatorRoute} replace />;
  }

  if (
    !isAdmin &&
    requiredFeature &&
    Array.isArray(user.restrictions) &&
    user.restrictions.includes(requiredFeature)
  ) {
    return <Navigate to={defaultOperatorRoute} replace />;
  }

  const allowPosSwitch = Boolean(
    (location.state as { allowPosSwitch?: boolean } | null)?.allowPosSwitch
  );

  if (requirePosAccess && !isAdmin) {
    if (!canAccessPos) {
      return <Navigate to="/operator/stock-opname" replace />;
    }
    if (opnameOnlyLogin && !allowPosSwitch) {
      return <Navigate to="/operator/stock-opname" replace />;
    }
  }

  if (requireOpnameAccess && !isAdmin && !canAccessOpname) {
    return <Navigate to="/admin/kasir" replace />;
  }

  return <>{children}</>;
}
