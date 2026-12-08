import 'package:flutter/material.dart';
import 'package:google_sign_in/google_sign_in.dart';
import '../config/app_config.dart';
import '../services/api_service.dart';
import 'username_screen.dart';

class SignInScreen extends StatefulWidget {
  const SignInScreen({super.key});
  @override State<SignInScreen> createState() => _SignInScreenState();
}
class _SignInScreenState extends State<SignInScreen> {
  bool busy = false; String? error;
  final google = GoogleSignIn(serverClientId: AppConfig.googleWebClientId, scopes: ['email','profile']);
  Future<void> signIn() async {
    setState(() { busy = true; error = null; });
    try {
      final account = await google.signIn();
      if (account == null) return;
      final auth = await account.authentication;
      if (auth.idToken == null) throw Exception('Google ID Token tidak tersedia. Periksa konfigurasi OAuth.');
      final result = await ApiService.post('/auth/google', {'idToken': auth.idToken});
      if (!mounted) return;
      Navigator.of(context).pushReplacement(MaterialPageRoute(builder: (_) =>
        UsernameScreen(accessToken: result['accessToken'], needsUsername: result['needsUsername'] == true)));
    } catch(e) { setState(() => error = e.toString()); }
    finally { if(mounted) setState(() => busy = false); }
  }
  @override Widget build(BuildContext context) => Scaffold(
    body: Center(child: Padding(padding: const EdgeInsets.all(28), child: Column(
      mainAxisSize: MainAxisSize.min, children: [
        const Icon(Icons.chat_bubble_rounded, size: 64, color: Color(0xFF16875D)),
        const SizedBox(height: 12), const Text('MiyoChat', style: TextStyle(fontSize: 30, fontWeight: FontWeight.bold)),
        const Text('Chat with everyone, simply.'),
        const SizedBox(height: 28),
        FilledButton.icon(onPressed: busy ? null : signIn, icon: const Icon(Icons.login),
          label: Text(busy ? 'Menghubungkan...' : 'Lanjutkan dengan Google')),
        if(error != null) Text(error!, style: const TextStyle(color: Colors.red)),
      ],
    ))),
  );
}
