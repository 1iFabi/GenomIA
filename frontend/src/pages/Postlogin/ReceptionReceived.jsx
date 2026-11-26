import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { API_ENDPOINTS, apiRequest } from '../../config/api';
import { RECEPTION_ROLE_LABEL, RECEPTION_SECTIONS } from '../../config/adminNav';
import AdminShell from '../Admin/AdminShell';
import { STAGE_NAMES, formatWhen } from '../Admin/activityText';

const RANGES = [['today', 'Hoy'], ['week', 'Esta semana'], ['all', 'Todo']];
const EMPTY_TEXT = {
  today: 'Hoy aún no se ha recibido ninguna muestra.',
  week: 'Esta semana aún no se ha recibido ninguna muestra.',
  all: 'Aún no se ha recibido ninguna muestra.',
};
const PAUSE_MS = 300;

const urlFor = ({ range, q, before }) => {
  const params = new URLSearchParams({ range });
  if (q) params.set('q', q);
  if (before) params.set('before', before);
  return `${API_ENDPOINTS.RECEPTION_RECEIVED}?${params.toString()}`;
};

/** The whole reception team's finished receptions: Sample ID, when, who, and the stage it is in now. */
const ReceptionReceived = () => {
  const [range, setRange] = useState('today');
  const [query, setQuery] = useState('');
  const [q, setQ] = useState('');
  const [state, setState] = useState({ status: 'loading', rows: [], next: null, more: false });
  const latest = useRef(0);

  useEffect(() => {
    const timer = setTimeout(() => setQ(query.trim()), PAUSE_MS);
    return () => clearTimeout(timer);
  }, [query]);

  const load = useCallback(async (before) => {
    const ticket = ++latest.current;
    setState((s) => (before ? { ...s, more: true } : { status: 'loading', rows: [], next: null, more: false }));
    const resp = await apiRequest(urlFor({ range, q, before }), { method: 'GET' });
    if (ticket !== latest.current) return; // a newer filter already asked
    if (!resp.ok) {
      setState((s) => (before ? { ...s, more: false } : { status: 'error', rows: [], next: null, more: false }));
      return;
    }
    setState((s) => ({
      status: 'ready',
      rows: before ? [...s.rows, ...resp.data.receptions] : resp.data.receptions,
      next: resp.data.next_before,
      more: false,
    }));
  }, [range, q]);

  useEffect(() => { load(); }, [load]);

  const { status, rows, next, more } = state;

  return (
    <AdminShell
      sections={RECEPTION_SECTIONS}
      section="reception_received"
      role={RECEPTION_ROLE_LABEL}
      lede="Las muestras que recibió el equipo de recepción y en qué etapa van ahora."
      note="Recepción. Solo se muestran Sample ID: ningún dato personal del cliente."
    >
      <ul className="adm-tabs" aria-label="Periodo">
        {RANGES.map(([code, label]) => (
          <li key={code}>
            <button type="button" className="adm-tab" aria-pressed={range === code} onClick={() => setRange(code)}><span>{label}</span></button>
          </li>
        ))}
      </ul>
      <div className="pgx-table adm-table">
        <div className="pgx-table__bar">
          <label className="pgx-search">
            <Search size={17} aria-hidden="true" />
            <span className="pgx-sr">Buscar por Sample ID</span>
            <input type="search" value={query} placeholder="Buscar por Sample ID" autoComplete="off" spellCheck="false"
              onChange={(e) => setQuery(e.target.value)} />
            {query && (
              <button type="button" className="pgx-search__clear" aria-label="Borrar búsqueda" onClick={() => setQuery('')}>
                <X size={15} aria-hidden="true" />
              </button>
            )}
          </label>
          {status === 'ready' && (
            <span className="pgx-table__count" aria-live="polite">
              {rows.length}{next ? '+' : ''} {rows.length === 1 ? 'muestra' : 'muestras'}
            </span>
          )}
        </div>
        {status === 'loading' && (
          <div className="adm-more" role="status" aria-busy="true">
            <span className="pgx-sr">Cargando recepciones…</span>
            <span className="pgx-skel" style={{ '--w': '60%' }} aria-hidden="true" />
          </div>
        )}
        {status === 'error' && (
          <div className="pgx-status adm-more">
            <p role="alert">No se pudo cargar la lista de recepciones.</p>
            <button type="button" className="pgx-retry" onClick={() => load()}>Reintentar</button>
          </div>
        )}
        {status === 'ready' && (
          <table>
            <thead>
              <tr>
                <th><span className="pgx-th">Sample ID</span></th>
                <th><span className="pgx-th">Recibida</span></th>
                <th className="pgx-wide"><span className="pgx-th">Por</span></th>
                <th><span className="pgx-th">Etapa actual</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="rcv-row">
                  <td className="rcv-code">{r.sample_code || <span className="adm-muted">Sin código</span>}</td>
                  <td><time dateTime={r.at}>{formatWhen(r.at)}</time></td>
                  <td className="pgx-wide">{r.received_by}</td>
                  <td>{r.stage ? STAGE_NAMES[r.stage] ?? r.stage : <span className="adm-muted">Sin servicio vigente</span>}</td>
                </tr>
              ))}
              {!rows.length && (
                <tr className="pgx-none"><td colSpan={4}>{q ? 'Ningún Sample ID coincide.' : EMPTY_TEXT[range]}</td></tr>
              )}
            </tbody>
          </table>
        )}
        {status === 'ready' && next && (
          <div className="adm-more">
            <button type="button" className="pgx-retry" disabled={more} onClick={() => load(next)}>{more ? 'Cargando…' : 'Cargar más'}</button>
          </div>
        )}
      </div>
    </AdminShell>
  );
};

export default ReceptionReceived;
