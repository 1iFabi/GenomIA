// src/App.jsx
import { lazy, Suspense, useEffect } from "react";
import { Routes, Route, useLocation, Navigate } from "react-router-dom";
import Navbar from "./components/Navbar/Navbar";
import Hero from "./pages/Hero/Hero";
import PurchaseEmailNotice from "./components/PurchaseEmailNotice/PurchaseEmailNotice";
import Loader from "./components/Loader/Loader";
import DashboardSkeleton from "./components/DashboardSkeleton/DashboardSkeleton";
import ProtectedRoute from "./components/ProtectedRoute";
import Login from "./pages/Login/Login";
// Static, like Login: the plate exchange must never suspend into the route fallback.
import Register from "./pages/Register/Register";

// Componentes bajo el pliegue (below-the-fold) y rutas secundarias: carga diferida.
// The landing's sections below the hero: fetched in the background once the hero is up, so a fast
// scroll finds them ready instead of a spinner.
const landingSections = [
  () => import("./pages/Descubre/Descubre"),
  () => import("./pages/Conoce/Conoce"),
  () => import("./pages/GenomaPricing/GenomaPricing"),
  () => import("./pages/SobreNosotros/SobreNosotros"),
  () => import("./pages/Preguntas/Preguntas"),
  () => import("./pages/Contacto/Contacto"),
];
const [Descubre, Conoce, GenomaPricing, SobreNosotros, Preguntas, Contacto] = landingSections.map((load) => lazy(load));
const PostloginRouter = lazy(() => import("./pages/Postlogin/PostloginRouter"));
const Profile = lazy(() => import("./pages/Profile/Profile"));
const GoogleSignup = lazy(() => import("./pages/GoogleSignup/GoogleSignup"));
const NoPurchased = lazy(() => import("./pages/NoPurchased/NoPurchased"));
const Pending = lazy(() => import("./pages/Pending/Pending"));
const NotFound = lazy(() => import("./pages/NotFound/NotFound"));

// While a section is still on its way: blank space in the page's own background, no spinner.
const LandingHold = () => <div className="landing-hold" aria-hidden="true" style={{ minHeight: "100vh" }} />;

export default function App() {
  const { pathname } = useLocation();
  const onLanding = (pathname.replace(/\/+$/, "") || "/") === "/";
  useEffect(() => {
    if (!onLanding) return undefined;
    const idle = window.requestIdleCallback ?? ((run) => setTimeout(run, 200));
    const cancel = window.cancelIdleCallback ?? clearTimeout;
    const id = idle(() => landingSections.forEach((load) => load()));
    return () => cancel(id);
  }, [onLanding]);
  // Normaliza rutas con barra final (ej: "/login/" -> "/login")
  const normalizedPath = pathname.replace(/\/+$/, "") || "/";
  const isNotFound = normalizedPath === "/404";
  const isDashboardRoute =
    normalizedPath === "/dashboard" || normalizedPath.startsWith("/dashboard/");
  const hideNavbar =
    normalizedPath === "/login" ||
    normalizedPath === "/register" ||
    normalizedPath === "/register/google" ||
    normalizedPath === "/no-purchased" ||
    normalizedPath === "/pending" ||
    normalizedPath === "/profile" ||
    normalizedPath.startsWith("/dashboard") ||
    isNotFound;

  return (
    <>
      {!hideNavbar && <Navbar />}
      <Suspense
        fallback={
          isDashboardRoute
            ? <DashboardSkeleton variant="neutral" pathname={normalizedPath} />
            : <Loader />
        }
      >
        <Routes>
          <Route
            path="/"
            element={
              <>
                <PurchaseEmailNotice />
                <Hero />
                <Suspense fallback={<LandingHold />}>
                  <Descubre />
                </Suspense>
                <Suspense fallback={<LandingHold />}>
                  <Conoce />
                </Suspense>
                <Suspense fallback={<LandingHold />}>
                  <GenomaPricing />
                </Suspense>
                <Suspense fallback={<LandingHold />}>
                  <SobreNosotros />
                </Suspense>
                <Suspense fallback={<LandingHold />}>
                  <Preguntas />
                </Suspense>
                <Suspense fallback={<LandingHold />}>
                  <Contacto />
                </Suspense>
              </>
            }
          />
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/register/google" element={<GoogleSignup />} />
          <Route
            path="/no-purchased"
            element={
              <ProtectedRoute requireService={false}>
                <NoPurchased /> 
              </ProtectedRoute>
            }
          />
          <Route
            path="/pending"
            element={
              <ProtectedRoute requireService={false}>
                <Pending />
              </ProtectedRoute>
            }
          />
          <Route
            path="/dashboard/*"
            element={
              <ProtectedRoute>
                <PostloginRouter />
              </ProtectedRoute>
            }
          />
          {/* Página 404 */}
          <Route path="/404" element={<NotFound />} />
          <Route
            path="/profile"
            element={
              <ProtectedRoute requireService={false}>
                <Profile />
              </ProtectedRoute>
            }
          />
          {/* Catch-all: cualquier ruta inexistente redirige a /404 */}
          <Route path="*" element={<Navigate to="/404" replace />} />
        </Routes>
      </Suspense>
    </>
  );
}
