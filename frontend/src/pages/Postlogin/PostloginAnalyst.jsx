import React, { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronDown, ChevronsUpDown, FlaskConical, RefreshCw, Search, X } from 'lucide-react';
import { apiRequest, API_ENDPOINTS, clearToken } from '../../config/api';
import AccountMenu from '../../components/AccountMenu/AccountMenu';
import ModuleTitle from '../../components/ModuleTitle/ModuleTitle';
import { useAdminStats } from '../../hooks/useAdminStats';
import '../../components/ResultsBar/ResultsBar.css';
import '../Farmacogenetica/Farmacogenetica.css';
import './PostloginAnalyst.css';

// The lab's four steps, in order; the analyst moves a sample one step forward at a time.
const STAGES = [
  // reception takes the sample at the counter; this step is the lab confirming it arrived
  { code: 'WAITING_SAMPLE', label: 'Por llegar al lab', next: 'Recibir en laboratorio' },
  { code: 'SAMPLE_RECEIVED', label: 'Muestra recibida', next: 'Iniciar análisis' },
  { code: 'PROCESSING', label: 'En análisis', next: 'Marcar completado' },
  { code: 'COMPLETED', label: 'Completado' },
];
const stageAt = (code) => STAGES.findIndex((s) => s.code === code);
const BAR = { ink: '#0f2341', tint: '#e3ecfa', rung: '#4f8fd6' };

const daysSince = (iso) => (iso ? Math.floor((Date.now() - new Date(iso).getTime()) / 86400000) : null);
const sinceLabel = (iso) => {
  const d = daysSince(iso);
  if (d === null) return 'Sin registro';
  return d === 0 ? 'Hoy' : d === 1 ? 'Ayer' : `Hace ${d} días`;
};

const SORTS = {
  stage: (a, b) => stageAt(a.service_status) - stageAt(b.service_status),
  since: (a, b) => (a.status_since || '').localeCompare(b.status_since || ''),
  sample: (a, b) => (a.sample_code || '').localeCompare(b.sample_code || ''),
};

// Where the sample stands: four ticks, the reached ones filled.
const StageTrack = ({ code }) => {
  const at = stageAt(code);
  return (
    <span className="an-track" role="img" aria-label={`Etapa ${at + 1} de ${STAGES.length}: ${STAGES[at]?.label}`}>
      {STAGES.map((s, i) => <i key={s.code} className={i <= at ? 'is-on' : undefined} />)}
      <b>{STAGES[at]?.label ?? code}</b>
    </span>
  );
};

const when = (iso) => new Date(iso).toLocaleString('es-CL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

// The sample's trail, asked for only when opened: every move with its time and the staff member who made it.
const History = ({ requestId }) => {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState(null);
  const [failed, setFailed] = useState(false);
  const toggle = async () => {
    setOpen((o) => !o);
    if (rows) return;
    const response = await apiRequest(`${API_ENDPOINTS.SERVICE_REQUESTS}${requestId}/history/`, { method: 'GET' });
    if (response.ok && Array.isArray(response.data)) setRows(response.data);
    else setFailed(true);
  };
  return (
    <div className="an-history">
      <button type="button" className="an-history__toggle" aria-expanded={open} onClick={(e) => { e.stopPropagation(); toggle(); }}>
        <ChevronDown size={15} aria-hidden="true" />
        {open ? 'Ocultar historial' : `Ver historial${rows ? ` (${rows.length} ${rows.length === 1 ? 'cambio' : 'cambios'})` : ''}`}
      </button>
      {open && (
        failed ? <p className="an-history__note" role="alert">No se pudo cargar el historial.</p>
          : !rows ? <p className="an-history__note" role="status">Cargando historial…</p>
            : (
              <ol className="an-history__list">
                {rows.map((r, i) => (
                  <li key={`${r.changed_at}-${i}`} className={r.step_back ? 'is-back' : undefined}>
                    <time dateTime={r.changed_at}>{when(r.changed_at)}</time>
                    <span>{r.step_back && <span aria-label="Retroceso">↩ </span>}{STAGES[stageAt(r.status)]?.label ?? r.status}</span>
                    <span>{r.actor_name} <small>· {r.actor_role}</small></span>
                  </li>
                ))}
              </ol>
            )
      )}
    </div>
  );
};

const PostloginAnalyst = ({ user }) => {
  const navigate = useNavigate();
  const { stats } = useAdminStats();
  const [rows, setRows] = useState(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState(null);
  const [sort, setSort] = useState(['stage', 1]);
  const [open, setOpen] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setFailed(false);
    const response = await apiRequest(API_ENDPOINTS.GET_USERS, { method: 'GET' });
    if (response.ok && Array.isArray(response.data)) setRows(response.data);
    else setFailed(true);
  }, []);
  useEffect(() => { load(); }, [load]);

  const handleLogout = async () => {
    try { await clearToken(); } catch { /* leave anyway */ }
    navigate('/');
  };

  const counts = useMemo(() => Object.fromEntries(STAGES.map((s) => [s.code, (rows || []).filter((r) => r.service_status === s.code).length])), [rows]);
  const pending = (rows?.length || 0) - counts.COMPLETED;

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const [key, dir] = sort;
    return (rows || [])
      .filter((r) => (!filter || r.service_status === filter) && (!q || (r.sample_code || '').toLowerCase().includes(q)))
      .sort((a, b) => dir * (SORTS[key](a, b) || SORTS.since(a, b)));
  }, [rows, query, filter, sort]);

  // verb: 'advance' or 'revert'; each move is a new row in the service's history, so a step back stays on record
  const move = async (row, verb) => {
    setBusy(true);
    const response = await apiRequest(`${API_ENDPOINTS.SERVICE_REQUESTS}${row.service_request_id}/${verb}/`, { method: 'POST', body: JSON.stringify({}) });
    setBusy(false);
    setOpen(null);
    if (response.ok) {
      const label = STAGES[stageAt(response.data.status)]?.label;
      setNotice(`${row.sample_code || 'Servicio'} ${verb === 'revert' ? 'volvió' : 'pasó'} a «${label}».`);
      setRows((all) => all.map((r) => (r.service_request_id === row.service_request_id
        ? { ...r, service_status: response.data.status, status_since: new Date().toISOString(), step_back: verb === 'revert' } : r)));
    } else {
      setNotice(`No se pudo ${verb === 'revert' ? 'retroceder' : 'avanzar'} ${row.sample_code || 'el servicio'}: ${response.data?.error || 'intenta de nuevo'}.`);
      load(); // someone else may have moved it; show the real state
    }
  };

  const head = (key, label, className) => (
    <th className={className} aria-sort={sort[0] === key ? (sort[1] > 0 ? 'ascending' : 'descending') : undefined}>
      <button type="button" onClick={() => setSort(([k, d]) => [key, k === key ? -d : 1])}>
        {label}<ChevronsUpDown size={13} aria-hidden="true" />
      </button>
    </th>
  );
  let group = null;

  return (
    <div className="analyst">
      <div className="rbar-space" aria-hidden="true" />
      <header className="rbar" style={{ '--ink': BAR.ink, '--tint': BAR.tint, '--rung': BAR.rung }}>
        <span className="rbar__back an-badge" aria-hidden="true"><FlaskConical size={22} strokeWidth={2.25} /></span>
        <nav className="rbar__strand" aria-label="Panel">
          <span className="rbar__mod an-here" data-shown="" style={{ '--dot': BAR.rung }}>
            <span className="rbar__name"><span className="rbar__label">Panel de laboratorio</span></span>
          </span>
        </nav>
        <AccountMenu user={user} onLogout={handleLogout} role="Analista GenomIA" />
      </header>

      <main className="pgx">
        <header className="pgx-hero">
          <ModuleTitle className="pgx-title" moduleKey="analyst" title="Cola de muestras" />
        </header>

        <dl className="an-kpis">
          <div><dt>Clientes registrados</dt><dd>{stats.totalUsers.toLocaleString('es-CL')}</dd></div>
          <div><dt>Servicios pagados</dt><dd>{(rows?.length ?? 0).toLocaleString('es-CL')}</dd></div>
          <div><dt>Por avanzar</dt><dd>{pending.toLocaleString('es-CL')}</dd></div>
          <div><dt>Completados</dt><dd>{counts.COMPLETED.toLocaleString('es-CL')}</dd></div>
        </dl>

        {failed && (
          <div className="pgx-status an-fail">
            <p role="alert">No fue posible cargar la cola.</p>
            <button type="button" className="pgx-retry" onClick={load}>Reintentar</button>
          </div>
        )}

        {rows && rows.length > 0 && (
          <div className={`pgx-pbar${filter ? ' is-filtered' : ''}`} role="group" aria-label="Filtrar por etapa">
            {STAGES.filter((s) => counts[s.code]).map((s) => (
              <button key={s.code} type="button" className={`pgx-pbar__seg an-seg--${s.code}`} style={{ flexGrow: counts[s.code] }}
                aria-pressed={filter === s.code} onClick={() => setFilter(filter === s.code ? null : s.code)}>
                <i aria-hidden="true" /><b>{counts[s.code]}</b><span>{s.label}</span>
              </button>
            ))}
          </div>
        )}

        <p className="an-notice" role="status">{notice}</p>

        <div className="pgx-table">
          <div className="pgx-table__bar">
            <label className="pgx-search">
              <Search size={17} aria-hidden="true" />
              <span className="pgx-sr">Buscar Sample ID</span>
              <input type="search" autoComplete="off" placeholder="Buscar Sample ID" value={query}
                onChange={(e) => { setQuery(e.target.value); setOpen(null); }} />
              {query && (
                <button type="button" className="pgx-search__clear" aria-label="Borrar búsqueda" onClick={() => setQuery('')}>
                  <X size={15} aria-hidden="true" />
                </button>
              )}
            </label>
            <button type="button" className="an-refresh" onClick={load} aria-label="Actualizar cola"><RefreshCw size={16} aria-hidden="true" /></button>
            <span className="pgx-table__count" aria-live="polite">{shown.length} {shown.length === 1 ? 'servicio' : 'servicios'}</span>
          </div>
          <table>
            <thead>
              <tr>
                {head('sample', 'Sample ID')}
                {head('stage', 'Etapa')}
                {head('since', 'En esta etapa', 'pgx-wide')}
                <th className="pgx-chev"><span className="pgx-sr">Acción</span></th>
              </tr>
            </thead>
            <tbody>
              {rows === null && !failed && [0, 1, 2].map((i) => (
                <tr key={i} className="pgx-row--ghost"><td colSpan={4}><span className="pgx-skel pgx-skel--name" style={{ '--w': `${40 + i * 15}%` }} /></td></tr>
              ))}
              {shown.map((row) => {
                const header = sort[0] === 'stage' && row.service_status !== group;
                group = row.service_status;
                const at = stageAt(row.service_status);
                // without a registered sample there is nothing to receive (the backend refuses it too)
                const noSample = !row.sample_code;
                const next = noSample && row.service_status === 'WAITING_SAMPLE' ? undefined : STAGES[at]?.next;
                // one step back, except from Completado: the client already sees results (admin decision)
                const back = at === 1 || at === 2 ? STAGES[at - 1] : null;
                const isOpen = open === row.service_request_id;
                const late = next && daysSince(row.status_since) >= 7;
                return (
                  <Fragment key={row.service_request_id}>
                    {header && <tr className="pgx-group"><th colSpan={4} scope="rowgroup">{STAGES[at]?.label ?? row.service_status}</th></tr>}
                    <tr className={`pgx-row${isOpen ? ' is-open' : ''}${next || back ? '' : ' an-done'}`} onClick={() => setOpen(isOpen ? null : row.service_request_id)}>
                      <td>
                        <button type="button" className="pgx-row__name an-code" aria-expanded={isOpen}>
                          {row.sample_code || 'Sin Sample ID'}
                        </button>
                        <span className="pgx-row__use">
                          {noSample && !next ? 'Pagado, pero recepción no registró la muestra' : `Solicitud ${String(row.service_request_id).slice(0, 8)}`}
                          {row.step_back && <b className="an-flag"> · ↩ Retrocedida</b>}
                        </span>
                      </td>
                      <td><StageTrack code={row.service_status} /></td>
                      <td className={`pgx-wide${late ? ' an-late' : ''}`}>{sinceLabel(row.status_since)}</td>
                      <td className="pgx-chev"><ChevronDown size={16} aria-hidden="true" /></td>
                    </tr>
                    {isOpen && (
                      <tr className="pgx-row-detail">
                        <td colSpan={4}>
                          <div className="pgx-detail an-confirm">
                            <p>
                              {next ? <>Pasar <b>{row.sample_code || 'este servicio'}</b> de «{STAGES[at].label}» a «{STAGES[at + 1].label}».</>
                                : at === STAGES.length - 1 ? <><b>{row.sample_code}</b> está completado: el cliente ya ve sus resultados y no se puede mover.</>
                                  : back ? <><b>{row.sample_code || 'Este servicio'}</b> no tiene muestra registrada en recepción; solo puede volver atrás.</>
                                    : <><b>{row.sample_code || 'Este servicio'}</b> no tiene muestra registrada en recepción: no se puede mover.</>}
                              {next && STAGES[at + 1].code === 'COMPLETED' && ' El cliente verá sus resultados y ya no se podrá retroceder.'}
                              {back && ' Si te equivocaste, puedes volver un paso: queda registrado quién y cuándo.'}
                            </p>
                            {(next || back) && <div className="an-actions">
                              {next && (
                                <button type="button" className="an-go" disabled={busy} onClick={(e) => { e.stopPropagation(); move(row, 'advance'); }}>
                                  {busy ? 'Guardando…' : next}
                                </button>
                              )}
                              {back && (
                                <button type="button" className="an-back" disabled={busy} onClick={(e) => { e.stopPropagation(); move(row, 'revert'); }}>
                                  Volver a «{back.label}»
                                </button>
                              )}
                              <button type="button" className="an-cancel" onClick={(e) => { e.stopPropagation(); setOpen(null); }}>Cancelar</button>
                            </div>}
                          </div>
                          {/* keyed by the last move, so a fresh move reloads the trail */}
                          <History key={row.status_since} requestId={row.service_request_id} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
              {rows && !shown.length && (
                <tr className="pgx-none"><td colSpan={4}>{rows.length ? 'Ningún servicio coincide con el filtro.' : 'No hay servicios pagados todavía.'}</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </main>
    </div>
  );
};

export default PostloginAnalyst;
