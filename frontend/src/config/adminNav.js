// The admin panel's three sections, shown on the same module bar as the client results.
// `tint`/`ink`/`rung` colour each page like a result module; all start from the guide's blue.
export const ADMIN_SECTIONS = [
  { key: 'admin_overview', name: 'Resumen', title: 'Resumen', href: '/dashboard', tint: '#E3ECFA', ink: '#0F2341', rung: '#4F8FD6',
    lede: 'El estado del servicio y lo último que pasó con los datos.' },
  { key: 'admin_users', name: 'Usuarios', title: 'Usuarios', href: '/dashboard/admin/usuarios', tint: '#DCEFED', ink: '#123A3A', rung: '#3E9A93',
    lede: 'Las cuentas de GenomIA. Abre una fila para ver sus fechas o cambiar su rol.' },
  { key: 'admin_activity', name: 'Actividad', title: 'Actividad', href: '/dashboard/admin/actividad', tint: '#E6E4F5', ink: '#2E2A52', rung: '#7A71C9',
    lede: 'Quién tocó qué datos: lecturas de resultados, búsquedas de recepción y cambios de estado.' },
];

export const ADMIN_ROLE_LABEL = 'Administrador GenomIA';

// Reception: the desk (search + checklist) and the team's received list, each in its own tone.
export const RECEPTION_SECTIONS = [
  { key: 'reception', name: 'Recepción', title: 'Recepción', href: '/dashboard', tint: '#F4EADB', ink: '#3A2814', rung: '#C08A45',
    lede: 'Busca al cliente por su Sample ID para confirmar su pago o recibir su muestra.',
    note: 'Recepción. Las búsquedas, las verificaciones de RUT y las recepciones finalizadas quedan registradas.' },
  { key: 'reception_received', name: 'Recibidas', title: 'Recibidas', href: '/dashboard/recepcion/recibidas', tint: '#E3EDE0', ink: '#1E3420', rung: '#5E9A55',
    lede: 'Las muestras que recibió el equipo de recepción y en qué etapa van ahora.',
    note: 'Recepción. Solo se muestran Sample ID: ningún dato personal del cliente.' },
];

// The fixed tabs and figure names of the staff pages, shared by each page and its loading skeleton.
export const ROLE_FILTERS = [['', 'Todos'], ['CLIENTE', 'Clientes'], ['CUENTA', 'Cuentas creadas'], ['ANALISTA', 'Analistas'], ['RECEPCION', 'Recepción'], ['ADMIN', 'Administradores']];
export const ACTIVITY_KINDS = [['', 'Todo'], ['genetic', 'Resultados'], ['reception', 'Recepción'], ['status', 'Estados']];
// The period filter of the reception's received list and of the admin activity.
export const DATE_RANGES = [['today', 'Hoy'], ['week', 'Esta semana'], ['all', 'Todo']];
export const OVERVIEW_FIGURES = [
  ['clients', 'Clientes'],
  ['services_open', 'Servicios en curso'],
  ['services_completed', 'Informes listos'],
];

export const RECEPTION_ROLE_LABEL = 'Recepción GenomIA';
