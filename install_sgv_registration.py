#!/usr/bin/env python3
r"""Sri G Vedic registration for the existing Astro Pandit bookings integration.
Use Python 3.8 or later. Run with --check for a preview and --apply to install.
The installer backs up affected sources, never edits .env and runs no external commands.

Windows PowerShell
    Set-Location D:\astro
    python .\install_sgv_registration.py --check
    python .\install_sgv_registration.py --apply
    Set-Location D:\astro\AstroPandithAstrologer
    flutter pub get
    flutter test test/sgv_registration_test.dart test/sgv_bookings_test.dart test/sri_g_vedic_test.dart
    flutter run

The Windows default targets AstroPandithAstrologer, JstAstroPandith\backend,
SriGVedic\backend and SriGVedic\admin-dashboard under the script's folder.
Pass --flutter, --astro, --sgv or --admin to target just those projects.
Use --export with a new folder to review the sources before installing.
For a local database, run the backend setup steps below on the local machine
with your development .env and the local backend stopped for Prisma generation.

Ubuntu deployment
    cd /root/srigvedic
    python3 ./install_sgv_registration.py --server --check
    python3 ./install_sgv_registration.py --server --apply
    cd /root/srigvedic/backend
    npm install --include=dev
    node scripts/install-astro-enrollment.cjs
    pm2 restart srigvedic-backend --update-env
    pm2 restart astrotalk-backend --update-env
    cd /root/srigvedic/admin-dashboard
    npm install --include=dev
    npm run build

--server targets /root/srigvedic/backend, /root/srigvedic/admin-dashboard
and /root/astrotalk/backend. Use --root to change the parent /root.
If you deployed source through Git, the installer recognizes matching files.
Check the changed files in both repositories and keep your deployment branch
in sync. Publish the built admin dist folder at your existing Sri G Vedic
dashboard location, using your existing VITE_API_URL. Rebuild Flutter last.

Run the Node setup as the same OS account as the Node backend. Back up
your database first. It validates the schema, creates SgvAstroEnrollment
if missing, regenerates Prisma and prepares a private document key at
~/.srigvedic/astro-documents.key. Keep this key private and back it up
outside Git. Keep a single shared key across instances for the same DB.
Use the existing working SGV bridge, SMS and API credentials. No shared
customer JWT is required. The setup does not change existing account links.
Server settings are read at startup. In the Sri G Vedic backend .env you
can add SGV_REQUIRE_CERTIFICATE=true to require the qualification photo.
The default makes both qualification and experience photos optional.

Flow
    1. An approved/active Astro Pandit account opens Sri G Vedic.
    2. Tap Register or connect and verify the same mobile by SGV SMS.
       A matching SGV customer account is reused. Existing SGV provider
       profiles are connected only after OTP verification and conflict checks.
       Manually linked providers retain their existing access.
    3. New applicants complete their details and choose the ID to present
       in person. Select the additional poojas option if applicable.
       Add JPG/PNG professional certificates up to 320 KB each after resizing.
       Never attach a government ID. Submit within 15 minutes of verification.
    4. Under Astrology & services > Astrologers, a Content Admin or Super
       Admin opens Edit. Look for Applied via = Astro Pandit. Check private
       images and identity in person. For corrections leave Active on, set
       Approved off and enter a note. The applicant can resubmit in Flutter.
       To approve, confirm identity, turn on Active and Approved, and choose
       a verified existing Pandit ID or create a new pandit if requested.
       Saving approval or disabling the profile clears uploaded photos from
       the current database row. Older backups may still contain encrypted data.
    5. Refresh Sri G Vedic. Assigned bookings become readable automatically.
       Existing availability, temple assignments, commissions and payments
       stay unchanged. No manual link command is needed for new applications.

To undo the source update, restore the backups per manifest.json and remove
only the new files with no subsequent edits. Rebuild and restart each changed
component. Retain the added table and private key to protect submitted data.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import sys
import tempfile


def normalized(data):
    return data.decode("utf-8-sig").replace("\r\n","\n").rstrip() + "\n"


def digest(data):
    return hashlib.sha256(normalized(data).encode("utf-8")).hexdigest()


def replace_file(path, data, preserve):
    path.parent.mkdir(exist_ok=True, parents=True)
    with tempfile.NamedTemporaryFile(delete=False, dir=path.parent) as tmp:
        name = Path(tmp.name)
        try:
            tmp.write(data)
        except BaseException:
            tmp.close()
            name.unlink()
            raise
    try:
        if preserve:
            shutil.copymode(path, name)
        else:
            name.chmod(0o644)
        os.replace(str(name), str(path))
    finally:
        if name.exists():
            name.unlink()


def current(path):
    if path.is_symlink():
        raise ValueError("Refusing to replace a symbolic link at " + str(path))
    return path.read_bytes() if path.exists() else None


import re

def project_changes(projects):
    required={
        "app":[("pubspec.yaml",["image_picker:","http:"]),("lib/astrologer/base_main_screen.dart",["SriGVedicScreen"])],
        "astro":[("main.py",["sgv_bridge"])],
        "admin":[("src/App.tsx",["RecordModal"])],
        "backend":[("src/routes/index.js",["astroPartner","/partners/astro"]),
                   ("prisma/schema.prisma",["model SgvPartnerReview","model SgvAstrologer","model Pandit"])],
    }
    for folder,root in projects.items():
        for name,tokens in required[folder]:
            path=root/name
            if not path.is_file() or not all(x in path.read_text(encoding="utf-8-sig") for x in tokens):
                raise ValueError("Check the existing integration at " + str(path) +
                                 ". Check your project path, or use --export to compare.")
    changes=[]
    for key,content in FILES.items():
        folder,relative=key.split("/",1)
        if folder not in projects:
            continue
        root=projects[folder]
        path=root/relative
        path.resolve().relative_to(root)
        before=current(path)
        data=content.encode("utf-8")
        if before is not None and digest(before)==digest(data):
            continue
        if before is None and key in PREVIOUS and not key.startswith("app/test/") and key!="app/lib/screens/sgv_bookings.dart":
            raise ValueError("Missing prerequisite. Check the previous bookings update at "+str(path))
        if before is not None:
            if key=="backend/prisma/schema.prisma":
                source=normalized(before)
                block=content[content.index("model SgvAstroEnrollment {"):].strip()
                match=re.search(r'(?ms)^model\s+SgvAstroEnrollment\s*\{[^}]+\}',source)
                if match:
                    if match.group().split()==block.split():
                        continue
                    raise ValueError("The existing SgvAstroEnrollment table differs. Review "+str(path))
                if not re.search(r'provider\s*=\s*"mysql"',source):
                    raise ValueError("The schema update is for MySQL. Check "+str(path))
                data=(source+"\n"+block+"\n").encode("utf-8")
            elif key=="backend/package.json":
                pkg=json.loads(normalized(before))
                deps=pkg["dependencies"]
                if deps.get("sharp"):
                    if deps["sharp"].lstrip('~^')!='0.34.5':
                        raise ValueError("Check existing sharp version in "+str(path))
                    continue
                deps["sharp"]="0.34.5"
                data=(json.dumps(pkg,indent=2,ensure_ascii=False)+"\n").encode("utf-8")
            elif digest(before) not in (PREVIOUS.get(key), LEGACY.get(key)):
                raise ValueError("Local edits or a different version at "+str(path)+
                      ". No files changed. Use --export with a new directory to compare and merge.")
            if b"\r\n" in before:
                data=data.replace(b"\n",b"\r\n")
            if before.startswith(b"\xef\xbb\xbf"):
                data=b"\xef\xbb\xbf"+data
        if key.endswith(".py"):
            compile(data,str(path),"exec")
        changes.append((path,key,before,data))
    return changes


def apply(changes):
    backup = Path(tempfile.mkdtemp(prefix="sgv-registration-", dir=str(Path.home())))
    print("Backup and manifest in", backup)
    manifest = []
    for path, key, before, data in changes:
        if before is not None:
            saved = backup / key
            saved.parent.mkdir(parents=True, exist_ok=True)
            saved.write_bytes(before)
            shutil.copymode(path, saved)
        manifest.append({"target": str(path), "backup": key if before is not None else None,
                         "new": before is None, "installed_sha256": hashlib.sha256(data).hexdigest()})
    (backup / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    done = []
    try:
        for path, key, before, data in changes:
            if current(path) != before:
                raise ValueError("Concurrent edit at " + str(path))
            replace_file(path, data, before is not None)
            done.append((path, before, data))
            if current(path) != data:
                raise ValueError("Verification failed at " + str(path))
    except BaseException:
        for path, before, data in reversed(done):
            try:
                if current(path) != data:
                    print("Review concurrent edits at", path, file=sys.stderr)
                elif before is None:
                    path.unlink()
                else:
                    replace_file(path, before, True)
            except (OSError, ValueError):
                print("Restore this file from the backup", path, file=sys.stderr)
        raise


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--root", type=Path, help="Parent of the project folders")
    parser.add_argument("--server", action="store_true", help="Update both server APIs and the dashboard under /root")
    parser.add_argument("--astro",type=Path,help="Astro Python backend")
    parser.add_argument("--admin",type=Path,help="Sri G Vedic dashboard")
    parser.add_argument("--flutter", type=Path, help="AstroPandithAstrologer Flutter project")
    parser.add_argument("--sgv", type=Path, help="SriGVedic/backend Node project")
    action = parser.add_mutually_exclusive_group()
    action.add_argument("--check", action="store_true", help="Preview the changes (default)")
    action.add_argument("--apply", action="store_true", help="Install with backups")
    action.add_argument("--export", type=Path, metavar="DIR", help="Extract to a new folder only")
    args = parser.parse_args()
    if args.export:
        args.export.mkdir(parents=True, exist_ok=False)
        for key, content in FILES.items():
            target = args.export / key
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(content.encode("utf-8"))
        print("Source files in", args.export.resolve())
        return
    if args.server:
        parent=args.root or Path("/root")
        args.astro=args.astro or parent/"astrotalk"/"backend"
        args.sgv=args.sgv or parent/"srigvedic"/"backend"
        args.admin=args.admin or parent/"srigvedic"/"admin-dashboard"
    elif not any([args.astro,args.sgv,args.admin,args.flutter]):
        parent=(args.root or Path(__file__).resolve().parent).resolve()
        if not args.root and parent.name.lower()=="srigvedic":
            parent=parent.parent
        args.astro=parent/"JstAstroPandith"/"backend"
        args.sgv=parent/"SriGVedic"/"backend"
        args.admin=parent/"SriGVedic"/"admin-dashboard"
        args.flutter=parent/"AstroPandithAstrologer"
    projects={k:path.resolve() for k,path in (("backend",args.sgv),("admin",args.admin),
              ("astro",args.astro),("app",args.flutter)) if path}
    changes=project_changes(projects)
    if not changes:
        print("Registration source is already installed.")
    for path, key, before, data in changes:
        print("Create" if before is None else "Update",path)
    if not args.apply:
        print("No files changed. Run with --apply to install.")
        return
    if changes:
        apply(changes)
        print("Source files installed and checked. No .env or database changes made.")
    if args.sgv:
        print("In",args.sgv,"run npm install --include=dev and then node scripts/install-astro-enrollment.cjs")
    if args.server:
        print("After successful database setup restart srigvedic-backend and astrotalk-backend with PM2.")
    if args.admin:
        print("Rebuild and publish the existing Sri G Vedic admin dashboard from",args.admin)
    if args.flutter:
        print("In",args.flutter,"run flutter pub get and flutter run after deploying both APIs.")
    print("Run with --help for full deployment and rollback instructions.")


LEGACY = {
    "backend/src/routes/astroPartner.js": "ca94265b67d659e05708fe708962d42fcccae982c72695aecd1d43da992b181f",
    "app/lib/screens/sri_g_vedic_screen.dart": "aee8ab2a0432668af4c736cd5cddba0a9f509b09acff55fd12f9bcd87bfdda31"
}
PREVIOUS = {
    "admin/src/components/RecordModal.tsx": "9d0fc72d9782d4b7cce103d5ebca13fd72d73b21e5d88f1010a8f62de9142c29",
    "admin/src/config/resources.ts": "5922a4dc28923d8ecaf6ef5b3b441c195e78227f6c0bb9d1fb2fcf9beee3bbb4",
    "app/lib/screens/sgv_bookings.dart": "0d2d7aeb2baab893dcd9fbcd6dba6d532a72f9ccd3b16a0625c61555195b9103",
    "app/lib/screens/sri_g_vedic_screen.dart": "407dd347a0c2caf10ea02965e2ff2f01b6eca30dadc1c8fc199a8c261ca6c9d4",
    "app/lib/services/sgv_service.dart": "14138d46a6e6ef31773f5ac3005cd18e28b53f152cde331b6f50aec66aab8310",
    "app/test/sgv_bookings_test.dart": "b1879a77e14915381252d246b27c19824fec428c07da997a9c00ca4bf1d01d06",
    "app/test/sri_g_vedic_test.dart": "034ed984511b0a0470517cc0f8a90ac4947ebf52c03c409dcfb42ff0c4afedfa",
    "astro/sgv_bridge.py": "938b89f33f689247d32a57b142b5259942e2ffb0ee965e88c52b7e0145f77974",
    "backend/package.json": "d4ff9d4a28ce41e22658943666dface13f44e724c80f5aca1f3dbcfdd260673a",
    "backend/prisma/schema.prisma": "dd21a56556e3fcf3a2a68314e8613c5ede923327960983934451fb4861e087f2",
    "backend/src/routes/adminRecords.js": "eb6591c9b67f852a7da65f97cb9319ddbf349d2e6dc1b28233bb43c2a3daf170",
    "backend/src/routes/astroPartner.js": "5a79f3e0ed4cddb2616f5c7c9ba826c68c0fe4052180a3b69f55d6c384875e90",
    "backend/src/routes/partners.js": "7afbdfa6cc6bd4c688396d31096b31588fb57c1b3eae902188103ce3e126044d",
    "backend/src/services/adminDeletion.js": "07233ca2dbdc226b0ab6efe3a11722a1d1c3c3640baacaf4ffc857deef241c00"
}
FILES = {
    'admin/src/components/ApplicationDocuments.tsx': r'''import { useEffect, useState } from 'react';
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
''',
    'admin/src/components/RecordModal.tsx': r'''import ApplicationDocuments from './ApplicationDocuments';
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
''',
    'admin/src/config/resources.ts': r'''import type { LucideIcon } from 'lucide-react';
import {
  Users,
  ShoppingBag,
  Landmark,
  UserRound,
  Flame,
  BedDouble,
  GraduationCap,
  BookOpen,
  HeartHandshake,
  CalendarDays,
  Sun,
  ReceiptText,
  CalendarCheck,
  Bed,
} from 'lucide-react';

export type FieldType =
  | 'text'
  | 'textarea'
  | 'email'
  | 'tel'
  | 'url'
  | 'integer'
  | 'decimal'
  | 'date'
  | 'datetime-local'
  | 'select'
  | 'boolean'
  | 'json';
export type Field = {
  name: string;
  label: string;
  type: FieldType;
  required?: boolean;
  nullable?: boolean;
  options?: string[];
  defaultValue?: string;
  min?: number;
  max?: number;
  hint?: string;
  lookup?: 'temples' | 'pandits';
};
export type Column = {
  key: string;
  label: string;
  format?: 'money' | 'date' | 'datetime' | 'status' | 'number';
};
export type Config = {
  label: string;
  singular: string;
  description: string;
  icon: LucideIcon;
  titleKeys: string[];
  searchable: string[];
  fields: Field[];
  columns: Column[];
  canCreate: boolean;
  canEdit: boolean;
  statusKey?: string;
  detailKeys?: string[];
};

const text = (name: string, label: string, extra: Partial<Field> = {}): Field => ({
  name,
  label,
  type: 'text',
  nullable: !extra.required,
  ...extra,
});
const integer = (name: string, label: string, extra: Partial<Field> = {}): Field => ({
  name,
  label,
  type: 'integer',
  min: 0,
  nullable: !extra.required,
  ...extra,
});
const decimal = (name: string, label: string, extra: Partial<Field> = {}): Field => ({
  name,
  label,
  type: 'decimal',
  min: 0,
  nullable: !extra.required,
  ...extra,
});
const description = text('description', 'Description', { type: 'textarea' });
const image = text('imageUrl', 'Image URL', { type: 'url' });
const active: Field = {
  name: 'active',
  label: 'Visible in mobile app',
  type: 'boolean',
  defaultValue: 'true',
};
const nameKn = text('nameKn', 'Name (Kannada)');
const titleKn = text('titleKn', 'Title (Kannada)');
const category = text('category', 'Category');
const bookingStatus = ['PENDING', 'CONFIRMED', 'CANCELLED', 'COMPLETED'];
const orderStatus = ['PENDING', 'PROCESSING', 'SHIPPED', 'DELIVERED', 'CANCELLED']; // PAID is provider-managed, not a manual option.
const select = (name: string, label: string, options: string[], extra: Partial<Field> = {}): Field => ({
  name,
  label,
  type: 'select',
  required: true,
  options,
  ...extra,
});
const col = (key: string, label: string, format?: Column['format']): Column => ({ key, label, format });
const common = (
  label: string,
  singular: string,
  description: string,
  icon: LucideIcon,
  titleKeys: string[],
  fields: Field[],
  columns: Column[],
  extra: Partial<Config> = {},
): Config => ({
  label,
  singular,
  description,
  icon,
  titleKeys,
  fields,
  columns,
  searchable: [
    ...new Set([...titleKeys, ...columns.map((c) => c.key), ...fields.map((f) => f.name), 'id']),
  ],
  canCreate: true,
  canEdit: true,
  statusKey: 'active',
  ...extra,
});

export const resources = {
  users: common(
    'Users',
    'User',
    'Manage contact details and account access. Super Admin accounts are protected.',
    Users,
    ['name', 'phone'],
    [
      text('name', 'Full name', { required: true, hint: 'Use at least two characters.' }),
      text('email', 'Email', { type: 'email' }),
      text('place', 'Place'),
      integer('age', 'Age', { min: 1, max: 120 }),
      { name: 'isActive', label: 'Account active', type: 'boolean', defaultValue: 'true' },
    ],
    [
      col('phone', 'Mobile'),
      col('email', 'Email'),
      col('role', 'Role'),
      col('place', 'Place'),
      col('isActive', 'Account', 'status'),
    ],
    {
      canCreate: false,
      canEdit: false,
      statusKey: 'isActive',
      detailKeys: ['phone', 'email', 'age', 'place', 'role', 'isActive', 'createdAt'],
    },
  ),
  products: common(
    'Products',
    'Product',
    'Manage pooja essentials, pricing, inventory and visibility.',
    ShoppingBag,
    ['name', 'nameKn'],
    [
      text('name', 'Product name', { required: true }),
      nameKn,
      description,
      integer('categoryId', 'Category ID', {
        min: 1,
        hint: 'Optional existing numeric category ID. The supplied backend does not expose category management.',
      }),
      decimal('price', 'Price (₹)', { required: true }),
      integer('stock', 'Stock quantity', { required: true, defaultValue: '0' }),
      text('sku', 'SKU'),
      image,
      active,
    ],
    [
      col('sku', 'SKU'),
      col('categoryId', 'Category ID'),
      col('price', 'Price', 'money'),
      col('stock', 'Stock', 'number'),
      col('active', 'Visibility', 'status'),
    ],
  ),
  temples: common(
    'Temples',
    'Temple',
    'Maintain temple profiles, addresses and contact details.',
    Landmark,
    ['name', 'nameKn'],
    [
      text('name', 'Temple name', { required: true }),
      nameKn,
      description,
      text('address', 'Address', { type: 'textarea' }),
      text('place', 'Place'),
      text('city', 'City'),
      text('district', 'District'),
      text('contactPhone', 'Contact phone', { type: 'tel' }),
      image,
      active,
    ],
    [
      col('city', 'City'),
      col('district', 'District'),
      col('contactPhone', 'Contact'),
      col('active', 'Visibility', 'status'),
    ],
  ),
  pandits: common(
    'Pandits',
    'Pandit',
    'Maintain pandit profiles and expertise.',
    UserRound,
    ['name'],
    [
      text('name', 'Full name', { required: true }),
      text('phone', 'Phone', { type: 'tel' }),
      text('email', 'Email', { type: 'email' }),
      text('specialization', 'Specialization'),
      integer('experience', 'Experience (years)'),
      text('languages', 'Languages'),
      text('bio', 'Biography', { type: 'textarea' }),
      active,
    ],
    [
      col('specialization', 'Specialization'),
      col('phone', 'Mobile'),
      col('experience', 'Experience', 'number'),
      col('active', 'Visibility', 'status'),
    ],
  ),
  poojas: common(
    'Poojas',
    'Pooja',
    'Manage pooja descriptions, duration and service prices.',
    Flame,
    ['name', 'nameKn'],
    [
      text('name', 'Pooja name', { required: true }),
      nameKn,
      description,
      decimal('price', 'Price (₹)', { required: true }),
      integer('durationMinutes', 'Duration (minutes)', { min: 1 }),
      image,
      active,
    ],
    [
      col('price', 'Price', 'money'),
      col('durationMinutes', 'Minutes', 'number'),
      col('active', 'Visibility', 'status'),
    ],
  ),
  rooms: common(
    'Temple rooms',
    'Room',
    'Manage temple accommodation and nightly prices.',
    BedDouble,
    ['name'],
    [
      text('name', 'Room name / number', { required: true }),
      integer('templeId', 'Temple', { required: true, min: 1, lookup: 'temples' }),
      text('type', 'Room type'),
      description,
      integer('capacity', 'Guest capacity', { required: true, min: 1, defaultValue: '1' }),
      decimal('pricePerNight', 'Price per night (₹)', { required: true }),
      active,
    ],
    [
      col('templeId', 'Temple ID'),
      col('type', 'Type'),
      col('capacity', 'Capacity', 'number'),
      col('pricePerNight', 'Per night', 'money'),
      col('active', 'Visibility', 'status'),
    ],
  ),
  courses: common(
    'Gurukula courses',
    'Course',
    'Publish learning programmes, course duration and fees.',
    GraduationCap,
    ['title', 'titleKn'],
    [
      text('title', 'Course title', { required: true }),
      titleKn,
      category,
      description,
      text('duration', 'Duration'),
      decimal('fee', 'Course fee (₹)', { required: true }),
      image,
      active,
    ],
    [
      col('category', 'Category'),
      col('duration', 'Duration'),
      col('fee', 'Fee', 'money'),
      col('active', 'Visibility', 'status'),
    ],
  ),
  publications: common(
    'Publications',
    'Publication',
    'Manage books, articles, cover images and digital documents.',
    BookOpen,
    ['title', 'titleKn'],
    [
      text('title', 'Publication title', { required: true }),
      titleKn,
      text('author', 'Author'),
      category,
      description,
      decimal('price', 'Price (₹)'),
      text('fileUrl', 'Document URL', { type: 'url' }),
      text('coverImageUrl', 'Cover image URL', { type: 'url' }),
      image,
      active,
    ],
    [
      col('author', 'Author'),
      col('category', 'Category'),
      col('price', 'Price', 'money'),
      col('active', 'Visibility', 'status'),
    ],
  ),
  services: common(
    'Seva & services',
    'Service',
    'Manage spiritual and community services.',
    HeartHandshake,
    ['name', 'nameKn'],
    [
      text('name', 'Service name', { required: true }),
      nameKn,
      category,
      description,
      decimal('price', 'Price (₹)', { required: true }),
      text('contactPhone', 'Contact phone', { type: 'tel' }),
      image,
      active,
    ],
    [
      col('category', 'Category'),
      col('price', 'Price', 'money'),
      col('contactPhone', 'Contact'),
      col('active', 'Visibility', 'status'),
    ],
  ),
  events: common(
    'Community events',
    'Event',
    'Publish events with dates, location and details.',
    CalendarDays,
    ['title', 'titleKn'],
    [
      text('title', 'Event title', { required: true }),
      titleKn,
      description,
      text('venue', 'Venue'),
      text('startsAt', 'Starts (local time)', { required: true, type: 'datetime-local' }),
      text('endsAt', 'Ends (local time)', { type: 'datetime-local' }),
      active,
    ],
    [
      col('venue', 'Venue'),
      col('startsAt', 'Starts', 'datetime'),
      col('endsAt', 'Ends', 'datetime'),
      col('active', 'Visibility', 'status'),
    ],
  ),
  panchanga: common(
    'Panchanga',
    'Panchanga entry',
    'Publish daily calendar details and timings.',
    Sun,
    ['title', 'date', 'tithi'],
    [
      text('date', 'Date', { required: true, type: 'date' }),
      text('title', 'Title'),
      text('tithi', 'Tithi'),
      text('nakshatra', 'Nakshatra'),
      text('yoga', 'Yoga'),
      text('karana', 'Karana'),
      text('sunrise', 'Sunrise'),
      text('sunset', 'Sunset'),
      text('rahukala', 'Rahu kala'),
      select('language', 'Language', ['kn', 'en'], { defaultValue: 'kn' }),
      text('details', 'Additional details (JSON)', {
        type: 'json',
        hint: 'Optional valid JSON object or array.',
      }),
      { name: 'published', label: 'Published', type: 'boolean', defaultValue: 'false' },
    ],
    [
      col('date', 'Date', 'date'),
      col('tithi', 'Tithi'),
      col('nakshatra', 'Nakshatra'),
      col('language', 'Language'),
      col('published', 'Published', 'status'),
    ],
    { statusKey: 'published' },
  ),
  orders: common(
    'Orders',
    'Order',
    'Review orders and update fulfilment. Payment verification is server-controlled.',
    ReceiptText,
    ['orderNumber', 'id'],
    [
      select('status', 'Order status', orderStatus, {
        hint: 'Paid status is set by the payment backend, not manually here.',
      }),
    ],
    [
      col('userId', 'Customer ID'),
      col('total', 'Total', 'money'),
      col('createdAt', 'Created', 'datetime'),
      col('status', 'Status', 'status'),
    ],
    {
      canCreate: false,
      statusKey: 'status',
      detailKeys: ['userId', 'total', 'shippingAddress', 'createdAt', 'status', 'items'],
    },
  ),
  poojaBookings: common(
    'Pooja bookings',
    'Pooja booking',
    'Review requests and update booking status.',
    CalendarCheck,
    ['id'],
    [
      select('status', 'Booking status', bookingStatus, {
        hint: 'Administrative booking status is not proof of payment.',
      }),
    ],
    [
      col('userId', 'Customer ID'),
      col('templeId', 'Temple ID'),
      col('poojaId', 'Pooja ID'),
      col('scheduledAt', 'Scheduled', 'datetime'),
      col('amount', 'Amount', 'money'),
      col('status', 'Status', 'status'),
    ],
    {
      canCreate: false,
      statusKey: 'status',
      detailKeys: [
        'userId',
        'templeId',
        'poojaId',
        'panditId',
        'scheduledAt',
        'devoteeDetails',
        'amount',
        'status',
        'createdAt',
      ],
    },
  ),
  astrologers: common(
    'Astrologers',
    'Astrologer',
    'Review identity in person, approve an application or request changes.',
    UserRound,
    ['name'],
    [
      { name: 'approved', label: 'Approved', type: 'boolean' },
      { name: 'active', label: 'Active', type: 'boolean' },
    ],
    [
      col('reviewStatus', 'Review', 'status'),
      col('applicationSource', 'Applied via'),
      col('city', 'City'),
      col('specialization', 'Specialization'),
      col('languages', 'Languages'),
      col('experience', 'Years', 'number'),
      col('approved', 'Approval', 'status'),
      col('available', 'Availability', 'status'),
      col('active', 'Active', 'status'),
    ],
    {
      canCreate: false,
      statusKey: 'reviewStatus',
      detailKeys: [
        'name',
        'nameKn',
        'bio',
        'imageUrl',
        'legalName',
        'phone',
        'proofType',
        'consentAt',
        'reviewNote',
        'reviewedAt',
        'reviewedBy',
        'createdAt',
      ],
    },
  ),
  consultations: common(
    'Astrology consultations',
    'Consultation',
    'Manage appointment status. Messages, questions and birth details stay private.',
    CalendarCheck,
    ['topic'],
    [select('status', 'Consultation status', bookingStatus)],
    [
      col('customerId', 'Customer ID'),
      col('astrologerId', 'Astrologer ID'),
      col('topic', 'Topic'),
      col('status', 'Status', 'status'),
      col('scheduledAt', 'Appointment', 'datetime'),
    ],
    { canCreate: false, statusKey: 'status' },
  ),
  serviceRequests: common(
    'Service requests',
    'Service request',
    'Manage pooja, Vastu, learning, publication, event and service requests.',
    HeartHandshake,
    ['title'],
    [select('status', 'Status', bookingStatus)],
    [
      col('kind', 'Service'),
      col('userId', 'Customer ID'),
      col('panditName', 'Purohit'),
      col('contact', 'Mobile'),
      col('place', 'Place'),
      col('scheduledAt', 'Preferred time', 'datetime'),
      col('status', 'Status', 'status'),
    ],
    { canCreate: false, statusKey: 'status', detailKeys: ['details', 'createdAt'] },
  ),
  directoryLinks: common(
    'Training, temple & campaign links',
    'Link',
    'Publish WhatsApp training groups, temple service URLs and homepage campaigns.',
    BookOpen,
    ['title', 'titleKn'],
    [
      select('kind', 'Section', [
        'ASTROLOGY_TRAINING',
        'VEDA_TRAINING',
        'MANTRA_TRAINING',
        'TEMPLE_SERVICE',
        'CAMPAIGN',
      ]),
      text('title', 'Title', { required: true }),
      titleKn,
      description,
      text('url', 'HTTPS link', { required: true, type: 'url' }),
      integer('sortOrder', 'Display order', { required: true, defaultValue: '0' }),
      active,
    ],
    [
      col('kind', 'Section'),
      col('url', 'Link'),
      col('sortOrder', 'Order', 'number'),
      col('active', 'Visibility', 'status'),
    ],
  ),
  communities: common(
    'Communities',
    'Community',
    'Review and moderate member-created communities.',
    Users,
    ['name'],
    [active],
    [
      col('ownerId', 'Owner ID'),
      col('description', 'Description'),
      col('active', 'Visibility', 'status'),
    ],
    { canCreate: false },
  ),
  communityPosts: common(
    'Community posts',
    'Community post',
    'Moderate posts and hide inappropriate content.',
    BookOpen,
    ['id'],
    [active],
    [
      col('communityId', 'Community ID'),
      col('authorName', 'Author'),
      col('body', 'Post'),
      col('active', 'Visibility', 'status'),
    ],
    { canCreate: false },
  ),
  shopOrders: common(
    'Shop orders',
    'Shop order',
    'Manage fulfilment. Paid orders and Shiprocket shipments have additional restrictions.',
    ShoppingBag,
    ['id'],
    [select('status', 'Order status', ['PENDING', 'PROCESSING', 'SHIPPED', 'DELIVERED', 'CANCELLED'])],
    [
      col('userId', 'Customer ID'),
      col('total', 'Total', 'money'),
      col('contact', 'Contact'),
      col('paymentMethod', 'Payment'),
      col('paymentStatus', 'Payment status', 'status'),
      col('status', 'Status', 'status'),
      col('createdAt', 'Created', 'datetime'),
    ],
    {
      canCreate: false,
      statusKey: 'status',
      detailKeys: ['items', 'shippingAddress', 'shipmentId', 'awb', 'shipmentStatus', 'courier'],
    },
  ),
  roomBookings: common(
    'Room bookings',
    'Room booking',
    'Review accommodation reservations and administrative status.',
    Bed,
    ['id'],
    [
      select('status', 'Booking status', bookingStatus, {
        hint: 'Dates are read-only here to avoid bypassing the availability check.',
      }),
    ],
    [
      col('userId', 'Customer ID'),
      col('roomId', 'Room ID'),
      col('checkIn', 'Check-in', 'date'),
      col('checkOut', 'Check-out', 'date'),
      col('guests', 'Guests', 'number'),
      col('amount', 'Amount', 'money'),
      col('status', 'Status', 'status'),
    ],
    {
      canCreate: false,
      statusKey: 'status',
      detailKeys: ['userId', 'roomId', 'checkIn', 'checkOut', 'guests', 'amount', 'status', 'createdAt'],
    },
  ),
} satisfies Record<string, Config>;
export type ResourceKey = keyof typeof resources;
export type PageKey = 'overview' | ResourceKey;
export const roles = [
  'SUPER_ADMIN',
  'CONTENT_ADMIN',
  'TEMPLE_ADMIN',
  'STORE_ADMIN',
  'FINANCE_ADMIN',
] as const;
export type AdminRole = (typeof roles)[number];
export type AdminUser = {
  id: number | string;
  name?: string;
  email?: string;
  role: AdminRole;
  isActive?: boolean;
};
export const isAdmin = (user: unknown): user is AdminUser =>
  !!user &&
  typeof user === 'object' &&
  'id' in user &&
  'role' in user &&
  roles.includes(user.role as AdminRole) &&
  (!('isActive' in user) || user.isActive !== false);
const createRoles: AdminRole[] = ['SUPER_ADMIN', 'CONTENT_ADMIN', 'TEMPLE_ADMIN', 'STORE_ADMIN'];
export function canView(resource: ResourceKey, role: AdminRole) {
  return ['astrologers', 'consultations', 'directoryLinks', 'communities', 'communityPosts'].includes(
    resource,
  )
    ? ['SUPER_ADMIN', 'CONTENT_ADMIN'].includes(role)
    : resource === 'shopOrders'
      ? ['SUPER_ADMIN', 'STORE_ADMIN', 'FINANCE_ADMIN'].includes(role)
      : resource === 'serviceRequests'
        ? ['SUPER_ADMIN', 'CONTENT_ADMIN', 'TEMPLE_ADMIN'].includes(role)
        : roles.includes(role);
}
export function permissions(
  resource: ResourceKey,
  role: AdminRole,
  flags = { userEdit: true, delete: true },
) {
  const config = resources[resource];
  const scope = canView(resource, role);
  const superAdmin = role === 'SUPER_ADMIN';
  return {
    create: scope && config.canCreate && createRoles.includes(role),
    edit:
      scope &&
      (resource === 'users'
        ? superAdmin && flags.userEdit
        : config.canEdit && !(resource === 'shopOrders' && role === 'FINANCE_ADMIN')),
    delete: scope && flags.delete && superAdmin,
  };
}
export const navGroups: { title: string; items: ResourceKey[] }[] = [
  { title: 'Administration', items: ['users'] },
  { title: 'Commerce', items: ['products', 'orders', 'shopOrders'] },
  { title: 'Astrology & services', items: ['astrologers', 'consultations', 'serviceRequests'] },
  {
    title: 'Temple management',
    items: ['temples', 'pandits', 'poojas', 'rooms', 'poojaBookings', 'roomBookings'],
  },
  { title: 'Learning & publishing', items: ['courses', 'publications'] },
  {
    title: 'Content & community',
    items: ['services', 'events', 'panchanga', 'directoryLinks', 'communities', 'communityPosts'],
  },
];
export const overviewMetrics: { key: string; resource: ResourceKey; label: string }[] = [
  { key: 'users', resource: 'users', label: 'Registered users' },
  { key: 'products', resource: 'products', label: 'Products' },
  { key: 'orders', resource: 'orders', label: 'Orders' },
  { key: 'poojaBookings', resource: 'poojaBookings', label: 'Pooja bookings' },
  { key: 'roomBookings', resource: 'roomBookings', label: 'Room bookings' },
  { key: 'astrologers', resource: 'astrologers', label: 'Astrologers' },
  { key: 'consultations', resource: 'consultations', label: 'Consultations' },
  { key: 'serviceRequests', resource: 'serviceRequests', label: 'Service requests' },
  { key: 'shopOrders', resource: 'shopOrders', label: 'Shop orders' },
];
''',
    'app/lib/screens/sgv_bookings.dart': r'''part of 'sri_g_vedic_screen.dart';

// Both roles use the existing Astro session. The server resolves the account
// from its signed subject. No provider ID is accepted from a mobile client.
List<_Section> _linked(SgvOverview h) => [
  if (h.pandit != null) ..._work.take(2),
  if (h.profile != null) _work[2],
];
bool _isBooking(_Section s) => _work.take(3).contains(s);
String _type(_Section s) => s == _work[0]
    ? 'Poojas'
    : s == _work[1]
    ? 'Services'
    : 'Consultations';
String _kind(_Section s) => s == _work[0]
    ? 'Pooja'
    : s == _work[1]
    ? 'Service'
    : 'Consultation';
DateTime? _received(SgvItem item) =>
    DateTime.tryParse(item.facts['Received'] ?? '')?.toUtc().add(const Duration(minutes: 330));
String _bookedBy(SgvItem item) => item.facts['Booked by'] ?? '';
String _timeLine(SgvItem item) => item.when == null ? 'Time not set' : _at(item.when!);
String _statusName(String s) => s.isEmpty ? 'Unknown' : s[0] + s.substring(1).toLowerCase();
const _statusKeys = ['PENDING', 'CONFIRMED', 'COMPLETED', 'CANCELLED'];
Color _statusColor(String value) => switch (value) {
  'PENDING' => const Color(0xff93510d),
  'CONFIRMED' => _teal,
  'CANCELLED' => _wine,
  _ => const Color(0xff465570),
};

class _Badge extends StatelessWidget {
  const _Badge(this.status);
  final String status;
  @override
  Widget build(BuildContext context) {
    final c = _statusColor(status);
    return DecoratedBox(
      decoration: BoxDecoration(color: c.withAlpha(22), borderRadius: BorderRadius.circular(8)),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
        child: Text(
          status,
          style: TextStyle(color: c, fontSize: 11, fontWeight: FontWeight.w700),
        ),
      ),
    );
  }
}

class _Appointment {
  const _Appointment(this.section, this.item);
  final _Section section;
  final SgvItem item;
  String get key => section.key + '-' + item.id.toString();
  String get search => [
    item.id.toString(),
    '#' + item.id.toString(),
    item.title,
    item.subtitle,
    _bookedBy(item),
    _kind(section),
  ].join(' ').toLowerCase();
  int newest(_Appointment b) {
    final diff = (_received(b.item)?.millisecondsSinceEpoch ?? 0).compareTo(
      _received(item)?.millisecondsSinceEpoch ?? 0,
    );
    if (diff != 0) return diff;
    final byId = b.item.id.compareTo(item.id);
    return byId != 0 ? byId : section.key.compareTo(b.section.key);
  }

  int byTime(_Appointment b) {
    final aTime = item.when, bTime = b.item.when;
    if (aTime == null && bTime != null) return 1;
    if (aTime != null && bTime == null) return -1;
    final diff = aTime?.compareTo(bTime!) ?? 0;
    return diff == 0 ? newest(b) : diff;
  }
}

class _BookingPanel extends StatefulWidget {
  const _BookingPanel({
    super.key,
    required this.home,
    required this.service,
    required this.openSlots,
  });
  final SgvOverview home;
  final SgvService service;
  final VoidCallback openSlots;
  @override
  State<_BookingPanel> createState() => _BookingPanelState();
}

class _BookingPanelState extends State<_BookingPanel> with WidgetsBindingObserver {
  final _requests = <_Section, Future<SgvPage>>{};
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _load();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed && mounted && ModalRoute.of(context)?.isCurrent == true)
      setState(_load);
  }

  void _load() {
    for (final section in _linked(widget.home)) {
      _requests[section] = widget.service.catalog(section.key, 1, const {});
    }
  }

  Future<void> _view([_Section? section]) async {
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) =>
            _Bookings(service: widget.service, sections: _linked(widget.home), initial: section),
      ),
    );
    if (mounted) setState(_load);
  }

  Future<void> _copy() async {
    await Clipboard.setData(ClipboardData(text: widget.home.astroId));
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(content: Text('Astro ID copied. Share it with your admin for verification.')),
    );
  }

  Widget _preview(_Section section) {
    return InkWell(
      onTap: () => _view(section),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(14, 13, 12, 13),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Icon(section.icon, size: 20, color: _wine),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    section.label,
                    style: const TextStyle(color: _wine, fontSize: 14, fontWeight: FontWeight.w700),
                  ),
                ),
                const Icon(Icons.chevron_right_rounded, color: _muted, size: 22),
              ],
            ),
            const SizedBox(height: 7),
            FutureBuilder<SgvPage>(
              key: ObjectKey(_requests[section]),
              future: _requests[section],
              builder: (context, snap) {
                if (snap.connectionState != ConnectionState.done)
                  return const LinearProgressIndicator(minHeight: 2, color: _wine);
                if (snap.hasError)
                  return const Text(
                    'Unable to load. Tap to retry.',
                    style: TextStyle(color: _muted),
                  );
                final rows = snap.requireData.items;
                if (rows.isEmpty)
                  return const Text('No bookings yet', style: TextStyle(color: _muted));
                final item = rows.first;
                return Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      [if (_bookedBy(item).isNotEmpty) _bookedBy(item), item.title].join(' · '),
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        fontSize: 16,
                        fontWeight: FontWeight.w700,
                        color: _ink,
                      ),
                    ),
                    if (item.subtitle.isNotEmpty && item.subtitle != item.title)
                      Text(
                        item.subtitle,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(fontSize: 13, color: _muted),
                      ),
                    const SizedBox(height: 6),
                    Wrap(
                      crossAxisAlignment: WrapCrossAlignment.center,
                      spacing: 8,
                      runSpacing: 4,
                      children: [
                        _Badge(item.status),
                        Text(_timeLine(item), style: const TextStyle(fontSize: 12, color: _muted)),
                      ],
                    ),
                  ],
                );
              },
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final h = widget.home;
    final sections = _linked(h);
    final missing = h.pandit == null && h.profile == null
        ? 'Your assigned poojas, services and consultations will appear here after approval.'
        : h.pandit == null
        ? 'Link your pandit profile for temple poojas and services.'
        : h.profile == null
        ? 'Your consultation bookings will appear after profile approval.'
        : '';
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            const Expanded(child: Text('My bookings', style: _heading)),
            if (sections.isNotEmpty)
              TextButton(
                onPressed: () => _view(),
                style: TextButton.styleFrom(foregroundColor: _wine),
                child: const Text('View all'),
              ),
          ],
        ),
        if (sections.isEmpty) const SizedBox(height: 10),
        _Panel(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (sections.isNotEmpty)
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
                  color: const Color(0xfff5ede4),
                  child: Text(
                    'Latest for ' +
                        {
                          if (h.pandit != null) h.pandit!,
                          if (h.profile != null) h.profile!,
                        }.join(' · '),
                    style: const TextStyle(
                      fontWeight: FontWeight.w600,
                      color: _muted,
                      fontSize: 13,
                    ),
                  ),
                ),
              for (final s in sections) ...[_preview(s), const Divider(height: 1, color: _outline)],
              if (h.profile != null)
                ListTile(
                  leading: const Icon(Icons.calendar_month_outlined, color: _teal),
                  title: const Text(
                    'Upcoming slots',
                    style: TextStyle(fontSize: 14, color: _teal, fontWeight: FontWeight.w600),
                  ),
                  trailing: const Icon(Icons.chevron_right, color: _teal),
                  onTap: widget.openSlots,
                ),
              if (missing.isNotEmpty)
                Padding(
                  padding: const EdgeInsets.fromLTRB(14, 12, 14, 0),
                  child: Text(missing, style: const TextStyle(color: _muted, height: 1.45)),
                ),
              Padding(
                padding: const EdgeInsets.only(left: 6),
                child: Align(
                  alignment: Alignment.centerLeft,
                  child: TextButton.icon(
                    onPressed: _copy,
                    style: TextButton.styleFrom(foregroundColor: _wine),
                    icon: const Icon(Icons.copy_outlined, size: 17),
                    label: const Text('Copy my Astro ID'),
                  ),
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }
}

class _Bookings extends StatefulWidget {
  const _Bookings({required this.service, required this.sections, this.initial});
  final SgvService service;
  final List<_Section> sections;
  final _Section? initial;
  @override
  State<_Bookings> createState() => _BookingsState();
}

class _BookingsState extends State<_Bookings> with WidgetsBindingObserver {
  _Section? _section;
  final _search = TextEditingController();
  String _filter = 'ALL';
  bool _schedule = false;
  bool _loading = false;
  Object? _error;
  final _records = <String, _Appointment>{};
  final _pages = <_Section, int>{};
  int _generation = 0;
  List<_Section> get _chosen => _section == null ? widget.sections : [_section!];
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _section = widget.initial;
    _fetch();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _search.dispose();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed && mounted && ModalRoute.of(context)?.isCurrent == true)
      _fetch();
  }

  Future<void> _fetch({bool more = false}) async {
    if (more && (_loading || _pages.isEmpty)) return;
    final generation = ++_generation;
    if (!more) {
      _records.clear();
      _pages
        ..clear()
        ..addEntries(_chosen.map((s) => MapEntry(s, 1)));
    }
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final pages = Map<_Section, int>.of(_pages);
      final responses = await Future.wait(
        pages.entries.map(
          (e) async => MapEntry(e.key, await widget.service.catalog(e.key.key, e.value, const {})),
        ),
      );
      if (!mounted || generation != _generation) return;
      for (final entry in responses) {
        final section = entry.key;
        final page = entry.value;
        if (page.hasMore && page.items.isNotEmpty) {
          _pages[section] = pages[section]! + 1;
        } else {
          _pages.remove(section);
        }
        for (final item in page.items) {
          final row = _Appointment(section, item);
          _records[row.key] = row;
        }
      }
    } catch (e) {
      if (!mounted || generation != _generation) return;
      _error = e;
      // An expired session or a revoked account link must not leave private cards visible.
      _records.clear();
      _pages.clear();
    } finally {
      if (mounted && generation == _generation)
        setState(() {
          _loading = false;
        });
    }
  }

  void _choose(_Section? section) {
    if (_section == section) return;
    _section = section;
    _fetch();
  }

  Widget _controls(List<_Appointment> matching) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (widget.sections.length > 1)
          Wrap(
            spacing: 6,
            children: [
              for (final s in <_Section?>[null, ...widget.sections])
                ChoiceChip(
                  labelPadding: const EdgeInsets.symmetric(horizontal: 4),
                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 9),
                  label: Text(s == null ? 'All' : _type(s)),
                  selected: s == _section,
                  selectedColor: _wine,
                  backgroundColor: Colors.white,
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(22)),
                  labelStyle: TextStyle(
                    fontSize: 13,
                    color: s == _section ? Colors.white : _ink,
                    fontWeight: FontWeight.w600,
                  ),
                  side: BorderSide(color: s == _section ? _wine : _outline),
                  showCheckmark: false,
                  onSelected: (_) => _choose(s),
                ),
            ],
          ),
        const SizedBox(height: 8),
        TextField(
          controller: _search,
          onChanged: (_) => setState(() {}),
          textInputAction: TextInputAction.search,
          style: const TextStyle(fontSize: 15, color: _ink),
          decoration: InputDecoration(
            labelText: 'Search bookings',
            hintText: 'Name, temple, service or ID',
            prefixIcon: const Icon(Icons.search, color: _muted),
            suffixIcon: _search.text.isEmpty
                ? null
                : IconButton(
                    tooltip: 'Clear search',
                    icon: const Icon(Icons.clear),
                    onPressed: () => setState(_search.clear),
                  ),
            filled: true,
            fillColor: Colors.white,
            border: OutlineInputBorder(
              borderRadius: BorderRadius.circular(15),
              borderSide: const BorderSide(color: _outline),
            ),
            enabledBorder: OutlineInputBorder(
              borderRadius: BorderRadius.circular(15),
              borderSide: const BorderSide(color: _outline),
            ),
          ),
        ),
        const SizedBox(height: 14),
        if (_pages.isNotEmpty && _records.isNotEmpty)
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: Text(
              _records.length.toString() + ' loaded · Load more below for older bookings',
              style: const TextStyle(fontSize: 12, color: _muted),
            ),
          ),
        LayoutBuilder(
          builder: (context, c) {
            final narrow = c.maxWidth < 350 || MediaQuery.textScalerOf(context).scale(13) > 15;
            final columns = narrow ? 2 : 4;
            final width = (c.maxWidth - (columns - 1) * 7) / columns;
            return Wrap(
              spacing: 7,
              runSpacing: 7,
              children: [
                for (final state in _statusKeys)
                  SizedBox(
                    width: width,
                    child: Material(
                      color: state == _filter ? _statusColor(state).withAlpha(23) : Colors.white,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(13),
                        side: BorderSide(
                          color: state == _filter ? _statusColor(state) : _outline,
                          width: 1.2,
                        ),
                      ),
                      clipBehavior: Clip.antiAlias,
                      child: InkWell(
                        onTap: () => setState(() {
                          _filter = _filter == state ? 'ALL' : state;
                        }),
                        child: Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 2, vertical: 10),
                          child: Column(
                            children: [
                              Text(
                                matching.where((r) => r.item.status == state).length.toString(),
                                style: TextStyle(
                                  color: _statusColor(state),
                                  fontSize: 21,
                                  fontWeight: FontWeight.bold,
                                ),
                              ),
                              Text(
                                _statusName(state),
                                textAlign: TextAlign.center,
                                style: TextStyle(
                                  color: _statusColor(state),
                                  fontSize: 12,
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),
                  ),
              ],
            );
          },
        ),
        Row(
          children: [
            Expanded(
              child: _filter == 'ALL'
                  ? const Text('All statuses', style: TextStyle(color: _muted, fontSize: 13))
                  : Align(
                      alignment: Alignment.centerLeft,
                      child: TextButton(
                        onPressed: () => setState(() {
                          _filter = 'ALL';
                        }),
                        child: const Text('Show all'),
                      ),
                    ),
            ),
            TextButton.icon(
              onPressed: () => setState(() {
                _schedule = !_schedule;
              }),
              icon: const Icon(Icons.sort, size: 17),
              style: TextButton.styleFrom(foregroundColor: _wine),
              label: Text(_schedule ? 'By schedule' : 'Newest first'),
            ),
          ],
        ),
      ],
    );
  }

  Widget _row(_Appointment record) {
    final item = record.item;
    final s = record.section;
    final name = _bookedBy(item);
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: _Panel(
        onTap: () => _open(context, _Details(service: widget.service, section: s, item: item)),
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Wrap(
                crossAxisAlignment: WrapCrossAlignment.center,
                spacing: 10,
                runSpacing: 6,
                children: [
                  Icon(s.icon, size: 18, color: _wine),
                  Text(
                    _kind(s) + ' #' + item.id.toString(),
                    style: const TextStyle(fontWeight: FontWeight.w700, color: _wine, fontSize: 13),
                  ),
                  _Badge(item.status),
                ],
              ),
              const SizedBox(height: 9),
              Row(
                children: [
                  Expanded(
                    child: Text(
                      item.title,
                      style: _heading,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
                  const Icon(Icons.chevron_right_rounded, color: _muted),
                ],
              ),
              if (name.isNotEmpty)
                Padding(
                  padding: const EdgeInsets.only(top: 4),
                  child: Text(
                    'Booked by ' + name,
                    style: const TextStyle(color: _ink, fontSize: 14),
                  ),
                ),
              if (item.subtitle.isNotEmpty && item.subtitle != item.title)
                Text(item.subtitle, style: const TextStyle(color: _muted, height: 1.5)),
              const SizedBox(height: 9),
              Row(
                children: [
                  const Icon(Icons.access_time, size: 16, color: _teal),
                  const SizedBox(width: 7),
                  Expanded(
                    child: Text(
                      _timeLine(item),
                      style: const TextStyle(
                        color: _teal,
                        fontWeight: FontWeight.w600,
                        fontSize: 13,
                      ),
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final term = _search.text.trim().toLowerCase();
    final matching = _records.values.where((r) => r.search.contains(term)).toList();
    final visible = matching.where((r) => _filter == 'ALL' || r.item.status == _filter).toList()
      ..sort((a, b) => _schedule ? a.byTime(b) : a.newest(b));
    return Scaffold(
      backgroundColor: _paper,
      appBar: AppBar(
        backgroundColor: _paper,
        foregroundColor: _ink,
        elevation: 0,
        title: Text(_section == null ? 'My bookings' : _section!.label, style: _heading),
        actions: [
          IconButton(
            icon: const Icon(Icons.refresh),
            onPressed: _loading ? null : () => _fetch(),
            tooltip: 'Refresh bookings',
          ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: () => _fetch(),
        color: _wine,
        child: ListView.builder(
          keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.fromLTRB(14, 0, 14, 32),
          itemCount: visible.length + 2,
          itemBuilder: (context, i) {
            if (i == 0) return _controls(matching);
            if (i <= visible.length) return _row(visible[i - 1]);
            if (_loading) return const Padding(padding: EdgeInsets.all(35), child: _Busy());
            if (_error != null) return _Failed(_error, () => _fetch());
            return Column(
              children: [
                if (visible.isEmpty)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 28, horizontal: 12),
                    child: Text(
                      _records.isEmpty
                          ? 'No bookings assigned to this profile yet.'
                          : _pages.isEmpty
                          ? 'No matching bookings.'
                          : 'No matches in the loaded bookings.',
                      style: const TextStyle(color: _muted),
                      textAlign: TextAlign.center,
                    ),
                  ),
                if (_pages.isNotEmpty)
                  OutlinedButton(
                    onPressed: () => _fetch(more: true),
                    child: const Text('Load more'),
                  ),
              ],
            );
          },
        ),
      ),
    );
  }
}
''',
    'app/lib/screens/sgv_registration.dart': r'''part of 'sri_g_vedic_screen.dart';

class _RegistrationCard extends StatefulWidget {
  const _RegistrationCard({super.key, required this.service, required this.reload});
  final SgvService service;
  final Future<void> Function() reload;
  @override
  State<_RegistrationCard> createState() => _RegistrationCardState();
}

class _RegistrationCardState extends State<_RegistrationCard> {
  late final Future<SgvJson> _status = widget.service.registration();
  Future<void> _openForm(SgvJson initial) async {
    await Navigator.push(
      context,
      MaterialPageRoute<void>(
        builder: (_) => _RegistrationScreen(service: widget.service, initial: initial),
      ),
    );
    if (mounted) await widget.reload();
  }

  @override
  Widget build(BuildContext context) => FutureBuilder<SgvJson>(
    future: _status,
    builder: (context, snap) {
      if (snap.connectionState != ConnectionState.done)
        return const LinearProgressIndicator(color: _wine);
      final data = snap.data ?? const <String, dynamic>{};
      final status = data['status'];
      final apply = ['NEW', 'CHANGES', 'INCOMPLETE'].contains(status);
      final (title, message) = switch (status) {
        'NEW' => (
          'Register with Sri G Vedic',
          'Offer consultations and apply to perform temple poojas and other services. Already registered? Verify your mobile to connect your profile.',
        ),
        'CHANGES' => (
          'Update your application',
          data['note']?.toString() ?? 'Review your details and submit again.',
        ),
        'INCOMPLETE' => (
          'Complete your profile',
          'Verify your mobile and add the missing details.',
        ),
        'PENDING' => (
          'Application under review',
          'The Sri G Vedic team will check your details. Refresh this tab to see their decision.',
        ),
        'DISABLED' || 'LINKED' => (
          'Profile unavailable',
          'Please ask the Sri G Vedic team to check your account.',
        ),
        'NO_PHONE' => (
          'Mobile number required',
          'Please update your mobile number in Astro Pandit before registering.',
        ),
        'APPROVED' => ('Registration approved', 'Refresh to see your bookings.'),
        _ => (
          'Registration unavailable',
          snap.error is SgvError
              ? (snap.error as SgvError).message
              : 'Please refresh to try again.',
        ),
      };
      return _Panel(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  CircleAvatar(
                    radius: 19,
                    backgroundColor: const Color(0xfff6ebe1),
                    child: Icon(
                      apply
                          ? Icons.person_add_alt_1_rounded
                          : status == 'PENDING'
                          ? Icons.hourglass_top_rounded
                          : Icons.info_outline,
                      color: _wine,
                      size: 21,
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(child: Text(title, style: _heading)),
                ],
              ),
              const SizedBox(height: 10),
              Text(message, style: const TextStyle(color: _muted, height: 1.45)),
              const SizedBox(height: 12),
              if (apply)
                _SubmitButton(
                  status == 'NEW' ? 'Register or connect' : 'Continue application',
                  () => _openForm(data),
                )
              else
                TextButton.icon(
                  onPressed: widget.reload,
                  icon: const Icon(Icons.refresh),
                  label: const Text('Refresh status'),
                  style: TextButton.styleFrom(foregroundColor: _wine),
                ),
            ],
          ),
        ),
      );
    },
  );
}

class _SubmitButton extends StatelessWidget {
  const _SubmitButton(this.text, this.press);
  final String text;
  final VoidCallback? press;
  @override
  Widget build(BuildContext context) => SizedBox(
    width: double.infinity,
    child: FilledButton(
      style: FilledButton.styleFrom(
        backgroundColor: _wine,
        foregroundColor: Colors.white,
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 15),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
      ),
      onPressed: press,
      child: Text(
        text,
        textAlign: TextAlign.center,
        style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600),
      ),
    ),
  );
}

class _RegistrationScreen extends StatefulWidget {
  const _RegistrationScreen({required this.service, required this.initial});
  final SgvJson initial;
  final SgvService service;
  @override
  State<_RegistrationScreen> createState() => _RegistrationState();
}

class _RegistrationState extends State<_RegistrationScreen> {
  final _controller = ScrollController();
  final _form = GlobalKey<FormState>();
  final _code = TextEditingController();
  final _fields = <String, String>{};
  final _images = <String, String>{};
  final _saved = <String>{};
  String _error = '', _ticket = '', _proof = '', _note = '';
  String? _result;
  bool _link = false, _consent = false, _pandit = false, _busy = false, _sent = false;
  int _wait = 0, _step = 0;
  Timer? _timer;
  late bool _required = widget.initial['certificateRequired'] == true;
  static const _proofs = {
    'AADHAAR': 'Aadhaar',
    'PASSPORT': 'Passport',
    'DRIVING_LICENCE': 'Driving licence',
    'VOTER_ID': 'Voter ID',
  };
  @override
  void dispose() {
    _timer?.cancel();
    _controller.dispose();
    _code.dispose();
    _images.clear();
    _ticket = '';
    super.dispose();
  }

  void _top() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted && _controller.hasClients) _controller.jumpTo(0);
    });
  }

  void _cooldown() {
    _wait = 30;
    _timer?.cancel();
    _timer = Timer.periodic(const Duration(seconds: 1), (timer) {
      if (!mounted || _wait <= 1) timer.cancel();
      if (mounted) setState(() => _wait--);
    });
  }

  Future<void> _execute(String action, SgvJson body) async {
    if (_busy) return;
    setState(() {
      _busy = true;
      _error = '';
    });
    try {
      final data = await widget.service.registration(action, body);
      if (!mounted) return;
      final state = data['status'];
      if (state == 'OTP_SENT') {
        _sent = true;
        _code.clear();
        _cooldown();
      } else if (state == 'FORM' && data['ticket'] is String) {
        _timer?.cancel();
        _code.clear();
        _ticket = data['ticket'];
        _required = data['certificateRequired'] == true;
        _note = data['note']?.toString() ?? '';
        final existing = (data['fields'] as SgvJson?) ?? {};
        _fields.clear();
        for (final key in [
          'name',
          'legalName',
          'city',
          'specialization',
          'languages',
          'experience',
          'bio',
        ]) {
          _fields[key] = existing[key]?.toString() ?? '';
        }
        _proof = existing['proofType']?.toString() ?? '';
        _pandit = existing['wantsPandit'] == true;
        _saved.clear();
        if (existing['hasQualification'] == true) _saved.add('qualification');
        if (existing['hasExperience'] == true) _saved.add('experienceDoc');
        _step = 1;
      } else if (state == 'PENDING' || state == 'APPROVED') {
        _timer?.cancel();
        _code.clear();
        _ticket = '';
        _images.clear();
        _result = state;
      } else {
        _error = 'Refresh Sri G Vedic to check your status.';
      }
    } on SgvError catch (e) {
      _error = e.message;
    } catch (_) {
      _error = 'Unable to complete this step. Refresh and try again.';
    } finally {
      if (mounted) {
        setState(() => _busy = false);
        _top();
      }
    }
  }

  Future<void> _attach(String kind) async {
    if (_busy) return;
    setState(() {
      _busy = true;
      _error = '';
    });
    try {
      final photo = await ImagePicker().pickImage(
        source: ImageSource.gallery,
        maxWidth: 1440,
        maxHeight: 1440,
        imageQuality: 72,
        requestFullMetadata: false,
      );
      if (photo == null || !mounted) return;
      if (await photo.length() > 320 * 1024)
        throw const SgvError('Choose a smaller photo, up to 320 KB.');
      final bytes = await photo.readAsBytes();
      if (bytes.length < 8 ||
          !(bytes[0] == 255 && bytes[1] == 216 || bytes[0] == 137 && bytes[1] == 80))
        throw const SgvError('Select a JPG or PNG image.');
      if (mounted) _images[kind] = base64Encode(bytes);
    } on SgvError catch (e) {
      _error = e.message;
    } catch (_) {
      _error = 'Unable to open photos. Check photo access and try again.';
    } finally {
      if (mounted) {
        setState(() => _busy = false);
        if (_error.isNotEmpty) _top();
      }
    }
  }

  Widget _photo(String kind, String title) {
    final attached = _images.containsKey(kind), saved = _saved.contains(kind);
    return Padding(
      padding: const EdgeInsets.only(top: 10),
      child: _Panel(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(12, 8, 4, 8),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                title,
                style: const TextStyle(color: _ink, fontWeight: FontWeight.w600, fontSize: 15),
              ),
              Row(
                children: [
                  Icon(
                    attached || saved ? Icons.check_circle_outline : Icons.image_outlined,
                    size: 21,
                    color: attached || saved ? _teal : _muted,
                  ),
                  const SizedBox(width: 6),
                  Expanded(
                    child: Text(
                      attached
                          ? 'Photo added'
                          : saved
                          ? 'On file'
                          : kind == 'qualification' && _required
                          ? 'Required'
                          : 'Optional',
                      style: const TextStyle(color: _muted),
                    ),
                  ),
                  TextButton(
                    onPressed: _busy ? null : () => _attach(kind),
                    style: TextButton.styleFrom(foregroundColor: _wine),
                    child: Text(attached || saved ? 'Replace' : 'Add photo'),
                  ),
                  if (attached)
                    IconButton(
                      tooltip: 'Remove new photo',
                      onPressed: _busy ? null : () => setState(() => _images.remove(kind)),
                      icon: const Icon(Icons.close, size: 18),
                    ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }

  InputDecoration _decoration(String label) => InputDecoration(
    labelText: label,
    filled: true,
    fillColor: Colors.white,
    border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
    enabledBorder: OutlineInputBorder(
      borderRadius: BorderRadius.circular(12),
      borderSide: const BorderSide(color: _outline),
    ),
  );
  Widget _input(String key, String label, int max) => Padding(
    padding: const EdgeInsets.only(bottom: 13),
    child: TextFormField(
      initialValue: _fields[key],
      onChanged: (v) => _fields[key] = v,
      decoration: _decoration(label),
      maxLines: key == 'bio' ? 3 : 1,
      inputFormatters: [
        if (key == 'experience') FilteringTextInputFormatter.digitsOnly,
        LengthLimitingTextInputFormatter(max),
      ],
      keyboardType: key == 'experience' ? TextInputType.number : TextInputType.text,
      textInputAction: TextInputAction.next,
      validator: (raw) {
        final v = raw?.trim() ?? '';
        if (key == 'experience') {
          final n = int.tryParse(v);
          return n == null || n < 0 || n > 80 ? 'Enter 0 to 80 years' : null;
        }
        if (key != 'bio' && v.length < 2) return 'Enter at least two characters';
        if (key == 'legalName' && RegExp(r'[0-9]').hasMatch(v))
          return 'Use your name without ID numbers';
        return null;
      },
    ),
  );
  Widget _check(String label, bool value, ValueChanged<bool> change) => CheckboxListTile(
    value: value,
    activeColor: _teal,
    onChanged: _busy ? null : (v) => setState(() => change(v ?? false)),
    contentPadding: EdgeInsets.zero,
    controlAffinity: ListTileControlAffinity.leading,
    title: Text(label, style: const TextStyle(fontSize: 14, color: _ink, height: 1.35)),
  );
  void _submit() {
    if (_required && !_images.containsKey('qualification') && !_saved.contains('qualification')) {
      setState(() => _error = 'Please add a qualification certificate.');
      _top();
      return;
    }
    _execute('apply', {
      ..._fields,
      'experience': int.parse(_fields['experience']!.trim()),
      'ticket': _ticket,
      'proofType': _proof,
      'wantsPandit': _pandit,
      'consent': _consent,
      ..._images,
    });
  }

  @override
  Widget build(BuildContext context) {
    final done = _result != null;
    final title = ['Verify your mobile', 'Your practice', 'Documents and consent'][_step];
    final phone = widget.initial['phoneEnd'] ?? '';
    return Scaffold(
      backgroundColor: _paper,
      appBar: _bar('Sri G Vedic registration'),
      body: SafeArea(
        child: SingleChildScrollView(
          controller: _controller,
          padding: const EdgeInsets.fromLTRB(18, 15, 18, 28),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (done) ...[
                const SizedBox(height: 36),
                const Icon(Icons.check_circle_rounded, size: 64, color: _teal),
                const SizedBox(height: 16),
                Text(
                  _result == 'APPROVED' ? 'Profile connected' : 'Application under review',
                  style: _heading,
                  textAlign: TextAlign.center,
                ),
                const SizedBox(height: 14),
                Text(
                  _result == 'APPROVED'
                      ? 'Your Sri G Vedic profile is now connected to Astro Pandit.'
                      : 'The Sri G Vedic team will review your application. You can check the status in this tab.',
                  textAlign: TextAlign.center,
                  style: const TextStyle(color: _muted, height: 1.5),
                ),
                const SizedBox(height: 22),
                _SubmitButton('Back to Sri G Vedic', () => Navigator.pop(context)),
              ] else ...[
                Text(
                  'STEP ' + (_step + 1).toString() + ' OF 3',
                  style: const TextStyle(
                    color: _wine,
                    fontSize: 12,
                    fontWeight: FontWeight.bold,
                    letterSpacing: 1.2,
                  ),
                ),
                const SizedBox(height: 9),
                LinearProgressIndicator(
                  value: (_step + 1) / 3,
                  backgroundColor: _outline,
                  color: _wine,
                  minHeight: 5,
                  borderRadius: BorderRadius.circular(4),
                ),
                const SizedBox(height: 20),
                Text(
                  title,
                  style: const TextStyle(color: _ink, fontSize: 23, fontWeight: FontWeight.bold),
                ),
                const SizedBox(height: 14),
                if (_error.isNotEmpty)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 14),
                    child: Text(
                      _error,
                      style: const TextStyle(color: _wine, fontWeight: FontWeight.w600),
                    ),
                  ),
                if (_busy)
                  const Padding(
                    padding: EdgeInsets.only(bottom: 12),
                    child: LinearProgressIndicator(color: _teal),
                  ),
                if (_note.isNotEmpty)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 14),
                    child: Text(_note, style: const TextStyle(color: _wine)),
                  ),
                if (_step == 0) ...[
                  Text(
                    _sent
                        ? 'Enter the six-digit code sent to the mobile ending in ' + phone + '.'
                        : 'We will send an SMS code to your Astro Pandit mobile ending in ' +
                              phone +
                              '. If your Sri G Vedic profile already exists, we will connect it after verification.',
                    style: const TextStyle(color: _muted, height: 1.5, fontSize: 15),
                  ),
                  if (!_sent) ...[
                    _check(
                      'I agree to share my Astro account ID and mobile number with Sri G Vedic to register or connect my account.',
                      _link,
                      (v) => _link = v,
                    ),
                    _SubmitButton(
                      'Send code',
                      _busy || !_link ? null : () => _execute('send', {'consent': true}),
                    ),
                  ] else ...[
                    const SizedBox(height: 15),
                    TextField(
                      controller: _code,
                      decoration: _decoration('SMS code'),
                      keyboardType: TextInputType.number,
                      autofillHints: const [AutofillHints.oneTimeCode],
                      inputFormatters: [
                        FilteringTextInputFormatter.digitsOnly,
                        LengthLimitingTextInputFormatter(6),
                      ],
                      onChanged: (_) => setState(() {}),
                    ),
                    const SizedBox(height: 16),
                    _SubmitButton(
                      'Verify and continue',
                      _busy || _code.text.length != 6
                          ? null
                          : () => _execute('verify', {'otp': _code.text, 'consent': true}),
                    ),
                    TextButton(
                      onPressed: _busy || _wait > 0
                          ? null
                          : () => _execute('send', {'consent': true}),
                      child: Text(
                        _wait > 0 ? 'Resend in ' + _wait.toString() + 's' : 'Resend code',
                      ),
                    ),
                  ],
                ] else if (_step == 1)
                  Form(
                    key: _form,
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        _input('name', 'Public display name', 120),
                        _input('legalName', 'Full name as on ID', 120),
                        _input('city', 'City', 120),
                        _input('specialization', 'Specialization', 180),
                        _input('languages', 'Languages', 180),
                        _input('experience', 'Years of experience', 2),
                        _input('bio', 'About your practice (optional)', 1500),
                        if (widget.initial['hasPandit'] != true)
                          _check(
                            'I also want to perform temple poojas and other services.',
                            _pandit,
                            (v) => _pandit = v,
                          ),
                        _SubmitButton('Continue to documents', () {
                          if (_form.currentState!.validate()) {
                            setState(() {
                              _step = 2;
                              _error = '';
                            });
                            _top();
                          }
                        }),
                      ],
                    ),
                  )
                else ...[
                  const Text(
                    'Choose the ID you will show in person. Do not enter your ID number or upload a photo of your ID.',
                    style: TextStyle(color: _muted, height: 1.45),
                  ),
                  const SizedBox(height: 16),
                  DropdownButtonFormField<String>(
                    value: _proofs.containsKey(_proof) ? _proof : null,
                    isExpanded: true,
                    decoration: _decoration('ID for in-person verification'),
                    items: _proofs.entries
                        .map((e) => DropdownMenuItem(value: e.key, child: Text(e.value)))
                        .toList(),
                    onChanged: _busy ? null : (v) => setState(() => _proof = v ?? ''),
                  ),
                  const SizedBox(height: 20),
                  const Text('Professional certificates', style: _heading),
                  const SizedBox(height: 5),
                  const Text(
                    'JPG or PNG, up to 320 KB each. Hide private numbers. Only Sri G Vedic reviewers can open these photos.',
                    style: TextStyle(color: _muted, height: 1.4),
                  ),
                  _photo('qualification', 'Qualification certificate'),
                  _photo('experienceDoc', 'Experience certificate'),
                  _check(
                    'I confirm these details are accurate and agree to Sri G Vedic reviewing my application and certificates.',
                    _consent,
                    (v) => _consent = v,
                  ),
                  _SubmitButton(
                    'Submit application',
                    _busy || !_consent || !_proofs.containsKey(_proof) ? null : _submit,
                  ),
                  TextButton(
                    onPressed: _busy
                        ? null
                        : () {
                            setState(() {
                              _step = 1;
                              _error = '';
                            });
                            _top();
                          },
                    child: const Text('Edit profile details'),
                  ),
                ],
              ],
            ],
          ),
        ),
      ),
    );
  }
}
''',
    'app/lib/screens/sri_g_vedic_screen.dart': r'''import 'dart:convert';
import 'dart:async';
import 'package:image_picker/image_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:url_launcher/url_launcher.dart';

import '../services/sgv_service.dart';
part 'sgv_bookings.dart';
part 'sgv_registration.dart';

const _paper = Color(0xfffbf8f3);
const _wine = Color(0xff852538);
const _ink = Color(0xff321e21);
const _muted = Color(0xff705e60);
const _gold = Color(0xffffd89a);
const _teal = Color(0xff196459);
const _outline = Color(0xffede3da);
const _heading = TextStyle(fontWeight: FontWeight.w700, fontSize: 18, color: _ink);
const _months = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];
String _two(int v) => v.toString().padLeft(2, '0');
String _day(DateTime d) => d.day.toString() + ' ' + _months[d.month - 1] + ' ' + d.year.toString();
String _at(DateTime d) => _day(d) + ' · ' + _two(d.hour) + ':' + _two(d.minute) + ' IST';
String _dateKey(DateTime d) => d.toIso8601String().substring(0, 10);
String _amount(String raw, String section) {
  if (num.tryParse(raw) == 0) return 'Free';
  return '₹$raw' + (section == 'rooms' ? ' / night' : '');
}

class _Section {
  const _Section(this.key, this.label, this.icon);
  final String key, label;
  final IconData icon;
}

const _temples = _Section('temples', 'Temples', Icons.temple_hindu_rounded);
const _pandits = _Section('pandits', 'Pandits', Icons.people_alt_outlined);
const _rooms = _Section('rooms', 'Available rooms', Icons.bed_outlined);
const _posts = _Section('posts', 'Posts', Icons.forum_outlined);
const _sections = [
  _temples,
  _Section('temple-services', 'Temple services', Icons.spa_outlined),
  _Section('poojas', 'Poojas', Icons.local_florist_outlined),
  _Section('services', 'Services', Icons.volunteer_activism_outlined),
  _pandits,
  _Section('events', 'Events', Icons.event_outlined),
  _Section('communities', 'Communities', Icons.groups_outlined),
  _Section('courses', 'Courses', Icons.school_outlined),
  _Section('publications', 'Publications', Icons.menu_book_outlined),
  _Section('products', 'Products', Icons.shopping_bag_outlined),
  _Section('training', 'Training', Icons.auto_stories_outlined),
  _Section('campaigns', 'Campaigns', Icons.campaign_outlined),
];
const _work = [
  _Section('my-poojas', 'My poojas', Icons.local_florist_outlined),
  _Section('my-requests', 'Service requests', Icons.assignment_outlined),
  _Section('my-consultations', 'Consultations', Icons.question_answer_outlined),
  _Section('my-slots', 'Upcoming slots', Icons.calendar_month_outlined),
];

void _open(BuildContext context, Widget screen) {
  Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => screen));
}

class SriGVedicScreen extends StatefulWidget {
  const SriGVedicScreen({super.key, this.service = const SgvService()});
  final SgvService service;
  @override
  State<SriGVedicScreen> createState() => _SriGVedicScreenState();
}

class _SriGVedicScreenState extends State<SriGVedicScreen> {
  late Future<SgvOverview> _future;

  @override
  void initState() {
    super.initState();
    _future = widget.service.overview();
  }

  Future<void> _reload() async {
    final next = widget.service.overview();
    setState(() {
      _future = next;
    });
    try {
      await next;
    } catch (_) {
      /* FutureBuilder shows the error */
    }
  }

  void _browse(_Section section) {
    _open(context, _Catalog(service: widget.service, section: section));
  }

  @override
  Widget build(BuildContext context) {
    return ColoredBox(
      color: _paper,
      child: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(18, 6, 6, 6),
            child: Row(
              children: [
                const Icon(Icons.temple_hindu_rounded, color: _wine, size: 28),
                const SizedBox(width: 10),
                const Expanded(
                  child: Text(
                    'Sri G Vedic',
                    style: TextStyle(fontSize: 23, fontWeight: FontWeight.w800, color: _ink),
                  ),
                ),
                IconButton(
                  onPressed: _reload,
                  tooltip: 'Refresh Sri G Vedic',
                  icon: const Icon(Icons.refresh_rounded, color: _wine),
                ),
              ],
            ),
          ),
          Expanded(
            child: FutureBuilder<SgvOverview>(
              future: _future,
              builder: (context, snapshot) {
                if (snapshot.connectionState != ConnectionState.done) return const _Busy();
                if (snapshot.hasError) return _Failed(snapshot.error, _reload);
                final home = snapshot.requireData;
                return RefreshIndicator(
                  onRefresh: _reload,
                  color: _wine,
                  child: ListView(
                    physics: const AlwaysScrollableScrollPhysics(),
                    padding: const EdgeInsets.fromLTRB(16, 2, 16, 28),
                    children: [
                      if (home.profile == null) ...[
                        _RegistrationCard(
                          key: ValueKey(home),
                          service: widget.service,
                          reload: _reload,
                        ),
                        const SizedBox(height: 16),
                      ],
                      _hero(home),
                      const SizedBox(height: 22),
                      _BookingPanel(
                        key: ObjectKey(home),
                        home: home,
                        service: widget.service,
                        openSlots: () => _browse(_work[3]),
                      ),
                      const SizedBox(height: 22),
                      const Text('Explore Sri G Vedic', style: _heading),
                      const SizedBox(height: 10),
                      LayoutBuilder(
                        builder: (context, c) {
                          final columns = c.maxWidth >= 560
                              ? 4
                              : c.maxWidth >= 320 &&
                                    MediaQuery.textScalerOf(context).scale(13) <= 15
                              ? 3
                              : 2;
                          final width = (c.maxWidth - (columns - 1) * 10) / columns;
                          return Wrap(
                            spacing: 10,
                            runSpacing: 10,
                            children: [
                              for (final s in _sections)
                                SizedBox(
                                  width: width,
                                  child: _Panel(
                                    onTap: () => _browse(s),
                                    child: Padding(
                                      padding: const EdgeInsets.symmetric(
                                        vertical: 12,
                                        horizontal: 3,
                                      ),
                                      child: Column(
                                        children: [
                                          CircleAvatar(
                                            backgroundColor: const Color(0xffffefe0),
                                            foregroundColor: _wine,
                                            radius: 21,
                                            child: Icon(s.icon, size: 23),
                                          ),
                                          const SizedBox(height: 9),
                                          SizedBox(
                                            height:
                                                MediaQuery.textScalerOf(context).scale(13) * 2.6,
                                            child: Center(
                                              child: Text(
                                                s.label,
                                                textAlign: TextAlign.center,
                                                maxLines: 2,
                                                overflow: TextOverflow.ellipsis,
                                                style: const TextStyle(
                                                  color: _ink,
                                                  fontSize: 13,
                                                  height: 1.2,
                                                  fontWeight: FontWeight.w600,
                                                ),
                                              ),
                                            ),
                                          ),
                                        ],
                                      ),
                                    ),
                                  ),
                                ),
                            ],
                          );
                        },
                      ),
                      const SizedBox(height: 14),
                      const Text(
                        'Choose a temple to see its pandits and check room availability.',
                        style: TextStyle(color: _muted, height: 1.4),
                      ),
                    ],
                  ),
                );
              },
            ),
          ),
        ],
      ),
    );
  }

  Widget _hero(SgvOverview home) {
    final daily = home.daily;
    return Material(
      color: _wine,
      clipBehavior: Clip.antiAlias,
      borderRadius: BorderRadius.circular(22),
      child: InkWell(
        onTap: daily == null
            ? null
            : () => _open(
                context,
                _Details(
                  service: widget.service,
                  section: const _Section('daily', 'Panchanga', Icons.wb_sunny_outlined),
                  item: daily,
                ),
              ),
        child: Stack(
          children: [
            const Positioned(
              right: -34,
              bottom: -45,
              child: Icon(Icons.filter_vintage_outlined, size: 194, color: Color(0x15ffffff)),
            ),
            Padding(
              padding: const EdgeInsets.all(18),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      const Icon(Icons.wb_sunny_outlined, color: _gold, size: 19),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          _day(home.today) + '  ·  IST',
                          style: const TextStyle(
                            color: _gold,
                            fontWeight: FontWeight.w600,
                            fontSize: 13,
                          ),
                        ),
                      ),
                      if (daily != null)
                        const Icon(Icons.arrow_forward_rounded, color: Colors.white, size: 20),
                    ],
                  ),
                  const SizedBox(height: 12),
                  const Text(
                    'Today’s Panchanga',
                    style: TextStyle(
                      color: Colors.white,
                      fontSize: 21,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  const SizedBox(height: 8),
                  if (daily == null)
                    const Text(
                      'Today’s Panchanga has not been published yet.',
                      style: TextStyle(color: Colors.white70, height: 1.4),
                    )
                  else if (daily.facts.isEmpty)
                    Text(daily.title, style: const TextStyle(color: Colors.white))
                  else
                    for (final entry in daily.facts.entries.take(2))
                      Padding(
                        padding: const EdgeInsets.only(top: 3),
                        child: Text(
                          entry.key + '  ·  ' + entry.value,
                          style: const TextStyle(color: Colors.white, height: 1.35),
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _Catalog extends StatefulWidget {
  const _Catalog({
    required this.service,
    required this.section,
    this.filters = const {},
    this.caption,
  });
  final SgvService service;
  final _Section section;
  final Map<String, String> filters;
  final String? caption;
  @override
  State<_Catalog> createState() => _CatalogState();
}

class _CatalogState extends State<_Catalog> {
  final _items = <SgvItem>[];
  int _page = 0;
  bool _busy = false, _more = true;
  Object? _error;
  @override
  void initState() {
    super.initState();
    _fetch();
  }

  Future<void> _fetch({bool reset = false}) async {
    if (_busy) return;
    setState(() {
      _busy = true;
      _error = null;
      if (reset) {
        _items.clear();
        _page = 0;
        _more = true;
      }
    });
    try {
      final result = await widget.service.catalog(widget.section.key, _page + 1, widget.filters);
      if (!mounted) return;
      setState(() {
        _page++;
        final ids = _items.map((e) => e.id).toSet();
        _items.addAll(result.items.where((e) => ids.add(e.id)));
        _more = result.hasMore;
      });
    } catch (e) {
      if (mounted)
        setState(() {
          _error = e;
          if (widget.section.key.startsWith('my-')) {
            _items.clear();
            _page = 0;
          }
        });
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final section = widget.section;
    return Scaffold(
      backgroundColor: _paper,
      appBar: _bar(section.label),
      body: RefreshIndicator(
        color: _wine,
        onRefresh: () => _fetch(reset: true),
        child: ListView.builder(
          padding: const EdgeInsets.fromLTRB(16, 10, 16, 24),
          physics: const AlwaysScrollableScrollPhysics(),
          itemCount: _items.length + 2,
          itemBuilder: (context, i) {
            if (i == 0)
              return widget.caption == null
                  ? const SizedBox.shrink()
                  : Padding(
                      padding: const EdgeInsets.only(bottom: 16),
                      child: Text(
                        widget.caption!,
                        style: const TextStyle(fontSize: 15, color: _muted, height: 1.5),
                      ),
                    );
            if (i == _items.length + 1) {
              if (_busy) return const Padding(padding: EdgeInsets.all(40), child: _Busy());
              if (_error != null) return _Failed(_error, _fetch);
              if (_items.isEmpty) return _Empty(section);
              return _more
                  ? Center(
                      child: OutlinedButton(onPressed: _fetch, child: const Text('Load more')),
                    )
                  : const SizedBox.shrink();
            }
            final item = _items[i - 1];
            return Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: _Panel(
                onTap: () =>
                    _open(context, _Details(service: widget.service, section: section, item: item)),
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(12, 15, 8, 15),
                  child: Row(
                    children: [
                      _Thumbnail(item, section.icon),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              item.title,
                              style: const TextStyle(
                                fontWeight: FontWeight.w700,
                                fontSize: 16,
                                color: _ink,
                              ),
                              maxLines: 2,
                              overflow: TextOverflow.ellipsis,
                            ),
                            if (item.subtitle.isNotEmpty || item.description.isNotEmpty)
                              Padding(
                                padding: const EdgeInsets.only(top: 4),
                                child: Text(
                                  item.subtitle.isNotEmpty ? item.subtitle : item.description,
                                  maxLines: 2,
                                  overflow: TextOverflow.ellipsis,
                                  style: const TextStyle(color: _muted, fontSize: 13),
                                ),
                              ),
                            if (item.when != null)
                              Padding(
                                padding: const EdgeInsets.only(top: 4),
                                child: Text(
                                  _at(item.when!),
                                  style: const TextStyle(fontSize: 13, color: _muted),
                                ),
                              ),
                            if (item.price != null || item.status.isNotEmpty)
                              Padding(
                                padding: const EdgeInsets.only(top: 6),
                                child: Text(
                                  item.price != null
                                      ? _amount(item.price!, section.key)
                                      : item.status,
                                  style: const TextStyle(
                                    color: _teal,
                                    fontSize: 13,
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                              ),
                          ],
                        ),
                      ),
                      const Icon(Icons.chevron_right_rounded, color: _muted),
                    ],
                  ),
                ),
              ),
            );
          },
        ),
      ),
    );
  }
}

class _Details extends StatelessWidget {
  const _Details({required this.service, required this.section, required this.item});
  final SgvService service;
  final _Section section;
  final SgvItem item;

  Future<void> _dates(BuildContext context) async {
    final now = DateTime.now().toUtc().add(const Duration(minutes: 330));
    final today = DateTime(now.year, now.month, now.day);
    final range = await showDateRangePicker(
      context: context,
      firstDate: today,
      currentDate: today,
      lastDate: DateTime(today.year + 2, today.month, today.day),
      helpText: 'Check-in and check-out',
      saveText: 'View',
      builder: (ctx, child) {
        final theme = Theme.of(ctx);
        return Theme(
          data: theme.copyWith(
            colorScheme: ColorScheme.fromSeed(seedColor: _wine),
            datePickerTheme: theme.datePickerTheme.copyWith(
              rangePickerHeaderHeadlineStyle: const TextStyle(
                fontSize: 15,
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
          child: child!,
        );
      },
    );
    if (!context.mounted || range == null) return;
    if (!range.end.isAfter(range.start)) {
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(const SnackBar(content: Text('Choose a check-out after your check-in.')));
      return;
    }
    _open(
      context,
      _Catalog(
        service: service,
        section: _rooms,
        caption:
            item.title +
            ' • ' +
            _day(range.start) +
            ' – ' +
            _day(range.end) +
            '\nAvailability only. No room has been reserved.',
        filters: {
          'templeId': item.id.toString(),
          'checkIn': _dateKey(range.start),
          'checkOut': _dateKey(range.end),
        },
      ),
    );
  }

  Future<void> _launch(BuildContext context, Uri uri) async {
    try {
      if (await launchUrl(uri, mode: LaunchMode.externalApplication)) return;
    } catch (_) {
      /* The current device may lack a dialer or browser. */
    }
    if (context.mounted)
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(const SnackBar(content: Text('No app could open this link.')));
  }

  @override
  Widget build(BuildContext context) {
    final facts = <String, String>{
      if (item.price != null) 'Price': _amount(item.price!, section.key),
      if (item.status.isNotEmpty) 'Status': item.status,
      if (item.when != null) (section.key == 'posts' ? 'Posted' : 'When'): _at(item.when!),
      for (final e in item.facts.entries)
        e.key: e.key == 'Received' && _received(item) != null ? _at(_received(item)!) : e.value,
      if (_isBooking(section) && !item.facts.containsKey('Booking ID'))
        'Reference': '#' + item.id.toString(),
      if (_isBooking(section) && item.when == null && !item.facts.containsKey('Schedule'))
        'Schedule': 'Time not set',
    };
    final phone = item.phone;
    return Scaffold(
      backgroundColor: _paper,
      appBar: _bar(section.label),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(18, 8, 18, 30),
        children: [
          if (item.image != null)
            Padding(
              padding: const EdgeInsets.only(bottom: 18),
              child: ClipRRect(
                borderRadius: BorderRadius.circular(18),
                child: Image.network(
                  item.image.toString(),
                  height: 190,
                  fit: BoxFit.cover,
                  cacheWidth: 960,
                  errorBuilder: (_, __, ___) => const SizedBox.shrink(),
                ),
              ),
            ),
          Text(
            item.title,
            style: const TextStyle(
              color: _ink,
              fontSize: 24,
              fontWeight: FontWeight.w800,
              height: 1.2,
            ),
          ),
          if (item.subtitle.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Text(
                item.subtitle,
                style: const TextStyle(color: _wine, fontSize: 15, fontWeight: FontWeight.w600),
              ),
            ),
          if (facts.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 18),
              child: _Panel(
                child: Padding(
                  padding: const EdgeInsets.all(14),
                  child: Column(
                    children: [
                      for (final entry in facts.entries)
                        Padding(
                          padding: const EdgeInsets.symmetric(vertical: 6),
                          child: Row(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Expanded(
                                flex: 2,
                                child: Text(entry.key, style: const TextStyle(color: _muted)),
                              ),
                              const SizedBox(width: 10),
                              Expanded(
                                flex: 3,
                                child: Text(
                                  entry.value,
                                  style: const TextStyle(color: _ink, fontWeight: FontWeight.w600),
                                ),
                              ),
                            ],
                          ),
                        ),
                    ],
                  ),
                ),
              ),
            ),
          if (item.description.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 18),
              child: SelectableText(
                item.description,
                style: const TextStyle(height: 1.55, color: _ink, fontSize: 15),
              ),
            ),
          const SizedBox(height: 20),
          if (section.key == 'temples') ...[
            _Action('Check room availability', _rooms.icon, () => _dates(context)),
            _Action(
              'Pandits at this temple',
              _pandits.icon,
              () => _open(
                context,
                _Catalog(
                  service: service,
                  section: _pandits,
                  caption: item.title,
                  filters: {'templeId': item.id.toString()},
                ),
              ),
            ),
          ],
          if (section.key == 'communities')
            _Action(
              'Read posts',
              _posts.icon,
              () => _open(
                context,
                _Catalog(
                  service: service,
                  section: _posts,
                  caption: item.title,
                  filters: {'communityId': item.id.toString()},
                ),
              ),
            ),
          if (item.url != null)
            _Action('Open ' + item.url!.host, Icons.open_in_new, () => _launch(context, item.url!)),
          if (phone != null && RegExp(r'^\+?\d{6,15}$').hasMatch(phone))
            _Action(
              'Call $phone',
              Icons.phone_outlined,
              () => _launch(context, Uri(scheme: 'tel', path: phone)),
            ),
        ],
      ),
    );
  }
}

AppBar _bar(String title) => AppBar(
  backgroundColor: _paper,
  foregroundColor: _ink,
  elevation: 0,
  title: Text(title, style: _heading),
);

class _Panel extends StatelessWidget {
  const _Panel({required this.child, this.onTap});
  final Widget child;
  final VoidCallback? onTap;
  @override
  Widget build(BuildContext context) => Material(
    color: Colors.white,
    clipBehavior: Clip.antiAlias,
    shape: RoundedRectangleBorder(
      side: const BorderSide(color: _outline),
      borderRadius: BorderRadius.circular(16),
    ),
    child: onTap == null ? child : InkWell(onTap: onTap, child: child),
  );
}

class _Thumbnail extends StatelessWidget {
  const _Thumbnail(this.item, this.icon);
  final SgvItem item;
  final IconData icon;
  @override
  Widget build(BuildContext context) {
    final fallback = Container(
      width: 54,
      height: 54,
      color: const Color(0xffffefe0),
      child: Icon(icon, color: _wine),
    );
    return ClipRRect(
      borderRadius: BorderRadius.circular(13),
      child: item.image == null
          ? fallback
          : Image.network(
              item.image.toString(),
              width: 54,
              height: 54,
              cacheWidth: 180,
              fit: BoxFit.cover,
              errorBuilder: (_, __, ___) => fallback,
            ),
    );
  }
}

class _Action extends StatelessWidget {
  const _Action(this.text, this.icon, this.tap);
  final String text;
  final IconData icon;
  final VoidCallback tap;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(bottom: 10),
    child: FilledButton.icon(
      onPressed: tap,
      icon: Icon(icon, size: 20),
      label: Text(text, textAlign: TextAlign.center),
      style: FilledButton.styleFrom(
        backgroundColor: _wine,
        foregroundColor: Colors.white,
        padding: const EdgeInsets.symmetric(vertical: 14, horizontal: 18),
      ),
    ),
  );
}

class _Failed extends StatelessWidget {
  const _Failed(this.error, this.retry);
  final Object? error;
  final VoidCallback retry;
  @override
  Widget build(BuildContext context) => Center(
    child: SingleChildScrollView(
      padding: const EdgeInsets.all(24),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          const Icon(Icons.cloud_off_outlined, color: _muted, size: 40),
          const SizedBox(height: 12),
          Text(
            error is SgvError ? (error as SgvError).message : 'Unable to load Sri G Vedic.',
            textAlign: TextAlign.center,
            style: const TextStyle(color: _ink, height: 1.5),
          ),
          const SizedBox(height: 12),
          _Action('Retry', Icons.refresh, retry),
        ],
      ),
    ),
  );
}

class _Busy extends StatelessWidget {
  const _Busy();
  @override
  Widget build(BuildContext context) =>
      const Center(child: CircularProgressIndicator(color: _wine));
}

class _Empty extends StatelessWidget {
  const _Empty(this.section);
  final _Section section;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 48, horizontal: 12),
    child: Column(
      children: [
        Icon(section.icon, color: _wine, size: 42),
        const SizedBox(height: 12),
        Text(
          section.key == 'rooms'
              ? 'No rooms are available for these dates.'
              : section.key.startsWith('my-')
              ? 'No entries for your profile yet.'
              : 'No listings yet.',
          textAlign: TextAlign.center,
          style: const TextStyle(color: _muted, fontSize: 16),
        ),
      ],
    ),
  );
}
''',
    'app/lib/services/sgv_service.dart': r'''import 'dart:async';
import 'dart:convert';

import 'package:http/http.dart' as http;

import '../utils/constants.dart';
import 'token_service.dart';

typedef SgvJson = Map<String, dynamic>;

class SgvError implements Exception {
  const SgvError(this.message);
  final String message;
}

class SgvItem {
  SgvItem(SgvJson data)
    : id = data['id'] as int,
      title = data['title'] as String,
      subtitle = data['subtitle'] as String? ?? '',
      description = data['description'] as String? ?? '',
      status = (data['status'] as String? ?? '').replaceAll('_', ' '),
      price = data['price'] as String?,
      phone = data['phone'] as String?,
      image = _web(data['image']),
      url = _web(data['url']),
      when = DateTime.tryParse(
        data['when'] as String? ?? '',
      )?.toUtc().add(const Duration(minutes: 330)),
      facts = {for (final f in data['facts'] as List) f['label'] as String: f['value'] as String};

  final int id;
  final String title, subtitle, description, status;
  final String? price, phone;
  final Uri? image, url;
  // Calendar fields represent Indian Standard Time, independent of device zone.
  final DateTime? when;
  final Map<String, String> facts;

  static Uri? _web(dynamic input) {
    final uri = input is String ? Uri.tryParse(input) : null;
    return uri != null && uri.scheme == 'https' && uri.host.isNotEmpty && uri.userInfo.isEmpty
        ? uri
        : null;
  }
}

class SgvOverview {
  SgvOverview(SgvJson data)
    : today = DateTime.parse(data['today'] as String),
      astroId = data['astroId'] as String,
      pandit = data['linked'] == true ? data['provider'] as String? : null,
      profile = data['profile'] as String?,
      daily = data['panchanga'] == null ? null : SgvItem(data['panchanga'] as SgvJson);
  final DateTime today;
  final String astroId;
  final String? pandit, profile;
  final SgvItem? daily;
}

class SgvPage {
  SgvPage(SgvJson data)
    : items = (data['items'] as List).map((e) => SgvItem(e as SgvJson)).toList(),
      hasMore = data['hasMore'] as bool;
  final List<SgvItem> items;
  final bool hasMore;
}

/// Requests only the Astro origin. No SGV key, identity parameter or second login.
class SgvService {
  const SgvService();
  static const _prefix = '/integrations/sri-g-vedic';

  Future<SgvJson> registration([String action = '', SgvJson? data]) =>
      _get('/registration' + (action.isEmpty ? '' : '/' + action), const {}, (v) => v, body: data);

  Future<SgvOverview> overview() => _get('/overview', const {}, SgvOverview.new);

  Future<SgvPage> catalog(String section, int page, Map<String, String> filters) =>
      _get('/catalog/$section', {...filters, 'page': '$page'}, SgvPage.new);

  Future<T> _get<T>(
    String path,
    Map<String, String> query,
    T Function(SgvJson) parse, {
    SgvJson? body,
  }) async {
    final client = http.Client();
    try {
      final token = await TokenService.getToken();
      const signIn = SgvError(
        'Sign out, then sign in to Astro Pandit again with your OTP to open Sri G Vedic.',
      );
      if (token == null || token.isEmpty) throw signIn;
      final uri = Uri.parse(
        '$kApiBaseUrl$_prefix$path',
      ).replace(queryParameters: query.isEmpty ? null : query);
      final request = http.Request(body == null ? 'GET' : 'POST', uri)
        ..followRedirects = false
        ..headers.addAll({'Authorization': 'Bearer $token', 'Accept': 'application/json'});
      if (body != null) {
        request.headers['Content-Type'] = 'application/json; charset=utf-8';
        request.bodyBytes = utf8.encode(jsonEncode(body));
      }
      final response = await client
          .send(request)
          .then(http.Response.fromStream)
          .timeout(Duration(seconds: body == null ? 14 : 26));
      if (path.startsWith('/registration') &&
          response.statusCode != 200 &&
          response.statusCode != 401) {
        if (response.statusCode == 404)
          throw const SgvError('Registration is not enabled on this server yet.');
        if (response.statusCode == 413)
          throw const SgvError('Please choose smaller certificate photos.');
        if (response.statusCode == 429)
          throw const SgvError('Please wait before requesting another code.');
        if (response.statusCode < 500) {
          final data = jsonDecode(utf8.decode(response.bodyBytes)) as SgvJson;
          if (data['detail'] is String) throw SgvError(data['detail']);
        }
        throw const SgvError('Registration is temporarily unavailable. Please try again.');
      }
      switch (response.statusCode) {
        case 200:
          return parse(jsonDecode(utf8.decode(response.bodyBytes)) as SgvJson);
        case 401:
          throw signIn;
        case 403:
          throw SgvError(
            path.contains('/my-')
                ? 'Your profile link has changed. Refresh Sri G Vedic or contact your admin.'
                : 'An approved Astro Pandit account is required.',
          );
        case 400:
        case 422:
          throw const SgvError('Check the filters. For stays, select a later check-out date.');
        case 404:
          throw const SgvError(
            'This Sri G Vedic feature is unavailable. Please check with your admin.',
          );
        case 503:
          throw const SgvError('Sri G Vedic is not configured yet. Please contact your admin.');
        default:
          throw const SgvError('Sri G Vedic is temporarily unavailable. Please try again.');
      }
    } on SgvError {
      rethrow;
    } on TimeoutException {
      throw const SgvError('The request timed out. Please try again.');
    } on http.ClientException {
      throw const SgvError('Check your internet connection and try again.');
    } catch (_) {
      throw const SgvError('Unable to read Sri G Vedic data. Please try again.');
    } finally {
      client.close();
    }
  }
}
''',
    'app/test/sgv_bookings_test.dart': r'''import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import '../lib/services/sgv_service.dart';
import '../lib/screens/sri_g_vedic_screen.dart';

class SampleBookings extends SgvService {
  @override
  Future<SgvJson> registration([String action = '', SgvJson? data]) async => {
    'status': 'NEW',
    'phoneEnd': '0000',
  };
  bool pandit = true, profile = true, offline = false;
  final requested = <String>[];
  @override
  Future<SgvOverview> overview() async => SgvOverview({
    'today': '2026-12-31',
    'astroId': '00000000-0000-4000-8000-000000000001',
    'linked': pandit,
    'provider': pandit ? 'Shankar' : null,
    'profile': profile ? 'Shankar' : null,
    'panchanga': {
      'id': 1,
      'title': 'Daily calendar',
      'facts': [
        {'label': 'Sunrise', 'value': '06:40'},
        {'label': 'Sunset', 'value': '18:05'},
      ],
    },
  });
  static SgvJson _booking(
    int id,
    String title,
    String subtitle,
    String user,
    String status,
    int day, {
    String? when,
  }) => {
    'id': id,
    'title': title,
    'subtitle': subtitle,
    'when': when,
    'status': status,
    'facts': [
      {'label': 'Booking ID', 'value': '#' + id.toString()},
      {'label': 'Booked by', 'value': user},
      if (title == 'Ganapati homa') {'label': 'Duration', 'value': '45 min'},
      {'label': 'Received', 'value': DateTime.utc(2026, 12, day, 5).toIso8601String()},
    ],
  };
  @override
  Future<SgvPage> catalog(String section, int page, Map<String, String> filters) async {
    requested.add(section);
    if (offline) throw const SgvError('Refresh the link');
    if (filters.isNotEmpty) throw StateError('No client-side provider ID');
    return SgvPage({
      'hasMore': section == 'my-poojas' && page == 1,
      'items': [
        if (section == 'my-poojas' && page == 1)
          _booking(
            41,
            'Ganapati homa',
            'Sri Lakshmi Temple',
            'Meera',
            'CONFIRMED',
            31,
            when: '2027-01-03T02:00:00Z',
          ),
        if (section == 'my-poojas' && page == 2)
          _booking(18, 'Rudrabhisheka', 'Shiva Temple', 'Deepa', 'CANCELLED', 20),
        if (section == 'my-requests') _booking(41, 'Vastu visit', 'Vastu', 'Kiran', 'PENDING', 30),
        if (section == 'my-consultations')
          _booking(
            41,
            'Career guidance',
            'Scheduled consultation',
            'Asha',
            'CONFIRMED',
            29,
            when: '2027-01-01T05:00:00Z',
          ),
        if (section == 'my-consultations')
          _booking(15, 'Family consultation', 'Chat request', 'Arun', 'COMPLETED', 26),
      ],
    });
  }
}

Future<void> showBookings(WidgetTester t, SampleBookings service) async {
  t.view.devicePixelRatio = 1;
  t.view.physicalSize = const Size(390, 844);
  addTearDown(t.view.resetPhysicalSize);
  addTearDown(t.view.resetDevicePixelRatio);
  await t.pumpWidget(
    MaterialApp(
      home: Scaffold(body: SriGVedicScreen(service: service)),
    ),
  );
  await t.pumpAndSettle();
}

Future<void> tapLabel(WidgetTester t, String text) async {
  final f = find.text(text).first;
  if (f.evaluate().isEmpty)
    await t.scrollUntilVisible(f, 200, scrollable: find.byType(Scrollable).first);
  await t.ensureVisible(f);
  await t.pumpAndSettle();
  await t.tap(f);
  await t.pumpAndSettle();
}

void main() {
  testWidgets('All three booking types show, including identical numeric IDs', (t) async {
    await showBookings(t, SampleBookings());
    expect(find.text('Meera · Ganapati homa'), findsOneWidget);
    expect(find.text('Kiran · Vastu visit'), findsOneWidget);
    expect(find.text('Asha · Career guidance'), findsOneWidget);
    await tapLabel(t, 'View all');
    expect(find.text('Pooja #41'), findsOneWidget);
    expect(find.text('Service #41'), findsOneWidget);
    expect(find.text('Consultation #41'), findsOneWidget);
    await tapLabel(t, 'Pending');
    expect(find.text('Vastu visit'), findsOneWidget);
    expect(find.text('Career guidance'), findsNothing);
    await tapLabel(t, 'Show all');
    await tapLabel(t, 'Newest first');
    expect(
      t.getTopLeft(find.text('Career guidance')).dy,
      lessThan(t.getTopLeft(find.text('Ganapati homa')).dy),
    );
    for (final term in ['meera', 'lakshmi', '#41', 'ganapati']) {
      await t.enterText(find.byType(TextField), term);
      await t.pumpAndSettle();
      expect(find.text('Ganapati homa'), findsOneWidget);
    }
    await tapLabel(t, 'Ganapati homa');
    expect(find.text('Meera'), findsOneWidget);
    expect(find.text('3 Jan 2027 · 07:30 IST'), findsOneWidget);
    expect(find.text('31 Dec 2026 · 10:30 IST'), findsOneWidget);
  });
  testWidgets('The category filters fetch only the chosen section on a small screen', (t) async {
    final service = SampleBookings();
    await showBookings(t, service);
    t.view.physicalSize = const Size(320, 680);
    await t.pumpAndSettle();
    await tapLabel(t, 'View all');
    service.requested.clear();
    await tapLabel(t, 'Consultations');
    expect(service.requested, ['my-consultations']);
    expect(find.text('Career guidance'), findsOneWidget);
    expect(find.text('Ganapati homa'), findsNothing);
    await tapLabel(t, 'Services');
    expect(find.text('Vastu visit'), findsOneWidget);
    await tapLabel(t, 'Poojas');
    expect(find.text('Ganapati homa'), findsOneWidget);
    await tapLabel(t, 'All');
    expect(find.text('My bookings'), findsOneWidget);
  });
  testWidgets('A pandit can page through poojas and does not query other roles', (t) async {
    final service = SampleBookings()..profile = false;
    await showBookings(t, service);
    expect(service.requested, isNot(contains('my-consultations')));
    expect(find.text('Upcoming slots'), findsNothing);
    await tapLabel(t, 'My poojas');
    await tapLabel(t, 'Cancelled');
    await tapLabel(t, 'Load more');
    expect(find.text('Rudrabhisheka'), findsOneWidget);
    service.offline = true;
    await t.tap(find.byTooltip('Refresh bookings'));
    await t.pumpAndSettle();
    expect(find.text('Rudrabhisheka'), findsNothing);
    expect(find.text('Refresh the link'), findsOneWidget);
  });
  testWidgets('Unlinked providers see instructions and no private calls', (t) async {
    final service = SampleBookings()
      ..profile = false
      ..pandit = false;
    await showBookings(t, service);
    expect(find.text('Copy my Astro ID'), findsOneWidget);
    expect(find.text('View all'), findsNothing);
    expect(service.requested, isEmpty);
  });
  testWidgets('A linked astrologer sees consultations and slots only', (t) async {
    final service = SampleBookings()..pandit = false;
    await showBookings(t, service);
    expect(service.requested, ['my-consultations']);
    expect(find.text('Upcoming slots'), findsOneWidget);
    expect(find.text('My poojas'), findsNothing);
  });
}
''',
    'app/test/sgv_registration_test.dart': r'''import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import '../lib/services/sgv_service.dart';
import 'sgv_bookings_test.dart' show SampleBookings, tapLabel, showBookings;

class RegistrationDemo extends SampleBookings {
  RegistrationDemo() {
    pandit = false;
    profile = false;
  }
  SgvJson? received;
  String status = 'NEW';
  bool needsCertificate = false;
  bool existing = false;
  @override
  Future<SgvJson> registration([String action = '', SgvJson? data]) async {
    if (action == 'send') {
      expect(data, {'consent': true});
      return {'status': 'OTP_SENT'};
    }
    if (action == 'verify') {
      expect(data?['otp'], '123456');
      if (existing) {
        status = 'APPROVED';
        profile = true;
        return {'status': status};
      }
      return {
        'status': 'FORM',
        'ticket': 'test-application',
        'certificateRequired': needsCertificate,
      };
    }
    if (action == 'apply') {
      received = data;
      status = 'PENDING';
    }
    return {'status': status, 'phoneEnd': '2345', 'note': 'Update your city.'};
  }
}

Future<void> verifyStep(WidgetTester t) async {
  await tapLabel(t, 'Register or connect');
  expect(t.widget<FilledButton>(find.widgetWithText(FilledButton, 'Send code')).onPressed, isNull);
  await t.tap(find.byType(Checkbox).first);
  await t.pumpAndSettle();
  await tapLabel(t, 'Send code');
  await t.enterText(find.byType(TextField).first, '123456');
  await t.pumpAndSettle();
  await tapLabel(t, 'Verify and continue');
}

Future<void> detailsStep(WidgetTester t) async {
  final values = [
    'Shankar',
    'Shankar Rao',
    'Hassan',
    'Vedic astrology',
    'Kannada, English',
    '8',
    '',
  ];
  for (int i = 0; i < values.length; i++) {
    final f = find.byType(TextFormField).at(i);
    await t.ensureVisible(f);
    await t.enterText(f, values[i]);
  }
  await tapLabel(t, 'I also want to perform temple poojas and other services.');
  await tapLabel(t, 'Continue to documents');
  await tapLabel(t, 'ID for in-person verification');
  await t.tap(find.text('Passport').last);
  await t.pumpAndSettle();
}

Future<void> submitStep(WidgetTester t) async {
  await tapLabel(
    t,
    'I confirm these details are accurate and agree to Sri G Vedic reviewing my application and certificates.',
  );
  await tapLabel(t, 'Submit application');
}

void main() {
  testWidgets('Unlinked provider can register and see a pending decision', (t) async {
    final demo = RegistrationDemo();
    await showBookings(t, demo);
    await verifyStep(t);
    await detailsStep(t);
    await submitStep(t);
    expect(demo.received?['wantsPandit'], true);
    expect(demo.received?['proofType'], 'PASSPORT');
    expect(demo.received?['experience'], 8);
    expect(demo.received?.containsKey('phone'), false);
    await tapLabel(t, 'Back to Sri G Vedic');
    expect(find.text('Application under review'), findsOneWidget);
    expect(find.text('Register or connect'), findsNothing);
  });
  testWidgets('Required qualification checked on the device', (t) async {
    final demo = RegistrationDemo()..needsCertificate = true;
    await showBookings(t, demo);
    await verifyStep(t);
    await detailsStep(t);
    await submitStep(t);
    expect(demo.received, isNull);
    expect(find.text('Please add a qualification certificate.'), findsOneWidget);
  });
  testWidgets('OTP connects an approved account without a duplicate application', (t) async {
    final demo = RegistrationDemo()..existing = true;
    await showBookings(t, demo);
    await verifyStep(t);
    await tapLabel(t, 'Back to Sri G Vedic');
    expect(find.text('Consultations'), findsOneWidget);
    expect(find.text('Register or connect'), findsNothing);
    expect(demo.received, isNull);
  });
  testWidgets('Review notes shown to applicant', (t) async {
    await showBookings(t, RegistrationDemo()..status = 'CHANGES');
    expect(find.text('Update your city.'), findsOneWidget);
    expect(find.text('Continue application'), findsOneWidget);
  });
}
''',
    'app/test/sri_g_vedic_test.dart': r'''import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../lib/utils/constants.dart';
import '../lib/screens/sri_g_vedic_screen.dart';
import '../lib/services/sgv_service.dart';

class DemoService extends SgvService {
  @override
  Future<SgvJson> registration([String action = '', SgvJson? data]) async => {
    'status': 'NEW',
    'phoneEnd': '0000',
  };
  bool linked = false;
  bool offline = false;
  String? last;
  Map<String, String>? filters;
  int? page;
  @override
  Future<SgvOverview> overview() async {
    if (offline) throw const SgvError('Offline');
    return SgvOverview({
      'today': '2026-12-30',
      'astroId': '00000000-0000-4000-8000-000000000001',
      'linked': linked,
      'provider': linked ? 'Sample Pandit' : null,
      'profile': linked ? 'Sample Pandit' : null,
      'panchanga': {
        'id': 1,
        'title': 'Daily calendar',
        'facts': [
          {'label': 'Tithi', 'value': 'Ekadashi'},
          {'label': 'Nakshatra', 'value': 'Rohini'},
          {'label': 'Sunrise', 'value': '06:37'},
        ],
      },
    });
  }

  @override
  Future<SgvPage> catalog(String section, int page, Map<String, String> filters) async {
    last = section;
    this.filters = filters;
    this.page = page;
    return SgvPage({
      'hasMore': section == 'temples' && page == 1,
      'items': [
        if (section == 'temples')
          {
            'id': page,
            'title': page == 1 ? 'Sri Temple' : 'Lake Temple',
            'subtitle': 'Hassan',
            'facts': [],
          },
        if (section == 'pandits') {'id': 7, 'title': 'Temple priest', 'facts': []},
        if (section == 'communities') {'id': 3, 'title': 'Temple circle', 'facts': []},
        if (section == 'posts')
          {'id': 9, 'title': 'Community', 'description': 'Welcome', 'facts': []},
        if (section == 'my-poojas')
          {
            'id': 8,
            'title': 'Ganapati Pooja',
            'when': '2026-12-29T23:00:00Z',
            'status': 'CONFIRMED',
            'facts': [],
          },
      ],
    });
  }
}

Future<void> showHome(WidgetTester tester, DemoService service) async {
  tester.view.physicalSize = const Size(320, 640);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.resetPhysicalSize);
  addTearDown(tester.view.resetDevicePixelRatio);
  await tester.pumpWidget(
    MaterialApp(
      home: Scaffold(body: SriGVedicScreen(service: service)),
    ),
  );
  await tester.pumpAndSettle();
}

Future<void> press(WidgetTester tester, String text) async {
  final f = find.text(text);
  if (f.evaluate().isEmpty) {
    await tester.scrollUntilVisible(f, 180, scrollable: find.byType(Scrollable).first);
  }
  await tester.ensureVisible(f);
  await tester.pumpAndSettle();
  await tester.tap(f);
  await tester.pumpAndSettle();
}

void main() {
  test('Only Astro receives the stored bearer and routing stays on the Astro origin', () async {
    SharedPreferences.setMockInitialValues({'token': 'example-session'});
    http.Request? captured;
    final page = await http.runWithClient(
      () => const SgvService().catalog('my-poojas', 1, {}),
      () => MockClient((request) async {
        captured = request;
        return http.Response('{"items":[],"hasMore":false}', 200);
      }),
    );
    expect(page.items, isEmpty);
    expect(
      captured!.url.toString(),
      kApiBaseUrl + '/integrations/sri-g-vedic/catalog/my-poojas?page=1',
    );
    expect(captured!.headers['Authorization'], 'Bearer example-session');
    expect(captured!.followRedirects, isFalse);
  });

  testWidgets('An unlinked account can read Panchanga and browse temple providers', (tester) async {
    final service = DemoService();
    await showHome(tester, service);
    await tester.scrollUntilVisible(
      find.text('Copy my Astro ID'),
      110,
      scrollable: find.byType(Scrollable).first,
    );
    expect(find.text('Copy my Astro ID'), findsOneWidget);
    expect(find.text('My poojas'), findsNothing);
    await press(tester, 'Today’s Panchanga');
    expect(find.text('Sunrise'), findsOneWidget);
    await tester.pageBack();
    await tester.pumpAndSettle();
    await press(tester, 'Temples');
    await press(tester, 'Load more');
    expect(find.text('Lake Temple'), findsOneWidget);
    expect(service.page, 2);
    await press(tester, 'Sri Temple');
    await press(tester, 'Pandits at this temple');
    expect(service.filters, {'templeId': '1'});
    expect(find.text('Temple priest'), findsOneWidget);
    await tester.pageBack();
    await tester.pumpAndSettle();
    await press(tester, 'Check room availability');
    expect(find.byType(DateRangePickerDialog), findsOneWidget);
  });

  testWidgets('Both roles can see work and dates display in IST', (tester) async {
    final service = DemoService()..linked = true;
    await showHome(tester, service);
    expect(find.text('Upcoming slots'), findsOneWidget);
    expect(find.text('Consultations'), findsOneWidget);
    await press(tester, 'My poojas');
    expect(service.last, 'my-poojas');
    expect(service.filters, isEmpty);
    expect(find.text('30 Dec 2026 · 04:30 IST'), findsOneWidget);
    expect(find.text('CONFIRMED'), findsOneWidget);
  });

  testWidgets('Retry loads the catalog and links communities to their posts', (tester) async {
    final service = DemoService()..offline = true;
    await showHome(tester, service);
    expect(find.text('Offline'), findsOneWidget);
    service.offline = false;
    await press(tester, 'Retry');
    await press(tester, 'Communities');
    await press(tester, 'Temple circle');
    await press(tester, 'Read posts');
    expect(service.filters, {'communityId': '3'});
    expect(find.text('Welcome'), findsOneWidget);
  });

  test('Only HTTPS public resources are opened', () {
    final item = SgvItem({
      'id': 1,
      'title': 'Links',
      'facts': [],
      'url': 'file:///example',
      'image': 'http://example.org',
    });
    expect(item.url, isNull);
    expect(item.image, isNull);
  });
}
''',
    'astro/sgv_bridge.py': r'''"""Astro Pandit routes for Sri G Vedic. No customer JWT or SQL access crosses services."""
import os
import re
import time
from typing import List, Optional
from urllib.parse import urlsplit

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from jose import JWTError, jwt
from pydantic import BaseModel

ROOT = "/integrations/sri-g-vedic"
SECTIONS = {
    "temples", "poojas", "services", "pandits", "courses", "publications", "products",
    "temple-services", "training", "campaigns", "events", "communities", "posts", "rooms", "my-poojas", "my-requests", "my-consultations", "my-slots",
}
ID = re.compile(r"[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}", re.I)


class Fact(BaseModel):
    label: str
    value: str


class Item(BaseModel):
    id: int
    title: str
    facts: List[Fact]
    subtitle: Optional[str] = None
    description: Optional[str] = None
    image: Optional[str] = None
    price: Optional[str] = None
    status: Optional[str] = None
    when: Optional[str] = None
    url: Optional[str] = None
    phone: Optional[str] = None


class Catalog(BaseModel):
    items: List[Item]
    hasMore: bool


class Overview(BaseModel):
    today: str
    astroId: str
    linked: bool
    profile: Optional[str] = None
    provider: Optional[str] = None
    panchanga: Optional[Item] = None


def decode_astro(token, key, algorithm):
    try:
        return jwt.decode(token, key, algorithms=[algorithm], options={"require_exp": True})
    except (JWTError, ValueError, TypeError):
        raise HTTPException(401, "Sign in to Astro Pandit again.") from None


def verified_provider(claims, db, lookup):
    provider_id = claims.get("astrologer_id")
    if (claims.get("account_kind") != "astrologer" or not isinstance(provider_id, str)
            or not ID.fullmatch(provider_id) or not claims.get("sub")):
        raise HTTPException(401, "Sign in to Astro Pandit using OTP.")
    person = lookup(db, provider_id)
    if (person is None or str(person.id) != provider_id
            or claims["sub"] not in (person.phone_number, person.email)):
        raise HTTPException(401, "Sign in to Astro Pandit again.")
    return person


def provider_claims(person):
    return {"sub": person.phone_number or person.email, "account_kind": "astrologer",
            "astrologer_id": str(person.id)}


def service_config(astro_key):
    key = os.getenv("SGV_BRIDGE_SECRET", "")
    base = os.getenv("SGV_API_BASE_URL", "").rstrip("/")
    try:
        parts = urlsplit(base)
        valid = (parts.hostname and not parts.username and not parts.password
                 and not parts.query and not parts.fragment and not any(c in base for c in "@\\?#")
                 and not any(c.isspace() for c in base) and parts.port != 0
                 and (parts.scheme == "https" or (parts.scheme == "http"
                      and parts.hostname in ("127.0.0.1", "::1", "localhost"))))
    except ValueError:
        valid = False
    if (not valid or not re.fullmatch(r"[0-9a-fA-F]{64}", key) or key == astro_key
            or astro_key != os.getenv("SECRET_KEY") or len(astro_key.encode()) < 32
            or (os.getenv("USE_TEST_OTP", "").lower() == "true" and os.getenv("ENV") != "development")):
        raise HTTPException(503, "Sri G Vedic is not configured.")
    return base + "/partners/astro", key


def fetch(path, query, subject, astro_key, model):
    base, key = service_config(astro_key)
    now = int(time.time())
    scope = "assignments:read" if path.startswith("/catalog/my-") else "catalog:read"
    token = jwt.encode({
        "iss": "astro-pandith-api", "aud": "sgv-astro-read", "purpose": "sgv_partner",
        "sub": subject, "scope": scope, "iat": now, "exp": now + 45,
    }, key, algorithm="HS256")
    try:
        with httpx.Client(timeout=httpx.Timeout(7, connect=3), trust_env=False,
                          follow_redirects=False) as client:
            result = client.get(base + path, params=query,
                                headers={"Authorization": "Bearer " + token, "Accept": "application/json"})
        if result.status_code == 403 and scope == "assignments:read":
            raise HTTPException(403, "An active Sri G Vedic provider link is required.")
        if result.status_code in (400, 422):
            raise HTTPException(400, "Check the filters and stay dates.")
        if result.status_code == 404 and path in ("/catalog/rooms", "/catalog/pandits", "/catalog/posts"):
            raise HTTPException(404, "This listing is unavailable.")
        if result.status_code != 200 or len(result.content) > 1_000_000:
            raise HTTPException(502, "Sri G Vedic is unavailable.")
        body = result.json()
        if not isinstance(body, dict):
            raise ValueError()
        if model is Overview:
            body["astroId"] = subject
        return model(**body)
    except httpx.TimeoutException:
        raise HTTPException(504, "Sri G Vedic timed out.") from None
    except (httpx.HTTPError, httpx.InvalidURL, ValueError, TypeError):
        raise HTTPException(502, "Cannot load Sri G Vedic.") from None


def register_sgv(app, oauth2_scheme, get_db, lookup, secret_key, algorithm):
    router = APIRouter(prefix=ROOT, tags=["Sri G Vedic"])

    def authenticated(token: str = Depends(oauth2_scheme), db=Depends(get_db)):
        person = verified_provider(decode_astro(token, secret_key, algorithm), db, lookup)
        if str(person.status).strip().lower() not in {"approved", "active"}:
            raise HTTPException(403, "Astro Pandit approval is required.")
        return person

    def identity(person=Depends(authenticated)):
        return str(person.id)

    from sgv_registration import register
    register(router, authenticated, lambda: service_config(secret_key))

    @router.get("/overview", response_model=Overview, response_model_exclude_none=True)
    def overview(request: Request, response: Response, subject: str = Depends(identity)):
        if request.query_params:
            raise HTTPException(400, "Unexpected filters.")
        response.headers["Cache-Control"] = "private, no-store"
        return fetch("/overview", {}, subject, secret_key, Overview)

    @router.get("/catalog/{section}", response_model=Catalog, response_model_exclude_none=True)
    def catalog(section: str, request: Request, response: Response, subject: str = Depends(identity)):
        if section not in SECTIONS:
            raise HTTPException(404, "Unknown section.")
        filters = {"rooms": {"templeId", "checkIn", "checkOut"}, "posts": {"communityId"},
                   "pandits": {"templeId"}}.get(section, set())
        query = dict(request.query_params)
        if (len(query) != len(request.query_params.multi_items()) or set(query) - filters - {"page"}
                or (section != "pandits" and not filters.issubset(query))):
            raise HTTPException(400, "Invalid filters.")
        for key, value in query.items():
            pattern = (r"[1-9][0-9]{0,4}" if key == "page" else
                       r"[1-9][0-9]{0,9}" if key.endswith("Id") else r"[0-9]{4}-[0-9]{2}-[0-9]{2}")
            if not re.fullmatch(pattern, value):
                raise HTTPException(400, "Invalid filters.")
        response.headers["Cache-Control"] = "private, no-store"
        return fetch("/catalog/" + section, query, subject, secret_key, Catalog)

    app.include_router(router)
''',
    'astro/sgv_registration.py': r'''"""Only verified, active Astro Pandit accounts can submit their own applications."""
import json
import time
import httpx
from fastapi import Depends, HTTPException, Request, Response
from jose import jwt
from starlette.concurrency import run_in_threadpool

LIMIT = 940000


def _exchange(action, body, person, config):
    base, key = config
    now = int(time.time())
    mobile = str(person.phone_number or "")
    if action == "status":
        import re
        digits = re.sub(r"[\s()+-]", "", mobile)
        mobile = digits[-4:] if re.fullmatch(r"(?:91)?[6-9][0-9]{9}", digits) else ""
    token = jwt.encode({
        "iss": "astro-pandith-api", "aud": "sgv-astro-read", "purpose": "sgv_partner",
        "sub": str(person.id), "scope": "registration:" + action, "iat": now,
        "exp": now + 45, "phone": mobile,
    }, key, algorithm="HS256")
    read = action == "status"
    url = base + "/registration" + ("" if read else "/" + action)
    try:
        with httpx.Client(timeout=httpx.Timeout(18, connect=3), trust_env=False,
                          follow_redirects=False) as client:
            result = client.request("GET" if read else "POST", url, json=body,
                                    headers={"Authorization": "Bearer " + token, "Accept": "application/json"})
        if len(result.content) > 32000:
            raise ValueError()
        data = result.json()
        if result.status_code in (400, 403, 409, 413, 429):
            message = data.get("message") if isinstance(data, dict) else None
            raise HTTPException(result.status_code, message[:250] if isinstance(message, str)
                                else "Please check your registration details.")
        if result.status_code == 503:
            raise HTTPException(503, "Registration is unavailable. Ask the administrator to check SMS and document storage.")
        if result.status_code != 200 or not isinstance(data, dict) or not data.get("status"):
            raise ValueError()
        allowed = {"status", "phoneEnd", "hasPandit", "certificateRequired", "note"}
        if action == "verify":
            allowed.update(("ticket", "fields"))
        return {k: v for k, v in data.items() if k in allowed}
    except (httpx.HTTPError, httpx.InvalidURL, TypeError, ValueError):
        raise HTTPException(502, "Cannot reach Sri G Vedic registration. Refresh before trying again.") from None


def register(router, authenticated, config):
    @router.get("/registration")
    def status(request: Request, response: Response, person=Depends(authenticated)):
        if request.query_params:
            raise HTTPException(400, "Unexpected filters.")
        response.headers["Cache-Control"] = "private, no-store"
        return _exchange("status", None, person, config())

    @router.post("/registration/{action}")
    async def registration(action: str, request: Request, response: Response, person=Depends(authenticated)):
        if action not in ("send", "verify", "apply"):
            raise HTTPException(404, "Unknown registration step.")
        if request.query_params or request.headers.get("content-type", "").split(";")[0].strip().lower() != "application/json":
            raise HTTPException(400, "Use a JSON request without query parameters.")
        raw = bytearray()
        async for chunk in request.stream():
            if len(raw) + len(chunk) > (LIMIT if action == "apply" else 1024):
                raise HTTPException(413, "Choose smaller images and try again.")
            raw.extend(chunk)
        try:
            fields = json.loads(raw.decode("utf-8"))
            if not isinstance(fields, dict):
                raise ValueError()
        except (ValueError, RecursionError):
            raise HTTPException(400, "Check your application.") from None
        response.headers["Cache-Control"] = "private, no-store"
        return await run_in_threadpool(_exchange, action, fields, person, config())
''',
    'backend/package.json': r'''{
  "name": "sri-g-vedic-backend",
  "version": "1.1.0",
  "private": true,
  "description": "Sri G Vedic backend source with hardened OTP and authentication",
  "main": "src/server.js",
  "scripts": {
    "start": "node src/server.js",
    "dev": "node --watch src/server.js",
    "test": "node --test tests/*.test.js",
    "prisma:generate": "prisma generate",
    "test:workflow": "node --test tests/workflow.cjs",
    "schema:install": "node scripts/install-sgv-schema.js",
    "seed:check": "node scripts/seed-demo-data.cjs",
    "seed:demo": "node scripts/seed-demo-data.cjs --apply --confirm-dev",
    "demo": "node scripts/local-demo.cjs",
    "db:extensions": "prisma db execute --file prisma/add-booking-tables.sql --schema prisma/schema.prisma",
    "db:commerce": "prisma db execute --file prisma/add-commerce.sql --schema prisma/schema.prisma",
    "test:commerce": "node --test tests/commerce.cjs"
  },
  "engines": {
    "node": ">=20"
  },
  "dependencies": {
    "@prisma/client": "^6.19.0",
    "bcryptjs": "^3.0.2",
    "cors": "^2.8.5",
    "dotenv": "^16.6.0",
    "express": "^4.21.2",
    "express-rate-limit": "^7.5.0",
    "helmet": "^8.1.0",
    "jsonwebtoken": "^9.0.2",
    "razorpay": "^2.9.6",
    "zod": "^3.25.76",
    "sharp": "0.34.5"
  },
  "devDependencies": {
    "prisma": "^6.19.0"
  }
}
''',
    'backend/prisma/add-astro-enrollment.sql': r'''CREATE TABLE IF NOT EXISTS `SgvAstroEnrollment` (
  astroId VARCHAR(36) NOT NULL,
  astrologerId INTEGER NOT NULL,
  wantsPandit BOOLEAN NOT NULL DEFAULT FALSE,
  panditId INTEGER NULL,
  qualification MEDIUMBLOB NULL,
  experienceDoc MEDIUMBLOB NULL,
  hasQualification BOOLEAN NOT NULL DEFAULT FALSE,
  hasExperience BOOLEAN NOT NULL DEFAULT FALSE,
  linkedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (astroId),
  UNIQUE INDEX SgvAstroEnrollment_astrologerId_key (astrologerId),
  UNIQUE INDEX SgvAstroEnrollment_panditId_key (panditId)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
''',
    'backend/prisma/schema.prisma': r'''// For an empty development database only. Keep the deployed schema on upgrades.
generator client {
 provider = "prisma-client-js"
}
datasource db {
 provider = "mysql"
 url = env("DATABASE_URL")
}
model User {
 id Int @id @default(autoincrement())
 name String
 phone String @unique
 email String? @unique
 passwordHash String?
 place String?
 age Int?
 role String @default("CUSTOMER")
 isActive Boolean @default(true)
 createdAt DateTime @default(now())
 updatedAt DateTime @updatedAt
}
model OtpVerification {
 id Int @id @default(autoincrement())
 phone String
 hash String
 expiresAt DateTime
 verified Boolean @default(false)
 attempts Int @default(0)
 createdAt DateTime @default(now())
 @@index([phone,createdAt])
}
model ProductCategory {
 id Int @id @default(autoincrement())
 name String
 slug String? @unique
 description String? @db.Text
 active Boolean @default(true)
 products Product[]
}
model Product {
 id Int @id @default(autoincrement())
 name String
 nameKn String?
 description String? @db.Text
 price Decimal @db.Decimal(12,2)
 stock Int @default(0)
 sku String? @unique
 slug String? @unique
 categoryId Int?
 category ProductCategory? @relation(fields:[categoryId],references:[id])
 active Boolean @default(true)
 imageUrl String? @db.Text
}
model Temple {
 id Int @id @default(autoincrement())
 name String
 nameKn String?
 description String? @db.Text
 address String? @db.Text
 place String?
 city String?
 district String?
 contactPhone String?
 active Boolean @default(true)
 imageUrl String? @db.Text
 bookings PoojaBooking[]
 pandits TemplePandit[]
 rooms TempleRoom[]
}
model Pandit {
 id Int @id @default(autoincrement())
 name String
 nameKn String?
 phone String?
 email String?
 specialization String?
 experience Int?
 bio String? @db.Text
 languages String?
 active Boolean @default(true)
 imageUrl String? @db.Text
 temples TemplePandit[]
 bookings PoojaBooking[]
}
model TemplePandit {
 templeId Int
 panditId Int
 temple Temple @relation(fields:[templeId],references:[id])
 pandit Pandit @relation(fields:[panditId],references:[id])
 @@id([templeId,panditId])
}
model Pooja {
 id Int @id @default(autoincrement())
 name String
 nameKn String?
 description String? @db.Text
 price Decimal @db.Decimal(12,2)
 durationMinutes Int?
 active Boolean @default(true)
 imageUrl String? @db.Text
 bookings PoojaBooking[]
}
model TempleRoom {
 id Int @id @default(autoincrement())
 name String
 templeId Int
 temple Temple @relation(fields:[templeId],references:[id])
 type String?
 description String? @db.Text
 capacity Int
 pricePerNight Decimal @db.Decimal(12,2)
 active Boolean @default(true)
 bookings RoomBooking[]
}
model PoojaBooking {
 id Int @id @default(autoincrement())
 userId Int
 templeId Int
 temple Temple @relation(fields:[templeId],references:[id])
 panditId Int?
 pandit Pandit? @relation(fields:[panditId],references:[id])
 poojaId Int
 pooja Pooja @relation(fields:[poojaId],references:[id])
 scheduledAt DateTime
 devoteeDetails String @db.Text
 amount Decimal @db.Decimal(12,2)
 status String @default("PENDING")
 createdAt DateTime @default(now())
 @@index([panditId,scheduledAt])
}
model RoomBooking {
 id Int @id @default(autoincrement())
 userId Int
 roomId Int
 room TempleRoom @relation(fields:[roomId],references:[id])
 checkIn DateTime
 checkOut DateTime
 guests Int
 amount Decimal @db.Decimal(12,2)
 status String @default("PENDING")
 createdAt DateTime @default(now())
 @@index([roomId,checkIn,checkOut])
}
model Course {
 id Int @id @default(autoincrement())
 title String
 titleKn String?
 description String? @db.Text
 category String?
 duration String?
 fee Decimal? @db.Decimal(12,2)
 active Boolean @default(true)
 imageUrl String? @db.Text
}
model Publication {
 id Int @id @default(autoincrement())
 title String
 titleKn String?
 author String?
 description String? @db.Text
 price Decimal? @db.Decimal(12,2)
 active Boolean @default(true)
 imageUrl String? @db.Text
 coverImageUrl String? @db.Text
 fileUrl String? @db.Text
}
model Service {
 id Int @id @default(autoincrement())
 name String
 nameKn String?
 description String? @db.Text
 category String?
 price Decimal? @db.Decimal(12,2)
 contactPhone String?
 active Boolean @default(true)
 imageUrl String? @db.Text
}
model CommunityEvent {
 id Int @id @default(autoincrement())
 title String
 titleKn String?
 description String? @db.Text
 venue String?
 place String?
 address String? @db.Text
 startsAt DateTime
 endsAt DateTime?
 active Boolean @default(true)
 imageUrl String? @db.Text
}
model PanchangaDaily {
 id Int @id @default(autoincrement())
 date DateTime @unique
 title String?
 tithi String?
 nakshatra String?
 yoga String?
 karana String?
 sunrise String?
 sunset String?
 rahukala String?
 language String?
 details Json?
 published Boolean @default(false)
 paksha String?
}
model Order {
 id Int @id @default(autoincrement())
 userId Int
 total Decimal @db.Decimal(12,2)
 status String @default("PENDING")
 createdAt DateTime @default(now())
}
model Payment {
 id Int @id @default(autoincrement())
 userId Int
 orderId Int?
 poojaBookingId Int?
 roomBookingId Int?
 amount Decimal @db.Decimal(12,2)
 providerOrderId String @unique
 providerPaymentId String? @unique
 status String @default("CREATED")
 createdAt DateTime @default(now())
}

// Append these models to the EXISTING schema via scripts/install-sgv-schema.js.
// No changes to your existing models or UserRole enum are required.
// User IDs reference existing users logically; account and ownership checks are enforced by API.
model SgvAstrologer {
  id Int @id @default(autoincrement())
  userId Int @unique
  name String
  nameKn String?
  specialization String
  languages String
  experience Int @default(0)
  bio String? @db.Text
  imageUrl String? @db.Text
  approved Boolean @default(false)
  available Boolean @default(false)
  active Boolean @default(true)
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt
  @@index([approved, active, available])
}
model SgvConsultation {
  id Int @id @default(autoincrement())
  customerId Int
  astrologerId Int
  customerName String
  astrologerName String
  topic String
  question String @db.Text
  birthDate String?
  birthTime String?
  birthPlace String?
  scheduledAt DateTime?
  status String @default("PENDING")
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt
  @@index([customerId, createdAt])
  @@index([astrologerId, status])
}
model SgvConsultationMessage {
  id Int @id @default(autoincrement())
  consultationId Int
  senderId Int
  senderRole String
  body String @db.Text
  createdAt DateTime @default(now())
  @@index([consultationId, id])
}
model SgvServiceRequest {
  id Int @id @default(autoincrement())
  userId Int
  kind String
  title String
  panditId Int?
  panditName String?
  contact String
  place String
  scheduledAt DateTime?
  details String @db.Text
  status String @default("PENDING")
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt
  @@index([userId, createdAt])
  @@index([kind, status])
}
model SgvDirectoryLink {
  id Int @id @default(autoincrement())
  kind String
  title String
  titleKn String?
  description String? @db.Text
  url String @db.Text
  active Boolean @default(true)
  sortOrder Int @default(0)
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt
  @@index([kind, active, sortOrder])
}
model SgvCommunity {
  id Int @id @default(autoincrement())
  ownerId Int
  name String
  description String @db.Text
  active Boolean @default(true)
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt
}
model SgvCommunityMember {
  id Int @id @default(autoincrement())
  communityId Int
  userId Int
  createdAt DateTime @default(now())
  @@unique([communityId, userId])
  @@index([userId])
}
model SgvCommunityPost {
  id Int @id @default(autoincrement())
  communityId Int
  authorId Int
  authorName String
  body String @db.Text
  active Boolean @default(true)
  createdAt DateTime @default(now())
  @@index([communityId, active, id])
}
model SgvShopOrder {
  id Int @id @default(autoincrement())
  userId Int
  items Json
  total Decimal @db.Decimal(12,2)
  shippingAddress String @db.Text
  contact String
  paymentMethod String @default("COD")
  status String @default("PENDING")
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt
  @@index([userId, createdAt])
}

// Private application record. Intentionally separate from the public directory.
model SgvPartnerReview {
  astrologerId Int @id
  legalName String
  city String
  proofType String
  consentAt DateTime
  reviewedAt DateTime?
  reviewedBy Int?
  reviewNote String? @db.Text
  revision Int @default(1)
}

model SgvAppointmentSlot {
  id Int @id @default(autoincrement())
  astrologerId Int
  startsAt DateTime
  state String @default("OPEN")
  consultationId Int? @unique
  @@unique([astrologerId, startsAt])
  @@index([astrologerId, state, startsAt])
}

// Sidecar for the app's SgvShopOrder. Legacy COD orders need no backfill.
// All writes that change stock/order state use a transaction with SgvShopOrder.
model SgvCommerce {
  orderId           Int      @id
  checkoutKey       String   @unique
  requestHash       String
  recipient         Json
  paymentStatus     String
  providerOrderId   String?  @unique
  providerPaymentId String?  @unique
  expiresAt         DateTime?
  paidAt            DateTime?
  nextCheckAt       DateTime?
  paymentLease      DateTime?
  channelOrderId    String   @unique
  shippingOrderId   String?  @unique
  shipmentId        String?  @unique
  dimensions        Json?
  awb               String?  @unique
  courier           String?
  pickupAt          String?
  pickupReference   String?
  shipmentStatus    String?
  shipmentCode      Int?
  eta               String?
  scans             Json?
  eventAt           DateTime?
  checkedAt         DateTime?
  action            String?
  actionUntil       DateTime?
  updatedAt         DateTime @updatedAt
  @@index([paymentStatus, nextCheckAt])
}


// One marker per hidden record. IDs are local to each dashboard module.
model SgvAdminTrash {
  resource   String   @db.VarChar(40)
  recordId   Int
  removedBy  Int
  removedAt  DateTime @default(now())
  wasVisible Boolean?

  @@id([resource, recordId])
}

model SgvAstroEnrollment {
  astroId       String   @id @db.VarChar(36)
  astrologerId  Int      @unique
  wantsPandit   Boolean  @default(false)
  panditId      Int?     @unique
  qualification Bytes?   @db.MediumBlob
  experienceDoc Bytes?   @db.MediumBlob
  hasQualification Boolean @default(false)
  hasExperience Boolean @default(false)
  linkedAt      DateTime @default(now())
}
''',
    'backend/scripts/install-astro-enrollment.cjs': r''''use strict';
// Run from the backend folder as the account running the API.
const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const storage = require('../src/services/astroEnrollment');
process.chdir(path.join(__dirname, '..'));
require('dotenv').config({ quiet: true });
const prisma = require.resolve('prisma/build/index.js');
const cli = (...args) =>
  execFileSync(process.execPath, [prisma, ...args, '--schema', 'prisma/schema.prisma'], {
    stdio: 'inherit',
  });
async function install() {
  if (!process.env.DATABASE_URL?.startsWith('mysql://'))
    throw Error('Check the backend MySQL DATABASE_URL.');
  require('sharp');
  cli('validate');
  cli('db', 'execute', '--file', 'prisma/add-astro-enrollment.sql');
  cli('generate');
  const db = new (require('@prisma/client').PrismaClient)();
  try {
    await db.sgvPartnerReview.count();
    const docs = await db.sgvAstroEnrollment.count({
      where: { OR: [{ hasQualification: true }, { hasExperience: true }] },
    });
    const file = storage.keyFile();
    if (!fs.existsSync(file)) {
      if (docs)
        throw Error('Restore the original document key for this API user before continuing.');
      fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
      fs.writeFileSync(file, crypto.randomBytes(32), { mode: 0o600, flag: 'wx' });
    }
    storage.key();
    console.log('Ready. Back up this private key separately and keep it out of Git.', file);
  } finally {
    await db.$disconnect();
  }
}
install().catch((e) => {
  console.error(e.code || e.message);
  process.exitCode = 1;
});
''',
    'backend/src/routes/adminRecords.js': r'''const enrollment = require('../services/astroEnrollment');
// The dashboard sends changed fields only, including when configured to use PUT.
const { z } = require('zod');
const { allow } = require('../middleware/auth');
const { publicUser } = require('../lib/authTokens');
const adminFields = require('../lib/adminFields');
const shop = require('../services/shop');
const trash = require('../services/adminTrash');
const { checkPermanentDelete } = require('../services/adminDeletion');

const all = ['SUPER_ADMIN', 'CONTENT_ADMIN', 'TEMPLE_ADMIN', 'STORE_ADMIN', 'FINANCE_ADMIN'];
const content = ['SUPER_ADMIN', 'CONTENT_ADMIN'];
const superOnly = ['SUPER_ADMIN'];
const catalog = (model, flag = 'active', roles = all) => ({ model, flag, roles, permanent: true });
const workflow = (model, extra = {}) => ({ model, roles: all, ...extra });
const resources = {
  users: { model: 'user', flag: 'isActive', roles: superOnly },
  products: catalog('product'),
  temples: catalog('temple'),
  pandits: catalog('pandit'),
  poojas: catalog('pooja'),
  rooms: catalog('templeRoom'),
  courses: catalog('course'),
  publications: catalog('publication'),
  services: catalog('service'),
  events: catalog('communityEvent'),
  panchanga: catalog('panchangaDaily', 'published'),
  directoryLinks: catalog('sgvDirectoryLink', 'active', content),
  communities: { model: 'sgvCommunity', flag: 'active', roles: content },
  communityPosts: { model: 'sgvCommunityPost', flag: 'active', roles: content },
  astrologers: { model: 'sgvAstrologer', flag: 'active', roles: content },
  orders: workflow('order', { payment: 'orderId' }),
  poojaBookings: workflow('poojaBooking', { payment: 'poojaBookingId' }),
  roomBookings: workflow('roomBooking', { payment: 'roomBookingId' }),
  consultations: workflow('sgvConsultation', { roles: content }),
  serviceRequests: workflow('sgvServiceRequest', { roles: [...content, 'TEMPLE_ADMIN'] }),
  shopOrders: workflow('sgvShopOrder', { roles: ['SUPER_ADMIN', 'STORE_ADMIN'] }),
};
const userEdit = z
  .object({
    name: z.string().trim().min(2).max(120),
    email: z.string().trim().email().max(191).nullable(),
    place: z.string().trim().max(191).nullable(),
    age: z.number().int().min(1).max(120).nullable(),
    isActive: z.boolean(),
  })
  .partial()
  .strict();
const reviewEdit = z
  .object({
    approved: z.boolean(),
    active: z.boolean(),
    identityChecked: z.boolean().default(false),
    panditId: z.number().int().positive().max(2147483647).optional(),
    createPandit: z.boolean().optional(),
    panditChecked: z.boolean().optional(),
    revision: z.number().int().min(0),
    reviewNote: z.string().trim().max(500).nullish(),
  })
  .strict();
const statusEdit = z.object({ status: z.string().min(1).max(32) }).strict();
const visibility = z.object({ active: z.boolean() }).strict();
const open = { in: ['PENDING', 'CONFIRMED'] };
const orderSteps = {
  PENDING: ['PROCESSING', 'CANCELLED'],
  PAID: ['PROCESSING'],
  PROCESSING: ['SHIPPED', 'CANCELLED'],
  SHIPPED: ['DELIVERED'],
};
const consultationFields = {
  id: true,
  customerId: true,
  astrologerId: true,
  topic: true,
  status: true,
  scheduledAt: true,
  createdAt: true,
};
const fail = shop.fail;
function validId(value) {
  if (!/^[1-9]\d*$/.test(value) || Number(value) > 2147483647)
    throw fail(400, 'Use a valid positive record ID.');
  return Number(value);
}
async function checkAppointments(tx, where) {
  if (
    await tx.sgvConsultation.findFirst({ where: { ...where, status: open }, select: { id: true } })
  )
    throw fail(409, 'Complete or cancel the open consultations before deactivating this account.');
}
async function changeUser(tx, id, actor, data) {
  const target = await tx.user.findUnique({ where: { id }, select: { role: true } });
  if (!target) throw fail(404, 'Account not found.');
  if (id === actor.id || target.role === 'SUPER_ADMIN')
    throw fail(403, 'Your own account and other Super Admin accounts are protected.');
  if (data.isActive === false) {
    await checkAppointments(tx, { customerId: id });
    const provider = await tx.sgvAstrologer.findUnique({
      where: { userId: id },
      select: { id: true },
    });
    if (provider) {
      await checkAppointments(tx, { astrologerId: provider.id });
      await tx.sgvAstrologer.update({ where: { id: provider.id }, data: { available: false } });
    }
  }
  return publicUser(await tx.user.update({ where: { id }, data }));
}
async function changeAstrologer(tx, id, actor, input) {
  const a = await tx.sgvAstrologer.findUnique({ where: { id } });
  if (!a) throw fail(404, 'Profile not found.');
  const review = await tx.sgvPartnerReview.findUnique({ where: { astrologerId: id } });
  // DELETE disables the current application. PATCH/PUT must match the reviewed revision.
  if (input && (review?.revision ?? 0) !== input.revision)
    throw fail(409, 'The application changed. Refresh and review it again.');
  const active = input?.active ?? false;
  const approved = active && input?.approved === true;
  if (!approved) await checkAppointments(tx, { astrologerId: id });
  if (approved && !a.approved && (!review || !input.identityChecked))
    throw fail(400, 'Review the identity proof in person before approval.');
  if (review) {
    const change = await tx.sgvPartnerReview.updateMany({
      where: { astrologerId: id, revision: review.revision },
      data: {
        reviewedAt: new Date(),
        reviewedBy: actor.id,
        revision: { increment: 1 },
        ...(input ? { reviewNote: approved ? null : input.reviewNote || null } : {}),
      },
    });
    if (!change.count) throw fail(409, 'Application changed. Refresh and try again.');
  }
  if (
    input &&
    active &&
    !approved &&
    !input.reviewNote &&
    (await tx.sgvAstroEnrollment.findUnique({
      where: { astrologerId: id },
      select: { astroId: true },
    }))
  )
    throw fail(400, 'Provide a correction note for the applicant.');
  await enrollment.decision(tx, a, input, approved, enrollment.mapping);
  return tx.sgvAstrologer.update({
    where: { id },
    data: { approved, active, ...(!approved ? { available: false } : {}) },
  });
}
async function changeStatus(tx, key, id, status, canTransition) {
  const { model, payment } = resources[key];
  const select = key === 'consultations' ? consultationFields : { id: true, status: true };
  const current = await tx[model].findUnique({ where: { id }, select });
  if (!current) throw fail(404, 'Record not found.');
  const valid =
    key === 'orders'
      ? orderSteps[current.status]?.includes(status)
      : canTransition(current.status, status);
  if (!valid)
    throw fail(409, 'This status change is unavailable. Refresh and check the current status.');
  if (
    payment &&
    status === 'CANCELLED' &&
    (await tx.payment.findFirst({
      where: { [payment]: id, status: { in: ['CREATED', 'AUTHORIZED', 'CAPTURED'] } },
      select: { id: true },
    }))
  )
    throw fail(409, 'Review the payment and any refund before cancelling.');
  if (key === 'consultations' && current.scheduledAt) {
    if (status === 'CONFIRMED' && current.scheduledAt <= new Date())
      throw fail(409, 'The appointment has already passed.');
    if (status === 'COMPLETED' && current.scheduledAt > new Date())
      throw fail(409, 'The appointment has not started yet.');
  }
  const result = await tx[model].updateMany({
    where: { id, status: current.status },
    data: { status },
  });
  if (!result.count) throw fail(409, 'The record changed. Refresh and try again.');
  if (key === 'consultations' && status === 'CANCELLED') {
    await tx.sgvAppointmentSlot.updateMany({
      where: {
        astrologerId: current.astrologerId,
        consultationId: id,
        state: 'BOOKED',
        startsAt: { gt: new Date() },
      },
      data: { state: 'OPEN', consultationId: null },
    });
  }
  return tx[model].findUnique({ where: { id }, ...(key === 'consultations' ? { select } : {}) });
}

function register(r, db, { auth, wrap, linkSchema, canTransition }) {
  async function changeTrash(req, res) {
    const { resource: key } = req.params;
    if (!Object.hasOwn(resources, key)) throw fail(404, 'Unknown admin resource.');
    const config = resources[key];
    const id = validId(req.params.id);
    const removing = req.method === 'DELETE';
    if (
      Object.keys(req.query).some((name) => name !== 'confirmId') ||
      ((removing || req.query.confirmId !== undefined) && req.query.confirmId !== String(id))
    )
      throw fail(400, 'Confirm the selected record ID.');
    const result = await db.$transaction(async (tx) => {
      if (!removing) return trash.restore(tx, key, config, id, req.user);
      return trash.moveToTrash(tx, key, config, id, req.user, async () => {
        if (key === 'users') return changeUser(tx, id, req.user, { isActive: false });
        if (key === 'astrologers') return changeAstrologer(tx, id, req.user, null);
        return tx[config.model].update({
          where: { id },
          data: { [config.flag]: false },
        });
      });
    }, shop.serial);
    return res.json(result);
  }
  r.delete('/admin/:resource/:id/dashboard', auth, allow(...superOnly), wrap(changeTrash));
  r.post('/admin/:resource/:id/restore', auth, allow(...superOnly), wrap(changeTrash));

  async function write(req, res) {
    const { resource: key } = req.params;
    if (!Object.hasOwn(resources, key)) throw fail(404, 'Unknown admin resource.');
    const { model, roles, flag, permanent } = resources[key];
    const remove = req.method === 'DELETE';
    if (!(remove ? superOnly : roles).includes(req.user.role)) throw fail(403, 'Forbidden');
    const id = validId(req.params.id);
    const purge = req.query.permanent === 'true';
    if (
      Object.keys(req.query).some((k) => k !== 'permanent' && k !== 'confirmId') ||
      (req.query.confirmId !== undefined && (!purge || req.query.confirmId !== String(id))) ||
      (req.query.permanent !== undefined &&
        (!remove || !['true', 'false'].includes(req.query.permanent)))
    )
      throw fail(400, 'Invalid action parameter.');
    if (purge && req.query.confirmId !== String(id))
      throw fail(400, 'Confirm the selected record ID.');
    if (purge && !permanent) throw fail(409, 'This type of record must be retained.');
    const body = req.body;
    if (
      !remove &&
      (!body || typeof body !== 'object' || Array.isArray(body) || !Object.keys(body).length)
    )
      throw fail(400, 'Provide at least one field to update.');
    const status = !flag ? (remove ? 'CANCELLED' : statusEdit.parse(body).status) : null;
    if (key === 'shopOrders' && !db.sgvCommerce)
      throw fail(
        503,
        'Shop payment and shipping checks require the commerce database model. Update the Prisma client.',
      );
    const result =
      key === 'shopOrders'
        ? await shop.change(db, id, status)
        : await db.$transaction(async (tx) => {
            if (purge) {
              // A stale Trash tab must never delete a record that someone has restored.
              const marker = await tx.sgvAdminTrash.deleteMany({
                where: { resource: key, recordId: id },
              });
              if (!marker.count)
                throw fail(409, 'Move this record to Trash before permanent deletion.');
              // Any failed dependency check rolls the marker deletion back too.
              await checkPermanentDelete(tx, model, id, flag);
              await tx[model].delete({ where: { id } });
              return { id, action: 'deleted' };
            }
            await trash.assertVisible(tx, key, id);
            if (!flag) return changeStatus(tx, key, id, status, canTransition);
            if (key === 'users')
              return changeUser(
                tx,
                id,
                req.user,
                remove ? { isActive: false } : userEdit.parse(body),
              );
            if (key === 'astrologers')
              return changeAstrologer(tx, id, req.user, remove ? null : reviewEdit.parse(body));
            let data;
            if (remove) data = { [flag]: false };
            else if (key === 'directoryLinks') data = linkSchema.partial().strict().parse(body);
            else if (key === 'communities' || key === 'communityPosts')
              data = visibility.parse(body);
            else data = adminFields.normalize(key, body);
            if (key === 'events' && (data.startsAt || data.endsAt)) {
              const row = await tx.communityEvent.findUnique({ where: { id } });
              if (!row) throw fail(404, 'Event not found.');
              const next = { ...row, ...data };
              if (next.endsAt && next.endsAt <= next.startsAt)
                throw fail(400, 'End time must be later than the start time.');
            }
            return tx[model].update({ where: { id }, data });
          }, shop.serial);
    if (!remove) return res.json(result);
    const action = purge
      ? 'deleted'
      : !flag
        ? 'cancelled'
        : flag === 'published'
          ? 'unpublished'
          : ['users', 'astrologers'].includes(key)
            ? 'deactivated'
            : 'archived';
    return res.json({
      id,
      action,
      ...(purge ? {} : flag ? { [flag]: false } : { status: 'CANCELLED' }),
    });
  }
  r.route('/admin/:resource/:id')
    .patch(auth, allow(...all), wrap(write))
    .put(auth, allow(...all), wrap(write))
    .delete(auth, allow(...superOnly), wrap(write));
}
module.exports = { register, consultationFields };
''',
    'backend/src/routes/astroPartner.js': r'''// Scoped partner API. Do not mount the customer JWT or admin middleware here.
const express = require('express');
const jwt = require('jsonwebtoken');
const { z } = require('zod');
const { stay, overlap } = require('./reservations');

const issuer = 'astro-pandith-api';
const audience = 'sgv-astro-read';
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const PAGE = 20;
const fail = (httpStatus, message) => Object.assign(new Error(message), { httpStatus });
const dayIST = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
const field = (value, n = 180) => (value == null ? '' : String(value).trim().slice(0, n));
const pretty = (value) =>
  field(value)
    .toLowerCase()
    .replaceAll('_', ' ')
    .replace(/\b\w/g, (s) => s.toUpperCase());
const fact = (label, value, suffix = '') =>
  field(value) ? { label, value: field(value, 400) + suffix } : null;
const facts = (...items) => items.filter(Boolean);
function publicUrl(value, env) {
  if (!value || typeof value !== 'string' || value.length > 2048) return null;
  try {
    const url =
      value.startsWith('/') && !value.startsWith('//')
        ? new URL(value, env.SGV_PUBLIC_ORIGIN)
        : new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || !url.hostname) return null;
    if (value.startsWith('/') && url.origin !== new URL(env.SGV_PUBLIC_ORIGIN).origin) return null;
    return url.href;
  } catch {
    return null;
  }
}
const { mapping, linkedId } = require('../services/astroEnrollment');
function verify(req, env, required) {
  const key = env.SGV_BRIDGE_SECRET;
  if (!/^[0-9a-f]{64}$/i.test(key || '') || key === env.JWT_SECRET)
    throw fail(503, 'Partner integration is not configured.');
  const match = /^Bearer ([^\s]+)$/i.exec(req.get('authorization') || '');
  let claims;
  try {
    claims = jwt.verify(match?.[1], key, {
      algorithms: ['HS256'],
      issuer,
      audience,
      maxAge: '60s',
    });
  } catch {
    throw fail(401, 'Invalid partner token.');
  }
  if (
    !uuid.test(claims.sub) ||
    typeof claims.sub !== 'string' ||
    claims.aud !== audience ||
    claims.purpose !== 'sgv_partner' ||
    !Number.isInteger(claims.exp) ||
    !Number.isInteger(claims.iat) ||
    claims.iat > Date.now() / 1000 + 5 ||
    claims.exp <= claims.iat ||
    claims.exp - claims.iat > 60
  )
    throw fail(401, 'Invalid partner token.');
  if (claims.scope !== required) throw fail(403, 'Partner scope denied.');
  return required.startsWith('registration:') ? claims : claims.sub;
}
async function linkedPandit(db, env, subject) {
  const id = await linkedId(db, mapping(env.SGV_ASTRO_PANDIT_LINKS), subject, 'panditId');
  if (!id) return null;
  return db.pandit.findFirst({ where: { id, active: true }, select: { id: true, name: true } });
}
async function linkedAstrologer(db, env, subject) {
  const id = await linkedId(db, mapping(env.SGV_ASTRO_PROFILE_LINKS), subject, 'astrologerId');
  if (!id) return null;
  const profile = await db.sgvAstrologer.findFirst({
    where: { id, approved: true, active: true },
    select: { id: true, name: true, userId: true },
  });
  if (!profile) return null;
  const owner = await db.user.findFirst({
    where: { id: profile.userId, isActive: true, role: 'CUSTOMER' },
    select: { id: true },
  });
  return owner ? profile : null;
}
function daily(row, day) {
  return {
    id: row.id,
    title: field(row.title || row.tithi || 'Panchanga'),
    subtitle: day,
    facts: facts(
      fact('Tithi', row.tithi),
      fact('Nakshatra', row.nakshatra),
      fact('Paksha', row.paksha),
      fact('Yoga', row.yoga),
      fact('Karana', row.karana),
      fact('Sunrise', row.sunrise),
      fact('Sunset', row.sunset),
      fact('Rahu kala', row.rahukala || row.rahuKalam),
    ),
  };
}

// Only explicitly listed display fields leave this service, irrespective of Prisma schema extensions.
// Booking cards use the existing FastAPI Item + Fact contract. Only these fields
// leave Node. Customer contact, questions, devotee notes and payments stay here.
const bookingResource = {
  'my-poojas': 'poojaBookings',
  'my-requests': 'serviceRequests',
  'my-consultations': 'consultations',
};
function publicLabel(value, fallback) {
  const text = field(value, 150).replace(/\s+/gu, ' ').trim();
  if (!text || /@|https?:|www\.|(?:\d[\s()+.-]*){6}/iu.test(text)) return fallback;
  return text;
}
function firstName(name) {
  const first = field(name, 90).split(/\s+/u)[0];
  return /^[\p{L}\p{M}][\p{L}\p{M}'’.-]{0,38}$/u.test(first) ? first : '';
}
async function bookingCards(db, section, rows) {
  const ownerField = section === 'my-consultations' ? 'customerId' : 'userId';
  const ids = [...new Set(rows.map((row) => row[ownerField]))];
  const accounts = ids.length
    ? await db.user.findMany({
        where: { id: { in: ids }, role: 'CUSTOMER', isActive: true },
        select: { id: true, name: true },
      })
    : [];
  const names = new Map(accounts.map((a) => [a.id, firstName(a.name)]));
  return rows.map((row) => {
    const person = names.get(row[ownerField]);
    const when = row.scheduledAt;
    const record = {
      id: row.id,
      status: field(row.status),
      when,
      facts: facts(
        fact('Booking ID', '#' + row.id),
        fact('Booked by', person),
        fact('Received', row.createdAt.toISOString()),
        !when && fact('Schedule', 'Time not set'),
      ),
    };
    if (section === 'my-poojas') {
      return {
        ...record,
        title: field(row.pooja?.name) || 'Pooja',
        subtitle: field(row.temple?.name),
        facts: [...record.facts, ...facts(fact('Duration', row.pooja?.durationMinutes, ' min'))],
      };
    }
    if (section === 'my-requests') {
      const kind = pretty(row.kind) || 'Service request';
      return { ...record, title: publicLabel(row.title, kind), subtitle: kind };
    }
    return {
      ...record,
      title: publicLabel(row.topic, 'Astrology consultation'),
      subtitle: when ? 'Scheduled consultation' : 'Chat request',
    };
  });
}

function card(section, r, env) {
  const item = {
    id: r.id,
    title: field(r.title || r.name || r.titleKn || r.nameKn || 'Details'),
    subtitle: field(r.category),
    description: field(r.description, 3500),
    image: publicUrl(r.coverImageUrl || r.imageUrl, env),
    facts: facts(fact('ಕನ್ನಡ', r.nameKn || r.titleKn)),
  };
  const add = (...entries) => item.facts.push(...facts(...entries));
  const price = r.price ?? r.fee ?? r.pricePerNight;
  if (price != null && Number.isFinite(Number(price))) item.price = String(price);
  if (section === 'temples' || section === 'services') {
    const tel = field(r.contactPhone, 40).replace(/[\s()-]/g, '');
    if (/^\+?\d{6,15}$/.test(tel)) item.phone = tel;
  }
  switch (section) {
    case 'temples':
      item.subtitle = [r.place, r.city, r.district].filter(Boolean).join(' · ').slice(0, 300);
      add(fact('Address', r.address));
      break;
    case 'poojas':
      add(fact('Duration', r.durationMinutes, ' min'));
      break;
    case 'rooms':
      item.subtitle = field(r.type || 'Temple room');
      add(fact('Capacity', r.capacity, ' guests'));
      break;
    case 'pandits':
      item.subtitle = field(r.specialization);
      item.description = field(r.bio, 3500);
      add(fact('Languages', r.languages), fact('Experience', r.experience, ' years'));
      break;
    case 'events':
      item.subtitle = field(r.venue || r.place);
      item.when = r.startsAt;
      add(fact('Address', r.address));
      break;
    case 'courses':
      add(fact('Duration', r.duration));
      break;
    case 'publications':
      add(fact('Author', r.author));
      if (r.price != null && Number(r.price) === 0) item.url = publicUrl(r.fileUrl, env);
      break;
    case 'products':
      add(fact('Availability', r.stock > 0 ? 'In stock' : 'Out of stock'));
      break;
    case 'temple-services':
    case 'training':
    case 'campaigns':
      item.subtitle = pretty(r.kind);
      item.url = publicUrl(r.url, env);
      break;
    case 'posts':
      return {
        id: r.id,
        title: field(r.authorName || 'Member'),
        description: field(r.body, 1800),
        when: r.createdAt,
        facts: [],
      };
    case 'my-slots':
      return {
        id: r.id,
        title: 'Appointment slot',
        status: field(r.state),
        when: r.startsAt,
        facts: [],
      };
  }
  return item;
}
const catalog = {
  temples: 'temple',
  poojas: 'pooja',
  services: 'service',
  pandits: 'pandit',
  courses: 'course',
  publications: 'publication',
  products: 'product',
  events: 'communityEvent',
  'temple-services': 'sgvDirectoryLink',
  training: 'sgvDirectoryLink',
  campaigns: 'sgvDirectoryLink',
  communities: 'sgvCommunity',
  posts: 'sgvCommunityPost',
  rooms: 'templeRoom',
  'my-consultations': 'sgvConsultation',
  'my-slots': 'sgvAppointmentSlot',
  'my-poojas': 'poojaBooking',
  'my-requests': 'sgvServiceRequest',
};
const id = z
  .string()
  .regex(/^[1-9]\d*$/)
  .transform(Number)
  .pipe(z.number().int().max(2147483647));
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
function parameters(section, input) {
  const extra =
    section === 'rooms'
      ? { templeId: id, checkIn: date, checkOut: date }
      : section === 'pandits'
        ? { templeId: id.optional() }
        : section === 'posts'
          ? { communityId: id }
          : {};
  return z
    .object({
      page: z
        .string()
        .regex(/^[1-9]\d{0,4}$/)
        .default('1')
        .transform(Number),
      ...extra,
    })
    .strict()
    .parse(input);
}
async function query(db, section, args, env, subject) {
  const spec = {
    where: { active: true },
    orderBy: { id: 'desc' },
    skip: (args.page - 1) * PAGE,
    take: PAGE + 1,
  };
  if (section === 'my-consultations' || section === 'my-slots') {
    const profile = await linkedAstrologer(db, env, subject);
    if (!profile) throw fail(403, 'No approved astrologer link.');
    spec.where = { astrologerId: profile.id };
    if (section === 'my-slots') {
      spec.where.startsAt = { gt: new Date() };
      spec.orderBy = [{ startsAt: 'asc' }, { id: 'asc' }];
      spec.select = { id: true, state: true, startsAt: true };
    } else {
      spec.select = {
        id: true,
        customerId: true,
        topic: true,
        createdAt: true,
        status: true,
        scheduledAt: true,
      };
    }
  } else if (section.startsWith('my-')) {
    const person = await linkedPandit(db, env, subject);
    if (!person) throw fail(403, 'No active pandit link.');
    spec.where = { panditId: person.id };
    spec.select =
      section === 'my-poojas'
        ? {
            id: true,
            status: true,
            scheduledAt: true,
            userId: true,
            createdAt: true,
            temple: { select: { name: true } },
            pooja: { select: { name: true, durationMinutes: true } },
          }
        : {
            id: true,
            userId: true,
            title: true,
            status: true,
            scheduledAt: true,
            kind: true,
            createdAt: true,
          };
  } else if (section === 'posts') {
    const parent = await db.sgvCommunity.findFirst({
      where: { id: args.communityId, active: true },
      select: { id: true },
    });
    if (!parent) throw fail(404, 'Community unavailable.');
    spec.where.communityId = args.communityId;
    spec.select = { id: true, authorName: true, body: true, createdAt: true };
  } else if (catalog[section] === 'sgvDirectoryLink') {
    spec.where.kind = {
      'temple-services': 'TEMPLE_SERVICE',
      campaigns: 'CAMPAIGN',
      training: { in: ['VEDA_TRAINING', 'ASTROLOGY_TRAINING', 'MANTRA_TRAINING'] },
    }[section];
    spec.orderBy = [{ sortOrder: 'asc' }, { id: 'desc' }];
  } else if (section === 'events') {
    spec.where.OR = [{ startsAt: { gte: new Date() } }, { endsAt: { gte: new Date() } }];
    spec.orderBy = [{ startsAt: 'asc' }, { id: 'asc' }];
  } else if (args.templeId) {
    const parent = await db.temple.findFirst({
      where: { id: args.templeId, active: true },
      select: { id: true },
    });
    if (!parent) throw fail(404, 'Temple unavailable.');
    if (section === 'rooms') {
      const dates = stay(args);
      spec.where.templeId = args.templeId;
      spec.where.bookings = { none: overlap(dates) };
    } else {
      const links = await db.templePandit.findMany({
        where: { templeId: args.templeId },
        select: { panditId: true },
      });
      spec.where.id = { in: links.map((x) => x.panditId) };
    }
  }
  if (section === 'pandits')
    spec.select = {
      id: true,
      name: true,
      specialization: true,
      experience: true,
      languages: true,
      bio: true,
    };
  if (Object.hasOwn(bookingResource, section)) {
    // Use the verified provider filter from above for every page. Unassigned records
    // never match. Hide trashed records before pagination in installations with Trash.
    if (db.sgvAdminTrash) {
      const hidden = await db.sgvAdminTrash.findMany({
        where: { resource: bookingResource[section] },
        select: { recordId: true },
      });
      if (hidden.length) spec.where.id = { notIn: hidden.map((h) => h.recordId) };
    }
    spec.orderBy = [{ createdAt: 'desc' }, { id: 'desc' }];
    const rows = await db[catalog[section]].findMany(spec);
    return {
      items: await bookingCards(db, section, rows.slice(0, PAGE)),
      hasMore: rows.length > PAGE,
    };
  }
  const rows = await db[catalog[section]].findMany(spec);
  return {
    items: rows.slice(0, PAGE).map((r) => card(section, r, env)),
    hasMore: rows.length > PAGE,
  };
}
module.exports = function astroPartner(db, env = process.env) {
  const router = express.Router();
  require('./astroRegistration')(router, db, env, verify);
  const serve = (fn) => async (req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    try {
      const scope = req.params.section?.startsWith('my-') ? 'assignments:read' : 'catalog:read';
      const subject = verify(req, env, scope);
      const result = await fn(req, subject);
      return res.json(result);
    } catch (err) {
      if (err instanceof z.ZodError) return res.status(400).json({ message: 'Invalid filters.' });
      if (err.httpStatus) return res.status(err.httpStatus).json({ message: err.message });
      return next(err);
    }
  };
  router.get(
    '/overview',
    serve(async (req, subject) => {
      z.object({}).strict().parse(req.query);
      const today = dayIST();
      const [entry, person, profile] = await Promise.all([
        db.panchangaDaily.findFirst({
          where: { published: true, date: new Date(today + 'T00:00:00.000Z') },
        }),
        linkedPandit(db, env, subject),
        linkedAstrologer(db, env, subject),
      ]);
      return {
        today,
        panchanga: entry ? daily(entry, today) : null,
        profile: profile ? field(profile.name) : null,
        linked: !!person,
        provider: person ? field(person.name) : null,
      };
    }),
  );
  router.get(
    '/catalog/:section',
    serve(async (req, subject) => {
      const section = req.params.section;
      if (!Object.hasOwn(catalog, section)) throw fail(404, 'Unknown section.');
      return query(db, section, parameters(section, req.query), env, subject);
    }),
  );
  return router;
};
''',
    'backend/src/routes/astroRegistration.js': r''''use strict';
const { z } = require('zod');
const jwt = require('jsonwebtoken');
const { normalizePhone } = require('../lib/phone');
const otp = require('../services/otp');
const storage = require('../services/astroEnrollment');
const { select, fail, mapping } = storage;
const publicFields = z.string().trim().min(2).max(120);
const photo = z.string().min(1).max(436908).optional();
const form = z
  .object({
    ticket: z.string().min(1).max(1200),
    name: publicFields,
    legalName: publicFields.regex(/^[\p{L}\p{M} .’'-]+$/u),
    city: publicFields,
    specialization: z.string().trim().min(2).max(180),
    languages: z.string().trim().min(2).max(180),
    experience: z.number().int().min(0).max(80),
    bio: z.string().trim().max(1500).default(''),
    proofType: z.enum(['AADHAAR', 'PASSPORT', 'DRIVING_LICENCE', 'VOTER_ID']),
    consent: z.literal(true),
    wantsPandit: z.boolean(),
    qualification: photo,
    experienceDoc: photo,
  })
  .strict();
const options = { isolationLevel: 'Serializable' };
const unavailable = () =>
  fail(403, 'Please contact the Sri G Vedic administrator about this account.');
const checkAccount = (u) => {
  if (u && (!u.isActive || u.role !== 'CUSTOMER')) throw unavailable();
};
const basic = {
  id: true,
  name: true,
  userId: true,
  specialization: true,
  languages: true,
  bio: true,
  experience: true,
  active: true,
  approved: true,
};
const expired = () =>
  fail(409, 'Verification expired or the application changed. Open registration again.');
const statusOf = (a, r) =>
  !a?.active
    ? 'DISABLED'
    : a.approved
      ? 'APPROVED'
      : !r
        ? 'INCOMPLETE'
        : r.reviewNote
          ? 'CHANGES'
          : 'PENDING';
async function state(db, sub, legacy) {
  const entry = await db.sgvAstroEnrollment.findUnique({ where: { astroId: sub }, select });
  if (!entry) return { status: legacy ? 'LINKED' : 'NEW' };
  const profile = await db.sgvAstrologer.findUnique({
    where: { id: entry.astrologerId },
    select: basic,
  });
  if (!profile?.active) return { status: 'DISABLED' };
  const owner = await db.user.findUnique({
    where: { id: profile.userId },
    select: { isActive: true, role: true },
  });
  if (!owner?.isActive || owner.role !== 'CUSTOMER') return { status: 'DISABLED' };
  const review = await db.sgvPartnerReview.findUnique({ where: { astrologerId: profile.id } });
  return { status: statusOf(profile, review), note: review?.reviewNote || undefined };
}
async function lookup(tx, phone, sub, links) {
  const owner = await tx.user.findUnique({
    where: { phone },
    select: { id: true, isActive: true, role: true },
  });
  checkAccount(owner);
  const profile =
    owner && (await tx.sgvAstrologer.findUnique({ where: { userId: owner.id }, select: basic }));
  const owned = await tx.sgvAstroEnrollment.findUnique({ where: { astroId: sub }, select });
  if (owned && owned.astrologerId !== profile?.id) throw unavailable();
  if (!profile) return { owner };
  storage.ensureFree(links, sub, profile.id);
  const other = await tx.sgvAstroEnrollment.findUnique({
    where: { astrologerId: profile.id },
    select,
  });
  if (!profile.active || (other && other.astroId !== sub)) throw unavailable();
  const review = await tx.sgvPartnerReview.findUnique({ where: { astrologerId: profile.id } });
  return { owner, profile, review, owned };
}
function version({ owner, profile, review }) {
  return [owner?.id || 0, profile?.id || 0, review?.revision || 0].join('/');
}
module.exports = function register(router, db, env, verify) {
  const actions = {
    status: z.object({}).strict(),
    send: z.object({ consent: z.literal(true) }).strict(),
    verify: z.object({ otp: z.string().regex(/^[0-9]{6}$/), consent: z.literal(true) }).strict(),
    apply: form,
  };
  for (const [action, schema] of Object.entries(actions)) {
    const read = action === 'status';
    router[read ? 'get' : 'post'](
      '/registration' + (read ? '' : '/' + action),
      async (req, res, next) => {
        res.set('Cache-Control', 'private, no-store');
        try {
          const { sub, phone: raw } = verify(req, env, 'registration:' + action);
          const phone = read && /^[0-9]{4}$/.test(raw) ? raw : normalizePhone(raw);
          if (Object.keys(req.query).length) throw fail(400, 'Unexpected parameters.');
          const data = schema.parse(read ? {} : req.body);
          const links = mapping(env.SGV_ASTRO_PROFILE_LINKS);
          const pandits = mapping(env.SGV_ASTRO_PANDIT_LINKS);
          const current = await state(db, sub, links[sub]);
          const respond = (x) =>
            res.json({
              ...x,
              phoneEnd: phone.slice(-4),
              certificateRequired: storage.required(),
              hasPandit: !!pandits[sub],
            });
          if (read)
            return respond(!phone && current.status === 'NEW' ? { status: 'NO_PHONE' } : current);
          if (!phone) throw fail(400, 'Update your Astro Pandit mobile number first.');
          if (links[sub] || !['NEW', 'INCOMPLETE', 'CHANGES'].includes(current.status))
            throw fail(409, 'Refresh your application status.');
          if (action === 'send') {
            await otp.sendOtp(phone);
            return respond({ status: 'OTP_SENT' });
          }
          if (action === 'verify') {
            if (!(await otp.verifyOtp(phone, data.otp)))
              throw fail(400, 'Invalid or expired code. Try again.');
            const result = await db.$transaction(async (tx) => {
              const info = await lookup(tx, phone, sub, links);
              const { profile: a, review: r, owned } = info;
              if (a && !owned)
                await tx.sgvAstroEnrollment.create({
                  data: { astroId: sub, astrologerId: a.id },
                  select,
                });
              if (a && ['APPROVED', 'PENDING'].includes(statusOf(a, r)))
                return { status: statusOf(a, r) };
              const fields = a
                ? {
                    name: a.name,
                    legalName: r?.legalName || a.name,
                    city: r?.city || '',
                    proofType: r?.proofType || '',
                    specialization: a.specialization,
                    languages: a.languages,
                    experience: a.experience,
                    bio: a.bio || '',
                    wantsPandit: !!owned?.wantsPandit,
                    hasQualification: !!owned?.hasQualification,
                    hasExperience: !!owned?.hasExperience,
                  }
                : undefined;
              const ticket = jwt.sign(
                { sub, phone, purpose: 'sgv_apply', v: version(info) },
                env.SGV_BRIDGE_SECRET,
                {
                  algorithm: 'HS256',
                  expiresIn: '15m',
                  audience: 'sgv-registration',
                  issuer: 'sgv-api',
                },
              );
              return { status: 'FORM', ticket, fields, note: r?.reviewNote || undefined };
            }, options);
            return respond(result);
          }
          let claim;
          try {
            claim = jwt.verify(data.ticket, env.SGV_BRIDGE_SECRET, {
              algorithms: ['HS256'],
              issuer: 'sgv-api',
              audience: 'sgv-registration',
              maxAge: '15m',
            });
          } catch {
            throw expired();
          }
          if (claim.sub !== sub || claim.phone !== phone || claim.purpose !== 'sgv_apply')
            throw expired();
          const qualification = await storage.prepare(data.qualification);
          const experienceDoc = await storage.prepare(data.experienceDoc);
          await db.$transaction(async (tx) => {
            const info = await lookup(tx, phone, sub, links);
            const { profile, review, owned } = info;
            if (
              claim.v !== version(info) ||
              (profile && !['CHANGES', 'INCOMPLETE'].includes(statusOf(profile, review)))
            )
              throw expired();
            if (storage.required() && !qualification && !owned?.hasQualification)
              throw fail(400, 'Attach your qualification certificate.');
            const user =
              info.owner ||
              (await tx.user.create({
                data: { phone, name: data.legalName, role: 'CUSTOMER', place: data.city },
              }));
            const { name, specialization, languages, experience, bio, legalName, city, proofType } =
              data;
            const details = {
              name,
              specialization,
              languages,
              experience,
              bio: bio || null,
              approved: false,
              available: false,
            };
            const a = profile
              ? await tx.sgvAstrologer.update({ where: { id: profile.id }, data: details })
              : await tx.sgvAstrologer.create({ data: { ...details, userId: user.id } });
            storage.ensureFree(links, sub, a.id);
            const identity = {
              legalName,
              city,
              proofType,
              consentAt: new Date(),
              reviewNote: null,
              reviewedAt: null,
              reviewedBy: null,
            };
            if (review) {
              const updated = await tx.sgvPartnerReview.updateMany({
                where: { astrologerId: a.id, revision: review.revision },
                data: { ...identity, revision: { increment: 1 } },
              });
              if (!updated.count) throw expired();
            } else await tx.sgvPartnerReview.create({ data: { ...identity, astrologerId: a.id } });
            const updated = {
              wantsPandit: !!owned?.panditId || (!pandits[sub] && data.wantsPandit),
            };
            if (qualification)
              Object.assign(updated, {
                qualification: storage.seal(qualification, a.id, 'qualification'),
                hasQualification: true,
              });
            if (experienceDoc)
              Object.assign(updated, {
                experienceDoc: storage.seal(experienceDoc, a.id, 'experienceDoc'),
                hasExperience: true,
              });
            if (owned)
              await tx.sgvAstroEnrollment.update({
                where: { astroId: sub },
                data: updated,
                select,
              });
            else
              await tx.sgvAstroEnrollment.create({
                data: { ...updated, astroId: sub, astrologerId: a.id },
                select,
              });
          }, options);
          return respond({ status: 'PENDING' });
        } catch (e) {
          if (e instanceof z.ZodError)
            return res
              .status(400)
              .json({ message: 'Check ' + e.issues[0].path.join('.') + ' and try again.' });
          if (e instanceof otp.OtpError) return res.status(e.status).json({ message: e.message });
          if (e.httpStatus) return res.status(e.httpStatus).json({ message: e.message });
          if (['P2002', 'P2034'].includes(e.code))
            return res
              .status(409)
              .json({ message: 'This registration changed. Refresh and try again.' });
          next(e);
        }
      },
    );
  }
};
''',
    'backend/src/routes/partners.js': r'''const storage = require('../services/astroEnrollment');
const { adminList } = require('../services/adminTrash');
const { z } = require('zod');

module.exports = function partners(
  r,
  db,
  { auth, customer, contentAdmin, wrap, fail, id, profileSchema, str, meProfile, requireProvider },
) {
  r.get(
    '/admin/astrologers/:id/documents/:kind',
    auth,
    contentAdmin,
    wrap(async (req, res) => {
      const kind = z.enum(['qualification', 'experienceDoc']).parse(req.params.kind);
      const astrologerId = id.parse(req.params.id);
      const record = await db.sgvAstroEnrollment.findUnique({
        where: { astrologerId },
        select: { [kind]: true },
      });
      if (!record?.[kind]) throw fail(404, 'This document is unavailable.');
      const photo = storage.open(record[kind], astrologerId, kind);
      res
        .set({
          'Cache-Control': 'private, no-store',
          'Content-Type': 'image/jpeg',
          'X-Content-Type-Options': 'nosniff',
          'Content-Security-Policy': "default-src 'none'; sandbox",
        })
        .send(photo);
    }),
  );
  const privateData = z
    .object({
      legalName: z
        .string()
        .trim()
        .min(2)
        .max(120)
        .refine((v) => !/[0-9]/.test(v), 'Enter your name only'),
      city: str(120),
      proofType: z.enum(['AADHAAR', 'PASSPORT', 'DRIVING_LICENCE', 'VOTER_ID']),
      consent: z.literal(true),
    })
    .strict();
  const application = profileSchema.extend({ identity: privateData });
  const owned = async (req) => {
    const a = await meProfile(req);
    if (!a) return null;
    const review = await db.sgvPartnerReview.findUnique({ where: { astrologerId: a.id } });
    if (!review) return a;
    const { legalName, city, proofType, reviewNote } = review;
    return { ...a, identity: { legalName, city, proofType, reviewNote } };
  };
  r.get(
    '/astrologer/profile',
    auth,
    customer,
    wrap(async (req, res) => res.set('Cache-Control', 'no-store').json(await owned(req))),
  );
  for (const method of ['post', 'patch']) {
    r[method](
      '/astrologer/profile',
      auth,
      customer,
      wrap(async (req, res) => {
        const { identity, ...data } = application.parse(req.body);
        const { consent, ...meta } = identity;
        await db.$transaction(
          async (tx) => {
            const userId = req.user.id;
            const old = await tx.sgvAstrologer.findUnique({ where: { userId } });
            if (
              old &&
              !old.approved &&
              (await tx.sgvAstroEnrollment.findUnique({
                where: { astrologerId: old.id },
                select: { astroId: true },
              }))
            )
              throw fail(409, 'Continue your pending application in Astro Pandit.');
            if (method === 'post' && old) throw fail(409, 'You already have an application.');
            if (method === 'patch' && !old?.active) throw fail(404, 'Active profile not found');
            if (
              old?.approved &&
              (await tx.sgvConsultation.findFirst({
                where: { astrologerId: old.id, status: { in: ['PENDING', 'CONFIRMED'] } },
              }))
            )
              throw fail(
                409,
                'Finish or decline open requests before editing a published profile.',
              );
            const fields = { ...data, approved: false, available: false };
            const a = old
              ? await tx.sgvAstrologer.update({ where: { id: old.id }, data: fields })
              : await tx.sgvAstrologer.create({ data: { ...fields, userId } });
            const info = {
              ...meta,
              consentAt: new Date(),
              reviewedAt: null,
              reviewedBy: null,
              reviewNote: null,
            };
            await tx.sgvPartnerReview.upsert({
              where: { astrologerId: a.id },
              create: { astrologerId: a.id, ...info },
              update: { ...info, revision: { increment: 1 } },
            });
          },
          { isolationLevel: 'Serializable' },
        );
        res.status(method === 'post' ? 201 : 200).json(await owned(req));
      }),
    );
  }
  r.get(
    '/admin/astrologers',
    auth,
    contentAdmin,
    wrap(async (req, res) =>
      adminList(db, req, res, 'astrologers', async (query) => {
        const rows = await db.sgvAstrologer.findMany(query);
        const reviews = await db.sgvPartnerReview.findMany({
          where: { astrologerId: { in: rows.map((x) => x.id) } },
        });
        const users = await db.user.findMany({
          where: { id: { in: rows.map((x) => x.userId) } },
          select: { id: true, phone: true },
        });
        const entries = await db.sgvAstroEnrollment.findMany({
          where: { astrologerId: { in: rows.map((x) => x.id) } },
          select: storage.select,
        });
        const index = new Map(entries.map((x) => [x.astrologerId, x]));
        return rows.map((x) => {
          const entry = index.get(x.id);
          const review = reviews.find((a) => a.astrologerId === x.id);
          return {
            ...x,
            ...review,
            applicationSource: entry ? 'Astro Pandit' : 'Sri G Vedic',
            ...(entry
              ? {
                  astroId: entry.astroId,
                  wantsPandit: entry.wantsPandit,
                  panditId: entry.panditId,
                  hasQualification: entry.hasQualification,
                  hasExperience: entry.hasExperience,
                }
              : {}),
            id: x.id,
            revision: review?.revision ?? 0,
            phone: users.find((u) => u.id === x.userId)?.phone,
            reviewStatus: !x.active
              ? 'DISABLED'
              : x.approved
                ? 'APPROVED'
                : review?.reviewNote
                  ? 'CHANGES REQUESTED'
                  : review
                    ? 'PENDING'
                    : 'NEEDS APPLICATION',
          };
        });
      }),
    ),
  );
  r.get(
    '/astrologer/slots',
    auth,
    customer,
    wrap(async (req, res) => {
      const a = await requireProvider(req);
      res.json(
        await db.sgvAppointmentSlot.findMany({
          where: { astrologerId: a.id, startsAt: { gt: new Date() } },
          orderBy: { startsAt: 'asc' },
          take: 500,
        }),
      );
    }),
  );
  r.post(
    '/astrologer/slots',
    auth,
    customer,
    wrap(async (req, res) => {
      const a = await requireProvider(req);
      const { startsAt, count } = z
        .object({
          startsAt: z.string().datetime({ offset: true }),
          count: z.number().int().min(1).max(8).default(1),
        })
        .parse(req.body);
      const start = Date.parse(startsAt);
      if (
        !Number.isFinite(start) ||
        start <= Date.now() ||
        start % 1800000 !== 0 ||
        start + count * 1800000 > Date.now() + 90 * 86400000
      )
        throw fail(400, 'Use a future half-hour in the next 90 days.');
      const slots = await db.$transaction(
        async (tx) => {
          const rows = [];
          for (let n = 0; n < count; n++) {
            const when = new Date(start + n * 1800000);
            if (
              await tx.sgvConsultation.findFirst({
                where: {
                  astrologerId: a.id,
                  scheduledAt: when,
                  status: { in: ['PENDING', 'CONFIRMED'] },
                },
              })
            )
              throw fail(409, 'A consultation already uses this time.');
            rows.push(
              await tx.sgvAppointmentSlot.create({ data: { astrologerId: a.id, startsAt: when } }),
            );
          }
          return rows;
        },
        { isolationLevel: 'Serializable' },
      );
      res.status(201).json(slots);
    }),
  );
  r.patch(
    '/astrologer/slots/:id',
    auth,
    customer,
    wrap(async (req, res) => {
      const a = await requireProvider(req);
      const { state } = z.object({ state: z.enum(['OPEN', 'CLOSED']) }).parse(req.body);
      const result = await db.sgvAppointmentSlot.updateMany({
        where: {
          id: id.parse(req.params.id),
          astrologerId: a.id,
          state: state === 'OPEN' ? 'CLOSED' : 'OPEN',
          startsAt: { gt: new Date() },
          consultationId: null,
        },
        data: { state },
      });
      if (!result.count) throw fail(409, 'Slot is booked, expired or unavailable.');
      res.json({ state });
    }),
  );
  r.get(
    '/astrologers/:id/slots',
    wrap(async (req, res) => {
      const a = await db.sgvAstrologer.findFirst({
        where: { id: id.parse(req.params.id), approved: true, active: true, available: true },
      });
      if (
        !a ||
        !(await db.user.findFirst({ where: { id: a.userId, isActive: true, role: 'CUSTOMER' } }))
      )
        return res.json([]);
      res.json(
        await db.sgvAppointmentSlot.findMany({
          where: { astrologerId: a.id, state: 'OPEN', startsAt: { gt: new Date() } },
          select: { id: true, startsAt: true },
          orderBy: { startsAt: 'asc' },
          take: 500,
        }),
      );
    }),
  );
};
''',
    'backend/src/services/adminDeletion.js': r'''const { fail } = require('./shop');
const linked = () =>
  fail(409, 'This record is linked to other data and cannot be deleted. No changes were made.');

// Prisma relations may be nullable or configured to cascade. Refuse either kind of
// linked delete, and also check references stored outside database foreign keys.
async function checkPermanentDelete(tx, model, id, flag) {
  const item = await tx[model].findUnique({ where: { id }, select: { [flag]: true } });
  if (!item) throw fail(404, 'Record not found.');
  if (item[flag] !== false)
    throw fail(409, 'Archive or unpublish this record before permanent deletion.');
  const models = require('../lib/client').get().Prisma.dmmf?.datamodel?.models;
  const delegate = (name) => name[0].toLowerCase() + name.slice(1);
  const target = models?.find((m) => delegate(m.name) === model);
  if (!target) throw fail(409, 'Could not verify linked records. No changes were made.');
  for (const source of models) {
    for (const relation of source.fields.filter((f) => f.kind === 'object' && f.type === target.name)) {
      const keys = relation.relationFromFields;
      if (!keys?.length) {
        // Implicit many-to-many relations have no foreign-key scalar in either model.
        if (
          relation.isList &&
          target.fields.some((f) => f.isList && f.relationName === relation.relationName)
        )
          throw linked();
        continue;
      }
      if (keys.length !== 1 || relation.relationToFields?.[0] !== 'id') throw linked();
      if (
        await tx[delegate(source.name)].findFirst({
          where: { [keys[0]]: id },
          select: { [keys[0]]: true },
        })
      )
        throw linked();
    }
  }
  if (
    model === 'pandit' &&
    (await tx.sgvServiceRequest.findFirst({ where: { panditId: id }, select: { id: true } }))
  )
    throw linked();
  if (model === 'pandit' && tx.sgvAstroEnrollment &&
    await tx.sgvAstroEnrollment.findUnique({where:{panditId:id},select:{astroId:true}})) throw linked();
  if (model === 'product') {
    // Shop line items are JSON snapshots. A later cancellation still needs the product for restocking.
    let after = 0;
    while (true) {
      const rows = await tx.sgvShopOrder.findMany({
        where: { id: { gt: after } },
        select: { id: true, items: true },
        orderBy: { id: 'asc' },
        take: 200,
      });
      if (
        rows.some(
          (row) =>
            !Array.isArray(row.items) ||
            row.items.some(
              (line) => !Number.isSafeInteger(Number(line?.productId)) || Number(line.productId) === id,
            ),
        )
      )
        throw linked();
      if (rows.length < 200) break;
      after = rows[rows.length - 1].id;
    }
  }
}
module.exports = { checkPermanentDelete };
''',
    'backend/src/services/astroEnrollment.js': r''''use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { normalizePhone } = require('../lib/phone');
const fail = (httpStatus, message) => Object.assign(new Error(message), { httpStatus });
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
function mapping(raw) {
  let links;
  try {
    links = JSON.parse(raw || '{}');
  } catch {
    links = null;
  }
  if (
    !links ||
    typeof links !== 'object' ||
    Array.isArray(links) ||
    Object.entries(links).some(
      ([k, v]) => !uuid.test(k) || !Number.isSafeInteger(v) || v < 1 || v > 2147483647,
    ) ||
    new Set(Object.values(links)).size !== Object.keys(links).length
  )
    throw fail(503, 'Invalid provider mapping.');
  return links;
}
const keyFile = () => path.join(os.homedir(), '.srigvedic', 'astro-documents.key');
function key() {
  let k;
  try {
    k = fs.readFileSync(keyFile());
  } catch {}
  if (k?.length !== 32) throw fail(503, 'Private document storage is not configured.');
  return k;
}
async function prepare(value) {
  if (!value) return null;
  const b = Buffer.from(value, 'base64');
  if (b.length > 320 * 1024 || !b.length || b.toString('base64') !== value)
    throw fail(400, 'Choose a JPG or PNG up to 320 KB.');
  if (
    !(b[0] === 255 && b[1] === 216 && b[2] === 255) &&
    !b.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))
  )
    throw fail(400, 'Only JPG and PNG photos are supported.');
  const sharp = require('sharp');
  try {
    const image = sharp(b, { failOn: 'error', limitInputPixels: 12000000 });
    const meta = await image.metadata();
    if (
      !['jpeg', 'png'].includes(meta.format) ||
      (meta.pages || 1) > 1 ||
      meta.width < 64 ||
      meta.height < 64
    )
      throw Error();
    return await image
      .rotate()
      .resize(1600, 1600, { fit: 'inside', withoutEnlargement: true })
      .flatten({ background: 'white' })
      .jpeg({ quality: 85 })
      .toBuffer();
  } catch {
    throw fail(400, 'Choose a readable JPG or PNG photo up to 12 megapixels.');
  }
}
// Only an authenticated admin can request an image. Originals and EXIF are not persisted.
function seal(data, id, kind) {
  const iv = crypto.randomBytes(12),
    c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  c.setAAD(Buffer.from('sgv-document-v1/' + id + '/' + kind));
  const body = Buffer.concat([c.update(data), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]);
}
function open(data, id, kind) {
  const bytes = Buffer.from(data);
  const c = crypto.createDecipheriv('aes-256-gcm', key(), bytes.subarray(0, 12));
  c.setAAD(Buffer.from('sgv-document-v1/' + id + '/' + kind));
  c.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([c.update(bytes.subarray(28)), c.final()]);
}
const select = {
  astroId: true,
  astrologerId: true,
  panditId: true,
  wantsPandit: true,
  hasQualification: true,
  hasExperience: true,
};
const required = () => process.env.SGV_REQUIRE_CERTIFICATE === 'true';
const cleared = {
  qualification: null,
  experienceDoc: null,
  hasQualification: false,
  hasExperience: false,
};
function ensureFree(links, subject, id) {
  if (
    Object.entries(links).some(([who, n]) =>
      who.toLowerCase() === subject.toLowerCase() ? n !== id : n === id,
    )
  )
    throw fail(409, 'Conflicting account link. Contact the Sri G Vedic administrator.');
}
async function linkedId(db, map, subject, field) {
  const legacy = map[subject];
  if (!db.sgvAstroEnrollment) return legacy;
  const found = await db.sgvAstroEnrollment.findUnique({ where: { astroId: subject }, select });
  const id = found?.[field] || legacy;
  if (!id) return null;
  if (field === 'panditId' && found?.panditId) {
    const profile = await db.sgvAstrologer.findFirst({
      where: { id: found.astrologerId, active: true, approved: true },
      select: { userId: true },
    });
    if (
      !profile ||
      !(await db.user.findFirst({
        where: { id: profile.userId, isActive: true, role: 'CUSTOMER' },
        select: { id: true },
      }))
    )
      return null;
  }
  ensureFree(map, subject, id);
  if (legacy && !found?.[field]) {
    const owner = await db.sgvAstroEnrollment.findUnique({
      where: { [field]: id },
      select: { astroId: true },
    });
    if (owner && owner.astroId !== subject)
      throw fail(409, 'Another account already uses this profile.');
  }
  return id;
}
async function decision(tx, profile, input, approved, mapping) {
  const entry = await tx.sgvAstroEnrollment.findUnique({
    where: { astrologerId: profile.id },
    select,
  });
  if (!entry) return;
  const where = { astroId: entry.astroId };
  if (!approved) {
    if (!input?.active) await tx.sgvAstroEnrollment.update({ where, data: cleared, select });
    return;
  }
  const owner = await tx.user.findUnique({ where: { id: profile.userId } });
  if (!owner?.isActive || owner.role !== 'CUSTOMER') throw fail(409, 'The account is unavailable.');
  ensureFree(mapping(process.env.SGV_ASTRO_PROFILE_LINKS), entry.astroId, profile.id);
  if (!profile.approved && !entry.hasQualification && required())
    throw fail(400, 'Request a qualification certificate before approval.');
  const data = { ...cleared };
  if (entry.wantsPandit && !entry.panditId) {
    const map = mapping(process.env.SGV_ASTRO_PANDIT_LINKS);
    let id = map[entry.astroId] || input?.panditId;
    if (id) {
      const person = await tx.pandit.findFirst({ where: { id, active: true } });
      if (!person || (person.phone && normalizePhone(person.phone) !== owner.phone))
        throw fail(409, 'Select an active pandit with the same verified phone.');
      if (!map[entry.astroId] && !input?.panditChecked)
        throw fail(400, 'Confirm ownership of this pandit profile.');
    } else {
      if (!input?.createPandit) throw fail(400, 'Select an existing pandit or create a new one.');
      if (
        await tx.pandit.findFirst({
          where: { phone: { in: [owner.phone, '+91' + owner.phone, '91' + owner.phone] } },
        })
      )
        throw fail(409, 'A pandit already has this phone. Verify and select the existing ID.');
      const { name, specialization, languages, experience, bio } = profile;
      id = (
        await tx.pandit.create({
          data: {
            name,
            specialization,
            languages,
            experience,
            bio,
            phone: owner.phone,
            active: true,
          },
        })
      ).id;
    }
    ensureFree(map, entry.astroId, id);
    data.panditId = id;
  }
  await tx.sgvAstroEnrollment.update({ where, data, select });
}
module.exports = {
  mapping,
  select,
  keyFile,
  key,
  prepare,
  seal,
  open,
  ensureFree,
  linkedId,
  decision,
  fail,
  required,
};
''',
}

if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError) as error:
        print("Installation stopped.", error, file=sys.stderr)
        sys.exit(1)
