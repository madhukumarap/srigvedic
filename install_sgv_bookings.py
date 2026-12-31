#!/usr/bin/env python3
r"""Add My bookings to an existing Astro Pandit + Sri G Vedic integration.
Python 3.8+ standard library. No downloads. No credentials are required.
Use the full file, which includes all five source files below.

Windows, if this file is in D:\astro
    python .\install_sgv_bookings.py --check
    python .\install_sgv_bookings.py --apply
    Set-Location D:\astro\AstroPandithAstrologer
    flutter test test/sgv_bookings_test.dart
    flutter run --dart-define=ASTRO_API_BASE_URL=https://server.astropandith.com

Ubuntu, from /root/srigvedic/backend after copying this file to /root
    python3 /root/install_sgv_bookings.py --sgv . --apply
    node scripts/sgv-booking-links.cjs
    pm2 restart srigvedic-backend --update-env

For one project, specify either --sgv or --flutter. Otherwise set --root
to the parent folder, which defaults to the folder containing this file.
Use --export DIR to unpack all source files into a new folder for review.

The installer never edits .env, runs external commands or writes database rows.
The separate interactive Node command is optional for existing links. It asks
the backend owner to verify an Astro UUID from Copy my Astro ID in the app.
Use the Sri G Vedic Pandit ID for poojas and service requests. Use the approved
SgvAstrologer profile ID for consultations and slots. Verify the identities in
the two systems, then type LINK to save. Blank entries skip missing profiles.
Only the two link settings in the server's .env can change. Keep .env private.
If PM2 has independent overrides, keep those two settings in sync with .env.

To undo source changes, restore each saved file from the printed backup
folder according to manifest.json. Remove only files marked as new if they
have no subsequent edits. The optional linking command saves its own .env
backup. Restart the Node API after restoring it. No Python API deploy needed.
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


def preview(projects):
    changes = []
    required = {
        "astrologer-app": [
            ("lib/services/sgv_service.dart", ["SgvOverview", "SgvService", "catalog", "astroId"]),
            ("lib/astrologer/base_main_screen.dart", ["SriGVedicScreen"]),
        ],
        "sgv-backend": [
            ("src/routes/index.js", ["astroPartner", "/partners/astro"]),
            ("src/routes/reservations.js", ["module.exports.stay", "module.exports.overlap"]),
        ],
    }
    for folder, root in projects.items():
        for filename, tokens in required[folder]:
            path = root / filename
            if not path.is_file() or not all(s in path.read_text(encoding="utf-8") for s in tokens):
                raise ValueError("Check the existing Sri G Vedic integration at " + str(path) +
                                 ". Check the project path or use --export for a manual merge.")
    for key, content in FILES.items():
        folder, rel = key.split("/", 1)
        if folder not in projects:
            continue
        root = projects[folder]
        path = root / rel
        path.resolve().relative_to(root)
        before = current(path)
        data = content.encode("utf-8")
        if before is not None and digest(before) == digest(data):
            continue
        if before is None and key in PREVIOUS:
            raise ValueError("Expected the previously installed file at " + str(path))
        if before is not None:
            if digest(before) != PREVIOUS.get(key):
                raise ValueError("Local edits or another version at " + str(path) +
                                 ". Use --export with a new directory to compare and merge.")
            if b"\r\n" in before:
                data = data.replace(b"\n", b"\r\n")
            if before.startswith(b"\xef\xbb\xbf"):
                data = b"\xef\xbb\xbf" + data
        changes.append((path, key, before, data))
    return changes


def apply(changes):
    backup = Path(tempfile.mkdtemp(prefix="sgv-bookings-backup-", dir=str(Path.home())))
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
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parent)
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
    if not (args.flutter or args.sgv):
        args.flutter = args.root / "AstroPandithAstrologer"
        args.sgv = args.root / "SriGVedic" / "backend"
    projects = {name: p.resolve() for name, p in [
        ("sgv-backend", args.sgv), ("astrologer-app", args.flutter)] if p}
    changes = preview(projects)
    if not changes:
        print("My bookings is already installed.")
        return
    for path, _, before, _ in changes:
        print("Create" if before is None else "Update", path)
    if not args.apply:
        print("Preview complete. No edits. Run with --apply to install.")
        return
    apply(changes)
    print("Installed My bookings. The installer did not modify .env.")
    if args.sgv:
        print("On your server, verify account links if needed, then restart srigvedic-backend.")
    if args.flutter:
        print("Rebuild the Flutter app and open Sri G Vedic > My bookings.")


# The full source is embedded for offline installation.
PREVIOUS = {
    "astrologer-app/lib/screens/sri_g_vedic_screen.dart": "aee8ab2a0432668af4c736cd5cddba0a9f509b09acff55fd12f9bcd87bfdda31",
    "sgv-backend/src/routes/astroPartner.js": "ca94265b67d659e05708fe708962d42fcccae982c72695aecd1d43da992b181f"
}

FILES = {
    'astrologer-app/lib/screens/sgv_bookings.dart': r'''part of 'sri_g_vedic_screen.dart';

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
        ? 'Share your Astro ID with the admin to link your pandit and astrologer profiles. Your temple poojas, services and consultations will appear here.'
        : h.pandit == null
        ? 'Link your pandit profile for temple poojas and services.'
        : h.profile == null
        ? 'Link your astrologer profile for consultations.'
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
    'astrologer-app/lib/screens/sri_g_vedic_screen.dart': r'''import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:url_launcher/url_launcher.dart';

import '../services/sgv_service.dart';
part 'sgv_bookings.dart';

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
    'astrologer-app/test/sgv_bookings_test.dart': r'''import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import '../lib/services/sgv_service.dart';
import '../lib/screens/sri_g_vedic_screen.dart';

class SampleBookings extends SgvService {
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
    'sgv-backend/scripts/sgv-booking-links.cjs': r'''// Run interactively on the Sri G Vedic host as the backend owner.
// The application's authenticated Astro ID must be independently verified by the operator.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const readline = require('node:readline/promises');
const dotenv = require('dotenv');
const { PrismaClient } = require('@prisma/client');
const file = path.resolve(__dirname, '..', '.env');
const keys = ['SGV_ASTRO_PANDIT_LINKS', 'SGV_ASTRO_PROFILE_LINKS'];
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const deny = (info) => {
  throw Object.assign(new Error(info), { display: info });
};
const plain = (name) => name.replace(/[\p{C}]/gu, '').slice(0, 100);
function parseMap(value, key) {
  let links;
  try {
    links = JSON.parse(value || '{}');
  } catch {
    deny('Invalid JSON in ' + key);
  }
  if (
    !links ||
    typeof links !== 'object' ||
    Array.isArray(links) ||
    Object.entries(links).some(
      ([id, n]) => !uuid.test(id) || !Number.isSafeInteger(n) || n < 1 || n > 2147483647,
    ) ||
    (value || '').split(':').length !== Object.keys(links).length + 1 ||
    new Set(Object.keys(links).map((x) => x.toLowerCase())).size !== Object.keys(links).length ||
    new Set(Object.values(links)).size !== Object.keys(links).length
  )
    deny('Check invalid or duplicate entries in ' + key);
  return links;
}
function assign(map, subject, input, list) {
  if (!input) return;
  if (!/^[1-9][0-9]*$/.test(input) || !list.some((row) => row.id === Number(input)))
    deny('Choose an eligible ID from the list.');
  const id = Number(input);
  if (map[subject] === id) return;
  if (
    Object.keys(map).some((k) => k.toLowerCase() === subject.toLowerCase()) ||
    Object.values(map).includes(id)
  )
    deny(
      'This link conflicts with an existing account. Review the mapping with the administrator.',
    );
  map[subject] = id;
}
function update(raw, env, maps) {
  let output = raw;
  const newline = raw.includes('\r\n') ? '\r\n' : '\n';
  const expected = { ...env };
  for (const [index, key] of keys.entries()) {
    const value = JSON.stringify(maps[index]);
    if (value === JSON.stringify(parseMap(env[key], key))) continue;
    const pattern = new RegExp('^[ \\t]*(?:export[ \\t]+)?' + key + '[ \\t]*=[^\\r\\n]*', 'gm');
    const occurrences = raw.match(pattern) || [];
    if (
      occurrences.length !== Number(Object.hasOwn(env, key)) ||
      (occurrences.length && dotenv.parse(occurrences[0])[key] !== env[key])
    )
      deny('Use one line for ' + key);
    const comment = occurrences[0]?.match(/[ \t]*#.*$/)?.[0] || '';
    const line = key + "='" + value + "'" + comment;
    output = occurrences.length
      ? output.replace(pattern, () => line)
      : output + (output.endsWith('\n') ? '' : newline) + line + newline;
    expected[key] = value;
  }
  const check = dotenv.parse(output);
  if (
    Object.keys(check).length !== Object.keys(expected).length ||
    Object.keys(expected).some((k) => check[k] !== expected[k])
  )
    deny('Could not safely edit the environment file.');
  return output;
}
function write(raw, next) {
  const info = fs.lstatSync(file);
  if (!info.isFile() || (process.getuid && info.uid !== process.getuid()))
    deny('Run as the owner of a regular .env file.');
  const backup = fs.mkdtempSync(path.join(os.homedir(), 'sgv-links-backup-'));
  fs.writeFileSync(path.join(backup, '.env'), raw, { mode: 0o600, flag: 'wx' });
  const tmp = fs.mkdtempSync(path.join(path.dirname(file), '.sgv-links-'));
  const dest = path.join(tmp, '.env');
  try {
    fs.writeFileSync(dest, next, { mode: 0o600, flag: 'wx' });
    if (fs.readFileSync(file, 'utf8') !== raw) deny('The environment file changed. Run again.');
    fs.renameSync(dest, file);
  } finally {
    fs.rmSync(tmp, { force: true, recursive: true });
  }
  console.log('Saved. Private backup in', backup);
  console.log('Restart with pm2 restart srigvedic-backend --update-env and refresh Sri G Vedic.');
}
async function run() {
  const raw = fs.readFileSync(file, 'utf8');
  const env = dotenv.parse(raw);
  if (
    !env.DATABASE_URL ||
    (process.env.DATABASE_URL && process.env.DATABASE_URL !== env.DATABASE_URL)
  )
    deny('Check the database configuration for this backend.');
  const maps = keys.map((k) => {
    if (process.env[k] !== undefined && process.env[k] !== env[k])
      deny('A shell override conflicts with ' + k);
    return parseMap(env[k], k);
  });
  process.env.DATABASE_URL = env.DATABASE_URL;
  const db = new PrismaClient();
  let pandits, profiles;
  try {
    pandits = await db.pandit.findMany({
      where: { active: true },
      select: { id: true, name: true },
      orderBy: { id: 'asc' },
    });
    const approved = await db.sgvAstrologer.findMany({
      where: { approved: true, active: true },
      select: { id: true, name: true, userId: true },
      orderBy: { id: 'asc' },
    });
    const owners = await db.user.findMany({
      where: { id: { in: approved.map((a) => a.userId) }, isActive: true, role: 'CUSTOMER' },
      select: { id: true },
    });
    const ids = new Set(owners.map((o) => o.id));
    profiles = approved.filter((a) => ids.has(a.userId));
  } finally {
    await db.$disconnect();
  }
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const ask = async (text) => (await rl.question(text)).trim();
    console.log(
      'Verify the Astro account and each Sri G Vedic profile independently before linking. A name alone cannot verify identity.',
    );
    const subject = await ask('Verified Astro ID from the Sri G Vedic tab > ');
    if (!uuid.test(subject)) deny('Expected the full Astro ID copied from the app.');
    const choices = [pandits, profiles];
    const labels = ['Pandit (poojas and services)', 'Astrologer profile (consultations and slots)'];
    for (const [i, list] of choices.entries()) {
      console.log('\n' + labels[i]);
      for (const row of list) console.log('  ' + row.id + '  ' + plain(row.name));
      if (!list.length) console.log('No eligible profiles');
      const current = maps[i][subject];
      if (current) console.log('Already linked to ID', current);
      else if (list.length)
        assign(maps[i], subject, await ask('Numeric ID or Enter to skip > '), list);
    }
    const next = update(raw, env, maps);
    if (next === raw) return console.log('No changes needed.');
    console.log('\nAstro ID', subject);
    for (const [i, list] of choices.entries()) {
      const id = maps[i][subject];
      if (id)
        console.log(labels[i], id, plain(list.find((r) => r.id === id)?.name || '(inactive)'));
    }
    if ((await ask('Type LINK to confirm this person owns the selected profiles > ')) !== 'LINK')
      return console.log('Cancelled. No changes.');
    write(raw, next);
  } finally {
    rl.close();
  }
}
if (require.main === module)
  run().catch((e) => {
    console.error(
      e.display || 'Check backend/.env, database connectivity, Prisma client and file permissions.',
    );
    process.exitCode = 1;
  });
''',
    'sgv-backend/src/routes/astroPartner.js': r'''// Read-only partner API. Do not mount the customer JWT or admin middleware here.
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
function verify(req, env, required) {
  const key = env.SGV_BRIDGE_SECRET;
  if (!/^[0-9a-f]{64}$/i.test(key || '') || key === env.JWT_SECRET)
    throw fail(503, 'Partner integration is not configured.');
  const match = /^Bearer ([^\s]+)$/i.exec(req.get('authorization') || '');
  let claims;
  try {
    claims = jwt.verify(match?.[1], key, { algorithms: ['HS256'], issuer, audience, maxAge: '60s' });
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
  return claims.sub;
}
async function linkedPandit(db, env, subject) {
  const id = mapping(env.SGV_ASTRO_PANDIT_LINKS)[subject];
  if (!id) return null;
  return db.pandit.findFirst({ where: { id, active: true }, select: { id: true, name: true } });
}
async function linkedAstrologer(db, env, subject) {
  const id = mapping(env.SGV_ASTRO_PROFILE_LINKS)[subject];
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
    return { items: await bookingCards(db, section, rows.slice(0, PAGE)), hasMore: rows.length > PAGE };
  }
  const rows = await db[catalog[section]].findMany(spec);
  return { items: rows.slice(0, PAGE).map((r) => card(section, r, env)), hasMore: rows.length > PAGE };
}
module.exports = function astroPartner(db, env = process.env) {
  const router = express.Router();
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
}

if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError) as error:
        print("Installation stopped.", error, file=sys.stderr)
        sys.exit(1)
