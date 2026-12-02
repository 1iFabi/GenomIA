import React from 'react';
import { RESULT_MODULES, SLOT_KEY } from '../../config/resultNav';
import { RasgosPageSkeleton } from '../../pages/Rasgos/RasgosLoading';
import { FarmacoPageSkeleton } from '../../pages/Farmacogenetica/FarmacoLoading';
import ContinentDeckSkeleton from '../ContinentExplorer/ContinentDeckSkeleton';
import { StaffPageSkeleton } from '../../pages/Admin/StaffLoading';
import { AnalystPageSkeleton } from '../../pages/Postlogin/AnalystLoading';
import '../ContinentExplorer/ContinentExplorer.css';
import { panelOf, readPanelHint } from '../../lib/panelHint';
import './DashboardSkeleton.css';

const getDashboardRole = (user) => panelOf(user) ?? 'user';

export const SkeletonBlock = ({ className = '', ...props }) => (
  <span
    {...props}
    className={`dashboard-skeleton__block ${className}`.trim()}
    aria-hidden="true"
  />
);

export const DashboardPageSkeleton = ({
  children,
  className = '',
  label = 'Cargando contenido del panel',
}) => (
  <section
    className={`dashboard-page-skeleton ${className}`.trim()}
    role="status"
    aria-live="polite"
    aria-atomic="true"
    aria-busy="true"
  >
    <span className="dashboard-skeleton__announcement">{label}</span>
    <div className="dashboard-page-skeleton__content" aria-hidden="true">
      {children}
    </div>
  </section>
);

const GUIDE_COLOURS = { ink: '#0f2341', tint: '#e3ecfa' };
const range = (n) => Array.from({ length: n }, (_, i) => i);

// The stretch of the helix the client last looked at (the dashboard reopens on it).
const savedModule = () => {
  try {
    const n = Number(sessionStorage.getItem(SLOT_KEY));
    return RESULT_MODULES[Number.isInteger(n) && n >= 0 && n < RESULT_MODULES.length ? n : 0];
  } catch {
    return RESULT_MODULES[0];
  }
};

const Announce = ({ children }) => <span className="dashboard-skeleton__announcement">{children}</span>;

/**
 * The client dashboard while it loads: the same stage, already in the module's pastel, the
 * greeting bar with the menu disc, and the words column (title, line, way in, the five modules
 * with their coloured dots). The helix fades in on its own when its frames arrive.
 */
const ClientStageSkeleton = () => {
  const module = savedModule();
  return (
    <div className="cskel-stage" style={{ '--tint': module.tint, '--ink': module.ink }} role="status" aria-live="polite" aria-busy="true">
      <Announce>Cargando tu ADN</Announce>
      <div className="cskel-stage__bar" aria-hidden="true">
        <SkeletonBlock className="cskel-hello" />
        <span className="cskel-disc" />
      </div>
      <span className="cskel-stage__helix" aria-hidden="true" />
      <div className="cskel-stage__copy" aria-hidden="true">
        <SkeletonBlock className="cskel-title" />
        <SkeletonBlock className="cskel-title cskel-title--short" />
        <SkeletonBlock className="cskel-line" />
        <SkeletonBlock className="cskel-enter" />
        <ul className="cskel-mods">
          {RESULT_MODULES.map((m) => (
            <li key={m.key} className="cskel-mod" style={{ '--dot': m.rung }}><SkeletonBlock /></li>
          ))}
        </ul>
      </div>
    </div>
  );
};

const PAGE_MODULE = { ancestria: 0, farmacogenetica: 1, rasgos: 2, enfermedades: 3 };

/**
 * Ancestría's own frame, not a generic one, on its lilac: the same paddings, the hero's title and line, the map box
 * at its real height with the globe's circle sized the way TacticalGlobe3D sizes it, and the continent rail
 * drawn with ContinentExplorer's loading markup, so the globe and the cards land exactly on their skeletons.
 */
const AncestriaFrame = () => (
  <>
    <span className="askel__space" aria-hidden="true" />
    <div className="askel__page" aria-hidden="true">
      <div className="askel__head">
        <SkeletonBlock className="askel__title" />
        <span className="askel__lede"><SkeletonBlock /><SkeletonBlock /></span>
      </div>
      <div className="askel__card">
        <div className="askel__stage">
          <SkeletonBlock className="cskel-globe" />
          <span className="askel__mark" />
          <div className="askel__status">
            <SkeletonBlock className="askel__status-heading" />
            {range(3).map((i) => (
              <div className="askel__status-row" key={i}><SkeletonBlock /><SkeletonBlock /><SkeletonBlock /></div>
            ))}
          </div>
          <span className="askel__expand" />
        </div>
        <div className="askel__rail">
          <div className="cx cx--fit cx--loading">
            <SkeletonBlock className="cx-skeleton__title" />
            <SkeletonBlock className="cx-skeleton__lede" />
            <div className="cx-continents">
              {range(4).map((i) => (
                <div key={i} className="cx-card cx-card--skeleton">
                  <SkeletonBlock className="cx-card__shape cx-skeleton__shape" />
                  <SkeletonBlock className="cx-skeleton__name" />
                  <SkeletonBlock className="cx-skeleton__value" />
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
    <span className="askel__handle" aria-hidden="true"><SkeletonBlock /><SkeletonBlock /></span>
    {/* The phone (≤860px, Ancestria.jsx's PHONE_MAX): the globe on the lilac and the continent deck under it. */}
    <div className="askel__phone" aria-hidden="true">
      <div className="askel__phone-globe"><SkeletonBlock className="cskel-globe" /></div>
      <ContinentDeckSkeleton />
    </div>
  </>
);

const ClientPageBody = ({ page }) => {
  if (page === 'enfermedades') {
    return (
      <div className="cskel-panels cskel-panels--two">
        {range(2).map((i) => (
          <div className="cskel-panel" key={i}>
            <SkeletonBlock className="cskel-h2" />
            {range(3).map((r) => <div className="cskel-pair" key={r}><SkeletonBlock /><SkeletonBlock /></div>)}
          </div>
        ))}
      </div>
    );
  }
  // the module guide
  return (
    <div className="cskel-panels">
      {range(3).map((i) => (
        <div className="cskel-panel" key={i}>
          <SkeletonBlock className="cskel-h2" />
          <SkeletonBlock className="cskel-line" />
          <SkeletonBlock className="cskel-line cskel-line--short" />
        </div>
      ))}
    </div>
  );
};

/**
 * A result page while it loads: the module bar exactly where it will be (back disc, the strand of
 * five dots with this module named, menu disc), the page title, and the shape of this page's content.
 */
export const ClientPageSkeleton = ({ page }) => {
  // Rasgos and Farmacogenética draw the very skeleton their page shows while results load, so the two never swap.
  if (page === 'rasgos') return <RasgosPageSkeleton />;
  if (page === 'farmacogenetica') return <FarmacoPageSkeleton />;
  const module = RESULT_MODULES[PAGE_MODULE[page]];
  const colours = module || GUIDE_COLOURS;
  return (
    <div className={`cskel-page${page === 'ancestria' ? ' askel' : ''}`} data-page={page} style={{ '--tint': colours.tint, '--ink': colours.ink }} role="status" aria-live="polite" aria-busy="true">
      <Announce>{module ? `Cargando ${module.name}` : 'Cargando la guía de módulos'}</Announce>
      <div className="cskel-bar" aria-hidden="true">
        <span className="cskel-disc" />
        <span className="cskel-strand">
          {RESULT_MODULES.map((m, i) => (
            <span key={m.key} className="cskel-strand__dot" style={{ '--dot': m.rung }} data-active={i === PAGE_MODULE[page] ? '' : undefined} />
          ))}
        </span>
        <span className="cskel-disc" />
      </div>
      {page === 'ancestria' ? <AncestriaFrame /> : (
        <div className="cskel-page__content" aria-hidden="true">
          <div className="cskel-head">
            <SkeletonBlock className="cskel-head__title" />
            <SkeletonBlock className="cskel-line" />
          </div>
          <ClientPageBody page={page} />
        </div>
      )}
    </div>
  );
};

const CLIENT_PAGES = ['ancestria', 'farmacogenetica', 'enfermedades', 'modulos', 'rasgos'];

// Staff pages with their own route; the old access list now lives in Usuarios.
const STAFF_ROUTES = {
  'admin/usuarios': 'admin_users',
  'admin/analysts': 'admin_users',
  'admin/actividad': 'admin_activity',
  'recepcion/recibidas': 'reception_received',
};
// What each role sees at /dashboard itself.
const STAFF_HOME = { admin: 'admin_overview', reception: 'reception' };

/** The page while the session or its code loads, drawn in the layout of the page about to open. */
const DashboardSkeleton = ({ variant: given = 'neutral', pathname = '/dashboard' }) => {
  // role still unknown: staff get the panel this browser opened last
  const variant = given === 'neutral' ? readPanelHint() ?? 'neutral' : given;
  const route = pathname.replace(/^\/dashboard\/?/, '').replace(/\/+$/, '');

  // Result pages look the same for every role.
  if (CLIENT_PAGES.includes(route)) return <ClientPageSkeleton page={route} />;
  if (STAFF_ROUTES[route]) return <StaffPageSkeleton page={STAFF_ROUTES[route]} />;
  if (variant === 'analyst') return <AnalystPageSkeleton />;
  if (STAFF_HOME[variant]) return <StaffPageSkeleton page={STAFF_HOME[variant]} />;
  // Clients are almost everyone who opens /dashboard: while the session is still unknown, show their stage.
  return <ClientStageSkeleton />;
};

DashboardSkeleton.getRoleVariant = getDashboardRole;

export default DashboardSkeleton;
