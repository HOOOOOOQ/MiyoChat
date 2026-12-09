import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:http/http.dart' as http;

import '../config/app_config.dart';
import 'secure_store.dart';

/// Kesalahan API dengan status HTTP agar UI bisa membedakan 401/409/429.
class ApiException implements Exception {
  final int status;
  final String message;
  final dynamic details;

  ApiException(this.status, this.message, [this.details]);

  bool get isUnauthorized => status == 401;

  @override
  String toString() => message;
}

/// Klien HTTP tunggal untuk seluruh aplikasi.
///
/// - Access token disimpan di secure storage dan dipasang otomatis.
/// - Saat 401: refresh token dipakai SEKALI untuk rotasi, lalu request diulang.
/// - Rotasi refresh bersifat singleflight (banyak request tidak memicu
///   banyak rotasi sekaligus yang akan saling mencabut).
class ApiService {
  ApiService._();
  static final ApiService instance = ApiService._();

  final _refreshLock = _AsyncLock();
  bool _refreshing = false;

  Future<Map<String, String>> _headers({bool auth = true}) async {
    final headers = <String, String>{'Accept': 'application/json'};
    if (auth) {
      final token = await SecureStore.instance.readAccessToken();
      if (token != null) headers['Authorization'] = 'Bearer $token';
    }
    return headers;
  }

  Uri _uri(String path, [Map<String, String?>? query]) {
    final base = AppConfig.apiBaseUrl;
    final uri = Uri.parse('$base$path');
    if (query == null) return uri;
    final cleaned = <String, String>{};
    query.forEach((key, value) {
      if (value != null) cleaned[key] = value;
    });
    return uri.replace(queryParameters: {...uri.queryParameters, ...cleaned});
  }

  Future<dynamic> get(String path, {Map<String, String?>? query, bool auth = true}) =>
      _send(() async => http.get(_uri(path, query), headers: await _headers(auth: auth)), auth: auth);

  Future<dynamic> post(String path, {Object? body, bool auth = true}) => _send(
        () async => http.post(
          _uri(path),
          headers: {...await _headers(auth: auth), 'Content-Type': 'application/json'},
          body: jsonEncode(body ?? const {}),
        ),
        auth: auth,
      );

  Future<dynamic> patch(String path, {Object? body}) => _send(
        () async => http.patch(
          _uri(path),
          headers: {...await _headers(), 'Content-Type': 'application/json'},
          body: jsonEncode(body ?? const {}),
        ),
      );

  Future<dynamic> put(String path, {Object? body}) => _send(
        () async => http.put(
          _uri(path),
          headers: {...await _headers(), 'Content-Type': 'application/json'},
          body: jsonEncode(body ?? const {}),
        ),
      );

  Future<dynamic> delete(String path, {Object? body}) => _send(
        () async => http.delete(
          _uri(path),
          headers: {...await _headers(), 'Content-Type': 'application/json'},
          body: body == null ? null : jsonEncode(body),
        ),
      );

  /// Unggah multipart (file sudah terenkripsi di klien).
  Future<dynamic> upload(
    String path, {
    required List<int> bytes,
    required String filename,
    Map<String, String> fields = const {},
  }) async {
    return _send(() async {
      final request = http.MultipartRequest('POST', _uri(path));
      request.headers.addAll(await _headers());
      request.fields.addAll(fields);
      request.files.add(http.MultipartFile.fromBytes('file', bytes, filename: filename));
      final streamed = await request.send();
      return http.Response.fromStream(streamed);
    });
  }

  /// Unduh file dari URL bertanda tangan (tanpa Authorization).
  Future<List<int>> download(String absoluteUrl) async {
    final response = await http.get(Uri.parse(absoluteUrl));
    if (response.statusCode >= 400) {
      throw ApiException(response.statusCode, 'Gagal mengunduh file');
    }
    return response.bodyBytes;
  }

  Future<dynamic> _send(Future<http.Response> Function() request, {bool auth = true}) async {
    http.Response response;
    try {
      response = await request().timeout(const Duration(seconds: 30));
    } on SocketException {
      throw ApiException(0, 'Tidak ada koneksi internet');
    } on TimeoutException {
      throw ApiException(0, 'Server tidak merespons (timeout)');
    }

    if (response.statusCode == 401 && auth) {
      final refreshed = await _refreshOnce();
      if (refreshed) return _send(request, auth: auth);
    }
    return _decode(response);
  }

  dynamic _decode(http.Response response) {
    final text = utf8.decode(response.bodyBytes, allowMalformed: true);
    dynamic data;
    if (text.isNotEmpty) {
      try {
        data = jsonDecode(text);
      } catch (_) {
        data = {'error': text};
      }
    }
    if (response.statusCode >= 400) {
      final message = (data is Map && data['error'] is String)
          ? data['error'] as String
          : 'Permintaan gagal (${response.statusCode})';
      throw ApiException(response.statusCode, message,
          data is Map ? data['details'] : null);
    }
    return data;
  }

  /// Rotasi refresh token sekali saja walau dipanggil bersamaan.
  Future<bool> _refreshOnce() {
    return _refreshLock.run(() async {
      if (_refreshing) return false;
      _refreshing = true;
      try {
        final refresh = await SecureStore.instance.readRefreshToken();
        if (refresh == null) return false;
        final response = await http
            .post(
              _uri('/auth/refresh'),
              headers: {'Content-Type': 'application/json'},
              body: jsonEncode({'refreshToken': refresh}),
            )
            .timeout(const Duration(seconds: 20));
        if (response.statusCode >= 400) {
          await SecureStore.instance.clearSession();
          return false;
        }
        final data = jsonDecode(response.body) as Map<String, dynamic>;
        await SecureStore.instance.saveSession(
          accessToken: data['accessToken'] as String,
          refreshToken: data['refreshToken'] as String?,
        );
        return true;
      } catch (_) {
        return false;
      } finally {
        _refreshing = false;
      }
    });
  }
}

/// Kunci async sederhana agar refresh tidak berjalan paralel.
class _AsyncLock {
  Future<void> _tail = Future.value();

  Future<T> run<T>(Future<T> Function() action) {
    final completer = Completer<T>();
    final previous = _tail;
    _tail = completer.future.then((_) {}, onError: (_) {});
    previous.whenComplete(() async {
      try {
        completer.complete(await action());
      } catch (error, stack) {
        completer.completeError(error, stack);
      }
    });
    return completer.future;
  }
}
