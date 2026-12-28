import { Navigate, Outlet } from "react-router-dom";

export default function ProtectedRoute({ currentUser, allowedRoles }) {
  if (!currentUser) {
    return <Navigate to="/login" replace />;
  }

  if (
    Array.isArray(allowedRoles) &&
    allowedRoles.length > 0 &&
    !allowedRoles.includes(currentUser.role)
  ) {
    const fallbackPath =
      currentUser.role === "admin" ? "/admin/dashboard" : "/kasir/dashboard";
    return <Navigate to={fallbackPath} replace />;
  }

  return <Outlet />;
}
