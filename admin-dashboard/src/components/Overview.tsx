import { ArrowUpRight, ChevronRight, RefreshCw } from 'lucide-react';
import {
  overviewMetrics,
  resources,
  canView,
  type ResourceKey,
  type AdminUser,
} from '../config/resources';
import { displayValue, type DataRow } from '../lib/format';
const shortcuts: ResourceKey[] = [
  'products',
  'poojas',
  'temples',
  'rooms',
  'panchanga',
  'events',
  'courses',
  'publications',
  'astrologers',
  'consultations',
  'serviceRequests',
  'directoryLinks',
  'communities',
  'shopOrders',
];
export default function Overview({
  data,
  loading,
  error,
  user,
  onSelect,
  refresh,
}: {
  data: DataRow | null;
  loading: boolean;
  error: string;
  user: AdminUser;
  onSelect: (key: ResourceKey) => void;
  refresh: () => void;
}) {
  return (
    <div className="overview-content">
      <section className="welcome-banner">
        <div>
          <span className="welcome-label">Sri G Vedic administration</span>
          <h2>Namaskara{user.name ? ', ' + user.name.split(' ')[0] : ''}.</h2>
          <p>Manage content, services and bookings for your community.</p>
        </div>
        <img src={import.meta.env.BASE_URL + 'icon.png'} alt="" className="welcome-symbol" />
      </section>
      <div className="section-heading">
        <div>
          <h2>At a glance</h2>
          <p>Totals reported by the backend.</p>
        </div>
        {error && (
          <button onClick={refresh}>
            <RefreshCw size={15} /> Retry
          </button>
        )}
      </div>
      {error && (
        <div className="alert error" role="alert">
          {error}
        </div>
      )}
      <section className="overview-stats">
        {overviewMetrics
          .filter((m) => canView(m.resource, user.role))
          .map((m, i) => {
            const Icon = resources[m.resource].icon;
            const number = data?.[m.key];
            return (
              <button key={m.key} className="metric" onClick={() => onSelect(m.resource)}>
                <span className={'metric-icon metric-' + i}>
                  <Icon size={22} />
                </span>
                <span className="metric-label">{m.label}</span>
                <strong>
                  {loading && !data ? (
                    <span className="metric-skeleton" />
                  ) : (
                    displayValue(number, 'number')
                  )}
                </strong>
                <span className="metric-action">
                  View records <ArrowUpRight size={15} />
                </span>
              </button>
            );
          })}
      </section>
      <div className="section-heading">
        <div>
          <h2>Manage your content</h2>
          <p>Open a section to review and update records.</p>
        </div>
      </div>
      <section className="module-grid">
        {shortcuts
          .filter((key) => canView(key, user.role))
          .map((key) => {
            const config = resources[key],
              Icon = config.icon;
            return (
              <button key={key} className="module-card" onClick={() => onSelect(key)}>
                <span className="module-icon">
                  <Icon size={23} />
                </span>
                <span className="module-text">
                  <strong>{config.label}</strong>
                  <small>{config.description}</small>
                </span>
                <ChevronRight size={18} />
              </button>
            );
          })}
      </section>
    </div>
  );
}
