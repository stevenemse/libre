import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { AppShell } from './components/AppShell';
import { Logo, PageSkeleton } from './components/ui';
import { useAuth } from './lib/auth';
import { useOnlineStatus, useRecurringTransactions, useWorkspace } from './lib/queries';
import { workspaceFailureCopy } from './lib/errors';
import Auth from './pages/Auth';

// Écrans chargés à la demande : le bundle initial ne contient plus les huit
// pages, seuls l'accueil et la connexion arrivent tout de suite.
const Onboarding = lazy(() => import('./pages/Onboarding'));
const Home = lazy(() => import('./pages/Home'));
const Save = lazy(() => import('./pages/Save'));
const Invest = lazy(() => import('./pages/Invest'));
const Freedom = lazy(() => import('./pages/Freedom'));
const Tips = lazy(() => import('./pages/Tips'));
const Settings = lazy(() => import('./pages/Settings'));
const Admin = lazy(() => import('./pages/Admin'));

function Splash({ label = 'On prépare ton espace…' }: { label?: string }) {
  return (
    <div
      className="flex min-h-[70dvh] flex-col items-center justify-center gap-5"
      role="status"
      aria-live="polite"
    >
      <span className="splash-logo">
        <Logo size={30} />
      </span>
      <div className="relative h-1 w-28 overflow-hidden rounded-full bg-line">
        <div className="load-bar absolute inset-y-0 left-0 w-1/2 rounded-full bg-accent" />
      </div>
      <p className="text-sm text-mist">{label}</p>
    </div>
  );
}

function useGuardedWorkspace() {
  const { session, loading } = useAuth();
  const query = useWorkspace(session?.user.id);
  useRecurringTransactions(session?.user.id);
  return { session, loading, ...query };
}

function Protected() {
  const { session, loading, data, isLoading, error, refetch, isFetching } = useGuardedWorkspace();
  const { online } = useOnlineStatus();
  const location = useLocation();

  if (loading) return <Splash />;
  if (!session) return <Navigate to="/connexion" replace />;
  // La session est là : on affiche tout de suite la coquille et un squelette
  // animé, plutôt qu'un écran d'attente plein page.
  if (isLoading) {
    return (
      <AppShell>
        <PageSkeleton />
      </AppShell>
    );
  }

  if (error) {
    const copy = workspaceFailureCopy(online);
    return (
      <div className="container-app flex min-h-[70dvh] flex-col items-center justify-center gap-3 text-center">
        <h1 className="text-2xl">{copy.title}</h1>
        <p className="max-w-sm text-sm text-mist">{copy.body}</p>
        <button
          type="button"
          className="btn btn-primary mt-2"
          disabled={isFetching}
          onClick={() => refetch()}
        >
          {isFetching ? 'Nouvelle tentative…' : copy.action}
        </button>
      </div>
    );
  }

  if (
    data &&
    !data.profile.onboarded &&
    location.pathname !== '/bienvenue' &&
    !(location.pathname === '/admin' && data.profile.is_admin)
  ) {
    return <Navigate to="/bienvenue" replace />;
  }

  return (
    <AppShell>
      <Outlet />
    </AppShell>
  );
}

function OnboardingGate() {
  const { session, loading, data, isLoading } = useGuardedWorkspace();

  if (loading || (session && isLoading)) return <Splash />;
  if (!session) return <Navigate to="/connexion" replace />;
  if (data?.profile.onboarded) return <Navigate to="/" replace />;
  return <Onboarding profile={data?.profile} />;
}

function Root() {
  const { session, loading } = useAuth();
  if (loading) return <Splash />;
  if (!session) return <Navigate to="/connexion" replace />;
  return <Navigate to="/" replace />;
}

export default function App() {
  return (
    <BrowserRouter>
      <Suspense fallback={<Splash label="Chargement de la page…" />}>
        <Routes>
          <Route path="/connexion" element={<Auth />} />
          <Route path="/bienvenue" element={<OnboardingGate />} />
          <Route element={<Protected />}>
            <Route path="/" element={<Home />} />
            <Route path="/epargner" element={<Save />} />
            <Route path="/investir" element={<Invest />} />
            <Route path="/liberte" element={<Freedom />} />
            <Route path="/conseils" element={<Tips />} />
            <Route path="/parametres" element={<Settings />} />
            <Route path="/admin" element={<Admin />} />
          </Route>
          <Route path="*" element={<Root />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}

