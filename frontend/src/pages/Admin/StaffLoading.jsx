import React from 'react';
import { Search } from 'lucide-react';
import {
  ACTIVITY_KINDS, DATE_RANGES, OVERVIEW_FIGURES, RECEPTION_ROLE_LABEL, RECEPTION_SECTIONS, ROLE_FILTERS,
} from '../../config/adminNav';
import AdminShell from './AdminShell';

/**
 * The staff pages while they load, built from the pages' own classes: fixed words (tabs, column
 * names, figure names) are real text, only the data waits as shapes, so nothing moves when it lands.
 */
const Skel = ({ width, className = '' }) => (
  <span className={`pgx-skel ${className}`.trim()} style={width ? { '--w': width } : undefined} />
);

// Placeholder widths follow real names and labels, so the table keeps its rhythm.
const ROW_WIDTHS = [['46%', '58%', '40%'], ['38%', '50%', '52%'], ['52%', '62%', '36%'],
  ['42%', '46%', '48%'], ['48%', '56%', '42%'], ['36%', '52%', '50%']];

const SearchGhost = ({ text }) => (
  <span className="pgx-search"><Search size={17} aria-hidden="true" /><span className="pgx-search__ghost">{text}</span></span>
);

/** The table of a staff list while its rows load. `heads` are [label, className] pairs; `chev` adds the detail column. */
const TableLoading = ({ label, heads, chev = true }) => (
  <div role="status" aria-live="polite" aria-busy="true">
    <span className="pgx-sr">{label}</span>
    <table aria-hidden="true">
      <thead>
        <tr>
          {heads.map(([text, className]) => <th key={text} className={className}><span className="pgx-th">{text}</span></th>)}
          {chev && <th className="pgx-chev" />}
        </tr>
      </thead>
      <tbody>
        {ROW_WIDTHS.map((widths) => (
          <tr key={widths.join()} className="pgx-row pgx-row--ghost">
            {heads.map(([text, className], i) => (
              <td key={text} className={className}><Skel className={i ? '' : 'pgx-skel--name'} width={widths[i % widths.length]} /></td>
            ))}
            {chev && <td className="pgx-chev" />}
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

export const OverviewLoading = () => (
  <section role="status" aria-live="polite" aria-busy="true">
    <span className="pgx-sr">Cargando el resumen…</span>
    <dl className="adm-figures" aria-hidden="true">
      {OVERVIEW_FIGURES.map(([key, label]) => <div key={key} className="adm-figure"><dt>{label}</dt><dd><Skel width="3rem" /></dd></div>)}
    </dl>
    <div className="adm-sheet" aria-hidden="true"><Skel width="40%" /><Skel width="90%" /><Skel width="70%" /></div>
  </section>
);

const Tabs = ({ items, counts = false }) => (
  <ul className="adm-tabs" aria-hidden="true">
    {items.map(([code, label]) => (
      <li key={code || 'all'}>
        <span className="adm-tab"><span>{label}</span>{counts && <> <b><Skel width="1.5rem" /></b></>}</span>
      </li>
    ))}
  </ul>
);

const USERS_HEADS = [['Persona'], ['Rol'], ['Servicio', 'pgx-wide']];
const ACTIVITY_HEADS = [['Quién'], ['Qué hizo'], ['Sobre quién', 'pgx-wide']];
const RECEIVED_HEADS = [['Sample ID'], ['Recibida'], ['Por', 'pgx-wide'], ['Etapa actual']];

// Each list's rows while they load, for the page itself and for its skeleton.
export const UsersRowsLoading = () => <TableLoading label="Cargando usuarios…" heads={USERS_HEADS} />;
export const ActivityRowsLoading = () => <TableLoading label="Cargando actividad…" heads={ACTIVITY_HEADS} />;
export const ReceivedRowsLoading = () => <TableLoading label="Cargando recepciones…" heads={RECEIVED_HEADS} chev={false} />;

// The activity's period switch is fixed words, so it shows as it is (Hoy chosen, as the page opens).
const PeriodGhost = () => (
  <span className="adm-period" aria-hidden="true">
    {DATE_RANGES.map(([code, label]) => <span key={code} className="adm-period__opt" aria-pressed={code === 'today'}>{label}</span>)}
  </span>
);

const List = ({ tabs, counts, search, period = false, rows }) => (
  <>
    <Tabs items={tabs} counts={counts} />
    <div className="pgx-table adm-table">
      <div className="pgx-table__bar"><SearchGhost text={search} />{period && <PeriodGhost />}</div>
      {rows}
    </div>
  </>
);

// Each page's content under its title; the page frame (bar, title, lede, note) is AdminShell's.
const BODIES = {
  admin_overview: () => <OverviewLoading />,
  admin_users: () => <List tabs={ROLE_FILTERS} counts search="Buscar por nombre o email" rows={<UsersRowsLoading />} />,
  admin_activity: () => <List tabs={ACTIVITY_KINDS} search="Buscar por nombre o email" period rows={<ActivityRowsLoading />} />,
  // The desk opens on its search form alone; nothing else waits.
  reception: () => (
    <div className="rcp-search" role="status" aria-busy="true">
      <span className="pgx-sr">Cargando recepción…</span>
      <SearchGhost text="Sample ID, por ejemplo GX-09F3AA69" />
      <span className="adm-save" aria-hidden="true">Buscar</span>
    </div>
  ),
  reception_received: () => <List tabs={DATE_RANGES} search="Buscar por Sample ID" rows={<ReceivedRowsLoading />} />,
};

export const StaffPageBody = ({ page }) => {
  const Body = BODIES[page] ?? BODIES.admin_overview;
  return <Body />;
};

/** A whole staff page (bar, title, lede, content shape) while the session or the page's code loads. */
export const StaffPageSkeleton = ({ page }) => {
  const reception = page.startsWith('reception');
  return (
    <AdminShell section={page} {...(reception && { sections: RECEPTION_SECTIONS, role: RECEPTION_ROLE_LABEL })}>
      <StaffPageBody page={page} />
    </AdminShell>
  );
};
