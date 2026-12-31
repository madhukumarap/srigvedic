import { useEffect, useState } from 'react';
import { API, AuthError } from '../lib/api';
import type { DataRow } from '../lib/format';

export default function ApplicationDocuments({
  row,
  token,
  onAuthError,
}: {
  row: DataRow;
  token: string;
  onAuthError: (error: AuthError) => void;
}) {
  const [kind, setKind] = useState('');
  const [src, setSrc] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    if (!kind) return;
    const ctrl = new AbortController();
    let tmp = '';
    const load = async () => {
      try {
        const response = await fetch(
          API + '/admin/astrologers/' + encodeURIComponent(String(row.id)) + '/documents/' + kind,
          {
            signal: ctrl.signal,
            headers: { Authorization: 'Bearer ' + token },
            redirect: 'error',
            cache: 'no-store',
          },
        );
        if (response.status === 401) {
          onAuthError(new AuthError());
          return;
        }
        if (!response.ok || response.headers.get('Content-Type')?.split(';')[0] !== 'image/jpeg')
          throw Error();
        const image = await response.blob();
        if (!ctrl.signal.aborted) {
          tmp = URL.createObjectURL(image);
          setSrc(tmp);
        }
      } catch {
        if (!ctrl.signal.aborted)
          setError('Could not open this document. Refresh and check the application.');
      }
    };
    void load();
    return () => {
      ctrl.abort();
      if (tmp) URL.revokeObjectURL(tmp);
    };
  }, [kind, row.id, token, onAuthError]);
  const choices = [
    ['qualification', 'Qualification', row.hasQualification],
    ['experienceDoc', 'Experience', row.hasExperience],
  ] as const;
  if (!choices.some((c) => c[2])) return null;
  return (
    <div style={{ marginBlock: 14 }}>
      <strong>Private certificates</strong>
      <p>Review before saving. Approval or disabling removes the uploaded images.</p>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {choices.map(
          ([key, label, available]) =>
            available === true && (
              <button
                key={key}
                type="button"
                aria-pressed={kind === key}
                onClick={() => {
                  setKind(kind === key ? '' : key);
                  setError('');
                  setSrc('');
                }}
              >
                {kind === key ? 'Close ' : 'View '}
                {label.toLowerCase()}
              </button>
            ),
        )}
      </div>
      {kind &&
        (error ? (
          <p role="alert">{error}</p>
        ) : src ? (
          <img
            alt={kind === 'qualification' ? 'Qualification certificate' : 'Experience certificate'}
            style={{
              display: 'block',
              width: '100%',
              maxHeight: 620,
              objectFit: 'contain',
              marginTop: 12,
            }}
            src={src}
          />
        ) : (
          <p>Opening certificate…</p>
        ))}
    </div>
  );
}
