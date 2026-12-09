import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../models/models.dart';
import '../services/api_service.dart';
import '../state/auth_controller.dart';
import '../state/chat_controller.dart';
import '../state/theme_controller.dart';
import '../themes/theme_catalog.dart';
import '../widgets/miyo_logo.dart';
import 'qr_scan_screen.dart';

/// Pengaturan: profil, 21 tema, perangkat tertaut, dan logout.
class SettingsScreen extends StatefulWidget {
  const SettingsScreen({super.key});

  @override
  State<SettingsScreen> createState() => _SettingsScreenState();
}

class _SettingsScreenState extends State<SettingsScreen> {
  List<LinkedDevice> _devices = const [];
  bool _loadingDevices = true;
  bool _savingProfile = false;
  late final TextEditingController _displayName;
  late final TextEditingController _about;

  @override
  void initState() {
    super.initState();
    final user = context.read<AuthController>().user;
    _displayName = TextEditingController(text: user?.displayName ?? '');
    _about = TextEditingController(text: user?.about ?? '');
    _loadDevices();
  }

  @override
  void dispose() {
    _displayName.dispose();
    _about.dispose();
    super.dispose();
  }

  Future<void> _loadDevices() async {
    try {
      final result = await ApiService.instance.get('/devices') as Map<String, dynamic>;
      final devices = (result['devices'] as List)
          .map((json) => LinkedDevice.fromJson((json as Map).cast<String, dynamic>()))
          .toList();
      if (mounted) setState(() => _devices = devices);
    } on ApiException catch (error) {
      _show(error.message);
    } finally {
      if (mounted) setState(() => _loadingDevices = false);
    }
  }

  Future<void> _saveProfile() async {
    setState(() => _savingProfile = true);
    try {
      await ApiService.instance.patch('/me', body: {
        'displayName': _displayName.text.trim(),
        'about': _about.text.trim(),
      });
      _show('Profil disimpan');
    } on ApiException catch (error) {
      _show(error.message);
    } finally {
      if (mounted) setState(() => _savingProfile = false);
    }
  }

  Future<void> _revoke(LinkedDevice device) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('Cabut perangkat?'),
        content: Text(
          '“${device.label}” tidak akan bisa mengirim atau menerima pesan baru. '
          'Pesan lama di perangkat itu tetap ada.',
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(dialogContext, false), child: const Text('Batal')),
          FilledButton(onPressed: () => Navigator.pop(dialogContext, true), child: const Text('Cabut')),
        ],
      ),
    );
    if (confirmed != true) return;
    try {
      await ApiService.instance.delete('/devices/${device.id}');
      await _loadDevices();
      _show('Perangkat dicabut');
    } on ApiException catch (error) {
      _show(error.message);
    }
  }

  Future<void> _scanQr() async {
    final scanned = await Navigator.of(context).push<String>(
      MaterialPageRoute(builder: (_) => const QrScanScreen()),
    );
    if (scanned == null || !mounted) return;
    final uri = Uri.tryParse(scanned);
    final token = uri?.queryParameters['token'] ?? scanned;
    // Layar konfirmasi: pengguna melihat label perangkat sebelum menyetujui.
    final label = await showDialog<String>(
      context: context,
      builder: (dialogContext) {
        final controller = TextEditingController(text: 'MiyoChat Web');
        return AlertDialog(
          title: const Text('Tautkan perangkat?'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text(
                'Hanya setujui QR yang Anda buka sendiri. Perangkat ini akan mendapat akses ke akun Anda.',
                style: TextStyle(fontSize: 12.5),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: controller,
                maxLength: 60,
                decoration: const InputDecoration(labelText: 'Label perangkat'),
              ),
            ],
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(dialogContext),
              child: const Text('Tolak'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(dialogContext, controller.text.trim()),
              child: const Text('Setujui'),
            ),
          ],
        );
      },
    );
    if (label == null) {
      // Pengguna menolak: beri tahu server agar browser tidak menunggu.
      try {
        await ApiService.instance.post('/devices/pairing/reject', auth: false, body: {'token': token});
      } on ApiException {
        // abaikan
      }
      return;
    }
    try {
      // Kunci publik perangkat browser didaftarkan oleh browser itu sendiri
      // setelah pairing diterima (ia punya akses ke kunci privatnya).
      await ApiService.instance.post('/devices/pairing/approve', body: {
        'token': token,
        'label': label,
        'platform': 'web',
      });
      await _loadDevices();
      _show('Perangkat berhasil ditautkan');
    } on ApiException catch (error) {
      _show(error.message);
    }
  }

  void _show(String message) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(message)));
  }

  @override
  Widget build(BuildContext context) {
    final themeController = context.watch<ThemeController>();
    final theme = themeController.theme;
    final user = context.watch<AuthController>().user;

    return Scaffold(
      backgroundColor: theme.background,
      appBar: AppBar(
        backgroundColor: theme.surface,
        title: Text('Pengaturan', style: TextStyle(color: theme.text, fontWeight: FontWeight.w700)),
        iconTheme: IconThemeData(color: theme.text),
      ),
      body: ListView(
        padding: const EdgeInsets.only(bottom: 40),
        children: [
          // Profil
          Padding(
            padding: const EdgeInsets.all(18),
            child: Row(
              children: [
                PeerAvatar(name: user?.displayName ?? '?', photoUrl: user?.photoUrl, size: 70),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(user?.displayName ?? '-',
                          style: TextStyle(color: theme.text, fontSize: 18, fontWeight: FontWeight.w700)),
                      Text('@${user?.username ?? '-'}',
                          style: TextStyle(color: theme.muted, fontSize: 13)),
                      const SizedBox(height: 4),
                      Row(
                        children: [
                          Icon(Icons.verified_user_rounded, size: 13, color: theme.accent),
                          const SizedBox(width: 4),
                          Text('Kunci E2EE ada di perangkat ini',
                              style: TextStyle(color: theme.accent, fontSize: 11)),
                        ],
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),

          _sectionTitle('Profil', theme),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 18),
            child: Column(
              children: [
                TextField(
                  controller: _displayName,
                  maxLength: 80,
                  style: TextStyle(color: theme.text),
                  decoration: const InputDecoration(labelText: 'Nama tampilan'),
                ),
                TextField(
                  controller: _about,
                  maxLength: 200,
                  style: TextStyle(color: theme.text),
                  decoration: const InputDecoration(labelText: 'Tentang'),
                ),
                const SizedBox(height: 4),
                SizedBox(
                  width: double.infinity,
                  child: FilledButton(
                    onPressed: _savingProfile ? null : _saveProfile,
                    child: Text(_savingProfile ? 'Menyimpan…' : 'Simpan profil'),
                  ),
                ),
              ],
            ),
          ),

          _sectionTitle('Tema (${MiyoThemeCatalog.themes.length})', theme),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 14),
            child: Wrap(
              spacing: 8,
              runSpacing: 8,
              children: MiyoThemeCatalog.themes.map((item) {
                final selected = item.id == theme.id;
                return InkWell(
                  onTap: () => themeController.select(item.id),
                  borderRadius: BorderRadius.circular(14),
                  child: Container(
                    width: 112,
                    padding: const EdgeInsets.all(8),
                    decoration: BoxDecoration(
                      color: theme.surfaceAlt,
                      borderRadius: BorderRadius.circular(14),
                      border: Border.all(
                        color: selected ? theme.accent : theme.border,
                        width: selected ? 2 : 1,
                      ),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Container(
                          height: 34,
                          decoration: BoxDecoration(
                            borderRadius: BorderRadius.circular(9),
                            gradient: LinearGradient(
                              colors: item.bubbleOutGradient ?? [item.bubbleOut, item.accent],
                            ),
                          ),
                        ),
                        const SizedBox(height: 6),
                        Text(
                          item.name,
                          maxLines: 2,
                          style: TextStyle(
                            color: theme.text,
                            fontSize: 11,
                            fontWeight: selected ? FontWeight.w800 : FontWeight.w600,
                            height: 1.25,
                          ),
                        ),
                        Text(
                          item.isDark ? 'gelap' : 'terang',
                          style: TextStyle(color: theme.muted, fontSize: 9.5),
                        ),
                      ],
                    ),
                  ),
                );
              }).toList(),
            ),
          ),

          _sectionTitle('Perangkat tertaut', theme),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 18),
            child: Column(
              children: [
                SizedBox(
                  width: double.infinity,
                  child: OutlinedButton.icon(
                    onPressed: _scanQr,
                    icon: const Icon(Icons.qr_code_scanner_rounded),
                    label: const Text('Tautkan perangkat (scan QR)'),
                  ),
                ),
                const SizedBox(height: 12),
                if (_loadingDevices)
                  const Padding(
                    padding: EdgeInsets.all(16),
                    child: CircularProgressIndicator(strokeWidth: 2),
                  ),
                ..._devices.map((device) => Container(
                      margin: const EdgeInsets.only(bottom: 8),
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(
                        color: theme.surfaceAlt,
                        borderRadius: BorderRadius.circular(14),
                        border: Border.all(color: theme.border),
                      ),
                      child: Row(
                        children: [
                          Icon(
                            device.platform == 'web'
                                ? Icons.laptop_rounded
                                : Icons.smartphone_rounded,
                            color: device.revoked ? theme.muted : theme.accent,
                            size: 22,
                          ),
                          const SizedBox(width: 12),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Row(
                                  children: [
                                    Flexible(
                                      child: Text(
                                        device.label,
                                        style: TextStyle(
                                          color: theme.text,
                                          fontWeight: FontWeight.w600,
                                          fontSize: 13.5,
                                        ),
                                        overflow: TextOverflow.ellipsis,
                                      ),
                                    ),
                                    if (device.current)
                                      Container(
                                        margin: const EdgeInsets.only(left: 6),
                                        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
                                        decoration: BoxDecoration(
                                          color: theme.accent,
                                          borderRadius: BorderRadius.circular(999),
                                        ),
                                        child: Text('ini',
                                            style: TextStyle(
                                              color: theme.accentText,
                                              fontSize: 9.5,
                                              fontWeight: FontWeight.w800,
                                            )),
                                      ),
                                  ],
                                ),
                                Text(
                                  device.revoked
                                      ? 'dicabut'
                                      : '${device.platform} · ${device.hasE2eeKey ? 'E2EE siap' : 'belum ada kunci'}',
                                  style: TextStyle(color: theme.muted, fontSize: 11),
                                ),
                              ],
                            ),
                          ),
                          if (!device.revoked && !device.current)
                            TextButton(
                              onPressed: () => _revoke(device),
                              child: const Text('Cabut'),
                            ),
                        ],
                      ),
                    )),
              ],
            ),
          ),

          _sectionTitle('Sesi', theme),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 18),
            child: Column(
              children: [
                SizedBox(
                  width: double.infinity,
                  child: OutlinedButton.icon(
                    onPressed: () async {
                      final confirmed = await showDialog<bool>(
                        context: context,
                        builder: (dialogContext) => AlertDialog(
                          title: const Text('Keluar?'),
                          content: const Text(
                            'Anda bisa masuk kembali dengan Google. Kunci E2EE tetap tersimpan di perangkat sampai aplikasi dihapus atau data dibersihkan.',
                          ),
                          actions: [
                            TextButton(
                              onPressed: () => Navigator.pop(dialogContext, false),
                              child: const Text('Batal'),
                            ),
                            FilledButton(
                              onPressed: () => Navigator.pop(dialogContext, true),
                              child: const Text('Keluar'),
                            ),
                          ],
                        ),
                      );
                      if (confirmed == true && context.mounted) {
                        await context.read<ChatController>().stop();
                        await context.read<AuthController>().logout();
                      }
                    },
                    icon: const Icon(Icons.logout_rounded),
                    label: const Text('Keluar'),
                  ),
                ),
                const SizedBox(height: 12),
                Text(
                  'MiyoChat 2.0.0 · E2EE X25519 + AES-256-GCM\n'
                  'Panggilan suara/video tidak tersedia pada versi ini.',
                  textAlign: TextAlign.center,
                  style: TextStyle(color: theme.muted, fontSize: 11, height: 1.6),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _sectionTitle(String text, MiyoTheme theme) => Padding(
        padding: const EdgeInsets.fromLTRB(18, 22, 18, 10),
        child: Text(
          text.toUpperCase(),
          style: TextStyle(
            color: theme.muted,
            fontSize: 11,
            fontWeight: FontWeight.w800,
            letterSpacing: 1.1,
          ),
        ),
      );
}
