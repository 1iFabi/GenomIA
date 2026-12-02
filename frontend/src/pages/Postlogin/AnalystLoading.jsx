import React from 'react';
import { FlaskConical, Search } from 'lucide-react';
import AccountMenu from '../../components/AccountMenu/AccountMenu';
import ModuleTitle from '../../components/ModuleTitle/ModuleTitle';
import '../../components/ResultsBar/ResultsBar.css';
import '../Farmacogenetica/Farmacogenetica.css';
import './PostloginAnalyst.css';

const BAR = { ink: '#0f2341', tint: '#e3ecfa', rung: '#4f8fd6' };

/** The lab's bar: the flask badge, the panel's name and the account menu. */
export const AnalystBar = ({ user, onLogout }) => (
  <>
    <div className="rbar-space" aria-hidden="true" />
    <header className="rbar" style={{ '--ink': BAR.ink, '--tint': BAR.tint, '--rung': BAR.rung }}>
      <span className="rbar__back an-badge" aria-hidden="true"><FlaskConical size={22} strokeWidth={2.25} /></span>
      <nav className="rbar__strand" aria-label="Panel">
        <span className="rbar__mod an-here" data-shown="" style={{ '--dot': BAR.rung }}>
          <span className="rbar__name"><span className="rbar__label">Panel de laboratorio</span></span>
        </span>
      </nav>
      <AccountMenu user={user} onLogout={onLogout} role="Analista GenomIA" />
    </header>
  </>
);

const Skel = ({ width, className = '' }) => (
  <span className={`pgx-skel ${className}`.trim()} style={{ '--w': width }} />
);
const KPIS = ['Clientes registrados', 'Servicios pagados', 'Por avanzar', 'Completados'];
const ROWS = [['42%', '56%', '40%'], ['48%', '44%', '34%'], ['38%', '60%', '46%'], ['46%', '50%', '38%'], ['40%', '56%', '42%'], ['50%', '46%', '36%']];

/** The lab queue while the page's code loads: same bar, title, figures, stage bar and table. */
export const AnalystPageSkeleton = () => (
  <div className="analyst">
    <AnalystBar />
    <main className="pgx">
      <header className="pgx-hero">
        <ModuleTitle className="pgx-title" moduleKey="analyst" title="Cola de muestras" />
      </header>
      <section className="pgx-loading" role="status" aria-live="polite" aria-busy="true">
        <span className="pgx-sr">Cargando la cola…</span>
        <div aria-hidden="true">
          <dl className="an-kpis">
            {KPIS.map((label) => <div key={label}><dt>{label}</dt><dd><Skel width="3rem" /></dd></div>)}
          </dl>
          <div className="pgx-pbar pgx-pbar--ghost">
            {[4, 6, 9, 12].map((n) => <span key={n} className="pgx-pbar__seg" style={{ flexGrow: n }}><i /><Skel width="2.5rem" /></span>)}
          </div>
          <div className="pgx-table">
            <div className="pgx-table__bar">
              <span className="pgx-search"><Search size={17} /><span className="pgx-search__ghost">Buscar Sample ID</span></span>
            </div>
            <table>
              <thead>
                <tr>
                  <th><span className="pgx-th">Sample ID</span></th>
                  <th><span className="pgx-th">Etapa</span></th>
                  <th className="pgx-wide"><span className="pgx-th">En esta etapa</span></th>
                  <th className="pgx-chev" />
                </tr>
              </thead>
              <tbody>
                {ROWS.map(([a, b, c]) => (
                  <tr key={a + b + c} className="pgx-row pgx-row--ghost">
                    <td><Skel className="pgx-skel--name" width={a} /></td>
                    <td><Skel width={b} /></td>
                    <td className="pgx-wide"><Skel width={c} /></td>
                    <td className="pgx-chev" />
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </main>
  </div>
);
