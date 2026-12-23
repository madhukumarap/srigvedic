import { useState, type FormEvent } from 'react';
import { ArrowRight, Eye, EyeOff, LockKeyhole, ShieldCheck, LoaderCircle } from 'lucide-react';
import { request, errorText } from '../lib/api';
import { isAdmin, type AdminUser } from '../config/resources';
export default function Login({
  message,
  onLogin,
}: {
  message: string;
  onLogin: (token: string, user: AdminUser) => void;
}) {
  const [email, setEmail] = useState(''),
    [password, setPassword] = useState(''),
    [show, setShow] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const data = await request<{ token?: string; user?: unknown }>('/auth/admin-login', {
        method: 'POST',
        body: { email: email.trim(), password },
      });
      if (!data.token || !isAdmin(data.user))
        throw new Error('This account does not have administrator access.');
      onLogin(data.token, data.user);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="login-layout">
      <section className="login-brand-panel">
        <div className="brand-lockup">
          <img src={import.meta.env.BASE_URL + 'icon.png'} alt="" className="brand-icon" />
          <div>
            <strong>Sri G Vedic</strong>
            <span>Administration</span>
          </div>
        </div>
        <div className="login-brand-main">
          <img src={import.meta.env.BASE_URL + 'icon.png'} alt="" className="login-emblem" />
          <h1>
            Care for your
            <br />
            community.
          </h1>
          <p>Manage temples, spiritual services, learning and bookings in one place.</p>
        </div>
        <div className="login-panel-footer">
          <ShieldCheck size={19} /> Authorized administrators only
        </div>
      </section>
      <section className="login-content">
        <form className="login-card" onSubmit={submit}>
          <div className="mobile-brand">
            <img className="brand-icon" src={import.meta.env.BASE_URL + 'icon.png'} alt="" />
            <strong>Sri G Vedic</strong>
          </div>
          <div className="section-icon">
            <LockKeyhole size={23} />
          </div>
          <h2>Welcome back</h2>
          <p className="muted">Sign in with your administrator email and password.</p>
          <label>
            Email address
            <input
              autoComplete="username"
              type="email"
              placeholder="admin@example.com"
              required
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setError('');
              }}
              disabled={busy}
            />
          </label>
          <label>
            Password
            <div className="password-field">
              <input
                autoComplete="current-password"
                type={show ? 'text' : 'password'}
                required
                placeholder="Enter your password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setError('');
                }}
                disabled={busy}
              />
              <button
                type="button"
                className="icon-button password-toggle"
                onClick={() => setShow(!show)}
                aria-label={show ? 'Hide password' : 'Show password'}
              >
                {show ? <EyeOff size={19} /> : <Eye size={19} />}
              </button>
            </div>
          </label>
          {(error || message) && (
            <div className="alert error" role="alert">
              {error || message}
            </div>
          )}
          <button className="primary lg" disabled={busy} type="submit">
            {busy ? (
              <>
                <LoaderCircle size={18} className="spin" /> Signing in…
              </>
            ) : (
              <>
                Sign in <ArrowRight size={18} />
              </>
            )}
          </button>
        </form>
      </section>
    </main>
  );
}
