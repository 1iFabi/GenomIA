// Which staff panel this browser opened last, so a reload draws that panel's skeleton instead of the
// client stage while /me answers. Only the panel kind is kept (no name, email or id), and it never
// grants anything: access is still decided by the session.
const KEY = 'genomia:panel';
const PANELS = ['admin', 'analyst', 'reception'];

// The staff panel a user opens, in the dashboard's role precedence; null for a client.
export const panelOf = (user) => {
  const roles = Array.isArray(user?.roles) ? user.roles : [];
  if (user?.is_admin || user?.is_staff || roles.includes('ADMIN')) return 'admin';
  if (user?.is_analyst || roles.includes('ANALISTA')) return 'analyst';
  if (user?.is_reception || roles.includes('RECEPCION')) return 'reception';
  return null;
};

export const readPanelHint = () => {
  try {
    const panel = localStorage.getItem(KEY);
    return PANELS.includes(panel) ? panel : null;
  } catch {
    return null; // storage blocked
  }
};

export const writePanelHint = (panel) => {
  try {
    if (PANELS.includes(panel)) localStorage.setItem(KEY, panel);
    else localStorage.removeItem(KEY);
  } catch { /* storage blocked */ }
};
