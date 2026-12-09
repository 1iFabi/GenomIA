import React, { Fragment, useEffect, useRef, useState } from 'react';
import { Check, CircleCheck, Printer, Search } from 'lucide-react';
import { apiRequest, API_ENDPOINTS } from '../../config/api';
import { RECEPTION_ROLE_LABEL, RECEPTION_SECTIONS } from '../../config/adminNav';
import AdminShell from '../Admin/AdminShell';
import { printLabel } from './printLabel';
import { formatWhen } from '../Admin/activityText';
import { formatRutInput, normalizeRut } from '../../lib/rut';

const STATUS_LABELS = {
  NO_PURCHASED: 'Sin servicio',
  PENDING: 'Pagado',
  WAITING_SAMPLE: 'Esperando muestra',
  SAMPLE_RECEIVED: 'Muestra recibida',
  PROCESSING: 'En análisis',
  COMPLETED: 'Completado',
};
// A guide on screen only: nothing here is saved. The RUT item is ticked by the server's answer.
const GROUPS = [
  ['Identidad', [['rut', 'RUT coincide con la cédula'], ['nombre', 'Nombre y apellido coinciden']]],
  ['Consentimiento', [['consentimiento', 'Consentimiento informado firmado'], ['entiende', 'Entiende el procedimiento']]],
  ['Muestra', [['muestra', 'Muestra biológica recibida'], ['etiqueta', 'Etiqueta con el Sample ID pegada']]],
];
const EMPTY = Object.fromEntries(GROUPS.flatMap(([, items]) => items.map(([key]) => [key, false])));
const TOTAL = Object.keys(EMPTY).length;

const nameOf = (c) => [c.first_name, c.last_name].filter(Boolean).join(' ') || 'Sin nombre';

// The RUT is never sent to the browser (Ley 21.719): reception types it and the backend answers match/no match.
// The server requires a match before confirming a payment and before finishing a reception.
const RutCheck = ({ userId, onResult }) => {
  const [rut, setRut] = useState('');
  const [matches, setMatches] = useState(null);
  const [error, setError] = useState('');
  const validRut = normalizeRut(rut);
  // Only call it invalid once a whole RUT (7+ body digits and a check digit) is typed.
  const invalid = !validRut && rut.includes('-') && rut.split('-')[0].replace(/\D/g, '').length >= 7;

  const verify = async (event) => {
    event.preventDefault();
    if (!validRut) return;
    setError('');
    const response = await apiRequest(API_ENDPOINTS.RECEPTION_VERIFY_RUT, {
      method: 'POST',
      body: JSON.stringify({ userId, rut: validRut }),
    });
    if (!response.ok) {
      setError(response.data?.error || response.data?.detail || 'No se pudo verificar el RUT.');
      return;
    }
    setMatches(response.data.matches);
    onResult(response.data.matches);
  };

  return (
    <form className="rcp-rut" onSubmit={verify}>
      <input
        type="text"
        inputMode="text"
        autoComplete="off"
        maxLength={12}
        aria-label="RUT de la cédula"
        aria-invalid={invalid}
        placeholder="12.345.678-K"
        value={rut}
        onChange={(e) => { setRut(formatRutInput(e.target.value)); setMatches(null); setError(''); onResult(null); }}
      />
      <button type="submit" className="rcp-ghost" disabled={!validRut}>Verificar</button>
      {(invalid || matches === false || error) && (
        <p className="adm-msg adm-msg--error" role="alert">
          {invalid ? 'RUT inválido: revisa el dígito verificador.' : error || 'El RUT no coincide con el de la cuenta.'}
        </p>
      )}
    </form>
  );
};

const Checklist = ({ client, sampleCode, rutVerified, onDone }) => {
  const [checks, setChecks] = useState({ ...EMPTY, rut: rutVerified });
  const [printed, setPrinted] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [finishError, setFinishError] = useState('');
  const [rutMatches, setRutMatches] = useState(rutVerified || null);
  const done = Object.values(checks).filter(Boolean).length;
  const ready = done === TOTAL;

  const rutResult = (matches) => {
    setRutMatches(matches);
    setChecks((prev) => ({ ...prev, rut: matches === true }));
  };

  const print = () => {
    printLabel(sampleCode, nameOf(client));
    setPrinted(true);
  };

  // Logged on the server; it also refuses unless this receptionist matched the client's RUT.
  const finish = async () => {
    setFinishing(true);
    setFinishError('');
    const response = await apiRequest(API_ENDPOINTS.RECEPTION_COMPLETE, {
      method: 'POST',
      body: JSON.stringify({ userId: client.user_id }),
    });
    setFinishing(false);
    if (!response.ok) {
      setFinishError(response.data?.error || 'No se pudo registrar la recepción.');
      return;
    }
    onDone();
  };

  const rutStatus = rutMatches === true ? ['ok', 'Coincide'] : rutMatches === false ? ['bad', 'No coincide'] : ['wait', 'Sin verificar'];

  return (
    <section className="adm-sheet rcp-checklist" aria-labelledby="rcp-checklist">
      <div className="adm-sheet__head">
        <h2 id="rcp-checklist">Checklist de recepción</h2>
        <span className="rcp-progress" aria-live="polite">{done} de {TOTAL}</span>
      </div>
      <div className="rcp-bar" aria-hidden="true"><i style={{ '--done': done / TOTAL }} /></div>

      <ol className="rcp-steps">
        {GROUPS.map(([title, items], n) => {
          const groupDone = items.every(([key]) => checks[key]);
          return (
            <li key={title} className={groupDone ? 'rcp-step is-done' : 'rcp-step'}>
              <div className="rcp-step__head">
                <span className="rcp-step__num" aria-hidden="true">{groupDone ? <Check size={14} strokeWidth={3} /> : n + 1}</span>
                <h3>{title}</h3>
              </div>
              <div className="rcp-step__items">
                {items.map(([key, label]) => (
                  <Fragment key={key}>
                    <label className={checks[key] ? 'rcp-check is-on' : 'rcp-check'}>
                      <input
                        type="checkbox"
                        checked={checks[key]}
                        disabled={key === 'rut'}
                        onChange={() => setChecks((prev) => ({ ...prev, [key]: !prev[key] }))}
                      />
                      <span className="rcp-box" aria-hidden="true"><Check size={14} strokeWidth={3} /></span>
                      <span className="rcp-check__text">{label}</span>
                      {key === 'rut' && <span className={`rcp-pill rcp-pill--${rutStatus[0]}`}>{rutStatus[1]}</span>}
                    </label>
                    {key === 'rut' && !rutVerified && <RutCheck userId={client.user_id} onResult={rutResult} />}
                  </Fragment>
                ))}
              </div>
            </li>
          );
        })}
      </ol>

      <div className="rcp-foot">
        <button type="button" className={printed ? 'rcp-ghost' : 'adm-save'} disabled={!ready || !sampleCode} onClick={print}>
          <Printer size={16} aria-hidden="true" /> Imprimir etiqueta
        </button>
        <button type="button" className={printed ? 'adm-save' : 'rcp-ghost'} disabled={!ready || !printed || finishing} onClick={finish}>
          {finishing ? 'Registrando…' : 'Finalizar recepción'}
        </button>
        <p className="adm-muted" aria-live="polite">
          {!ready
            ? `Completa los 6 puntos para imprimir la etiqueta (faltan ${TOTAL - done}).`
            : printed
              ? 'Pega la etiqueta en el tubo y finaliza la recepción.'
              : 'Todo listo: imprime la etiqueta.'}
        </p>
        {finishError && <p className="adm-msg adm-msg--error rcp-foot__error" role="alert">{finishError}</p>}
      </div>
    </section>
  );
};

const PostloginReception = () => {
  const [query, setQuery] = useState('');
  // idle | empty | loading | error | none | found
  const [state, setState] = useState({ status: 'idle' });
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState(null);
  // Match answered by the server for the client on screen; reset with every new search.
  const [rutOk, setRutOk] = useState(false);
  const searchInput = useRef(null);
  const focusSearch = useRef(false);

  // "Atender al siguiente" hands the cursor back to the search box once it is rendered again.
  useEffect(() => {
    if (focusSearch.current) {
      focusSearch.current = false;
      searchInput.current?.focus();
    }
  });

  const next = () => {
    setQuery('');
    setMessage(null);
    setRutOk(false);
    setState({ status: 'idle' });
    focusSearch.current = true;
  };

  const lookup = async (code) => {
    const params = new URLSearchParams({ sample_code: code });
    const response = await apiRequest(`${API_ENDPOINTS.RECEPTION_SEARCH}?${params.toString()}`, { method: 'GET' });
    return response.ok ? response.data?.results || [] : null;
  };

  const search = async (raw) => {
    const code = raw.trim();
    setMessage(null);
    setRutOk(false);
    if (!code) {
      setState({ status: 'empty' });
      return;
    }
    setState({ status: 'loading', code });
    const found = await lookup(code);
    if (found === null) setState({ status: 'error', code });
    else if (found.length === 1) setState({ status: 'found', code, client: found[0] });
    else setState({ status: 'none', code });
  };

  const confirmPayment = async () => {
    setMessage(null);
    setConfirming(true);
    const response = await apiRequest(API_ENDPOINTS.CONFIRM_PAYMENT, {
      method: 'POST',
      body: JSON.stringify({ userId: state.client.user_id }),
    });
    if (!response.ok) {
      setConfirming(false);
      setMessage({ error: true, text: response.data?.error || 'No se pudo confirmar el pago.' });
      return;
    }
    const { sampleCode, sampleEmailSent } = response.data;
    const refreshed = await lookup(sampleCode);
    setConfirming(false);
    if (refreshed?.length === 1) setState({ status: 'found', code: sampleCode, client: refreshed[0] });
    setMessage({
      error: false,
      text: sampleEmailSent
        ? `Pago confirmado. Sample ID ${sampleCode} enviado al correo del cliente.`
        : `Pago confirmado. Sample ID ${sampleCode}. No se pudo enviar el correo: entrégaselo al cliente.`,
    });
  };

  const { status, client } = state;
  const sampleCode = client?.service_samples?.[0]?.sample_code || client?.client_code || '';
  const hasService = Boolean(client?.service_request_status);
  const stage = client?.service_request_status || client?.service_status;

  return (
    <AdminShell
      sections={RECEPTION_SECTIONS}
      section="reception"
      role={RECEPTION_ROLE_LABEL}
    >
      <form className="rcp-search" role="search" onSubmit={(e) => { e.preventDefault(); search(query); }}>
        <label className="pgx-search">
          <Search size={18} aria-hidden="true" />
          <span className="pgx-sr">Sample ID</span>
          <input ref={searchInput} type="text" value={query} placeholder="Sample ID, por ejemplo GX-09F3AA69" autoComplete="off" spellCheck="false"
            onChange={(e) => setQuery(e.target.value)} />
        </label>
        <button type="submit" className="adm-save" disabled={status === 'loading'}>Buscar</button>
      </form>

      {status === 'empty' && <p className="adm-msg adm-msg--error rcp-note" role="alert">Ingresa un Sample ID para buscar.</p>}
      {status === 'none' && <p className="adm-msg rcp-note" role="status">No hay ningún cliente con el Sample ID {state.code}.</p>}
      {status === 'error' && (
        <div className="pgx-status rcp-note">
          <p role="alert">No se pudo buscar. Revisa la conexión e intenta de nuevo.</p>
          <button type="button" className="pgx-retry" onClick={() => search(state.code)}>Reintentar</button>
        </div>
      )}
      {status === 'loading' && (
        <div className="adm-sheet" role="status" aria-busy="true">
          <span className="pgx-sr">Buscando muestra…</span>
          {['30%', '55%', '40%'].map((w) => <span key={w} className="pgx-skel" style={{ '--w': w }} aria-hidden="true" />)}
        </div>
      )}

      {status === 'found' && (
        <>
          <section className="adm-sheet rcp-card" aria-label="Cliente">
            <dl className="rcp-facts">
              <div className="rcp-facts__code"><dt>Sample ID</dt><dd className="rcp-code">{sampleCode || '—'}</dd></div>
              <div><dt>Estado</dt><dd>{STATUS_LABELS[stage] || stage}</dd></div>
              <div><dt>Paciente</dt><dd>{nameOf(client)}</dd></div>
            </dl>
            {client.last_received && (
              <p className="rcp-already" role="note">
                Ya se recibió este Sample ID el {formatWhen(client.last_received.at)}, por {client.last_received.received_by}.
                Revisa que no sea un tubo repetido antes de volver a recibirlo.
              </p>
            )}
            {!hasService && (
              <div className="rcp-pay">
                <p className="adm-muted">Pide la cédula y verifica el RUT antes de confirmar el pago.</p>
                <RutCheck key={client.user_id} userId={client.user_id} onResult={(matches) => setRutOk(matches === true)} />
                <button type="button" className="adm-save" onClick={confirmPayment} disabled={confirming || !rutOk}>
                  {confirming ? 'Confirmando…' : 'Confirmar pago'}
                </button>
              </div>
            )}
            {message && <p className={message.error ? 'adm-msg adm-msg--error' : 'adm-msg'} role="status">{message.text}</p>}
          </section>
          {hasService && (
            <Checklist key={client.user_id} client={client} sampleCode={sampleCode} rutVerified={rutOk}
              onDone={() => setState({ status: 'done', code: sampleCode, client })} />
          )}
        </>
      )}

      {status === 'done' && (
        <section className="adm-sheet rcp-done" aria-labelledby="rcp-done" role="status">
          <CircleCheck size={28} aria-hidden="true" />
          <div>
            <h2 id="rcp-done">Recepción completa</h2>
            <p>La recepción de <b>{state.code}</b> quedó registrada. Entrega el tubo al laboratorio.</p>
          </div>
          <button type="button" className="adm-save" onClick={next}>Atender al siguiente</button>
        </section>
      )}
    </AdminShell>
  );
};

export default PostloginReception;
