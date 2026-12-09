import 'dart:convert';
import 'dart:math';

import 'package:cryptography/cryptography.dart';

import '../services/secure_store.dart';

/// Envelope ciphertext yang diterima/dikirim server:
/// { "ciphertext": base64, "nonce": base64, "version": 1 }
class CipherEnvelope {
  final String ciphertext;
  final String nonce;
  final int version;

  const CipherEnvelope({
    required this.ciphertext,
    required this.nonce,
    this.version = 1,
  });

  Map<String, dynamic> toJson() => {
        'ciphertext': ciphertext,
        'nonce': nonce,
        'version': version,
      };

  static CipherEnvelope? fromJson(dynamic json) {
    if (json is! Map) return null;
    final ciphertext = json['ciphertext'];
    final nonce = json['nonce'];
    if (ciphertext is! String || nonce is! String) return null;
    return CipherEnvelope(
      ciphertext: ciphertext,
      nonce: nonce,
      version: (json['version'] as num?)?.toInt() ?? 1,
    );
  }
}

/// Kunci publik perangkat penerima dari server.
class RecipientKey {
  final String deviceId;
  final String publicKey;
  final String algorithm;
  final String? label;

  const RecipientKey({
    required this.deviceId,
    required this.publicKey,
    required this.algorithm,
    this.label,
  });

  factory RecipientKey.fromJson(Map<String, dynamic> json) => RecipientKey(
        deviceId: json['deviceId'] as String,
        publicKey: json['publicKey'] as String,
        algorithm: (json['algorithm'] as String?) ?? 'x25519',
        label: json['label'] as String?,
      );
}

/// E2EE MiyoChat — X25519 + HKDF-SHA256 + AES-256-GCM.
///
/// Skema:
///  1. Identitas perangkat = X25519 keypair. Kunci privat disimpan di
///     secure storage, hanya di perangkat ini.
///  2. Tiap pesan memakai *content key* AES-256-GCM acak.
///  3. Content key dibungkus untuk tiap perangkat penerima:
///     ECDH(ephemeral, publicKey penerima) → HKDF → AES-GCM(wrap).
///  4. Server hanya menyimpan ciphertext + nonce + metadata.
///
/// Batasan (lihat docs/E2EE.md): tidak ada verifikasi kunci (TOFU),
/// metadata tidak dirahasiakan, dan file dienkripsi dengan kunci yang
/// dikirim di dalam pesan.
class E2eeService {
  E2eeService._();
  static final E2eeService instance = E2eeService._();

  static final _x25519 = X25519();
  static final _aes = AesGcm.with256bits();
  static final _hkdf = Hkdf(hmac: Hmac.sha256(), outputLength: 32);
  static final _random = Random.secure();

  SimpleKeyPair? _keyPair;
  String? _publicKeyBase64;

  String? get publicKey => _publicKeyBase64;
  bool get hasIdentity => _keyPair != null;

  /// Muat identitas dari secure storage; buat baru bila belum ada.
  /// Mengembalikan publicKey base64 (raw 32 byte) untuk didaftarkan ke server.
  Future<String> ensureIdentity() async {
    if (_keyPair != null) return _publicKeyBase64!;

    final stored = await SecureStore.instance.readIdentity();
    if (stored != null && stored['private'] is String) {
      final bytes = base64Decode(stored['private'] as String);
      _keyPair = SimpleKeyPairData(
        bytes,
        publicKey: SimplePublicKey(
          base64Decode(stored['public'] as String),
          type: KeyPairType.x25519,
        ),
        type: KeyPairType.x25519,
      );
      _publicKeyBase64 = stored['public'] as String;
      return _publicKeyBase64!;
    }

    final pair = await _x25519.newKeyPair();
    final privateBytes = await pair.extractPrivateKeyBytes();
    final publicKey = await pair.extractPublicKey();
    _keyPair = pair;
    _publicKeyBase64 = base64Encode(publicKey.bytes);
    await SecureStore.instance.saveIdentity({
      'private': base64Encode(privateBytes),
      'public': _publicKeyBase64,
      'algorithm': 'x25519',
      'createdAt': DateTime.now().toUtc().toIso8601String(),
    });
    return _publicKeyBase64!;
  }

  /// Hapus identitas lokal (perangkat tidak bisa membaca pesan lama lagi).
  Future<void> resetIdentity() async {
    _keyPair = null;
    _publicKeyBase64 = null;
    await SecureStore.instance.wipeIdentity();
  }

  Future<List<int>> _deriveWrapKey(
    SimpleKeyPair ephemeralPrivate,
    List<int> peerPublicBytes,
  ) async {
    final shared = await _x25519.sharedSecretKey(
      keyPair: ephemeralPrivate,
      remotePublicKey: SimplePublicKey(peerPublicBytes, type: KeyPairType.x25519),
    );
    final derived = await _hkdf.deriveKey(
      secretKey: shared,
      nonce: List<int>.filled(32, 7),
      info: utf8.encode('miyochat-e2ee-v1'),
    );
    return derived.extractBytes();
  }

  Future<_WrappedKey> _wrapFor(String recipientPublicKeyB64, SecretKey contentKey) async {
    final ephemeral = await _x25519.newKeyPair();
    final wrapKeyBytes = await _deriveWrapKey(ephemeral, base64Decode(recipientPublicKeyB64));
    final wrapNonce = _randomBytes(12);
    final contentKeyBytes = await contentKey.extractBytes();
    final wrapped = await _aes.encrypt(
      contentKeyBytes,
      secretKey: SecretKey(wrapKeyBytes),
      nonce: wrapNonce,
    );
    final ephemeralPublic = await ephemeral.extractPublicKey();
    return _WrappedKey(
      wrapped: base64Encode(wrapped.cipherText),
      iv: base64Encode(wrapNonce),
      ephemeralPublicKey: base64Encode(ephemeralPublic.bytes),
    );
  }

  Future<SecretKey> _unwrap(_WrappedKey wrapped) async {
    if (_keyPair == null) throw StateError('Identitas E2EE belum dimuat');
    final ephemeralPublic = base64Decode(wrapped.ephemeralPublicKey);
    final wrapKeyBytes = await _deriveWrapKey(_keyPair!, ephemeralPublic);
    return _aes.decrypt(
      SecretBox(
        base64Decode(wrapped.wrapped),
        nonce: base64Decode(wrapped.iv),
      ),
      secretKey: SecretKey(wrapKeyBytes),
    ).then((bytes) => SecretKey(bytes));
  }

  /// Enkripsi plaintext untuk beberapa perangkat (fan-out).
  /// Return: Map<deviceId, CipherEnvelope>.
  Future<Map<String, CipherEnvelope>> encryptForDevices(
    String plaintext,
    List<RecipientKey> recipients,
  ) async {
    if (!hasIdentity) await ensureIdentity();
    final contentKey = await _aes.newSecretKey();
    final nonce = _randomBytes(12);
    final dataCiphertext = await _aes.encrypt(
      utf8.encode(plaintext),
      secretKey: contentKey,
      nonce: nonce,
    );

    final envelopes = <String, CipherEnvelope>{};
    for (final recipient in recipients) {
      // Perangkat web memakai P-256 (WebCrypto); Flutter tidak bisa
      // menurunkan kunci itu. Lewati perangkat yang tidak kompatibel.
      if (recipient.algorithm != 'x25519') continue;
      final wrapped = await _wrapFor(recipient.publicKey, contentKey);
      final payload = jsonEncode({
        'v': 1,
        'data': base64Encode(dataCiphertext.cipherText),
        'key': wrapped.toJson(),
      });
      envelopes[recipient.deviceId] = CipherEnvelope(
        ciphertext: base64Encode(utf8.encode(payload)),
        nonce: base64Encode(nonce),
        version: 1,
      );
    }
    return envelopes;
  }

  /// Dekripsi envelope untuk perangkat ini. Null bila kunci tidak cocok.
  Future<String?> decrypt(CipherEnvelope? envelope) async {
    if (envelope == null) return null;
    if (!hasIdentity) return null;
    try {
      final payload = jsonDecode(utf8.decode(base64Decode(envelope.ciphertext)))
          as Map<String, dynamic>;
      final wrapped = _WrappedKey.fromJson(payload['key'] as Map<String, dynamic>);
      final contentKey = await _unwrap(wrapped);
      final plaintext = await _aes.decrypt(
        SecretBox(
          base64Decode(payload['data'] as String),
          nonce: base64Decode(envelope.nonce),
        ),
        secretKey: contentKey,
      );
      return utf8.decode(plaintext);
    } catch (_) {
      return null;
    }
  }

  /// Enkripsi file sebelum diunggah. Kunci + IV dikirim di dalam pesan
  /// terenkripsi (bukan di URL).
  Future<EncryptedFile> encryptBytes(List<int> bytes) async {
    final key = await _aes.newSecretKey();
    final nonce = _randomBytes(12);
    final encrypted = await _aes.encrypt(bytes, secretKey: key, nonce: nonce);
    return EncryptedFile(
      bytes: encrypted.cipherText,
      keyBase64: base64Encode(await key.extractBytes()),
      ivBase64: base64Encode(nonce),
    );
  }

  Future<List<int>> decryptBytes(List<int> bytes, String keyBase64, String ivBase64) async {
    final plaintext = await _aes.decrypt(
      SecretBox(bytes, nonce: base64Decode(ivBase64)),
      secretKey: SecretKey(base64Decode(keyBase64)),
    );
    return plaintext;
  }

  List<int> _randomBytes(int length) {
    return List<int>.generate(length, (_) => _random.nextInt(256));
  }
}

class _WrappedKey {
  final String wrapped;
  final String iv;
  final String ephemeralPublicKey;

  const _WrappedKey({
    required this.wrapped,
    required this.iv,
    required this.ephemeralPublicKey,
  });

  Map<String, dynamic> toJson() => {
        'wrapped': wrapped,
        'iv': iv,
        'ephemeralPublicKey': ephemeralPublicKey,
      };

  factory _WrappedKey.fromJson(Map<String, dynamic> json) => _WrappedKey(
        wrapped: json['wrapped'] as String,
        iv: json['iv'] as String,
        ephemeralPublicKey: json['ephemeralPublicKey'] as String,
      );
}

class EncryptedFile {
  final List<int> bytes;
  final String keyBase64;
  final String ivBase64;

  const EncryptedFile({
    required this.bytes,
    required this.keyBase64,
    required this.ivBase64,
  });
}
