import 'dart:async';

import 'package:shared_preferences/shared_preferences.dart';

import '../services/sgv_endpoint.dart';

import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:http/http.dart' as http;
import 'package:image_picker/image_picker.dart';

import '../controllers/auth_controller.dart';
import '../views/auth/login_screen.dart';
import '../views/auth/registration_screen.dart';
import '../views/home/pending_screen.dart';
import '../astrologer/base_main_screen.dart';
import '../utils/constants.dart' show kApiBaseUrl;
part 'sgv_work.dart';

typedef _Row = Map<String, dynamic>;
const _wine = Color(0xff873c29),
    _paper = Color(0xfffcf8f2),
    _ink = Color(0xff175d54);
const _names = {
  'PUROHITH': 'Purohith',
  'TEACHER': 'Teacher',
  'SELLER': 'Seller',
  'TEMPLE': 'Temple staff',
  'LODGE': 'Lodge / Hotel Owner',
  'EVENT': 'Event organiser',
  'VASTU': 'Vastu consultant',
};
const _notes = {
  'PUROHITH': 'Poojas, rituals and temple slots',
  'TEACHER': 'Gurukula classes and students',
  'SELLER': 'Products, inventory and dispatch',
  'TEMPLE': 'Daily activities and seva',
  'LODGE': 'Your properties, rooms, bookings and guest arrivals',
  'EVENT': 'Arrangements and schedules',
  'VASTU': 'Requests and site visits',
};
List<_Row> _rows(dynamic data) => (data as List? ?? []).cast<_Row>();
Widget _head(String text) => Padding(
  padding: const EdgeInsets.symmetric(vertical: 13),
  child: Text(
    text,
    style: const TextStyle(
      color: _ink,
      fontSize: 20,
      fontWeight: FontWeight.bold,
    ),
  ),
);
Widget _btn(String label, VoidCallback? f) => Padding(
  padding: const EdgeInsets.symmetric(vertical: 6),
  child: FilledButton(
    style: FilledButton.styleFrom(
      backgroundColor: _wine,
      padding: const EdgeInsets.all(14),
    ),
    onPressed: f,
    child: Text(label),
  ),
);
Widget _field(
  String label,
  TextEditingController c, {
  int lines = 1,
  bool numeric = false,
  bool hide = false,
  bool enabled = true,
}) => Padding(
  padding: const EdgeInsets.symmetric(vertical: 7),
  child: TextField(
    controller: c,
    enabled: enabled,
    obscureText: hide,
    autocorrect: false,
    enableSuggestions: false,
    maxLines: lines,
    keyboardType: numeric
        ? const TextInputType.numberWithOptions(decimal: true)
        : lines > 1
        ? TextInputType.multiline
        : TextInputType.text,
    decoration: InputDecoration(
      filled: true,
      fillColor: Colors.white,
      labelText: label,
      alignLabelWithHint: true,
      border: const OutlineInputBorder(),
    ),
  ),
);
Widget _tile(String title, String sub, VoidCallback? f) => Card(
  elevation: 0,
  color: Colors.white,
  child: ListTile(
    title: Text(
      title,
      style: const TextStyle(fontWeight: FontWeight.w700, color: _wine),
    ),
    subtitle: Text(sub),
    trailing: Icon(f == null ? Icons.lock_outline : Icons.chevron_right),
    onTap: f,
  ),
);

class _Problem implements Exception {
  final String text;
  final int status;
  const _Problem(this.text, [this.status = 400]);
}

String _error(Object e) =>
    e is _Problem ? e.text : 'Could not reach Sri G Vedic. Please retry.';
void _tell(BuildContext c, Object e) {
  if (c.mounted)
    ScaffoldMessenger.of(c)
      ..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(content: Text(_error(e))));
}

class _Api {
  String? token;
  static const base = String.fromEnvironment(
    'SGV_API_URL',
    defaultValue: '$kApiBaseUrl/srigvedicapi/api/v1',
  );
  Future<dynamic> call(String path, [_Row? data, String? registration]) async {
    late final Uri uri;
    try {
      uri = sgvEndpoint(base, path);
    } on FormatException {
      throw const _Problem('Check the Sri G Vedic API URL in this build.');
    }
    final client = http.Client();
    try {
      final key = registration ?? token;
      final req = http.Request(data == null ? 'GET' : 'POST', uri)
        ..followRedirects = false
        ..headers.addAll({
          'Accept': 'application/json',
          if (key != null) 'Authorization': 'Bearer $key',
        });
      if (data != null) {
        req.headers['Content-Type'] = 'application/json';
        req.bodyBytes = utf8.encode(jsonEncode(data));
      }
      final res = await client
          .send(req)
          .then(http.Response.fromStream)
          .timeout(const Duration(seconds: 35));
      if (res.statusCode == 404 &&
          (path.startsWith('/auth/') || path == '/provider/me')) {
        final stage = path == '/provider/me'
            ? 'Partner access'
            : path == '/auth/profile'
            ? 'Registration'
            : 'OTP service';
        throw _Problem(
          '$stage is unavailable (404). Ask the office to check ${req.method} ${uri.path} on ${uri.host}.',
          404,
        );
      }
      dynamic result;
      try {
        result = jsonDecode(utf8.decode(res.bodyBytes));
      } catch (_) {
        throw const _Problem('Check the Sri G Vedic server and upload size.');
      }
      if (res.statusCode < 200 || res.statusCode >= 300)
        throw _Problem(
          result is Map && result['message'] is String
              ? result['message']
              : 'Please retry.',
          res.statusCode,
        );
      return result;
    } finally {
      client.close();
    }
  }
}

class RoleChooser extends StatefulWidget {
  final String? phone, termsLanguage;
  const RoleChooser({super.key, this.phone, this.termsLanguage});
  @override
  State<RoleChooser> createState() => _ChooserState();
}

class _ChooserState extends State<RoleChooser> {
  String selected = 'ASTROLOGER';
  void next() {
    if (selected != 'ASTROLOGER') {
      Navigator.push(
        context,
        MaterialPageRoute(
          builder: (_) =>
              ProviderPortal(phone: widget.phone, initial: selected),
        ),
      );
      return;
    }
    final a = context.read<AuthController>();
    final Widget dest = widget.termsLanguage != null
        ? RegistrationScreen(
            phoneNumber: widget.phone,
            termsAccepted: true,
            termsLanguage: widget.termsLanguage,
            termsVersion: '1.0',
          )
        : (a.isApproved ||
              a.currentAstrologer?.status.toLowerCase() == 'active')
        ? const BaseMainScreen()
        : const PendingScreen();
    Navigator.pushReplacement(context, MaterialPageRoute(builder: (_) => dest));
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    backgroundColor: _paper,
    appBar: AppBar(
      title: const Text('Choose your role'),
      actions: [
        TextButton(
          onPressed: () async {
            final a = context.read<AuthController>();
            if (a.isLoggedIn) await a.logout();
            if (context.mounted)
              Navigator.pushAndRemoveUntil(
                context,
                MaterialPageRoute(builder: (_) => const LoginScreen()),
                (_) => false,
              );
          },
          child: const Text('Sign out'),
        ),
      ],
    ),
    body: SafeArea(
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          _head('Astro Pandith'),
          const Text(
            'Continue as an astrologer or choose a Sri G Vedic service. Each additional role needs office approval.',
          ),
          for (final r in ['ASTROLOGER', ..._names.keys])
            Card(
              elevation: 0,
              color: r == selected ? const Color(0xfff7e6d5) : Colors.white,
              child: ListTile(
                onTap: () => setState(() => selected = r),
                leading: Icon(
                  selected == r
                      ? Icons.radio_button_checked
                      : Icons.radio_button_off,
                  color: _wine,
                ),
                title: Text(_names[r] ?? 'Astrologer • Default'),
                subtitle: Text(
                  _notes[r] ?? 'Use the existing Astro Pandith process',
                ),
              ),
            ),
        ],
      ),
    ),
    bottomNavigationBar: SafeArea(
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 20),
        child: _btn('Continue as ${_names[selected] ?? "Astrologer"}', next),
      ),
    ),
  );
}

class ProviderPortal extends StatefulWidget {
  final String? phone, initial;
  const ProviderPortal({super.key, this.phone, this.initial});
  @override
  State<ProviderPortal> createState() => _Portal();
}

class _Portal extends State<ProviderPortal> {
  final api = _Api(),
      phone = TextEditingController(),
      code = TextEditingController(),
      name = TextEditingController();
  bool sent = false, busy = false;
  String? registration, choice, active;
  bool profileOpen = false;
  String error = '';
  _Row? account;
  @override
  void initState() {
    super.initState();
    choice = widget.initial;
    phone.text =
        (widget.phone ??
                context.read<AuthController>().currentAstrologer?.phoneNumber ??
                '')
            .replaceFirst(RegExp(r'^\+91'), '');
  }

  @override
  void dispose() {
    api.token = null;
    for (final c in [phone, name, code]) {
      c.dispose();
    }
    super.dispose();
  }

  void clear() {
    active = null;
    profileOpen = false;
    account = null;
    api.token = null;
    sent = false;
    registration = null;
    code.clear();
    name.clear();
    choice = null;
    error = '';
  }

  Future<void> run(Future<void> Function() fn) async {
    if (!mounted || busy) return;
    setState(() {
      busy = true;
      error = '';
    });
    try {
      await fn();
    } catch (e) {
      if (!mounted) return;
      if (e is _Problem && e.status == 401) clear();
      error = _error(e);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> load() async {
    await run(() async {
      account = await api.call('/provider/me') as _Row;
    });
    if (!mounted || account == null || error.isNotEmpty) return;
    final grants = _rows(account!['roles']);
    final approved = grants
        .where((g) => g['state'] == 'APPROVED' && _names.containsKey(g['role']))
        .map((g) => g['role'] as String)
        .toList();
    final desired = choice;
    choice = null;
    if (approved.isNotEmpty) {
      String? preferred;
      try {
        preferred = (await SharedPreferences.getInstance()).getString(
          'sgv.dashboard.${account!["id"]}',
        );
      } catch (_) {}
      if (!mounted || account == null) return;
      select(
        approved.contains(desired)
            ? desired!
            : approved.contains(active)
            ? active!
            : approved.contains(preferred)
            ? preferred!
            : approved.first,
      );
    } else if (grants.isEmpty && desired != null) {
      await open(desired);
    }
  }

  void select(String key) {
    setState(() {
      active = key;
      profileOpen = false;
    });
    remember(key);
  }

  Future<void> remember(String key) async {
    final id = account?['id'];
    try {
      final p = await SharedPreferences.getInstance();
      await p.setString('sgv.dashboard.$id', key);
    } catch (_) {}
  }

  void expired() {
    if (mounted)
      setState(() {
        clear();
        error = 'Access changed. Sign in again.';
      });
  }

  _Row? find(String key) {
    for (final g in _rows(account?['roles'])) {
      if (g['role'] == key) return g;
    }
    return null;
  }

  Future<void> verify() async {
    await run(() async {
      if (api.token != null) return;
      if (!sent) {
        // Before sending an OTP, check that the server exposes the partner routes.
        try {
          await api.call('/provider/me');
          throw const _Problem(
            'Unexpected partner service response. Check the server.',
          );
        } on _Problem catch (e) {
          if (e.status != 401) rethrow;
        }
        await api.call('/auth/send-otp', {'phone': phone.text.trim()});
        sent = true;
        return;
      }
      if (registration == null &&
          !RegExp(r'^[0-9]{6}$').hasMatch(code.text.trim())) {
        throw const _Problem('Enter the six-digit Sri G Vedic OTP.');
      }
      if (registration != null && name.text.trim().length < 2)
        throw const _Problem('Enter your full name.');
      final r = registration == null
          ? await api.call('/auth/verify-otp', {
              'phone': phone.text.trim(),
              'otp': code.text.trim(),
            })
          : await api.call('/auth/profile', {
              'name': name.text.trim(),
            }, registration);
      if (!mounted) return;
      code.clear();
      if (r['requiresProfile'] == true) {
        registration = r['registrationToken'];
        return;
      }
      registration = null;
      api.token = r['token'] as String;
    });
    if (mounted && api.token != null && error.isEmpty) await load();
  }

  Future<void> open(String key) async {
    final g = find(key);
    final Widget page;
    if (g?['state'] == 'APPROVED') {
      select(key);
      return;
    } else if (g == null || ['CHANGES', 'DECLINED'].contains(g['state'])) {
      page = _Form(api: api, role: key, prior: g, name: account!['name'] ?? '');
    } else {
      return;
    }
    await Navigator.push(context, MaterialPageRoute(builder: (_) => page));
    if (mounted) await load();
  }

  @override
  Widget build(BuildContext context) {
    final grants = _rows(account?['roles']);
    if (active != null && account != null && !profileOpen) {
      return _Workspace(
        key: ValueKey(active),
        api: api,
        role: active!,
        profile: () => setState(() => profileOpen = true),
        expired: expired,
      );
    }
    return Scaffold(
      backgroundColor: _paper,
      appBar: AppBar(
        title: Text(account == null ? 'Sri G Vedic' : 'Profile & access'),
        leading: active == null
            ? null
            : BackButton(onPressed: () => setState(() => profileOpen = false)),
        actions: [
          if (account != null)
            IconButton(
              onPressed: busy ? null : load,
              icon: const Icon(Icons.refresh),
            ),
        ],
      ),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(18),
          children: [
            if (busy) const LinearProgressIndicator(),
            if (error.isNotEmpty)
              Text(error, style: const TextStyle(color: _wine)),
            if (account == null) ...[
              _head(_names[choice] ?? 'Partner sign-in'),
              const Text(
                'Verify your Sri G Vedic number to open approved services or apply for a new role.',
              ),
              if (api.token != null)
                const Text(
                  'Phone verified. Retry loading your roles without requesting another OTP.',
                ),
              if (api.token == null && registration == null)
                _field(
                  'Mobile number',
                  phone,
                  enabled: !sent && !busy,
                  numeric: true,
                ),
              if (registration != null) ...[
                _field('Full name', name),
                _head('Choose a service role'),
                DropdownButton<String>(
                  isExpanded: true,
                  value: choice,
                  hint: const Text('Select a role'),
                  items: [
                    for (final r in _names.entries)
                      DropdownMenuItem(value: r.key, child: Text(r.value)),
                  ],
                  onChanged: (v) => setState(() => choice = v),
                ),
              ] else if (sent && api.token == null)
                _field('Sri G Vedic OTP', code, numeric: true, hide: true),
              _btn(
                api.token != null
                    ? 'Retry'
                    : registration != null
                    ? 'Register and continue'
                    : sent
                    ? 'Verify OTP'
                    : 'Send Sri G Vedic OTP',
                busy || registration != null && choice == null ? null : verify,
              ),
              if (!sent && api.token == null)
                TextButton.icon(
                  icon: const Icon(Icons.auto_awesome_outlined),
                  label: const Text('Astrologer sign-in'),
                  onPressed: busy
                      ? null
                      : () => Navigator.push(
                          context,
                          MaterialPageRoute(
                            builder: (_) => const LoginScreen(astrology: true),
                          ),
                        ),
                ),
              if (sent)
                TextButton(
                  onPressed: busy ? null : () => setState(clear),
                  child: const Text('Change number or resend'),
                ),
            ] else ...[
              _head('Welcome, ${account!['name']}'),
              if (grants.isNotEmpty) const Text('Approved services'),
              if (grants.isNotEmpty &&
                  !grants.any((g) => g['state'] == 'APPROVED'))
                const Text('No approved services yet.'),
              for (final g in grants.where((g) => g['state'] == 'APPROVED'))
                _tile(
                  _names[g['role']]!,
                  _notes[g['role']]!,
                  busy ? null : () => open(g['role']),
                ),
              for (final g in grants.where((g) => g['state'] != 'APPROVED'))
                _tile(
                  _names[g['role']]!,
                  '${g['state']}  ${g['note'] ?? ''}',
                  !busy && ['CHANGES', 'DECLINED'].contains(g['state'])
                      ? () => open(g['role'])
                      : null,
                ),
              ExpansionTile(
                title: Text(
                  grants.isEmpty ? 'Choose your role' : 'Request another role',
                ),
                initiallyExpanded: grants.isEmpty,
                children: [
                  for (final r in _names.keys.where((r) => find(r) == null))
                    _tile(
                      _names[r]!,
                      'Apply for review',
                      busy ? null : () => open(r),
                    ),
                ],
              ),
              TextButton(
                onPressed: busy ? null : () => setState(clear),
                child: const Text('Sign out of Sri G Vedic'),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

Future<String?> _photo() async {
  final file = await ImagePicker().pickImage(
    source: ImageSource.gallery,
    maxWidth: 1250,
    maxHeight: 1250,
    imageQuality: 76,
  );
  if (file == null) return null;
  final bytes = await file.readAsBytes();
  if (bytes.length > 320 * 1024)
    throw const _Problem('Use a smaller JPG or PNG up to 320 KB.');
  return base64Encode(bytes);
}

class _Form extends StatefulWidget {
  final _Api api;
  final String role, name;
  final _Row? prior;
  const _Form({
    required this.api,
    required this.role,
    required this.name,
    this.prior,
  });
  @override
  State<_Form> createState() => _FormState();
}

class _FormState extends State<_Form> {
  final personal = {
    'name': 'Full name',
    'city': 'City',
    'expertise': 'Professional expertise',
    'experience': 'Experience in years',
    'languages': 'Languages',
    'qualifications': 'Qualifications and training',
  };
  final bank = {
    'holder': 'Account holder',
    'bank': 'Bank name',
    'account': 'Account number',
    'confirm': 'Re-enter account number',
    'ifsc': 'IFSC',
    'upi': 'UPI ID',
  };
  final inputs = <String, TextEditingController>{};
  final photos = <String, String>{};
  bool consent = false, busy = false;
  String? type;
  @override
  void initState() {
    super.initState();
    if (widget.role == 'PUROHITH')
      personal['panditId'] = 'Existing Pandit ID (optional)';
    if (widget.role == 'LODGE') {
      personal['propertyName'] = 'Lodge or hotel name';
      personal['propertyAddress'] = 'Property address and PIN code';
      personal['propertyRooms'] = 'Number of rooms';
    }
    for (final k in [...personal.keys, ...bank.keys]) {
      inputs[k] = TextEditingController(
        text: (widget.prior?['profile']?[k] ?? (k == 'name' ? widget.name : ''))
            .toString(),
      );
    }
  }

  @override
  void dispose() {
    for (final c in inputs.values) {
      c.dispose();
    }
    photos.clear();
    super.dispose();
  }

  String value(String key) => inputs[key]!.text.trim();
  Future<void> submit() async {
    if (busy) return;
    setState(() => busy = true);
    try {
      if ([
        ...personal.keys,
        ...bank.keys,
      ].any((k) => k != 'panditId' && value(k).isEmpty))
        throw const _Problem('Complete all required fields.');
      if (type == null || photos['identity'] == null)
        throw const _Problem(
          'Select a proof type and attach an identity image.',
        );
      if (['TEMPLE', 'LODGE'].contains(widget.role) &&
          photos['certificate'] == null)
        throw const _Problem(
          'Attach proof that you represent this temple or property.',
        );
      if (value('account') != value('confirm'))
        throw const _Problem('Account numbers do not match.');
      final data = <String, dynamic>{
        'role': widget.role,
        'consent': consent,
        'profile': {
          for (final k in personal.keys)
            if (value(k).isNotEmpty) k: value(k),
        },
        'payout': {
          'type': type,
          for (final k in bank.keys)
            if (k != 'confirm') k: value(k),
        },
        ...photos,
      };
      await widget.api.call('/provider/apply', data);
      if (mounted) Navigator.pop(context);
    } catch (e) {
      if (mounted) _tell(context, e);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Widget upload(String key, String label) => OutlinedButton.icon(
    onPressed: busy
        ? null
        : () async {
            try {
              final pic = await _photo();
              if (mounted && pic != null) setState(() => photos[key] = pic);
            } catch (e) {
              if (mounted) _tell(context, e);
            }
          },
    icon: Icon(
      photos.containsKey(key) ? Icons.check_circle : Icons.upload_file,
    ),
    label: Text(photos.containsKey(key) ? 'Replace $label' : label),
  );
  @override
  Widget build(BuildContext context) => Scaffold(
    backgroundColor: _paper,
    appBar: AppBar(title: Text('Apply • ${_names[widget.role]}')),
    body: ListView(
      padding: const EdgeInsets.all(18),
      children: [
        if (widget.prior != null) Text(widget.prior!['note'] ?? ''),
        _head('Professional details'),
        if (widget.role == 'PUROHITH')
          const Text(
            'Enter an existing Pandit ID for verification or leave it blank to create a profile. Temple staff or the office can authorise temple access.',
          ),
        if (widget.role == 'LODGE')
          const Text('Once approved, you can add properties, rooms and rates.'),
        for (final e in personal.entries)
          _field(
            e.value,
            inputs[e.key]!,
            numeric: [
              'experience',
              'panditId',
              'propertyRooms',
            ].contains(e.key),
            lines: e.key == 'qualifications' ? 3 : 1,
          ),
        upload(
          'certificate',
          widget.role == 'TEMPLE'
              ? 'Temple authorisation proof'
              : widget.role == 'LODGE'
              ? 'Property authorisation proof'
              : 'Qualification certificate (optional)',
        ),
        _head('Bank and UPI details'),
        const Text(
          'For office verification. Never enter a PIN, password, OTP or card details here.',
        ),
        for (final e in bank.entries)
          _field(
            e.value,
            inputs[e.key]!,
            numeric: ['account', 'confirm'].contains(e.key),
            hide: e.key == 'account',
          ),
        _head('Identity proof'),
        const Text(
          'Use a JPG or PNG up to 320 KB. Mask the first eight digits if using Aadhaar.',
        ),
        DropdownButton<String>(
          isExpanded: true,
          value: type,
          hint: const Text('Select identity document'),
          items: [
            for (final kind in [
              'VOTER_ID',
              'DRIVING_LICENCE',
              'PASSPORT',
              'MASKED_AADHAAR',
            ])
              DropdownMenuItem(
                value: kind,
                child: Text(kind.replaceAll('_', ' ')),
              ),
          ],
          onChanged: (v) => setState(() => type = v),
        ),
        upload('identity', 'Identity proof'),
        CheckboxListTile(
          value: consent,
          onChanged: (v) => setState(() => consent = v ?? false),
          title: const Text(
            'I consent to Sri G Vedic storing and reviewing these documents and payout details for this application.',
          ),
        ),
        _btn('Submit for admin review', consent && !busy ? submit : null),
      ],
    ),
  );
}
