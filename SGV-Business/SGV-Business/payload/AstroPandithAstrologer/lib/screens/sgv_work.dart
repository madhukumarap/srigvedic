part of 'sgv_roles.dart';

String _ist(dynamic value) {
  final d = DateTime.tryParse('$value');
  if (d == null) return value?.toString() ?? '';
  return d
      .toUtc()
      .add(const Duration(minutes: 330))
      .toIso8601String()
      .substring(0, 16)
      .replaceFirst('T', ' ');
}

String _utc(String v) {
  final text = v.trim();
  if (!RegExp(r'^\d{4}-\d\d-\d\d \d\d:\d\d$').hasMatch(text))
    throw const _Problem('Use YYYY-MM-DD HH:mm in IST.');
  final utc = DateTime.tryParse('${text.replaceFirst(' ', 'T')}:00+05:30')
      ?.toUtc()
      .toIso8601String();
  if (utc == null || _ist(utc) != text)
    throw const _Problem('Enter a valid date and time.');
  return utc;
}

const _hubs = {
  'SELLER': [
    'Seller',
    'Products',
    'Customer orders',
    'Inventory',
    'Packing & shipping',
  ],
  'TEACHER': [
    'Teacher',
    'Courses',
    'Students',
    'Batches & timetable',
    'Class links & notices',
  ],
  'PUROHITH': [
    'Purohith',
    'Poojas',
    'Bookings',
    'Temple slots',
    'Ritual calendar',
  ],
  'TEMPLE': [
    'Temple staff',
    'Temples',
    'Bookings',
    'Poojas & sevas',
    'Purohith access',
  ],
  'LODGE': [
    'Accommodation',
    'Properties',
    'Reservations',
    'Rooms & rates',
    'Availability',
  ],
  'EVENT': [
    'Event organiser',
    'Events',
    'Participants',
    'Tickets & fees',
    'Attendance',
  ],
  'VASTU': [
    'Vastu',
    'Services',
    'Appointments',
    'Availability',
    'Appointment calendar',
  ],
};
String _money(dynamic value) =>
    '₹${(num.tryParse('$value') ?? 0).toStringAsFixed(2)}';
String _label(dynamic text) =>
    '${text ?? ""}'.replaceAll('_', ' ').toLowerCase();

class _Workspace extends StatefulWidget {
  final _Api api;
  final String role;
  final VoidCallback profile, expired;
  const _Workspace({
    super.key,
    required this.api,
    required this.role,
    required this.profile,
    required this.expired,
  });
  @override
  State<_Workspace> createState() => _WorkState();
}

class _WorkState extends State<_Workspace> with WidgetsBindingObserver {
  _Row? data;
  bool busy = false;
  int page = 0;
  String query = '', error = '';
  String get role => widget.role;
  List<String> get hub => _hubs[role]!;
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    load();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) load();
  }

  Future<void> load([String? path, _Row? body]) async {
    if (busy || !mounted) return;
    setState(() {
      busy = true;
      error = '';
    });
    try {
      if (path != null) await widget.api.call('/provider/$path', body);
      final res = await widget.api.call('/provider/business/$role') as _Row;
      if (mounted) setState(() => data = res);
    } catch (e) {
      if (!mounted) return;
      if (e is _Problem && [401, 403].contains(e.status) && path == null) {
        widget.expired();
        return;
      }
      setState(() => error = _error(e));
      _tell(context, e);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  void go(int next) => setState(() {
    page = next;
    query = '';
  });
  Future<void> edit(String kind, [_Row? row]) async {
    final saved = await Navigator.push<bool>(
      context,
      MaterialPageRoute(
        builder: (_) => _BusinessEditor(
          api: widget.api,
          asRole: role,
          kind: kind,
          data: data!,
          item: row,
        ),
      ),
    );
    if (saved == true && mounted) {
      go(kind == role ? 1 : 3);
      await load();
    }
  }

  Future<void> confirm(
    String title,
    String path,
    _Row body, {
    String? prompt,
    bool shipping = false,
  }) async {
    String note = '', courier = '';
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: Text(title),
        content: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              if (shipping)
                TextField(
                  decoration: const InputDecoration(labelText: 'Courier'),
                  onChanged: (s) => courier = s,
                ),
              if (prompt != null)
                TextField(
                  decoration: InputDecoration(labelText: prompt),
                  onChanged: (s) => note = s,
                )
              else
                const Text(
                  'Confirm this change? Existing transactions are retained.',
                ),
            ],
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(c, false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(c, true),
            child: const Text('Confirm'),
          ),
        ],
      ),
    );
    if (ok == true)
      await load(path, {
        ...body,
        if (prompt != null) 'message': note,
        if (shipping) 'courier': courier,
      });
  }

  Widget action(String label, VoidCallback f) =>
      TextButton(onPressed: busy ? null : f, child: Text(label));
  Widget block(String title, String details, List<Widget> actions) => Card(
    color: Colors.white,
    elevation: 0,
    margin: const EdgeInsets.only(bottom: 10),
    child: Padding(
      padding: const EdgeInsets.all(15),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            title,
            style: const TextStyle(
              fontWeight: FontWeight.w700,
              fontSize: 17,
              color: _ink,
            ),
          ),
          const SizedBox(height: 6),
          Text(details, style: const TextStyle(height: 1.5)),
          Wrap(children: actions),
        ],
      ),
    ),
  );
  Widget listing(_Row l) {
    final d = l['draft'] as _Row, k = l['role'] as String;
    final archive = l['state'] == 'ARCHIVED';
    Widget change(String label, String op) => action(
      label,
      () => confirm(label, 'business', {
        if (l['existingId'] != null) 'existingId': l['existingId'],
        if (l['id'] != null) 'listingId': l['id'],
        'role': role,
        'kind': k,
        if (l['revision'] != null) 'revision': l['revision'],
        'action': op,
      }),
    );
    return block(
      '${d["name"]}  ·  ${_label(l["state"])}',
      [
        if (d['price'] != null)
          _money((d['price'] as num) - (d['discount'] ?? 0)),
        if (k == 'SELLER')
          'SKU ${d["sku"]}  ·  ${l["stock"] ?? d["stock"]} in stock',
        if (k == 'TEACHER')
          for (final b in _rows(d['batches']))
            '${b["name"]} · ${b["schedule"]} · ${b["capacity"]} seats\n${b["meetingUrl"] ?? ""}',
        if (d['announcement'] != null) d['announcement'],
        if (d['slots'] != null) (d['slots'] as List).map(_ist).join(' · '),
        if (d['startsAt'] != null) '${_ist(d["startsAt"])} · ${d["venue"]}',
        if (d['address'] != null) d['address'],
        if (d['type'] != null) d['type'],
        if (d['templeId'] != null) 'Temple #${d["templeId"]}',
        if (l['publicId'] != null && l['state'] == 'DRAFT')
          'The previous version is still published.',
      ].join('\n'),
      [
        if (!archive)
          action(
            k == 'SELLER' ? 'Edit stock & product' : 'Edit',
            () => edit(k, l),
          ),
        if (archive) change('Restore', 'RESTORE'),
        if (!archive && l['publicId'] != null && l['state'] != 'HIDDEN')
          change('Unpublish', 'HIDE'),
        if (!archive)
          change(l['publicId'] == null ? 'Delete draft' : 'Archive', 'DELETE'),
      ],
    );
  }

  Widget task(_Row t) {
    final info = t['info'],
        details = t['details'],
        state = t['state'],
        kind = t['kind'];
    final managed =
        t['role'] == role && t['userId'] == data!['grant']['userId'];
    Widget step(String label, String value, [String? prompt]) => action(
      label,
      () => confirm(
        label,
        'progress',
        {'taskId': t['id'], 'action': value},
        prompt: prompt,
        shipping: value == 'SHIPPED',
      ),
    );
    const next = {
      'PENDING': 'ACCEPTED',
      'ACCEPTED': 'PACKED',
      'PACKED': 'SHIPPED',
      'SHIPPED': 'OUT_FOR_DELIVERY',
      'OUT_FOR_DELIVERY': 'DELIVERED',
    };
    return block(
      '#${t["recordId"]}  ·  ${info["title"]}',
      [
        '${t["customer"] ?? ""}  ${t["phone"] ?? ""}',
        '${_money(t["amount"])} · ${_label(t["paymentStatus"])} · ${_label(state)}',
        'Created ${_ist(t["createdAt"])} IST',
        if (t['when'] != null && t['when'] != '')
          kind == 'ROOM' ? t['when'] : _ist(t['when']),
        if (t['batch'] != null) '${t["batch"]}  ${info["schedule"] ?? ""}',
        if (kind == 'ORDER')
          '${info["quantity"]} × ${info["sku"]}\n${details["address"]} · ${details["contact"]}',
        if (details['courier'] != null)
          '${details["courier"]} · ${details["shipment"] ?? ""}  ${details["tracking"] ?? ""}',
        if (info['guests'] != null)
          '${info["guests"]} guests · ${info["property"] ?? ""}',
        if (info['location'] != null) info['location'],
        if (info['details'] != null) info['details'],
        if (info['attended'] == true) 'Attendance recorded',
        if (t['settlement'] != null) 'Settlement · ${t["settlement"]}',
      ].join('\n'),
      [
        if (managed && page != 5) ...[
          if (kind == 'ORDER' &&
              t['integrated'] != true &&
              next.containsKey(state))
            step(
              'Mark parcel ${_label(next[state])}',
              next[state]!,
              state == 'PACKED' ? 'Tracking number' : null,
            ),
          if (kind == 'ROOM') ...[
            if (state == 'PENDING' && t['status'] == 'CONFIRMED')
              step('Check in', 'CHECK_IN'),
            if (state == 'CHECKED_IN') step('Check out', 'CHECK_OUT'),
          ],
          if (kind == 'SERVICE' || kind == 'POOJA') ...[
            if (state == 'PENDING') ...[
              step(
                'Accept',
                'ACCEPT',
                ['EVENT', 'VASTU'].contains(role)
                    ? 'Confirm date and place'
                    : null,
              ),
              if (kind == 'SERVICE' &&
                  t['listingId'] == null &&
                  ['PUROHITH', 'EVENT', 'VASTU', 'TEMPLE'].contains(role))
                step('Quote fee', 'QUOTE', 'Proposed fee in rupees'),
              step('Decline', 'DECLINE'),
            ],
            if (role == 'EVENT' &&
                state == 'CONFIRMED' &&
                info['attended'] != true)
              step('Mark attendance', 'ATTEND'),
            if (state == 'CONFIRMED' && t['status'] == 'CONFIRMED')
              step('Complete', 'COMPLETE'),
            if (['PENDING', 'CONFIRMED', 'AWAITING_PAYMENT'].contains(state))
              step(
                role == 'VASTU' ? 'Message / propose time' : 'Message',
                'MESSAGE',
                'Note for customer',
              ),
          ],
        ],
      ],
    );
  }

  Widget metric(String label, String value, int target) => InkWell(
    onTap: () => go(target),
    child: Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(16),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(label, style: const TextStyle(color: _ink, fontSize: 13)),
          const SizedBox(height: 5),
          FittedBox(
            fit: BoxFit.scaleDown,
            child: Text(
              value,
              style: const TextStyle(
                fontSize: 23,
                fontWeight: FontWeight.bold,
                color: _wine,
              ),
            ),
          ),
        ],
      ),
    ),
  );
  @override
  Widget build(BuildContext context) {
    final d = data,
        rows = _rows(d?['records']),
        listings = _rows(d?['listings']);
    final own = listings
        .where((l) => l['role'] == role && l['state'] != 'ARCHIVED')
        .toList();
    final total = rows
        .where((t) => t['paymentStatus'] == 'CAPTURED')
        .fold<num>(0, (s, t) => s + (t['amount'] as num));
    final menu = [
      'Overview',
      ...hub.skip(1),
      'Payments & earnings',
      'Business profile',
    ];
    final labels = <String, List<String>>{
      'SELLER': ['New orders', 'To ship'],
      'TEACHER': ['Published courses', 'Enrolled students'],
      'TEMPLE': ['Temple poojas', 'Today’s bookings'],
      'PUROHITH': ['Upcoming', 'Completed rituals'],
      'LODGE': ['Available rooms', 'Current bookings'],
      'EVENT': ['Upcoming', 'Registered participants'],
      'VASTU': ['Upcoming', 'Completed visits'],
    };
    final active = rows.where(
      (t) => ['CONFIRMED', 'COMPLETED', 'CHECKED_IN'].contains(t['state']),
    );
    final today = DateTime.now()
        .toUtc()
        .add(const Duration(minutes: 330))
        .toIso8601String()
        .substring(0, 10);
    int count(List<String> states) => rows
        .where((r) => states.contains(r['state']))
        .map((t) => t['recordId'])
        .toSet()
        .length;
    final measures = <String, List<int>>{
      'SELLER': [
        count(['PENDING']),
        count(['ACCEPTED', 'PACKED']),
      ],
      'TEACHER': [own.where((l) => l['state'] == 'LIVE').length, active.length],
      'TEMPLE': [
        listings
            .where((l) => l['role'] == 'PUROHITH' && l['state'] == 'LIVE')
            .length,
        rows.where((t) => _ist(t['when']).startsWith(today)).length,
      ],
      'LODGE': [
        _rows(d?['rooms']).where((r) => r['available'] == true).length,
        count(['PENDING', 'CHECKED_IN']),
      ],
      'EVENT': [
        own
            .where(
              (l) =>
                  l['state'] == 'LIVE' &&
                  _ist(l['draft']['startsAt']).compareTo(today) >= 0,
            )
            .length,
        active.length,
      ],
    };
    final counts =
        measures[role] ??
        [
          rows
              .where(
                (r) =>
                    ['PENDING', 'CONFIRMED'].contains(r['state']) &&
                    _ist(r['when']).compareTo(today) >= 0,
              )
              .length,
          count(['COMPLETED']),
        ];
    final kind = page == 3 && role == 'TEMPLE'
        ? 'PUROHITH'
        : page == 3 && role == 'LODGE'
        ? 'ROOM'
        : role;
    final showList = page == 1 || page == 3 || page == 4 && role == 'TEACHER';
    final results = (showList ? listings.where((r) => r['role'] == kind) : rows)
        .where((r) => r.toString().toLowerCase().contains(query.toLowerCase()))
        .toList();
    if (page == 4)
      results.sort((a, b) => '${a["when"]}'.compareTo('${b["when"]}'));
    return Scaffold(
      backgroundColor: _paper,
      appBar: AppBar(
        backgroundColor: _paper,
        leading: page != 0 ? BackButton(onPressed: () => go(0)) : null,
        title: Text(
          page == 0 ? '${hub.first} Dashboard' : menu[page],
          style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 19),
        ),
        actions: [
          IconButton(
            onPressed: busy ? null : () => load(),
            icon: const Icon(Icons.refresh),
          ),
          IconButton(
            onPressed: widget.profile,
            icon: const Icon(Icons.account_circle_outlined),
          ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: () => load(),
        child: ListView(
          padding: const EdgeInsets.all(16),
          physics: const AlwaysScrollableScrollPhysics(),
          children: [
            if (busy) const LinearProgressIndicator(),
            if (error.isNotEmpty)
              Text(error, style: const TextStyle(color: _wine)),
            if (d != null) ...[
              if (page == 0) ...[
                Container(
                  padding: const EdgeInsets.all(20),
                  decoration: BoxDecoration(
                    color: _ink,
                    borderRadius: BorderRadius.circular(20),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Text(
                        'SRI G VEDIC   /   BUSINESS',
                        style: TextStyle(
                          color: Colors.white70,
                          letterSpacing: 1.5,
                          fontSize: 11,
                        ),
                      ),
                      const SizedBox(height: 8),
                      Text(
                        d['grant']['profile']['businessName'] ??
                            d['grant']['profile']['name'],
                        style: const TextStyle(
                          color: Colors.white,
                          fontSize: 23,
                          fontWeight: FontWeight.bold,
                        ),
                      ),
                      const SizedBox(height: 8),
                      Text(
                        '${_money(total)}  ·  Captured payments',
                        style: const TextStyle(color: Colors.white),
                      ),
                      _btn('Add ${d["forms"][role]["noun"]}', () => edit(role)),
                    ],
                  ),
                ),
                const SizedBox(height: 12),
                for (int n = 0; n < 2; n++)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 10),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Expanded(
                          child: n == 0
                              ? metric(hub[1], '${own.length}', 1)
                              : metric(labels[role]![1], '${counts[1]}', 2),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: n == 0
                              ? metric(
                                  labels[role]![0],
                                  '${counts[0]}',
                                  role == 'TEACHER'
                                      ? 1
                                      : ['LODGE', 'TEMPLE'].contains(role)
                                      ? 3
                                      : 2,
                                )
                              : metric('Gross receipts', _money(total), 5),
                        ),
                      ],
                    ),
                  ),
                _head('Manage your business'),
                for (int i = 1; i < menu.length; i++)
                  Card(
                    elevation: 0,
                    color: Colors.white,
                    child: ListTile(
                      leading: Icon(
                        [
                          Icons.home,
                          Icons.inventory_2_outlined,
                          Icons.people_outline,
                          Icons.calendar_month,
                          Icons.fact_check_outlined,
                          Icons.payments_outlined,
                          Icons.storefront_outlined,
                        ][i],
                        color: _ink,
                      ),
                      title: Text(menu[i]),
                      trailing: const Icon(Icons.chevron_right),
                      onTap: () => go(i),
                    ),
                  ),
                _head('Recent activity'),
                if (rows.isEmpty)
                  const Text('New customer activity appears here.'),
                for (final r in rows.take(3)) task(r),
              ] else if (page == 6) ...[
                block(
                  d['grant']['profile']['name'],
                  [
                    d['grant']['profile']['city'],
                    d['grant']['profile']['expertise'],
                    d['grant']['profile']['description'] ?? '',
                  ].join('\n'),
                  [
                    action('Edit business profile', () => profileForm(d)),
                    action('Switch role or sign out', widget.profile),
                  ],
                ),
              ] else if (page == 4 && role == 'TEMPLE') ...[
                for (final site in _rows(d['temples'])) ...[
                  _head(site['name']),
                  for (final p in _rows(d['priests']))
                    SwitchListTile(
                      title: Text(p['name']),
                      value: p['scopes'].contains(site['id']),
                      onChanged: busy
                          ? null
                          : (v) => confirm(
                              v ? 'Authorise Purohith' : 'Remove access',
                              'temple-access',
                              {
                                'templeId': site['id'],
                                'userId': p['id'],
                                'remove': !v,
                              },
                            ),
                    ),
                ],
                if (_rows(d['temples']).isEmpty)
                  const Text('Add a temple to authorise Purohiths.'),
              ] else if (page == 4 && role == 'LODGE') ...[
                for (final r in _rows(d['rooms']))
                  block(
                    r['name'],
                    '${r["type"]} · ${r["readiness"]} · ${r["available"] ? "Available today" : "Unavailable today"}',
                    [
                      if (r['readiness'] != 'OCCUPIED')
                        for (final v in ['READY', 'CLEANING', 'BLOCKED'])
                          action(
                            v,
                            () => load('room/${r["id"]}', {'readiness': v}),
                          ),
                    ],
                  ),
              ] else ...[
                if (showList)
                  _btn('Add ${d["forms"][kind]["noun"]}', () => edit(kind)),
                if (page == 5) _head('Verified receipts  ${_money(total)}'),
                TextField(
                  key: ValueKey(page),
                  decoration: const InputDecoration(
                    labelText: 'Search name, date, status or reference',
                    prefixIcon: Icon(Icons.search),
                  ),
                  onChanged: (s) => setState(() => query = s),
                ),
                const SizedBox(height: 12),
                if (results.isEmpty) const Text('No matching records.'),
                for (final r in results) showList ? listing(r) : task(r),
              ],
            ],
          ],
        ),
      ),
    );
  }

  Future<void> profileForm(_Row d) async {
    final p = d['grant']['profile'];
    String name = p['businessName'] ?? p['name'],
        description = p['description'] ?? p['expertise'];
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: const Text('Business profile'),
        content: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextFormField(
                initialValue: name,
                onChanged: (v) => name = v,
                decoration: const InputDecoration(
                  labelText: 'Shop or business name',
                ),
              ),
              TextFormField(
                initialValue: description,
                onChanged: (v) => description = v,
                decoration: const InputDecoration(
                  labelText: 'About your business',
                ),
              ),
            ],
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(c),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(c, true),
            child: const Text('Save'),
          ),
        ],
      ),
    );
    if (ok == true)
      await load('business-profile', {
        'role': role,
        'name': name,
        'description': description,
      });
  }
}

class _BusinessEditor extends StatefulWidget {
  final _Api api;
  final String kind, asRole;
  final _Row data;
  final _Row? item;
  const _BusinessEditor({
    required this.api,
    required this.kind,
    required this.asRole,
    required this.data,
    this.item,
  });
  @override
  State<_BusinessEditor> createState() => _EditorState();
}

class _EditorState extends State<_BusinessEditor> {
  late final _Row draft;
  late final _Row spec;
  int? priest;
  bool busy = false;
  String? image;
  bool get staff => widget.kind == 'PUROHITH' && widget.asRole == 'TEMPLE';
  @override
  void initState() {
    super.initState();
    spec = widget.data['forms'][widget.kind];
    draft = jsonDecode(jsonEncode(widget.item?['draft'] ?? {})) as _Row;
    priest = widget.item?['userId'];
    if (widget.kind == 'TEACHER') draft['batches'] ??= [<String, dynamic>{}];
  }

  String format(dynamic value, String type) {
    if (value == null) return '';
    if (type == 'slots' && value is List) return value.map(_ist).join('\n');
    if (type == 'time') return _ist(value);
    if (value is List) return value.join(', ');
    return value.toString();
  }

  _Row convert(_Row source, List<_Row> fields) {
    final out = <String, dynamic>{};
    for (final f in fields) {
      final key = f['key'], v = source[key], t = f['type'];
      final s = format(v, t).trim();
      if (v == null || s.isEmpty || v is List && v.isEmpty) {
        if (f['optional'] == true) continue;
        throw _Problem('Enter ${f["label"]}.');
      }
      if (f['fields'] != null) {
        out[key] = _rows(v).map((r) => convert(r, _rows(f['fields']))).toList();
      } else if (t == 'time') {
        out[key] = _utc(s);
      } else if (t == 'slots') {
        out[key] = s.split('\n').map(_utc).toList();
      } else if (t == 'ids' || t == 'days') {
        out[key] = s.split(',').map((x) => x.trim()).toList();
      } else if (['money', 'int', 'count'].contains(t)) {
        out[key] = num.tryParse(s) ?? (throw _Problem('Check ${f["label"]}.'));
      } else {
        out[key] = s;
      }
    }
    return out;
  }

  Future<void> save(String action) async {
    if (busy) return;
    setState(() => busy = true);
    try {
      final item = widget.item;
      if (staff && priest == null)
        throw const _Problem('Select an authorised Purohith.');
      final form = convert(draft, _rows(spec['fields']));
      await widget.api.call('/provider/business', {
        'action': action,
        'role': widget.asRole,
        'kind': widget.kind,
        'form': form,
        if (item != null) ...{
          if (item['existingId'] != null) 'existingId': item['existingId'],
          if (item['id'] != null) 'listingId': item['id'],
          if (item['revision'] != null) 'revision': item['revision'],
          if (item['stock'] != null) 'stock': item['stock'],
        },
        if (image != null) 'photo': image,
        if (staff) 'ownerId': priest,
      });
      if (mounted) Navigator.pop(context, true);
    } catch (e) {
      if (mounted) _tell(context, e);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Widget input(_Row field, _Row row) {
    final String key = field['key'],
        kind = field['type'],
        title = field['label'];
    final label = title + (field['optional'] == true ? ' (optional)' : '');
    if (field['fields'] != null) {
      final list = row[key] ??= <dynamic>[];
      return Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          _head(title),
          for (final element in list)
            Card(
              key: ObjectKey(element),
              color: Colors.white,
              child: Padding(
                padding: const EdgeInsets.all(12),
                child: Column(
                  children: [
                    for (final child in _rows(field['fields']))
                      input(child, element),
                    TextButton(
                      onPressed: () => setState(() => list.remove(element)),
                      child: const Text('Remove'),
                    ),
                  ],
                ),
              ),
            ),
          OutlinedButton.icon(
            onPressed: () => setState(() => list.add(<String, dynamic>{})),
            icon: const Icon(Icons.add),
            label: Text('Add $title'),
          ),
        ],
      );
    }
    if (['properties', 'directory', 'communities', 'temples'].contains(kind)) {
      final source =
          {'properties': 'facilities', 'directory': 'temples'}[kind] ?? kind;
      final options = _rows(widget.data[source])
          .where((r) => r['active'] != false)
          .toList();
      return Padding(
        padding: const EdgeInsets.only(bottom: 16),
        child: DropdownButtonFormField<int>(
          decoration: InputDecoration(
            labelText: label,
            helperText: options.isEmpty
                ? 'No available records. Check your authorised locations.'
                : null,
          ),
          value: options.any((r) => r['id'] == row[key]) ? row[key] : null,
          isExpanded: true,
          items: [
            for (final o in options)
              DropdownMenuItem<int>(value: o['id'], child: Text(o['name'])),
          ],
          onChanged: (v) => setState(() {
            row[key] = v;
            if (staff) priest = null;
          }),
        ),
      );
    }
    final hints = {
      'slots': 'YYYY-MM-DD HH:mm · one per line',
      'time': 'YYYY-MM-DD HH:mm',
      'day': 'YYYY-MM-DD',
      'days': 'YYYY-MM-DD, YYYY-MM-DD',
    };
    return Padding(
      padding: const EdgeInsets.only(bottom: 14),
      child: TextFormField(
        key: ValueKey('${identityHashCode(row)}-$key'),
        initialValue: format(row[key], kind),
        keyboardType: ['money', 'count', 'int'].contains(kind)
            ? const TextInputType.numberWithOptions(decimal: true)
            : null,
        maxLines: ['slots', 'memo', 'days'].contains(kind) ? 3 : 1,
        onChanged: (v) => row[key] = v,
        decoration: InputDecoration(
          labelText: label,
          helperText: hints[kind],
          filled: true,
          fillColor: Colors.white,
          border: const OutlineInputBorder(),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final priests = _rows(widget.data['priests'])
        .where((p) => p['scopes'].contains(draft['templeId']))
        .toList();
    return Scaffold(
      backgroundColor: _paper,
      appBar: AppBar(
        title: Text('${widget.item == null ? "Add" : "Edit"} ${spec["noun"]}'),
      ),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          for (final f in _rows(spec['fields'])) input(f, draft),
          if (staff)
            DropdownButtonFormField<int>(
              key: ValueKey(draft['templeId']),
              value: priests.any((p) => p['id'] == priest) ? priest : null,
              isExpanded: true,
              decoration: const InputDecoration(
                labelText: 'Authorised Purohith',
              ),
              items: [
                for (final p in priests)
                  DropdownMenuItem<int>(value: p['id'], child: Text(p['name'])),
              ],
              onChanged: widget.item == null
                  ? (v) => setState(() => priest = v)
                  : null,
            ),
          if (widget.kind == 'SELLER')
            OutlinedButton.icon(
              icon: const Icon(Icons.add_a_photo_outlined),
              label: Text(
                image == null ? 'Upload product photo' : 'Photo selected',
              ),
              onPressed: busy
                  ? null
                  : () async {
                      try {
                        final s = await _photo();
                        if (mounted && s != null)
                          setState(() {
                            image = s;
                            draft.remove('imageUrl');
                          });
                      } catch (e) {
                        if (mounted) _tell(context, e);
                      }
                    },
            ),
          if (busy) const LinearProgressIndicator(),
          _btn('Publish', busy ? null : () => save('PUBLISH')),
          OutlinedButton(
            onPressed: busy ? null : () => save('DRAFT'),
            child: const Text('Save draft'),
          ),
        ],
      ),
    );
  }
}
