import { useNavigate } from 'react-router';

/** History back, or the dashboard when the viewer was opened directly (no history to go back to). */
export function useBack(fallback = '/dashboard') {
  const navigate = useNavigate();
  return () => {
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (idx > 0) navigate(-1);
    else navigate(fallback);
  };
}
