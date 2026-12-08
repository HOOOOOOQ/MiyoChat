import 'package:flutter/material.dart';
import '../services/api_service.dart';
import 'home_screen.dart';

class UsernameScreen extends StatefulWidget {
  final String accessToken; final bool needsUsername;
  const UsernameScreen({super.key, required this.accessToken, required this.needsUsername});
  @override State<UsernameScreen> createState() => _UsernameScreenState();
}
class _UsernameScreenState extends State<UsernameScreen> {
  final controller = TextEditingController(); String? error; bool busy = false;
  Future<void> save() async {
    setState(() {busy=true; error=null;});
    try {
      await ApiService.post('/auth/username', {'username':controller.text}, token:widget.accessToken);
      if(!mounted)return;
      Navigator.pushReplacement(context, MaterialPageRoute(builder: (_) => HomeScreen(token:widget.accessToken)));
    } catch(e) { setState(()=>error=e.toString()); }
    finally { if(mounted)setState(()=>busy=false); }
  }
  @override Widget build(BuildContext context) => Scaffold(appBar:AppBar(title:const Text('Buat username')),
    body:Padding(padding:const EdgeInsets.all(24), child:Column(children:[
      const Text('Pilih username unik untuk akun MiyoChat.'),
      TextField(controller:controller, decoration:const InputDecoration(prefixText:'@', hintText:'nama_kamu')),
      if(error!=null) Text(error!,style:const TextStyle(color:Colors.red)),
      const SizedBox(height:16), FilledButton(onPressed:busy?null:save, child:const Text('Simpan'))
    ])));
}
