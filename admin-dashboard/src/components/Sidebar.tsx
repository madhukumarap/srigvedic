import { Users, LayoutDashboard, LogOut, X } from 'lucide-react';
import { navGroups, resources, canView, type PageKey, type AdminUser } from '../config/resources';
import { humanize } from '../lib/format';
export default function Sidebar({
  active,
  partners,
  onSelect,
  onLogout,
  user,
  open,
  onClose,
}: {
  active: PageKey;
  partners?: () => void;
  onSelect: (key: PageKey) => void;
  onLogout: () => void;
  user: AdminUser;
  open: boolean;
  onClose: () => void;
}) {
  return (
    <>
      {open && <button className="drawer-scrim" aria-label="Close navigation" onClick={onClose} />}
      <aside className={'sidebar' + (open ? ' drawer-open' : '')}>
        <div className="sidebar-top">
          <div className="brand-lockup">
            <img src={import.meta.env.BASE_URL + 'icon.png'} className="brand-icon" alt="" />
            <div>
              <strong>Sri G Vedic</strong>
              <span>Admin portal</span>
            </div>
          </div>
          <button className="drawer-close icon-button" onClick={onClose} aria-label="Close navigation">
            <X size={21} />
          </button>
        </div>
        <nav aria-label="Dashboard navigation">
          <button
            className={'nav-link ' + (active === 'overview' ? 'selected' : '')}
            aria-current={active === 'overview' ? 'page' : undefined}
            onClick={() => onSelect('overview')}
          >
            <LayoutDashboard size={19} />
            Overview
          </button>
          {partners && (
            <button className="nav-link" onClick={partners}>
              <Users size={18} />
              Business dashboard
            </button>
          )}
          {navGroups
            .filter((g) =>
              g.items.some(
                (key) => canView(key, user.role) && !['astrologers', 'consultations'].includes(key),
              ),
            )
            .map((g) => (
              <div className="nav-group" key={g.title}>
                <h2>{g.title}</h2>
                {g.items
                  .filter(
                    (key) => canView(key, user.role) && !['astrologers', 'consultations'].includes(key),
                  )
                  .map((key) => {
                    const config = resources[key],
                      Icon = config.icon;
                    return (
                      <button
                        key={key}
                        className={'nav-link ' + (active === key ? 'selected' : '')}
                        aria-current={active === key ? 'page' : undefined}
                        onClick={() => onSelect(key)}
                      >
                        <Icon size={17} />
                        {config.label}
                      </button>
                    );
                  })}
              </div>
            ))}
        </nav>
        <div className="sidebar-user">
          <div className="avatar">{(user.name || user.email || 'A')[0].toUpperCase()}</div>
          <div className="sidebar-user-text">
            <strong>{user.name || user.email || 'Administrator'}</strong>
            <span>{humanize(user.role)}</span>
          </div>
          <button
            className="icon-button signout"
            aria-label="Sign out"
            title="Sign out"
            onClick={onLogout}
          >
            <LogOut size={18} />
          </button>
        </div>
      </aside>
    </>
  );
}
