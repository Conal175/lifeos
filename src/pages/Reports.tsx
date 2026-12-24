import { Navigate, useLocation } from 'react-router-dom';

export function LegacyReportsRedirect() {
  const location = useLocation();
  return <Navigate to={{ pathname: '/dashboard', search: location.search, hash: location.hash }} replace />;
}

export { LegacyReportsRedirect as Reports };
