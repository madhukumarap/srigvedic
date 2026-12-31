import ApplicationDocuments from './ApplicationDocuments';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { LoaderCircle, Save } from 'lucide-react';
import { resources, type Config, type Field, type ResourceKey } from '../config/resources';
import {
  initialValues,
  buildBody,
  humanize,
  recordTitle,
  type DataRow,
  type Values,
} from '../lib/format';
import { request, unwrapList, errorText, isAbort, AuthError } from '../lib/api';
import Modal from './Modal';
import { nextStatuses, consequence } from '../config/recordActions';

type Props = {
  resource: ResourceKey;
  config: Config;
  row: DataRow | null;
  token: string;
  onSave: (body: DataRow) => Promise<void>;
  onClose: () => void;
  onAuthError: (error: AuthError) => void;
};
export default function RecordModal({
  resource,
  config,
  row,
  token,
  onSave,
  onClose,
  onAuthError,
}: Props) {
  const [values, setValues] = useState<Values>(() => initialValues(config.fields, row));
  const [saving, setSaving] = useState(false),
    [error, setError] = useState('');
  const [lookups, setLookups] = useState<Record<string, DataRow[]>>({}),
    [lookupError, setLookupError] = useState<Record<string, string>>({});
  const review = resource === 'astrologers' && row !== null;
  const allowed = row ? nextStatuses(resource, row) : undefined;
  const [checked, setChecked] = useState(false),
    [note, setNote] = useState(String(row?.reviewNote ?? ''));
  const [mode, setMode] = useState('');
  const [panditId, setPanditId] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const newPandit = row?.wantsPandit === true && !row.panditId;
  const lock = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    for (const key of [...new Set(config.fields.flatMap((f) => (f.lookup ? [f.lookup] : [])))]) {
      request(`/admin/${key}`, { token, signal: controller.signal })
        .then((value) => setLookups((old) => ({ ...old, [key]: unwrapList(value) })))
        .catch((e) => {
          if (isAbort(e)) return;
          if (e instanceof AuthError) {
            onAuthError(e);
            return;
          }
          setLookupError((old) => ({ ...old, [key]: errorText(e) }));
        });
    }
    return () => controller.abort();
  }, [config, token, onAuthError]);
  function change(name: string, value: string) {
    setValues((v) => ({ ...v, [name]: value }));
    setError('');
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (lock.current) return;
    setError('');
    try {
      const body = buildBody(config.fields, values, row);
      if (review && row) {
        const approved = values.approved === 'true',
          active = values.active === 'true';
        if (approved && active && !row.approved && (!checked || !row.consentAt))
          throw Error('A submitted application and a manual identity check are required.');
        if (!approved && active && !note.trim())
          throw Error('Explain which details the applicant needs to update.');
        if (approved && active && newPandit) {
          if (mode === 'create') body.createPandit = true;
          else if (mode === 'link' && confirmed && /^[1-9][0-9]*$/.test(panditId)) {
            body.panditId = Number(panditId);
            body.panditChecked = true;
          } else throw Error('Create a pandit profile or verify an existing pandit ID.');
        }
        Object.assign(body, {
          approved: approved && active,
          active,
          identityChecked: checked,
          revision: row.revision,
          reviewNote: note.trim() || null,
        });
      }
      lock.current = true;
      setSaving(true);
      await onSave(body);
    } catch (e) {
      setError(errorText(e));
    } finally {
      lock.current = false;
      setSaving(false);
    }
  }
  function fieldInput(f: Field) {
    const value = values[f.name] ?? '';
    const props = {
      id: 'form-' + f.name,
      value,
      required: f.required,
      disabled: saving,
      onChange: (e: { target: { value: string } }) => change(f.name, e.target.value),
    };
    if (f.type === 'boolean')
      return (
        <div className="toggle-field">
          <button
            type="button"
            role="switch"
            aria-checked={value === 'true'}
            aria-label={f.label}
            className={'toggle ' + (value === 'true' ? 'on' : '')}
            disabled={saving}
            onClick={() => change(f.name, value === 'true' ? 'false' : 'true')}
          >
            <span />
          </button>
          <strong>{value === 'true' ? 'On' : 'Off'}</strong>
        </div>
      );
    if (f.lookup && lookups[f.lookup]?.length) {
      const opts = lookups[f.lookup].filter((x) => x.id != null);
      const options = new Set(opts.map((x) => String(x.id)));
      return (
        <select {...props}>
          <option value="">Select {f.label.toLowerCase()}</option>
          {value && !options.has(value) && <option value={value}>Current ID #{value}</option>}
          {opts.map((x) => (
            <option key={String(x.id)} value={String(x.id)}>
              {recordTitle(x, resources[f.lookup!])} · #{String(x.id)}
            </option>
          ))}
        </select>
      );
    }
    if (f.type === 'textarea' || f.type === 'json')
      return (
        <textarea rows={f.type === 'json' ? 5 : 3} spellCheck={f.type !== 'json'} {...props} />
      );
    if (f.type === 'select') {
      const choices = f.name === 'status' && allowed ? allowed : (f.options ?? []);
      const options = Array.from(new Set([...choices, ...(value ? [value] : [])]));
      return (
        <select {...props}>
          <option value="">Select</option>
          {options.map((o) => (
            <option key={o} value={o} disabled={!choices.includes(o)}>
              {o === 'kn' ? 'Kannada' : o === 'en' ? 'English' : humanize(o)}
              {!choices.includes(o) ? ' (current)' : ''}
            </option>
          ))}
        </select>
      );
    }
    const type = f.type === 'integer' || f.type === 'decimal' ? 'number' : f.type;
    return (
      <input
        type={type}
        step={f.type === 'integer' ? 1 : f.type === 'decimal' ? '0.01' : undefined}
        min={f.min}
        max={f.max}
        {...props}
      />
    );
  }
  return (
    <Modal
      title={(row ? 'Edit ' : 'Add ') + config.singular.toLowerCase()}
      description={row ? recordTitle(row, config) : config.description}
      onClose={onClose}
      busy={saving}
    >
      <form onSubmit={submit}>
        <div className="modal-body form-grid">
          {review && row && (
            <section className="wide application-review">
              <strong>Application · {String(row.reviewStatus)}</strong>
              <dl>
                {[
                  ['Applied via', row.applicationSource || 'Sri G Vedic'],
                  ...(row.astroId
                    ? [
                        ['Astro ID', row.astroId],
                        [
                          'Pooja services',
                          row.panditId
                            ? 'Linked to #' + String(row.panditId)
                            : newPandit
                              ? 'Requested'
                              : 'Not requested',
                        ],
                      ]
                    : []),
                  ['Full name', row.legalName],
                  ['Verified phone', row.phone],
                  ['City', row.city],
                  ['Chosen ID', row.proofType],
                  ['Practice', row.specialization],
                  ['Languages', row.languages],
                  ['Experience', String(row.experience) + ' years'],
                  ['About', row.bio],
                ].map(([name, value]) => (
                  <div key={String(name)}>
                    <dt>{String(name)}</dt>
                    <dd>{String(value ?? '—')}</dd>
                  </div>
                ))}
              </dl>
              <ApplicationDocuments row={row} token={token} onAuthError={onAuthError} />
              {newPandit && values.approved === 'true' && values.active === 'true' && (
                <div className="field wide" style={{ marginBlock: 14 }}>
                  <strong>Poojas and services</strong>
                  <select
                    aria-label="Pandit profile"
                    value={mode}
                    disabled={saving}
                    onChange={(e) => {
                      setMode(e.target.value);
                      setConfirmed(false);
                    }}
                  >
                    <option value="">Choose a pandit profile</option>
                    <option value="link">Link an existing Pandit ID</option>
                    <option value="create">Create a pandit profile on approval</option>
                  </select>
                  {mode === 'link' && (
                    <>
                      <input
                        aria-label="Pandit ID"
                        placeholder="Existing Pandit ID"
                        type="number"
                        min={1}
                        value={panditId}
                        disabled={saving}
                        onChange={(e) => {
                          setPanditId(e.target.value);
                          setConfirmed(false);
                        }}
                      />
                      <label>
                        <input
                          type="checkbox"
                          checked={confirmed}
                          disabled={saving}
                          onChange={(e) => setConfirmed(e.target.checked)}
                        />
                        I verified that this applicant owns the selected pandit profile and its
                        bookings.
                      </label>
                    </>
                  )}
                </div>
              )}
              {row.consentAt ? (
                <label>
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={saving}
                    onChange={(e) => setChecked(e.target.checked)}
                  />{' '}
                  I checked the applicant’s identity in person.
                </label>
              ) : (
                <p>
                  This legacy profile has no identity submission. Ask the applicant to submit their
                  profile in the team app before a new approval.
                </p>
              )}
            </section>
          )}
          {config.fields.map((f) => (
            <div
              className={'field ' + (f.type === 'textarea' || f.type === 'json' ? 'wide' : '')}
              key={f.name}
            >
              <label htmlFor={'form-' + f.name}>
                {f.label}
                {f.required && <span className="required"> *</span>}
              </label>
              {fieldInput(f)}
              {f.hint && <small>{f.hint}</small>}
              {f.lookup && lookupError[f.lookup] && (
                <small>Lookup could not load; enter the valid numeric ID manually.</small>
              )}
            </div>
          ))}
          {values.status === 'CANCELLED' && (
            <div className="notice wide">{consequence(resource, 'Cancel')}</div>
          )}
          {review && values.approved !== 'true' && (
            <div className="field wide">
              <label htmlFor="review-note">Changes requested</label>
              <textarea
                id="review-note"
                maxLength={500}
                disabled={saving}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Explain what to correct. Leave out ID numbers."
              />
              <small>
                This message is visible to the applicant. Keep Active on for resubmission.
              </small>
            </div>
          )}
          {!!error && (
            <div className="alert error wide" role="alert">
              {error}
            </div>
          )}
        </div>
        <footer className="modal-footer">
          <button type="button" disabled={saving} onClick={onClose}>
            Cancel
          </button>
          <button className="primary" type="submit" disabled={saving}>
            {saving ? <LoaderCircle size={16} className="spin" /> : <Save size={16} />}{' '}
            {saving
              ? 'Saving…'
              : values.status === 'CANCELLED'
                ? 'Confirm cancellation'
                : 'Save ' + config.singular.toLowerCase()}
          </button>
        </footer>
      </form>
    </Modal>
  );
}
