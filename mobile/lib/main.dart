import 'package:flutter/material.dart';
import 'screens/sign_in_screen.dart';

void main() => runApp(const MiyoChatApp());

class MiyoChatApp extends StatelessWidget {
  const MiyoChatApp({super.key});
  @override
  Widget build(BuildContext context) => MaterialApp(
    title: 'MiyoChat',
    debugShowCheckedModeBanner: false,
    theme: ThemeData(colorSchemeSeed: const Color(0xFF16875D), useMaterial3: true),
    home: const SignInScreen(),
  );
}
