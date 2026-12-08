import 'package:flutter/material.dart';
import 'package:mobile_scanner/mobile_scanner.dart';
import '../services/api_service.dart';

class HomeScreen extends StatelessWidget {
  final String token;
  const HomeScreen({super.key, required this.token});
  Future<void> scan(BuildContext context) async {
    final scanned = await Navigator.push<String>(context, MaterialPageRoute(builder: (_) => const ScanScreen()));
    if(scanned == null || !context.mounted) return;
    final uri = Uri.tryParse(scanned);
    final pairingToken = uri?.queryParameters['token'] ?? scanned;
    try {
      await ApiService.post('/devices/pairing/approve', {'token':pairingToken,'label':'MiyoChat Web'}, token:token);
      if(context.mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content:Text('Perangkat berhasil ditautkan.')));
    } catch(e) {
      if(context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content:Text(e.toString())));
    }
  }
  @override Widget build(BuildContext context) => Scaffold(
    appBar:AppBar(title:const Text('MiyoChat'), actions:[IconButton(icon:const Icon(Icons.devices), onPressed:()=>scan(context), tooltip:'Perangkat tertaut')]),
    body:Center(child:Column(mainAxisSize:MainAxisSize.min,children:[
      const Icon(Icons.chat_bubble_outline,size:64),
      const Text('Selamat datang di MiyoChat',style:TextStyle(fontSize:20)),
      const SizedBox(height:12),
      FilledButton.icon(onPressed:()=>scan(context), icon:const Icon(Icons.qr_code_scanner), label:const Text('Tautkan perangkat'))
    ]))
  );
}

class ScanScreen extends StatelessWidget {
  const ScanScreen({super.key});
  @override Widget build(BuildContext context) => Scaffold(
    appBar:AppBar(title:const Text('Pindai QR MiyoChat')),
    body:MobileScanner(onDetect:(capture){
      final value = capture.barcodes.firstOrNull?.rawValue;
      if(value != null) Navigator.pop(context,value);
    })
  );
}
