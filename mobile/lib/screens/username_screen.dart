import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../state/auth_controller.dart';
import '../state/theme_controller.dart';
import '../themes/theme_catalog.dart';
import '../widgets/miyo_logo.dart';

/// Layar pemilihan username untuk akun baru (3–20 karakter: a-z, 0-9, _).
class UsernameScreen extends StatefulWidget {
  const UsernameScreen({super.key});

  @override
  State<UsernameScreen> createState() => _UsernameScreenState();
}

class _UsernameScreenState extends State<UsernameScreen> {
  final _controller = TextEditingController();
  final _formKey = GlobalKey<FormState>();
  bool _saving = false;

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    if (!_formKey.currentState!.validate()) return;
    setState(() => _saving = true);
    await context.read<AuthController>().saveUsername(_controller.text);
    if (mounted) setState(() => _saving = false);
  }

  @override
  Widget build(BuildContext context) {
    final theme = context.watch<ThemeController>().theme;
    final auth = context.watch<AuthController>();

    return Scaffold(
      body: Container(
        decoration: BoxDecoration(
          gradient: LinearGradient(
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
            colors: MiyoThemeCatalog.brandGradient,
          ),
        ),
        child: SafeArea(
          child: Center(
            child: SingleChildScrollView(
              padding: const EdgeInsets.all(24),
              child: Container(
                padding: const EdgeInsets.all(24),
                decoration: BoxDecoration(
                  color: theme.surface,
                  borderRadius: BorderRadius.circular(theme.cardRadius),
                  border: Border.all(color: theme.border),
                ),
                child: Form(
                  key: _formKey,
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Center(child: MiyoLogo(size: 64)),
                      const SizedBox(height: 16),
                      Text(
                        'Pilih username',
                        style: TextStyle(
                          fontSize: 24,
                          fontWeight: FontWeight.w800,
                          color: theme.text,
                          letterSpacing: -0.6,
                        ),
                      ),
                      const SizedBox(height: 6),
                      Text(
                        'Username dipakai teman untuk menemukan Anda. 3–20 karakter, hanya huruf kecil, angka, dan garis bawah.',
                        style: TextStyle(color: theme.muted, fontSize: 13, height: 1.5),
                      ),
                      const SizedBox(height: 18),
                      TextFormField(
                        controller: _controller,
                        autofocus: true,
                        enabled: !_saving,
                        maxLength: 20,
                        textInputAction: TextInputAction.done,
                        onFieldSubmitted: (_) => _save(),
                        style: TextStyle(color: theme.text),
                        decoration: InputDecoration(
                          prefixText: '@',
                          hintText: 'nama_kamu',
                          counterStyle: TextStyle(color: theme.muted),
                        ),
                        validator: (value) {
                          final text = (value ?? '').trim().toLowerCase();
                          if (!RegExp(r'^[a-z0-9_]{3,20}$').hasMatch(text)) {
                            return 'Gunakan 3–20 karakter: a-z, 0-9, atau _';
                          }
                          return null;
                        },
                      ),
                      if (auth.error != null)
                        Padding(
                          padding: const EdgeInsets.only(top: 6),
                          child: Text(
                            auth.error!,
                            style: const TextStyle(color: Color(0xFFE5484D), fontSize: 12.5),
                          ),
                        ),
                      const SizedBox(height: 14),
                      SizedBox(
                        width: double.infinity,
                        child: FilledButton(
                          onPressed: _saving ? null : _save,
                          child: _saving
                              ? const SizedBox(
                                  width: 20,
                                  height: 20,
                                  child: CircularProgressIndicator(strokeWidth: 2),
                                )
                              : const Text('Simpan & mulai chat'),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
