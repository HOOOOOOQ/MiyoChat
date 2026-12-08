import 'dart:convert';
import 'package:http/http.dart' as http;
import '../config/app_config.dart';

class ApiService {
  static Future<Map<String,dynamic>> post(String path, Map<String,dynamic> body, {String? token}) async {
    final response = await http.post(Uri.parse('${AppConfig.apiBaseUrl}$path'),
      headers: {'Content-Type':'application/json', if(token != null) 'Authorization':'Bearer $token'},
      body: jsonEncode(body));
    final data = jsonDecode(response.body) as Map<String,dynamic>;
    if (response.statusCode >= 400) throw Exception(data['error'] ?? 'Request failed');
    return data;
  }
}
