import React from 'react';
import { useNavigate } from 'react-router-dom';
import { clearToken } from '../../config/api';
import { ADMIN_ROLE_LABEL, ADMIN_SECTIONS } from '../../config/adminNav';
import { useSession } from '../../hooks/useSession';
import ModuleTitle from '../../components/ModuleTitle/ModuleTitle';
import ResultsBar from '../../components/ResultsBar/ResultsBar';
import '../Farmacogenetica/Farmacogenetica.css';
import './Admin.css';

/**
 * One staff page laid out like a result module: the module bar with the role's sections, the
 * section's title, its sheets and the small closing note. Colours come from the section (adminNav).
 * Defaults are the admin's; reception passes its own sections and role label. Lede and note come from the section.
 */
const AdminShell = ({
  section, children, sections = ADMIN_SECTIONS, role = ADMIN_ROLE_LABEL,
}) => {
  const { user } = useSession();
  const navigate = useNavigate();
  const page = sections.find((s) => s.key === section) ?? sections[0];
  const { lede, note = 'Panel de administración. Los accesos a datos personales quedan registrados.' } = page;

  const handleLogout = async () => {
    await clearToken();
    navigate('/');
  };

  return (
    <div className="adm-layout" style={{ '--ink': page.ink, '--tint': page.tint, '--rung': page.rung }}>
      <main className="adm-main">
        <ResultsBar user={user} onLogout={handleLogout} modules={sections} back={false} accountRole={role} />
        <div className="pgx adm">
          <header className="pgx-hero">
            <ModuleTitle className="pgx-title" moduleKey={page.key} title={page.title} />
            {lede && <p className="pgx-hero__lede">{lede}</p>}
          </header>
          {children}
          <footer className="pgx-foot">
            <p>{note}</p>
          </footer>
        </div>
      </main>
    </div>
  );
};

export default AdminShell;
