import React, { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, Search, X } from 'lucide-react';
import { API_ENDPOINTS, apiRequest } from '../../config/api';
import { ACTIVITY_KINDS, DATE_RANGES } from '../../config/adminNav';
import AdminShell from './AdminShell';
import { ActivityRowsLoading } from './StaffLoading';
import { describeEvent, formatWhen, outcomeText } from './activityText';

const ROLE_LABEL = { CLIENTE: 'Cliente', ANALISTA: 'Analista', RECEPCION: 'Recepción', ADMIN: 'Administrador' };
const PAUSE_MS = 300;

// The end of a period offers the next wider one; 'all' has nothing wider.
const WIDER = { today: ['week', 'Eso es todo lo de hoy.', 'Ver esta semana'], week: ['all', 'Eso es todo lo de esta semana.', 'Ver todo'] };
const NOTHING = { today: 'Hoy aún no hay actividad.', week: 'No hubo actividad esta semana.', all: 'Aún no hay actividad registrada.' };

const urlFor = ({ range, kind, q, before }) => {
  const params = new URLSearchParams({ range });
  if (kind) params.set('kind', kind);
  if (q) params.set('q', q);
  if (before) params.set('before', before); // URLSearchParams encodes the '+' of the offset
  return `${API_ENDPOINTS.ADMIN_ACTIVITY}?${params}`;
};

const Person = ({ label, person }) => (
  <dl>
    <div><dt>{label}</dt><dd>{person.name}</dd></div>
    {person.email && <div><dt>Email</dt><dd>{person.email}</dd></div>}
    {person.role && <div><dt>Rol</dt><dd>{ROLE_LABEL[person.role] ?? person.role}</dd></div>}
  </dl>
);

const AdminActivity = () => {
  const [range, setRange] = useState('today');
  const [kind, setKind] = useState('');
  const [query, setQuery] = useState('');
  const [q, setQ] = useState('');
  const [state, setState] = useState({ status: 'loading', events: [], next: null, more: false });
  const [openId, setOpenId] = useState(null);
  const latest = useRef(0);

  // Typing waits for a short pause before asking the server.
  useEffect(() => {
    const timer = setTimeout(() => setQ(query.trim()), PAUSE_MS);
    return () => clearTimeout(timer);
  }, [query]);

  const load = useCallback(async (before) => {
    const ticket = ++latest.current;
    setState((s) => (before ? { ...s, more: true } : { status: 'loading', events: [], next: null, more: false }));
    const resp = await apiRequest(urlFor({ range, kind, q, before }), { method: 'GET' });
    if (ticket !== latest.current) return; // a newer filter already asked
    if (!resp.ok) {
      setState((s) => (before ? { ...s, more: false } : { status: 'error', events: [], next: null, more: false }));
      return;
    }
    setState((s) => ({
      status: 'ready',
      events: before ? [...s.events, ...resp.data.events] : resp.data.events,
      next: resp.data.next_before,
      more: false,
    }));
  }, [range, kind, q]);

  useEffect(() => { load(); }, [load]);

  const { status, events, next, more } = state;
  const wider = WIDER[range];

  return (
    <AdminShell section="admin_activity">
      <ul className="adm-tabs" aria-label="Filtrar por tipo">
        {ACTIVITY_KINDS.map(([code, label]) => (
          <li key={code || 'all'}>
            <button type="button" className="adm-tab" aria-pressed={kind === code} onClick={() => setKind(code)}><span>{label}</span></button>
          </li>
        ))}
      </ul>
      <div className="pgx-table adm-table">
        <div className="pgx-table__bar">
          <label className="pgx-search">
            <Search size={17} aria-hidden="true" />
            <span className="pgx-sr">Buscar por nombre o email</span>
            <input type="search" value={query} placeholder="Buscar por nombre o email" onChange={(e) => setQuery(e.target.value)} />
            {query && (
              <button type="button" className="pgx-search__clear" aria-label="Borrar búsqueda" onClick={() => setQuery('')}>
                <X size={15} aria-hidden="true" />
              </button>
            )}
          </label>
          <div className="adm-period" role="group" aria-label="Periodo">
            {DATE_RANGES.map(([code, label]) => (
              <button key={code} type="button" className="adm-period__opt" aria-pressed={range === code} onClick={() => setRange(code)}>{label}</button>
            ))}
          </div>
        </div>
        {status === 'loading' && <ActivityRowsLoading />}
        {status === 'error' && (
          <div className="pgx-status adm-more">
            <p role="alert">No se pudo cargar la actividad.</p>
            <button type="button" className="pgx-retry" onClick={() => load()}>Reintentar</button>
          </div>
        )}
        {status === 'ready' && (
          <table>
            <thead>
              <tr>
                <th><span className="pgx-th">Quién</span></th>
                <th><span className="pgx-th">Qué hizo</span></th>
                <th className="pgx-wide"><span className="pgx-th">Sobre quién</span></th>
                <th className="pgx-chev"><span className="pgx-sr">Detalle</span></th>
              </tr>
            </thead>
            <tbody>
              {events.map((e) => {
                const isOpen = openId === e.id;
                const detailId = `adm-event-${e.id}`;
                const toggle = () => setOpenId(isOpen ? null : e.id);
                return (
                  <Fragment key={e.id}>
                    <tr className={isOpen ? 'pgx-row is-open' : 'pgx-row'} onClick={toggle}>
                      <td>
                        <button type="button" className="pgx-row__name" aria-expanded={isOpen} aria-controls={isOpen ? detailId : undefined}
                          onClick={(ev) => { ev.stopPropagation(); toggle(); }}>{e.actor.name}</button>
                        <span className="adm-email">{ROLE_LABEL[e.actor.role] ?? ''}</span>
                      </td>
                      <td>
                        {describeEvent(e)}
                        <span className="adm-email"><time dateTime={e.at}>{formatWhen(e.at)}</time></span>
                      </td>
                      <td className="pgx-wide">{e.subject ? e.subject.name : <span className="adm-muted">Sin resultado</span>}</td>
                      <td className="pgx-chev"><ChevronDown size={16} aria-hidden="true" /></td>
                    </tr>
                    {isOpen && (
                      <tr className="pgx-row-detail">
                        <td colSpan={4}>
                          <div className="adm-detail" id={detailId}>
                            <Person label="Quién" person={e.actor} />
                            {e.subject ? <Person label="Sobre quién" person={e.subject} /> : <p className="adm-muted">La búsqueda no encontró a nadie.</p>}
                            <dl>
                              <div><dt>Cuándo</dt><dd>{formatWhen(e.at)}</dd></div>
                              {e.outcome && <div><dt>Resultado</dt><dd>{outcomeText(e.outcome)}</dd></div>}
                            </dl>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
              {!events.length && <tr className="pgx-none"><td colSpan={4}>{q || kind ? 'Ningún evento coincide.' : NOTHING[range]}</td></tr>}
            </tbody>
          </table>
        )}
        {status === 'ready' && next && (
          <div className="adm-more">
            <button type="button" className="pgx-retry" disabled={more} onClick={() => load(next)}>{more ? 'Cargando…' : 'Cargar más'}</button>
          </div>
        )}
        {status === 'ready' && !next && wider && (
          <div className="adm-more adm-more--end">
            {events.length > 0 && <p className="adm-muted">{wider[1]}</p>}
            <button type="button" className="pgx-retry" onClick={() => setRange(wider[0])}>{wider[2]}</button>
          </div>
        )}
      </div>
    </AdminShell>
  );
};

export default AdminActivity;
